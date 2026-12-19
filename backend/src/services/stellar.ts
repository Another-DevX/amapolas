import {
  Account,
  Asset,
  BASE_FEE,
  Memo,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { AppError } from '../types.js';

// Deterministic fixed AMAP issuer public key for Testnet pilot (public key only; no secret key stored).
export const AMAP_ASSET_CODE = 'AMAP';
export const AMAP_ISSUER = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 0x41));
export const STELLAR_NETWORK = 'TESTNET' as const;
export const STELLAR_NETWORK_PASSPHRASE = Networks.TESTNET;

export function isValidStellarPublicKey(key: string): boolean {
  try {
    return StrKey.isValidEd25519PublicKey(key);
  } catch {
    return false;
  }
}

export function centsToStellarAmount(amountCents: number): string {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'El monto debe ser un entero positivo en centavos.');
  }
  const whole = Math.floor(amountCents / 100);
  const frac = amountCents % 100;
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

export function stellarAmountToCents(amount: string): number {
  const parsed = Number(amount);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return Math.round(parsed * 100);
}

export interface BuildPaymentXdrParams {
  sourcePublicKey: string;
  destination: string;
  amountCents: number;
  memo: string;
  sequence: string;
  assetIssuer?: string;
}

export interface BuiltPaymentXdr {
  xdr: string;
  unsignedTxHash: string;
  network: typeof STELLAR_NETWORK;
  networkPassphrase: string;
  feeStroops: number;
  sequence: string;
  assetCode: string;
  assetIssuer: string;
}

