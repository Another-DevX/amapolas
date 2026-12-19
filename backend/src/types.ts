export type AppEnv = 'practica' | 'real';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface UserRow {
  id: string;
  google_sub: string;
  display_name: string;
  turnkey_suborg_id: string;
  turnkey_wallet_id: string;
  stellar_public_key: string;
  env: AppEnv;
  confirmed_balance_cents: number;
  created_at: string;
}

export interface ChargeRow {
  id: string;
  reference: string;
  env: AppEnv;
  user_id: string;
  destination: string;
  asset_code: string;
  asset_issuer: string;
  amount_cents: number;
  received_amount_cents: number;
  memo: string;
  note: string | null;
  status: 'PENDING' | 'UNDERPAID' | 'CONFIRMED' | 'EXPIRED';
  tx_hash: string | null;
  op_index: number | null;
  created_at: string;
  confirmed_at: string | null;
}

export interface TxAttemptRow {
  idempotency_key: string;
  env: AppEnv;
  user_id: string;
  tx_hash: string | null;
  xdr: string;
  signed_xdr: string | null;
  destination: string;
  recipient_name: string | null;
  memo: string;
  asset_code: string;
  asset_issuer: string;
  amount_cents: number;
  fee_stroops: number;
  sequence: string;
  status: 'BUILT' | 'SUBMITTED' | 'TIMEOUT_PENDING' | 'CONFIRMED' | 'FAILED';
  op_index: number | null;
  created_at: string;
  updated_at: string;
}

export interface PocketRow {
  id: string;
  env: AppEnv;
  user_id: string;
  name: string;
  balance_cents: number;
  created_at: string;
}

export interface PendingReservationRow {
  id: string;
  env: AppEnv;
  user_id: string;
  tx_idempotency_key: string;
  amount_cents: number;
  status: 'ACTIVE' | 'SETTLED' | 'RELEASED';
  created_at: string;
}

export interface LedgerEventRow {
  id: string;
  env: AppEnv;
  user_id: string;
  type: string;
  title: string;
  counterparty: string | null;
  amount_cents: number;
  reference: string | null;
  tx_hash: string | null;
  op_index: number | null;
  metadata_json: string | null;
  created_at: string;
}

export interface MockRampOrderRow {
  id: string;
  env: AppEnv;
  user_id: string;
  direction: 'CASH_IN' | 'CASH_OUT';
  amount_cents: number;
  fee_cents: number;
  total_cents: number;
  pickup_code: string;
  status: 'QUOTED' | 'PENDING_VERIFICATION' | 'READY_FOR_PICKUP' | 'COMPLETED';
  expires_at: string;
  created_at: string;
  updated_at: string;
}
