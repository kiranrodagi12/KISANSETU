# KisanSetu Pro — backend starter

This is the first backend milestone. It provides a PostgreSQL schema, hashed demo credentials, server-side sessions, role-protected APIs, procurement booking, queue/telemetry updates, QR signing/verification, B2B bids, disputes, and authenticated SSE.

## Important integration note

This starter is a backend foundation, not yet a complete replacement for the current frontend JavaScript. Existing `index.html` functions still need to call these APIs. Do not remove the current UI or assume every button is connected until frontend integration and end-to-end testing are complete.

## Requirements

- Node.js 20+
- PostgreSQL 14+
- A local `.env` file (never commit it)

## Setup

1. Back up the project (already done in your workflow).
2. Copy the starter files into the project, merging directories. Review conflicts before overwriting `server.js`, `database.js`, or `package.json`.
3. Copy `.env.example` to `.env`.
4. Set `DATABASE_URL`, a random `SESSION_SECRET` of at least 32 characters, and all six demo credential variables.
5. Run:

```bash
npm install
npm run db:migrate
npm run db:seed
npm start
```

6. Open `http://localhost:3000/api/health`. Expected response:

```json
{"success":true,"service":"kisansetu-api","database":"connected"}
```

Then open `http://localhost:3000`.

## Demo account IDs

The login IDs are set by environment variables:
- Farmer: `DEMO_FARMER_ID`
- Depot: `DEMO_OFFICER_ID`
- B2B: `DEMO_BUYER_GSTIN`

Passwords/PINs are the values you set in `.env`. They are hashed before storage.

## API contracts

- `POST /api/auth/login` — `{ "role":"farmer|depot|b2b", "id":"...", "pin":"..." }` (B2B uses `password` instead of `pin`)
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `GET /api/state` — authenticated, role-filtered
- `POST /api/procurement/book` — farmer; `{ "center":"...", "crop":"..." }`
- `POST /api/procurement/stage` — depot; `{ "pass_id":"...", "stage_delta":1 }`
- `POST /api/procurement/telemetry` — depot; `{ "pass_id":"...", "moisture":11.4, "gross_weight":6120, "tare_weight":1600, "quality_grade":"Grade A" }`
- `POST /api/procurement/sign-pass` — depot; `{ "pass_id":"..." }`
- `POST /api/procurement/verify-pass` — depot; `{ "data":"...", "sig":"..." }`
- `POST /api/b2b/bid` — B2B; `{ "listing_code":"SOYBEAN-1", "crop":"Soybean", "amount":5200 }`
- `POST /api/dispute` — farmer; `{ "reason":"Moisture Sensor Miscalibration", "phone":"+91...", "pass_id":"..." }`
- `GET /api/stream` — authenticated SSE

## Security notes / limitations

- Uses same-origin cookie sessions; no permissive CORS.
- Login is rate-limited; passwords use Node.js scrypt; SQL is parameterized.
- Change all demo credentials and `SESSION_SECRET` before deploying publicly.
- The demo seed creates synthetic demo identities only. Do not enter real Aadhaar, bank, land-record, or government credentials.
- This starter does not integrate Aadhaar, Bhulekh, PFMS, FSSAI, real IoT hardware, or a real AI grain model.
- SSE currently broadcasts events to all authenticated SSE connections. Before a multi-tenant production rollout, add role/center/farmer-specific event filtering.
- The stage update endpoint should be wrapped in an explicit SQL transaction with row locking before production multi-officer use.
- Use Railway's managed PostgreSQL and set `TRUST_PROXY=1` when deployed behind Railway's proxy.
- The default Helmet CSP is disabled here because the existing frontend loads several CDN scripts. Configure a strict CSP after auditing and pinning the frontend assets.
