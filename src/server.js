require('dotenv').config();
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { rateLimit } = require('express-rate-limit');
const config = require('./config');
const db = require('./db');
const { verifyPassword } = require('./passwords');
const { requireAuth, requireRole, sameOriginForMutations } = require('./middleware');

const app = express();
if (config.trustProxy) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '32kb' }));
app.use(sameOriginForMutations);

app.use(session({
  store: new PgSession({ pool: db, tableName: 'user_sessions', createTableIfMissing: true }),
  name: 'kisansetu.sid',
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: config.production,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, error: 'Too many login attempts. Try again later.' }
});
const sseClients = new Map(); // res -> { role, userDbId, center }
const stages = [
  'BOOKED',
  'GATE_CHECKED_IN',
  'IN_QUEUE',
  'QUALITY_CHECK',
  'WEIGHMENT',
  'PAYMENT_PENDING',
  'PAYMENT_CONFIRMED'
];

function publicUser(row) {
  return { role: row.role, id: row.login_id, name: row.display_name, center: row.depot_center || undefined };
}
function emit(event, payload, filter = null) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [clientRes, clientInfo] of sseClients.entries()) {
    if (filter && !filter(clientInfo)) continue;
    try {
      clientRes.write(data);
    } catch (e) {
      // client dropped
    }
  }
}
async function audit(actorId, action, details = {}) {
  await db.query('INSERT INTO audit_logs(actor_user_id, action, details) VALUES($1,$2,$3)', [actorId || null, action, JSON.stringify(details)]);
}
function validText(value, max = 120) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
}
function errorHandler(err, req, res, next) {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ success: false, error: 'Internal server error.' });
}

app.get('/api/health', async (req, res, next) => {
  try { await db.query('SELECT 1'); res.json({ success: true, service: 'kisansetu-api', database: 'connected' }); }
  catch (e) { next(e); }
});

app.post('/api/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const { role, id, pin, password } = req.body || {};
    const credential = role === 'b2b' ? password : pin;
    if (!['farmer', 'depot', 'b2b'].includes(role) || !validText(id, 80) || !validText(credential, 128)) {
      return res.status(400).json({ success: false, error: 'Enter valid login details.' });
    }
    const result = await db.query('SELECT * FROM users WHERE role=$1 AND login_id=$2', [role, id.trim()]);
    const user = result.rows[0];
    if (!user || !(await verifyPassword(credential, user.password_salt, user.password_hash))) {
      return res.status(401).json({ success: false, error: 'Invalid ID or password/PIN.' });
    }
    req.session.regenerate(async (err) => {
      if (err) return next(err);
      req.session.user = publicUser(user);
      req.session.userDbId = user.id;
      req.session.save(async (saveErr) => {
        if (saveErr) return next(saveErr);
        try { await audit(user.id, 'LOGIN', { role }); } catch (e) { console.error(e.message); }
        res.json({ success: true, user: req.session.user });
      });
    });
  } catch (e) { next(e); }
});

app.get('/api/auth/me', (req, res) => {
  res.json({ success: true, user: req.session.user || null });
});
app.post('/api/auth/logout', requireAuth, (req, res, next) => {
  const uid = req.session.userDbId;
  req.session.destroy(async (err) => {
    if (err) return next(err);
    res.clearCookie('kisansetu.sid', { httpOnly: true, sameSite: 'lax', secure: config.production });
    try { await audit(uid, 'LOGOUT'); } catch (e) { console.error(e.message); }
    res.json({ success: true });
  });
});

