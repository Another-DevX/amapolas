import { z } from 'zod';

export const EnvModeSchema = z.enum(['real', 'practica']);
export type EnvMode = z.infer<typeof EnvModeSchema>;

export const AccountSummarySchema = z.object({
  userId: z.string(),
  env: EnvModeSchema,
  displayName: z.string().optional(),
  stellarPublicKey: z.string(),
  network: z.enum(['TESTNET', 'PUBLIC']).optional(),
  assetCode: z.string(),
  assetIssuer: z.string(),
  confirmedBalanceCents: z.number().int(),
  pocketsTotalCents: z.number().int(),
  pendingReservationsCents: z.number().int(),
  availableBalanceCents: z.number().int(),
  xlmBalance: z.string().optional(),
  usdcBalance: z.string().optional(),
  demoUsdcAssetCode: z.string().optional(),
  horizonSynced: z.boolean().optional(),
  explorerAccountUrl: z.string().optional(),
});
export type AccountSummary = z.infer<typeof AccountSummarySchema>;

export const ChargeStatusSchema = z.enum([
  'PENDING',
  'UNDERPAID',
  'CONFIRMED',
  'EXPIRED',
  'FAILED',
]);
export type ChargeStatus = z.infer<typeof ChargeStatusSchema>;

export const ChargeSchema = z.object({
  id: z.string(),
  reference: z.string(),
  env: EnvModeSchema,
  userId: z.string().optional(),
  destination: z.string(),
  network: z.enum(['TESTNET', 'PUBLIC']).optional(),
  assetCode: z.string(),
  assetIssuer: z.string(),
  amountCents: z.number().int(),
  receivedAmountCents: z.number().int().default(0),
  memo: z.string(),
  note: z.string().nullable().optional(),
  status: ChargeStatusSchema,
  txHash: z.string().nullable().optional(),
  opIndex: z.number().int().nullable().optional(),
  createdAt: z.string(),
  confirmedAt: z.string().nullable().optional(),
  qrPayload: z.string().optional(),
});
export type Charge = z.infer<typeof ChargeSchema>;

export const TransferStatusSchema = z.enum([
  'BUILT',
  'SUBMITTED',
  'TIMEOUT_PENDING',
  'CONFIRMED',
  'FAILED',
]);
export type TransferStatus = z.infer<typeof TransferStatusSchema>;

export const TransferAttemptSchema = z.object({
  idempotencyKey: z.string(),
  env: EnvModeSchema,
  userId: z.string().optional(),
  txHash: z.string().nullable().optional(),
  xdr: z.string(),
  signedXdr: z.string().nullable().optional(),
  destination: z.string(),
  recipientName: z.string().nullable().optional(),
  memo: z.string(),
  network: z.enum(['TESTNET', 'PUBLIC']),
  networkPassphrase: z.string().optional(),
  assetCode: z.string(),
  assetIssuer: z.string(),
  amountCents: z.number().int(),
  feeStroops: z.number().int(),
  sequence: z.string(),
  status: TransferStatusSchema,
  opIndex: z.number().int().nullable().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  deduplicated: z.boolean().optional(),
  message: z.string().optional(),
  explorerUrl: z.string().nullable().optional(),
});
export type TransferAttempt = z.infer<typeof TransferAttemptSchema>;

export const TransferBuildResponseSchema = TransferAttemptSchema;
export type TransferBuildResponse = TransferAttempt;

export const TransferSubmitResponseSchema = TransferAttemptSchema;
export type TransferSubmitResponse = TransferAttempt;

export const PocketSchema = z.object({
  id: z.string(),
  env: EnvModeSchema,
  userId: z.string().optional(),
  name: z.string(),
  balanceCents: z.number().int(),
  createdAt: z.string(),
});
export type Pocket = z.infer<typeof PocketSchema>;

export const PocketsListResponseSchema = z.object({
  pockets: z.array(PocketSchema),
  summary: AccountSummarySchema,
});

export const PocketMutationResponseSchema = z.object({
  pocket: PocketSchema,
  summary: AccountSummarySchema,
});

export const LedgerEventTypeSchema = z.enum([
  'PRACTICE_FAUCET',
  'SALE_CONFIRMED',
  'SALE_UNDERPAID',
  'TRANSFER_SENT',
  'POCKET_DEPOSIT',
  'POCKET_WITHDRAW',
  'MOCKRAMP_CASH_IN',
  'MOCKRAMP_CASH_OUT',
]);
export type LedgerEventType = z.infer<typeof LedgerEventTypeSchema>;

export const LedgerEventSchema = z.object({
  id: z.string(),
  env: EnvModeSchema,
  type: LedgerEventTypeSchema,
  title: z.string(),
  counterparty: z.string().nullable().optional(),
  amountCents: z.number().int(),
  reference: z.string().nullable().optional(),
  txHash: z.string().nullable().optional(),
  opIndex: z.number().int().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  explorerUrl: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type LedgerEvent = z.infer<typeof LedgerEventSchema>;

export const HistoryResponseSchema = z.object({
  env: EnvModeSchema,
  events: z.array(LedgerEventSchema),
});

export const MockRampQuoteSchema = z.object({
  env: EnvModeSchema,
  direction: z.enum(['CASH_IN', 'CASH_OUT']),
  amountCents: z.number().int(),
  feeCents: z.number().int(),
  totalCents: z.number().int(),
  expiresAt: z.string(),
  simulated: z.boolean().optional().default(true),
  disclaimer: z.string().optional(),
});
export type MockRampQuote = z.infer<typeof MockRampQuoteSchema>;

export const MockRampOrderStatusSchema = z.enum([
  'QUOTED',
  'PENDING_VERIFICATION',
  'READY_FOR_PICKUP',
  'COMPLETED',
]);
export type MockRampOrderStatus = z.infer<typeof MockRampOrderStatusSchema>;

export const MockRampOrderSchema = z.object({
  id: z.string(),
  env: EnvModeSchema,
  userId: z.string().optional(),
  direction: z.enum(['CASH_IN', 'CASH_OUT']),
  amountCents: z.number().int(),
  feeCents: z.number().int(),
  totalCents: z.number().int(),
  pickupCode: z.string(),
  status: MockRampOrderStatusSchema,
  expiresAt: z.string(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  simulated: z.boolean().optional().default(true),
  disclaimer: z.string().optional(),
});
export type MockRampOrder = z.infer<typeof MockRampOrderSchema>;

export const ContactSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  code: z.string().optional(),
  shortCode: z.string().optional(),
  destination: z.string().optional(),
  stellarPublicKey: z.string().optional(),
  publicKey: z.string().optional(),
  address: z.string().optional(),
  explorerUrl: z.string().optional(),
});
export type Contact = z.infer<typeof ContactSchema>;

export const ContactsResponseSchema = z.union([
  z.object({ contacts: z.array(ContactSchema) }),
  z.array(ContactSchema),
]);

export const WalletActivateResponseSchema = z
  .object({
    activated: z.boolean().optional(),
    txHash: z.string().nullable().optional(),
    explorerUrl: z.string().nullable().optional(),
  })
  .passthrough();
export type WalletActivateResponse = z.infer<typeof WalletActivateResponseSchema>;

export const ResetDemoResponseSchema = z
  .object({
    ok: z.boolean().optional(),
  })
  .passthrough();
export type ResetDemoResponse = z.infer<typeof ResetDemoResponseSchema>;
