CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('farmer','depot','b2b')),
  login_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  depot_center TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS procurement (
  id BIGSERIAL PRIMARY KEY,
  pass_id TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  farmer_user_id BIGINT NOT NULL REFERENCES users(id),
  depot_center TEXT NOT NULL,
  crop TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'BOOKED',
  stage_index INTEGER NOT NULL DEFAULT 0 CHECK (stage_index >= 0),
  moisture NUMERIC(6,2),
  quality_grade TEXT,
  gross_weight NUMERIC(12,2) NOT NULL DEFAULT 0,
  tare_weight NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_weight NUMERIC(12,2) NOT NULL DEFAULT 0,
  msp_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'En Route',
  dbt_ref TEXT NOT NULL DEFAULT 'Uninitiated',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_procurement_farmer ON procurement(farmer_user_id);
CREATE INDEX IF NOT EXISTS idx_procurement_center ON procurement(depot_center);
CREATE INDEX IF NOT EXISTS idx_procurement_stage ON procurement(stage);

CREATE TABLE IF NOT EXISTS bids (
  id BIGSERIAL PRIMARY KEY,
  listing_code TEXT NOT NULL,
  crop TEXT NOT NULL,
  buyer_user_id BIGINT NOT NULL REFERENCES users(id),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bids_listing ON bids(listing_code, amount DESC);

CREATE TABLE IF NOT EXISTS disputes (
  id BIGSERIAL PRIMARY KEY,
  farmer_user_id BIGINT NOT NULL REFERENCES users(id),
  procurement_id BIGINT REFERENCES procurement(id),
  reason TEXT NOT NULL CHECK (reason IN (
    'Moisture Sensor Miscalibration',
    'Foreign Matter Misclassification',
    'Weighbridge Zero Error'
  )),
  contact_phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Submitted',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id BIGINT REFERENCES users(id),
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pass_signatures (
  id BIGSERIAL PRIMARY KEY,
  procurement_id BIGINT NOT NULL REFERENCES procurement(id) ON DELETE CASCADE,
  nonce TEXT NOT NULL UNIQUE,
  signature TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