app.get('/api/state', requireAuth, async (req, res, next) => {
  try {
    const user = req.session.user;
    let rows;
    if (user.role === 'farmer') {
      rows = await db.query(`SELECT pass_id, token, depot_center, crop, stage, stage_index, moisture,
        quality_grade, gross_weight, tare_weight, net_weight, msp_value, status, dbt_ref, created_at
        FROM procurement WHERE farmer_user_id=$1 ORDER BY created_at DESC`, [req.session.userDbId]);
    } else if (user.role === 'depot') {
      rows = await db.query(`SELECT p.pass_id,p.token,p.depot_center,p.crop,p.stage,p.stage_index,p.moisture,
        p.quality_grade,p.gross_weight,p.tare_weight,p.net_weight,p.msp_value,p.status,p.dbt_ref,p.created_at,
        u.login_id AS farmer_id FROM procurement p JOIN users u ON u.id=p.farmer_user_id
        WHERE p.depot_center=$1 ORDER BY p.created_at DESC`, [user.center]);
    } else {
      rows = await db.query(`SELECT listing_code, crop, MAX(amount) AS top_bid, COUNT(*) AS bid_count
        FROM bids GROUP BY listing_code,crop ORDER BY listing_code`);
    }
    res.json({ success: true, user, data: rows.rows });
  } catch (e) { next(e); }
});

app.post('/api/procurement/book', requireRole('farmer'), async (req, res, next) => {
  try {
    const center = req.body?.center;
    const crop = req.body?.crop || 'Wheat (Sharbati)';
    const allowedCenters = ['APMC Depot Pune East', 'Hadapsar Grain Depot', 'Baramati Grain Hub'];
    if (!allowedCenters.includes(center) || !validText(crop, 80)) return res.status(400).json({ success: false, error: 'Invalid booking details.' });
    const passId = `KS-PASS-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;
    const token = `#TKN-${crypto.randomInt(1000, 9999)}`;
    const result = await db.query(`INSERT INTO procurement(pass_id,token,farmer_user_id,depot_center,crop)
      VALUES($1,$2,$3,$4,$5) RETURNING pass_id,token,depot_center,crop,stage,stage_index,status,created_at`,
      [passId, token, req.session.userDbId, center, crop]);
    await audit(req.session.userDbId, 'SLOT_BOOKED', { passId, center, crop });
    const booking = result.rows[0];
    const farmerUserId = req.session.userDbId;
    emit('procurement.updated', booking, (client) => {
      if (client.role === 'farmer') return client.userDbId === farmerUserId;
      if (client.role === 'depot') return client.center === center;
      return false;
    });
    res.status(201).json({ success: true, booking });
  } catch (e) { next(e); }
});

app.post('/api/procurement/stage', requireRole('depot'), async (req, res, next) => {
  const client = await db.connect();
  try {
    const { pass_id: passId, stage_delta: delta } = req.body || {};
    if (!validText(passId, 80) || !Number.isInteger(delta) || ![-1, 1].includes(delta)) {
      client.release();
      return res.status(400).json({ success: false, error: 'Invalid stage update.' });
    }
    await client.query('BEGIN');
    const found = await client.query(
      'SELECT * FROM procurement WHERE pass_id=$1 AND depot_center=$2 FOR UPDATE',
      [passId, req.session.user.center]
    );
    if (!found.rows[0]) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ success: false, error: 'Booking not found for your depot.' });
    }
    const current = found.rows[0];
    const nextIndex = Math.max(0, Math.min(stages.length - 1, current.stage_index + delta));
    const nextStage = stages[nextIndex];
    const status = nextStage === 'PAYMENT_CONFIRMED' ? 'Completed' : nextStage === 'BOOKED' ? 'En Route' : 'Processing';
    const updated = await client.query(`UPDATE procurement SET stage=$1,stage_index=$2,status=$3,updated_at=NOW()
      WHERE pass_id=$4 RETURNING pass_id,token,depot_center,crop,stage,stage_index,status`,
      [nextStage,nextIndex,status,passId]);
    await client.query('COMMIT');
    client.release();
    await audit(req.session.userDbId, 'PROCUREMENT_STAGE_UPDATED', { passId, stage: nextStage });
    const booking = updated.rows[0];
    const farmerUserId = current.farmer_user_id;
    const center = current.depot_center;
    emit('procurement.updated', booking, (c) => {
      if (c.role === 'farmer') return c.userDbId === farmerUserId;
      if (c.role === 'depot') return c.center === center;
      return false;
    });
    res.json({ success: true, booking });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    client.release();
    next(e);
  }
});

