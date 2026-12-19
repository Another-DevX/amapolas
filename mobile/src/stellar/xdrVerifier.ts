import { Networks, Operation, Transaction, TransactionBuilder } from '@stellar/stellar-base';

export interface ExpectedTransferIntent {
  destination: string;
  network: 'TESTNET';
  memo: string;
  assetCode: string;
  assetIssuer: string;
  amountCents: number;
  feeStroops: string;
  sequence: string;
}

export interface XdrMismatch {
  field:
    | 'xdr'
    | 'network'
    | 'operations'
    | 'destination'
    | 'memo'
    | 'assetCode'
    | 'assetIssuer'
    | 'amountCents'
    | 'feeStroops'
    | 'sequence';
  expected: string;
  actual: string;
}

export interface DecodedXdrSummary {
  destination: string;
  memo: string;
  assetCode: string;
  assetIssuer: string;
  amountCents: number;
  feeStroops: string;
  sequence: string;
  network: 'TESTNET';
}

export interface XdrVerificationResult {
  isValid: boolean;
  mismatches: XdrMismatch[];
  decoded?: DecodedXdrSummary;
}

export class XdrVerificationError extends Error {
  readonly mismatches: XdrMismatch[];
  constructor(mismatches: XdrMismatch[]) {
    super(
      `La transacción XDR no coincide con la intención revisada: ${mismatches
        .map((m) => `${m.field} (esperado=${m.expected}, recibido=${m.actual})`)
        .join(', ')}`,
    );
    this.name = 'XdrVerificationError';
    this.mismatches = mismatches;
  }
}

/**
 * Independently decodes a Stellar XDR envelope on the device and verifies
 * every security-critical field against the user's reviewed intention.
 * Pilot invariant: ONLY Stellar TESTNET is accepted.
 */
export function verifyTransferXdr(
  xdr: string,
  expected: ExpectedTransferIntent,
): XdrVerificationResult {
  const mismatches: XdrMismatch[] = [];

  if (expected.network !== 'TESTNET') {
    mismatches.push({
      field: 'network',
      expected: 'TESTNET',
      actual: String(expected.network),
    });
    return { isValid: false, mismatches };
  }

  let tx: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    if (!(parsed instanceof Transaction)) {
      mismatches.push({
        field: 'xdr',
        expected: 'Transaction',
        actual: 'FeeBumpTransaction',
      });
      return { isValid: false, mismatches };
    }
    tx = parsed;
  } catch (err) {
    mismatches.push({
      field: 'xdr',
      expected: 'Valid TESTNET XDR',
      actual: err instanceof Error ? err.message : 'Invalid XDR',
    });
    return { isValid: false, mismatches };
  }

  if (tx.operations.length !== 1) {
    mismatches.push({
      field: 'operations',
      expected: '1 payment operation',
      actual: `${tx.operations.length} operations`,
    });
    return { isValid: false, mismatches };
  }

  const op = tx.operations[0];
  if (!op || op.type !== 'payment') {
    mismatches.push({
      field: 'operations',
      expected: 'payment',
      actual: op?.type ?? 'none',
    });
    return { isValid: false, mismatches };
  }

  const paymentOp = op as Operation.Payment;
  const actualDestination = paymentOp.destination;
  const actualAssetCode = paymentOp.asset.getCode();
  const actualAssetIssuer = paymentOp.asset.isNative() ? 'NATIVE' : paymentOp.asset.getIssuer();
  const actualAmountCents = Math.round(Number(paymentOp.amount) * 100);
  const actualMemo =
    tx.memo.type === 'text' && typeof tx.memo.value === 'string'
      ? tx.memo.value
      : tx.memo.value instanceof Uint8Array
        ? Buffer.from(tx.memo.value).toString('utf8')
        : String(tx.memo.value ?? '');
  const actualFeeStroops = String(tx.fee);
  const actualSequence = String(tx.sequence);

  if (actualDestination !== expected.destination) {
    mismatches.push({
      field: 'destination',
      expected: expected.destination,
      actual: actualDestination,
    });
  }

  if (actualMemo !== expected.memo) {
    mismatches.push({
      field: 'memo',
      expected: expected.memo,
      actual: actualMemo,
    });
  }

  if (actualAssetCode !== expected.assetCode) {
    mismatches.push({
      field: 'assetCode',
      expected: expected.assetCode,
      actual: actualAssetCode,
    });
  }

  if (actualAssetIssuer !== expected.assetIssuer) {
    mismatches.push({
      field: 'assetIssuer',
      expected: expected.assetIssuer,
      actual: actualAssetIssuer,
    });
  }

  if (actualAmountCents !== expected.amountCents) {
    mismatches.push({
      field: 'amountCents',
      expected: String(expected.amountCents),
      actual: String(actualAmountCents),
    });
  }

  if (actualFeeStroops !== expected.feeStroops) {
    mismatches.push({
      field: 'feeStroops',
      expected: expected.feeStroops,
      actual: actualFeeStroops,
    });
  }

  if (actualSequence !== expected.sequence) {
    mismatches.push({
      field: 'sequence',
      expected: expected.sequence,
      actual: actualSequence,
    });
  }

  const decoded: DecodedXdrSummary = {
    destination: actualDestination,
    memo: actualMemo,
    assetCode: actualAssetCode,
    assetIssuer: actualAssetIssuer,
    amountCents: actualAmountCents,
    feeStroops: actualFeeStroops,
    sequence: actualSequence,
    network: 'TESTNET',
  };

  return {
    isValid: mismatches.length === 0,
    mismatches,
    decoded,
  };
}

export function assertValidTransferXdr(
  xdr: string,
  expected: ExpectedTransferIntent,
): DecodedXdrSummary {
  const result = verifyTransferXdr(xdr, expected);
  if (!result.isValid || !result.decoded) {
    throw new XdrVerificationError(result.mismatches);
  }
  return result.decoded;
}