export function buildPaymentXdr(params: BuildPaymentXdrParams): BuiltPaymentXdr {
  const {
    sourcePublicKey,
    destination,
    amountCents,
    memo,
    sequence,
    assetIssuer = AMAP_ISSUER,
  } = params;

  if (!isValidStellarPublicKey(sourcePublicKey)) {
    throw new AppError(400, 'INVALID_SOURCE_KEY', 'La dirección origen de Stellar no es válida.');
  }
  if (!isValidStellarPublicKey(destination)) {
    throw new AppError(400, 'INVALID_DESTINATION_KEY', 'La dirección destino de Stellar no es válida.');
  }
  if (Buffer.byteLength(memo, 'utf8') > 28) {
    throw new AppError(400, 'INVALID_MEMO', 'El memo no puede superar 28 bytes.');
  }

  const feeStroops = Number(BASE_FEE);
  const account = new Account(sourcePublicKey, sequence);
  const amapAsset = new Asset(AMAP_ASSET_CODE, assetIssuer);
  const amountStr = centsToStellarAmount(amountCents);

  const tx = new TransactionBuilder(account, {
    fee: String(feeStroops),
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.payment({
        destination,
        asset: amapAsset,
        amount: amountStr,
      }),
    )
    .addMemo(Memo.text(memo))
    .setTimeout(300)
    .build();

  return {
    xdr: tx.toXDR(),
    unsignedTxHash: tx.hash().toString('hex'),
    network: STELLAR_NETWORK,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
    feeStroops,
    sequence: tx.sequence,
    assetCode: AMAP_ASSET_CODE,
    assetIssuer,
  };
}

export function buildChangeTrustXdr(params: {
  sourcePublicKey: string;
  sequence: string;
  assetIssuer: string;
}): string {
  const { sourcePublicKey, sequence, assetIssuer } = params;
  const feeStroops = Number(BASE_FEE);
  const account = new Account(sourcePublicKey, sequence);
  const amapAsset = new Asset(AMAP_ASSET_CODE, assetIssuer);

  const tx = new TransactionBuilder(account, {
    fee: String(feeStroops),
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.changeTrust({
        asset: amapAsset,
      }),
    )
    .setTimeout(300)
    .build();

  return tx.toXDR();
}

export function verifySignedChangeTrustXdr(
  signedXdr: string,
  expectedSource: string,
  expectedIssuer: string,
): { tx: Transaction; txHash: string } {
  let parsed: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    parsed = TransactionBuilder.fromXDR(signedXdr, STELLAR_NETWORK_PASSPHRASE);
  } catch {
    throw new AppError(400, 'INVALID_SIGNED_XDR', 'El XDR de trustline firmado no es válido.');
  }

  if (!(parsed instanceof Transaction)) {
    throw new AppError(400, 'UNSUPPORTED_TX_TYPE', 'Solo se admiten transacciones Stellar estándar.');
  }

  if (parsed.source !== expectedSource) {
    throw new AppError(400, 'TX_SOURCE_MISMATCH', 'La cuenta origen del trustline no coincide.');
  }

  if (parsed.signatures.length < 1) {
    throw new AppError(400, 'MISSING_USER_SIGNATURE', 'La transacción de trustline debe estar firmada por la usuaria.');
  }

  if (parsed.operations.length !== 1 || parsed.operations[0]?.type !== 'changeTrust') {
    throw new AppError(400, 'INVALID_OPERATION', 'La transacción debe contener exactamente una operación changeTrust.');
  }

  const op = parsed.operations[0];
  if (
    !('line' in op) ||
    !('getCode' in op.line) ||
    op.line.getCode() !== AMAP_ASSET_CODE ||
    op.line.getIssuer() !== expectedIssuer
  ) {
    throw new AppError(400, 'TX_ASSET_MISMATCH', 'El activo o emisor del trustline no coincide.');
  }

  return {
    tx: parsed,
    txHash: parsed.hash().toString('hex'),
  };
}

export interface ExpectedTxFields {
  sourcePublicKey: string;
  destination: string;
  assetCode: string;
  assetIssuer: string;
  amountCents: number;
  memo: string;
  sequence: string;
}

export interface VerifiedSignedTx {
  txHash: string;
  signatureCount: number;
}

export function verifySignedXdrForAttempt(
  signedXdr: string,
  expected: ExpectedTxFields,
): VerifiedSignedTx {
  let parsed: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    parsed = TransactionBuilder.fromXDR(signedXdr, STELLAR_NETWORK_PASSPHRASE);
  } catch {
    throw new AppError(400, 'INVALID_SIGNED_XDR', 'El XDR firmado no es válido para Stellar Testnet.');
  }

  if (!(parsed instanceof Transaction)) {
    throw new AppError(400, 'UNSUPPORTED_TX_TYPE', 'Solo se admiten transacciones Stellar estándar.');
  }

  if (parsed.source !== expected.sourcePublicKey) {
    throw new AppError(400, 'TX_SOURCE_MISMATCH', 'La cuenta origen del XDR no coincide.');
  }

  if (parsed.sequence !== expected.sequence) {
    throw new AppError(400, 'TX_SEQUENCE_MISMATCH', 'La secuencia del XDR no coincide con la revisión.');
  }

  if (parsed.signatures.length < 1) {
    throw new AppError(
      400,
      'MISSING_USER_SIGNATURE',
      'La transacción debe estar firmada por la usuaria; el backend nunca firma.',
    );
  }

  if (parsed.operations.length !== 1) {
    throw new AppError(
      400,
      'INVALID_OPERATION_COUNT',
      'La transacción debe contener exactamente una operación de pago.',
    );
  }

  const paymentOp = parsed.operations.find((op) => op.type === 'payment');
  if (!paymentOp || paymentOp.type !== 'payment') {
    throw new AppError(400, 'MISSING_PAYMENT_OP', 'La transacción no contiene una operación de pago.');
  }

  if (paymentOp.destination !== expected.destination) {
    throw new AppError(400, 'TX_DESTINATION_MISMATCH', 'El destino del pago no coincide.');
  }

  if (
    paymentOp.asset.getCode() !== expected.assetCode ||
    paymentOp.asset.getIssuer() !== expected.assetIssuer
  ) {
    throw new AppError(400, 'TX_ASSET_MISMATCH', 'El activo o emisor del pago no coincide.');
  }

  const opAmountCents = stellarAmountToCents(paymentOp.amount);
  if (opAmountCents !== expected.amountCents) {
    throw new AppError(400, 'TX_AMOUNT_MISMATCH', 'El monto del pago no coincide.');
  }

  const memoVal =
    parsed.memo.type === 'text' && parsed.memo.value !== null
      ? Buffer.isBuffer(parsed.memo.value)
        ? parsed.memo.value.toString('utf8')
        : String(parsed.memo.value)
      : '';

  if (memoVal !== expected.memo) {
    throw new AppError(400, 'TX_MEMO_MISMATCH', 'El memo de la transacción no coincide.');
  }

  return {
    txHash: parsed.hash().toString('hex'),
    signatureCount: parsed.signatures.length,
  };
}

export async function fundPracticeAccountOnTestnet(publicKey: string): Promise<boolean> {
  if (!isValidStellarPublicKey(publicKey)) {
    return false;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`, {
      method: 'GET',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