app.post('/api/procurement/telemetry', requireRole('depot'), async (req, res, next) => {
  try {
    const { pass_id: passId, moisture, gross_weight: gross, tare_weight: tare, quality_grade: grade } = req.body || {};
    if (!validText(passId, 80) || !Number.isFinite(Number(moisture)) || Number(moisture) < 0 || Number(moisture) > 100 ||
        !Number.isFinite(Number(gross)) || !Number.isFinite(Number(tare)) || Number(gross) < 0 || Number(tare) < 0 || Number(tare) > Number(gross)) {
      return res.status(400).json({ success: false, error: 'Invalid telemetry values.' });
    }
    const net = Number(gross) - Number(tare);
    const updated = await db.query(`UPDATE procurement SET moisture=$1,gross_weight=$2,tare_weight=$3,net_weight=$4,
      quality_grade=$5,updated_at=NOW() WHERE pass_id=$6 AND depot_center=$7
      RETURNING pass_id,farmer_user_id,depot_center,moisture,gross_weight,tare_weight,net_weight,quality_grade`,
      [Number(moisture),Number(gross),Number(tare),net,validText(grade,100) ? grade : null,passId,req.session.user.center]);
    if (!updated.rows[0]) return res.status(404).json({ success: false, error: 'Booking not found for your depot.' });
    await audit(req.session.userDbId, 'TELEMETRY_UPDATED', { passId, net });
    const row = updated.rows[0];
    const farmerUserId = row.farmer_user_id;
    const center = row.depot_center;
    const publicPayload = {
      pass_id: row.pass_id,
      moisture: row.moisture,
      gross_weight: row.gross_weight,
      tare_weight: row.tare_weight,
      net_weight: row.net_weight,
      quality_grade: row.quality_grade
    };
    emit('procurement.telemetry', publicPayload, (client) => {
      if (client.role === 'farmer') return client.userDbId === farmerUserId;
      if (client.role === 'depot') return client.center === center;
      return false;
    });
    res.json({ success: true, telemetry: publicPayload });
  } catch (e) { next(e); }
});

app.post('/api/procurement/sign-pass', requireRole('depot', 'farmer'), async (req, res, next) => {
  try {
    const passId = req.body?.pass_id;
    if (!validText(passId, 80)) return res.status(400).json({ success: false, error: 'Pass ID required.' });
    let found;
    if (req.session.user.role === 'farmer') {
      found = await db.query('SELECT id,pass_id,token,depot_center FROM procurement WHERE pass_id=$1 AND farmer_user_id=$2', [passId, req.session.userDbId]);
    } else {
      found = await db.query('SELECT id,pass_id,token,depot_center FROM procurement WHERE pass_id=$1 AND depot_center=$2', [passId, req.session.user.center]);
    }
    if (!found.rows[0]) return res.status(404).json({ success: false, error: 'Pass not found.' });
    const nonce = crypto.randomBytes(18).toString('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const body = JSON.stringify({ passId, token: found.rows[0].token, nonce, exp: expiresAt.getTime() });
    const signature = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('hex');
    await db.query('INSERT INTO pass_signatures(procurement_id,nonce,signature,expires_at) VALUES($1,$2,$3,$4)', [found.rows[0].id,nonce,signature,expiresAt]);
    res.json({ success: true, payload: { data: body, sig: signature } });
  } catch (e) { next(e); }
});

app.post('/api/procurement/verify-pass', requireRole('depot'), async (req, res, next) => {
  try {
    const { data, sig } = req.body || {};
    if (!validText(data, 2000) || !validText(sig, 256)) return res.status(400).json({ success: false, error: 'Invalid QR payload.' });
    const payload = JSON.parse(data);
    if (!payload.passId || !payload.nonce || !Number.isFinite(payload.exp) || payload.exp < Date.now()) return res.status(400).json({ success: false, error: 'QR pass expired or malformed.' });
    const expected = crypto.createHmac('sha256', config.sessionSecret).update(data).digest();
    const supplied = Buffer.from(sig, 'hex');
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(expected, supplied)) return res.status(400).json({ success: false, error: 'Invalid QR signature.' });
    const result = await db.query(`SELECT p.pass_id,p.token,p.depot_center,p.crop,p.stage,p.stage_index,p.status FROM pass_signatures s
      JOIN procurement p ON p.id=s.procurement_id WHERE s.nonce=$1 AND s.signature=$2 AND s.expires_at>NOW()
      AND p.pass_id=$3 AND p.depot_center=$4`, [payload.nonce,sig,payload.passId,req.session.user.center]);
    if (!result.rows[0]) return res.status(400).json({ success: false, error: 'QR pass is not registered or has expired.' });
    await audit(req.session.userDbId, 'QR_PASS_VERIFIED', { passId: payload.passId });
    res.json({ success: true, booking: result.rows[0] });
  } catch (e) {
    if (e instanceof SyntaxError) return res.status(400).json({ success: false, error: 'Malformed QR payload.' });
    next(e);
  }
});

