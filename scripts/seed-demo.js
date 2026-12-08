require('dotenv').config();
const db = require('../src/db');
const { hashPassword } = require('../src/passwords');

const required = [
  'DEMO_FARMER_ID','DEMO_FARMER_PIN','DEMO_OFFICER_ID','DEMO_OFFICER_PIN',
  'DEMO_BUYER_GSTIN','DEMO_BUYER_PASSWORD'
];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing ${key}. Copy .env.example to .env and set demo credentials.`);
    process.exit(1);
  }
}

async function upsert(role, loginId, name, password, center = null, phone = null) {
  const { salt, hash } = await hashPassword(password);
  await db.query(`
    INSERT INTO users(role,login_id,display_name,password_salt,password_hash,depot_center,phone)
    VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(login_id) DO UPDATE SET role=EXCLUDED.role,display_name=EXCLUDED.display_name,
      password_salt=EXCLUDED.password_salt,password_hash=EXCLUDED.password_hash,
      depot_center=EXCLUDED.depot_center,phone=EXCLUDED.phone,updated_at=NOW()
  `, [role,loginId,name,salt,hash,center,phone]);
}
(async () => {
  try {
    await upsert('farmer',process.env.DEMO_FARMER_ID,'Ramesh Patil',process.env.DEMO_FARMER_PIN,null,'');
    await upsert('depot',process.env.DEMO_OFFICER_ID,'Suresh Deshmukh',process.env.DEMO_OFFICER_PIN,'APMC Depot Pune East');
    await upsert('b2b',process.env.DEMO_BUYER_GSTIN,'AgroFoods Logistics Ltd',process.env.DEMO_BUYER_PASSWORD);
    console.log('Demo accounts seeded/updated successfully.');
  } catch (err) {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  } finally { await db.end(); }
})();
