export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL,
  display_name TEXT NOT NULL,
  turnkey_suborg_id TEXT NOT NULL,
  turnkey_wallet_id TEXT NOT NULL,
  stellar_public_key TEXT NOT NULL,
  env TEXT NOT NULL CHECK (env IN ('practica', 'real')),
  confirmed_balance_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (google_sub, env),
  UNIQUE (stellar_public_key, env)
);

CREATE TABLE IF NOT EXISTS charges (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  env TEXT NOT NULL CHECK (env IN ('practica', 'real')),
  user_id TEXT NOT NULL REFERENCES users(id),
  destination TEXT NOT NULL,
  asset_code TEXT NOT NULL,
  asset_issuer TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  received_amount_cents INTEGER NOT NULL DEFAULT 0,
  memo TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'UNDERPAID', 'CONFIRMED', 'EXPIRED')),
  tx_hash TEXT,
  op_index INTEGER,
  created_at TEXT NOT NULL,
  confirmed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_charges_user_env ON charges(user_id, env);

CREATE TABLE IF NOT EXISTS tx_attempts (
  idempotency_key TEXT PRIMARY KEY,
  env TEXT NOT NULL CHECK (env IN ('practica', 'real')),
  user_id TEXT NOT NULL REFERENCES users(id),
  tx_hash TEXT,
  xdr TEXT NOT NULL,
  signed_xdr TEXT,
  destination TEXT NOT NULL,
  recipient_name TEXT,
  memo TEXT NOT NULL,
  asset_code TEXT NOT NULL,
  asset_issuer TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  fee_stroops INTEGER NOT NULL,
  sequence TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('BUILT', 'SUBMITTED', 'TIMEOUT_PENDING', 'CONFIRMED', 'FAILED')),
  op_index INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_attempts_user_env ON tx_attempts(user_id, env);

CREATE TABLE IF NOT EXISTS pockets (
  id TEXT PRIMARY KEY,
  env TEXT NOT NULL CHECK (env IN ('practica', 'real')),
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  balance_cents INTEGER NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pockets_user_env ON pockets(user_id, env);

CREATE TABLE IF NOT EXISTS pending_reservations (
  id TEXT PRIMARY KEY,
  env TEXT NOT NULL CHECK (env IN ('practica', 'real')),
  user_id TEXT NOT NULL REFERENCES users(id),
  tx_idempotency_key TEXT NOT NULL UNIQUE REFERENCES tx_attempts(idempotency_key),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'SETTLED', 'RELEASED')),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_res_user_env ON pending_reservations(user_id, env, status);

CREATE TABLE IF NOT EXISTS ledger_events (
  id TEXT PRIMARY KEY,
  env TEXT NOT NULL CHECK (env IN ('practica', 'real')),
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  counterparty TEXT,
  amount_cents INTEGER NOT NULL,
  reference TEXT,
  tx_hash TEXT,
  op_index INTEGER,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_dedup_tx
  ON ledger_events(env, tx_hash, op_index)
  WHERE tx_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ledger_user_env ON ledger_events(user_id, env, created_at DESC);

CREATE TABLE IF NOT EXISTS mockramp_orders (
  id TEXT PRIMARY KEY,
  env TEXT NOT NULL CHECK (env IN ('practica', 'real')),
  user_id TEXT NOT NULL REFERENCES users(id),
  direction TEXT NOT NULL CHECK (direction IN ('CASH_IN', 'CASH_OUT')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  fee_cents INTEGER NOT NULL CHECK (fee_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents > 0),
  pickup_code TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('QUOTED', 'PENDING_VERIFICATION', 'READY_FOR_PICKUP', 'COMPLETED')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mockramp_user_env ON mockramp_orders(user_id, env);

CREATE TABLE IF NOT EXISTS testnet_system_accounts (
  role TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  secret_key TEXT NOT NULL,
  display_name TEXT,
  short_code TEXT,
  created_at TEXT NOT NULL
);
`;