app.post('/api/b2b/bid', requireRole('b2b'), async (req, res, next) => {
  try {
    const { listing_code: listing, crop, amount } = req.body || {};
    const value = Number(amount);
    if (!validText(listing, 40) || !validText(crop, 80) || !Number.isFinite(value) || value <= 0 || value > 10000000) {
      return res.status(400).json({ success: false, error: 'Invalid bid.' });
    }
    const latest = await db.query('SELECT MAX(amount) AS top_bid FROM bids WHERE listing_code=$1', [listing]);
    if (latest.rows[0].top_bid && value <= Number(latest.rows[0].top_bid)) return res.status(409).json({ success: false, error: 'Bid must exceed the current highest bid.' });
    const inserted = await db.query('INSERT INTO bids(listing_code,crop,buyer_user_id,amount) VALUES($1,$2,$3,$4) RETURNING id,listing_code,crop,amount,created_at',
      [listing,crop,req.session.userDbId,value]);
    await audit(req.session.userDbId, 'BID_PLACED', { listing, amount: value });
    emit('market.bid', inserted.rows[0], (client) => {
      return client.role === 'b2b' || client.role === 'farmer';
    });
    res.status(201).json({ success: true, bid: inserted.rows[0] });
  } catch (e) { next(e); }
});

app.post('/api/dispute', requireRole('farmer'), async (req, res, next) => {
  try {
    const { reason, phone, pass_id: passId } = req.body || {};
    const allowed = ['Moisture Sensor Miscalibration','Foreign Matter Misclassification','Weighbridge Zero Error'];
    if (!allowed.includes(reason) || !validText(phone, 20)) return res.status(400).json({ success: false, error: 'Select a valid reason and enter a contact phone.' });
    let procurementId = null;
    if (passId) {
      const booking = await db.query('SELECT id FROM procurement WHERE pass_id=$1 AND farmer_user_id=$2', [passId,req.session.userDbId]);
      if (!booking.rows[0]) return res.status(404).json({ success: false, error: 'Booking not found.' });
      procurementId = booking.rows[0].id;
    }
    const result = await db.query('INSERT INTO disputes(farmer_user_id,procurement_id,reason,contact_phone) VALUES($1,$2,$3,$4) RETURNING id,reason,status,created_at',
      [req.session.userDbId,procurementId,reason,phone.trim()]);
    await audit(req.session.userDbId, 'DISPUTE_SUBMITTED', { disputeId: result.rows[0].id });
    res.status(201).json({ success: true, dispute: result.rows[0] });
  } catch (e) { next(e); }
});

app.get('/api/stream', requireAuth, (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write(`event: connected\ndata: ${JSON.stringify({ role: req.session.user.role })}\n\n`);
  const clientInfo = {
    role: req.session.user.role,
    userDbId: req.session.userDbId,
    center: req.session.user.center
  };
  sseClients.set(res, clientInfo);
  req.on('close', () => sseClients.delete(res));
});

app.use('/api', (req, res) => res.status(404).json({ success: false, error: 'API endpoint not found.' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', dotfiles: 'ignore' }));
app.use(errorHandler);

if (require.main === module) {
  app.listen(config.port, () => console.log(`KisanSetu server listening on port ${config.port}`));
}
module.exports = app;
