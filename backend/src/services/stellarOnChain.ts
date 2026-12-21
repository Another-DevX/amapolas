import type { DatabaseSync } from 'node:sqlite';
import {
  Asset,
  BASE_FEE,
  FeeBumpTransaction,
  Horizon,
  Keypair,
  Memo,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { AppError, type ChargeRow } from '../types.js';
import {
  AMAP_ASSET_CODE,
  DEMO_USDC_ASSET_CODE,
  AMAP_ISSUER,
  centsToStellarAmount,
  STELLAR_NETWORK_PASSPHRASE,
  stellarAmountToCents,
} from './stellar.js';

export const HORIZON_TESTNET_URL = 'https://horizon-testnet.stellar.org';
const FRIENDBOT_URL = 'https://friendbot.stellar.org';

export function isTestMode(): boolean {
  // Only unit tests run offline; the running server always talks to Horizon Testnet.
  return process.env.VITEST === 'true';
}

export function getHorizonServer(): Horizon.Server {
  return new Horizon.Server(HORIZON_TESTNET_URL);
}

export function explorerTxUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

export function explorerAccountUrl(publicKey: string): string {
  return `https://stellar.expert/explorer/testnet/account/${publicKey}`;
}

interface SystemAccountRow {
  role: string;
  public_key: string;
  secret_key: string;
  display_name: string | null;
  short_code: string | null;
  created_at: string;
}

const SYSTEM_ROLES: Array<{
  role: string;
  displayName: string | null;
  shortCode: string | null;
  needsTrustline: boolean;
  initialAmapAmount?: string;
}> = [
  { role: 'amap_issuer', displayName: 'Amapolas AMAP Issuer', shortCode: null, needsTrustline: false },
  { role: 'fee_sponsor', displayName: 'Amapolas Fee Sponsor', shortCode: null, needsTrustline: false },
  {
    role: 'operator_buyer',
    displayName: 'Cliente de prueba',
    shortCode: null,
    needsTrustline: true,
    initialAmapAmount: '500000.00',
  },
  { role: 'contact_ana_ruiz', displayName: 'Ana Ruiz', shortCode: 'AR-27', needsTrustline: true },
  { role: 'contact_marta_gil', displayName: 'Marta Gil', shortCode: 'MG-15', needsTrustline: true },
  { role: 'contact_ana_gil', displayName: 'Ana Gil', shortCode: 'AG-82', needsTrustline: true },
];

let bootstrapPromise: Promise<void> | null = null;

function getSystemAccountRow(db: DatabaseSync, role: string): SystemAccountRow | undefined {
  return db
    .prepare('SELECT * FROM testnet_system_accounts WHERE role = ?')
    .get(role) as SystemAccountRow | undefined;
}

function getOrCreateSystemAccount(
  db: DatabaseSync,
  role: string,
  displayName: string | null,
  shortCode: string | null,
): SystemAccountRow {
  const existing = getSystemAccountRow(db, role);
  if (existing) {
    return existing;
  }
  const kp = Keypair.random();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO testnet_system_accounts (role, public_key, secret_key, display_name, short_code, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(role, kp.publicKey(), kp.secret(), displayName, shortCode, now);

  return getSystemAccountRow(db, role)!;
}

export async function ensureFriendbotFunded(publicKey: string): Promise<Horizon.AccountResponse> {
  const server = getHorizonServer();
  try {
    return await server.loadAccount(publicKey);
  } catch {
    // Account not found on Testnet yet — fund via Friendbot
  }

  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    // Friendbot returns 400 if the account already exists or was funded concurrently.
    if (
      !body.includes('createAccountAlreadyExist') &&
      !body.includes('already funded to starting balance')
    ) {
      throw new AppError(
        502,
        'FRIENDBOT_FAILED',
        `No se pudo fondear la cuenta en Stellar Testnet: ${res.status}`,
      );
    }
  }

  return await server.loadAccount(publicKey);
}

function hasAmapTrustlineInAccount(
  account: Horizon.AccountResponse,
  issuerPublicKey: string,
): {
  hasTrustline: boolean;
  amapBalance: string;
  hasUsdcTrustline: boolean;
  usdcBalance: string;
  xlmBalance: string;
} {
  let hasTrustline = false;
  let amapBalance = '0.00';
  let hasUsdcTrustline = false;
  let usdcBalance = '0.00';
  let xlmBalance = '0.00';

  for (const bal of account.balances) {
    if (bal.asset_type === 'native') {
      xlmBalance = bal.balance;
      continue;
    }
    if (
      bal.asset_type !== 'credit_alphanum4' &&
      bal.asset_type !== 'credit_alphanum12'
    ) {
      continue;
    }
    if (bal.asset_issuer !== issuerPublicKey) continue;
    if (bal.asset_code === AMAP_ASSET_CODE) {
      hasTrustline = true;
      amapBalance = bal.balance;
    } else if (bal.asset_code === DEMO_USDC_ASSET_CODE) {
      hasUsdcTrustline = true;
      usdcBalance = bal.balance;
    }
  }

  return {
    hasTrustline,
    amapBalance,
    hasUsdcTrustline,
    usdcBalance,
    xlmBalance,
  };
}

async function submitSystemTrustline(
  accountSecret: string,
  issuerPublicKey: string,
): Promise<string> {
  const server = getHorizonServer();
  const kp = Keypair.fromSecret(accountSecret);
  const account = await server.loadAccount(kp.publicKey());
  const amapAsset = new Asset(AMAP_ASSET_CODE, issuerPublicKey);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.changeTrust({ asset: amapAsset }))
    .setTimeout(60)
    .build();

  tx.sign(kp);
  const res = await server.submitTransaction(tx);
  return res.hash;
}

async function submitSystemAssetPayment(params: {
  sourceSecret: string;
  issuerPublicKey: string;
  destinationPublicKey: string;
  amountStr: string;
  assetCode: string;
  memoText?: string;
}): Promise<{ txHash: string; explorerUrl: string }> {
  const server = getHorizonServer();
  const kp = Keypair.fromSecret(params.sourceSecret);
  const account = await server.loadAccount(kp.publicKey());
  const asset = new Asset(params.assetCode, params.issuerPublicKey);

  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
  }).addOperation(
    Operation.payment({
      destination: params.destinationPublicKey,
      asset,
      amount: params.amountStr,
    }),
  );

  if (params.memoText) {
    builder.addMemo(Memo.text(params.memoText.slice(0, 28)));
  }

  const tx = builder.setTimeout(60).build();
  tx.sign(kp);
  const res = await server.submitTransaction(tx);
  return {
    txHash: res.hash,
    explorerUrl: explorerTxUrl(res.hash),
  };
}

async function submitSystemAmapPayment(params: {
  sourceSecret: string;
  issuerPublicKey: string;
  destinationPublicKey: string;
  amountStr: string;
  memoText?: string;
}): Promise<{ txHash: string; explorerUrl: string }> {
  return submitSystemAssetPayment({
    ...params,
    assetCode: AMAP_ASSET_CODE,
  });
}

export async function ensureTestnetBootstrap(db: DatabaseSync): Promise<void> {
  if (isTestMode()) {
    return;
  }

  if (bootstrapPromise) {
    return bootstrapPromise;
  }

  bootstrapPromise = (async () => {
    try {
      const issuerRow = getOrCreateSystemAccount(
        db,
        'amap_issuer',
        'Amapolas AMAP Issuer',
        null,
      );
      await ensureFriendbotFunded(issuerRow.public_key);

      for (const spec of SYSTEM_ROLES) {
        if (spec.role === 'amap_issuer') continue;

        const row = getOrCreateSystemAccount(db, spec.role, spec.displayName, spec.shortCode);
        const acc = await ensureFriendbotFunded(row.public_key);
        const state = hasAmapTrustlineInAccount(acc, issuerRow.public_key);

        if (spec.needsTrustline && !state.hasTrustline) {
          await submitSystemTrustline(row.secret_key, issuerRow.public_key);
        }

        if (spec.initialAmapAmount) {
          const currentVal = parseFloat(state.amapBalance);
          if (!Number.isFinite(currentVal) || currentVal < 10000) {
            await submitSystemAmapPayment({
              sourceSecret: issuerRow.secret_key,
              issuerPublicKey: issuerRow.public_key,
              destinationPublicKey: row.public_key,
              amountStr: spec.initialAmapAmount,
              memoText: 'INIT-OPERATOR',
            });
          }
        }
      }
    } catch (err) {
      bootstrapPromise = null;
      throw err;
    }
  })();

  return bootstrapPromise;
}

export function getAmapIssuerPublicKey(db: DatabaseSync): string {
  if (isTestMode()) {
    return AMAP_ISSUER;
  }
  const row = getSystemAccountRow(db, 'amap_issuer');
  return row ? row.public_key : AMAP_ISSUER;
}

export interface TestnetContact {
  id: string;
  name: string;
  shortCode: string;
  publicKey: string;
  explorerUrl: string;
}

export function getTestnetContacts(db: DatabaseSync): TestnetContact[] {
  const rows = db
    .prepare(
      `SELECT role, public_key, display_name, short_code
       FROM testnet_system_accounts
       WHERE role LIKE 'contact_%'
       ORDER BY role ASC`,
    )
    .all() as Array<{
    role: string;
    public_key: string;
    display_name: string | null;
    short_code: string | null;
  }>;

  return rows.map((r) => ({
    id: r.role,
    name: r.display_name ?? r.role,
    shortCode: r.short_code ?? '',
    publicKey: r.public_key,
    explorerUrl: explorerAccountUrl(r.public_key),
  }));
}

export interface OnChainAccountState {
  exists: boolean;
  sequence: string;
  hasAmapTrustline: boolean;
  amapBalanceCents: number;
  hasUsdcTrustline: boolean;
  usdcBalanceCents: number;
  xlmBalance: string;
}

export async function getAccountOnChainState(
  publicKey: string,
  issuerPublicKey: string,
): Promise<OnChainAccountState> {
  const server = getHorizonServer();
  try {
    const account = await server.loadAccount(publicKey);
    const {
      hasTrustline,
      amapBalance,
      hasUsdcTrustline,
      usdcBalance,
      xlmBalance,
    } = hasAmapTrustlineInAccount(account, issuerPublicKey);
    return {
      exists: true,
      sequence: account.sequenceNumber(),
      hasAmapTrustline: hasTrustline,
      amapBalanceCents: stellarAmountToCents(amapBalance),
      hasUsdcTrustline,
      usdcBalanceCents: stellarAmountToCents(usdcBalance),
      xlmBalance,
    };
  } catch {
    return {
      exists: false,
      sequence: '0',
      hasAmapTrustline: false,
      amapBalanceCents: 0,
      hasUsdcTrustline: false,
      usdcBalanceCents: 0,
      xlmBalance: '0.00',
    };
  }
}

export interface SponsoredFeeBump {
  feeBump: FeeBumpTransaction;
  innerTxHash: string;
  txHash: string;
  feeBumpXdr: string;
  sponsorPublicKey: string;
}

/**
 * Returns (creating if needed) the backend-owned Testnet fee sponsor account.
 * This keypair only pays transaction fees via fee-bump envelopes; it never signs
 * as the user and cannot move user funds.
 */
export function getOrCreateFeeSponsorAccount(db: DatabaseSync): SystemAccountRow {
  return getOrCreateSystemAccount(
    db,
    'fee_sponsor',
    'Amapolas Fee Sponsor',
    null,
  );
}

/**
 * Wraps a user-signed inner Stellar transaction in a FeeBumpTransaction whose
 * fee source is the backend sponsor. The user's signatures and intent remain intact.
 */
export function buildSponsoredFeeBump(
  db: DatabaseSync,
  signedInnerXdr: string,
): SponsoredFeeBump {
  let innerTx: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    innerTx = TransactionBuilder.fromXDR(signedInnerXdr, STELLAR_NETWORK_PASSPHRASE);
  } catch {
    throw new AppError(400, 'INVALID_SIGNED_XDR', 'El XDR firmado no es válido para Stellar Testnet.');
  }

  if (!(innerTx instanceof Transaction)) {
    throw new AppError(400, 'UNSUPPORTED_TX_TYPE', 'Solo se admiten transacciones Stellar estándar.');
  }
  if (innerTx.signatures.length < 1) {
    throw new AppError(400, 'MISSING_USER_SIGNATURE', 'La transacción interna debe estar firmada por la usuaria.');
  }

  const sponsor = getOrCreateFeeSponsorAccount(db);
  const sponsorKeypair = Keypair.fromSecret(sponsor.secret_key);
  const innerTxHash = innerTx.hash().toString('hex');

  // Stellar requires a minimum 200-stroop base fee for fee-bump envelopes.
  const feeBump = TransactionBuilder.buildFeeBumpTransaction(
    sponsorKeypair.publicKey(),
    '200',
    innerTx,
    STELLAR_NETWORK_PASSPHRASE,
  );
  feeBump.sign(sponsorKeypair);

  return {
    feeBump,
    innerTxHash,
    txHash: feeBump.hash().toString('hex'),
    feeBumpXdr: feeBump.toXDR(),
    sponsorPublicKey: sponsorKeypair.publicKey(),
  };
}

export async function submitFeeBumpTransaction(
  feeBump: FeeBumpTransaction,
): Promise<{ txHash: string; explorerUrl: string }> {
  const server = getHorizonServer();
  try {
    const result = await server.submitTransaction(feeBump);
    return {
      txHash: result.hash,
      explorerUrl: explorerTxUrl(result.hash),
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Error al enviar transacción patrocinada a Stellar Testnet.';
    console.error('[horizon] submitSponsoredTransaction failed:', err);
    throw new AppError(502, 'HORIZON_SUBMIT_FAILED', msg);
  }
}

export async function submitSponsoredXdr(
  db: DatabaseSync,
  signedInnerXdr: string,
): Promise<{
  txHash: string;
  innerTxHash: string;
  explorerUrl: string;
  sponsorPublicKey: string;
}> {
  const sponsored = buildSponsoredFeeBump(db, signedInnerXdr);
  const res = await submitFeeBumpTransaction(sponsored.feeBump);
  return {
    txHash: res.txHash,
    innerTxHash: sponsored.innerTxHash,
    explorerUrl: res.explorerUrl,
    sponsorPublicKey: sponsored.sponsorPublicKey,
  };
}

export async function getFeeSponsorStatus(db: DatabaseSync): Promise<{
  network: string;
  sponsorPublicKey: string;
  explorerUrl: string;
  xlmBalance: string;
  ready: boolean;
}> {
  const sponsor = getOrCreateFeeSponsorAccount(db);
  let xlmBalance = '0.00';
  let ready = false;
  try {
    const account = await getHorizonServer().loadAccount(sponsor.public_key);
    for (const bal of account.balances) {
      if (bal.asset_type === 'native') {
        xlmBalance = bal.balance;
        ready = Number(bal.balance) > 0;
        break;
      }
    }
  } catch {
    ready = false;
  }
  return {
    network: 'TESTNET',
    sponsorPublicKey: sponsor.public_key,
    explorerUrl: explorerAccountUrl(sponsor.public_key),
    xlmBalance,
    ready,
  };
}

export async function confirmTxOnHorizon(
  txHash: string,
): Promise<{ confirmed: boolean; successful: boolean }> {
  const server = getHorizonServer();
  try {
    const tx = await server.transactions().transaction(txHash).call();
    return { confirmed: true, successful: Boolean(tx.successful) };
  } catch {
    return { confirmed: false, successful: false };
  }
}

export async function issueAmapFromIssuer(
  db: DatabaseSync,
  destinationPublicKey: string,
  amountCents: number,
  memoText = 'INIT-AMAP',
): Promise<{ txHash: string; explorerUrl: string }> {
  await ensureTestnetBootstrap(db);
  const issuerRow = getSystemAccountRow(db, 'amap_issuer');
  if (!issuerRow) {
    throw new AppError(500, 'ISSUER_NOT_INITIALIZED', 'Emisor AMAP no inicializado.');
  }
  return submitSystemAmapPayment({
    sourceSecret: issuerRow.secret_key,
    issuerPublicKey: issuerRow.public_key,
    destinationPublicKey,
    amountStr: centsToStellarAmount(amountCents),
    memoText,
  });
}

/**
 * Demo-only USDC copy issued by our own Testnet issuer account.
 * It is NOT Circle USDC and has no real-world value.
 */
export async function issueDemoUsdcFromIssuer(
  db: DatabaseSync,
  destinationPublicKey: string,
  amountCents: number,
  memoText = 'INIT-USDC',
): Promise<{ txHash: string; explorerUrl: string }> {
  await ensureTestnetBootstrap(db);
  const issuerRow = getSystemAccountRow(db, 'amap_issuer');
  if (!issuerRow) {
    throw new AppError(500, 'ISSUER_NOT_INITIALIZED', 'Emisor USDC demo no inicializado.');
  }
  return submitSystemAssetPayment({
    sourceSecret: issuerRow.secret_key,
    issuerPublicKey: issuerRow.public_key,
    destinationPublicKey,
    amountStr: centsToStellarAmount(amountCents),
    assetCode: DEMO_USDC_ASSET_CODE,
    memoText,
  });
}

export async function sendOperatorAmapPayment(
  db: DatabaseSync,
  destinationPublicKey: string,
  amountCents: number,
  memoText: string,
): Promise<{ txHash: string; explorerUrl: string }> {
  await ensureTestnetBootstrap(db);
  const issuerRow = getSystemAccountRow(db, 'amap_issuer');
  const buyerRow = getSystemAccountRow(db, 'operator_buyer');
  if (!issuerRow || !buyerRow) {
    throw new AppError(500, 'OPERATOR_NOT_INITIALIZED', 'Cuenta de operador no inicializada.');
  }
  return submitSystemAmapPayment({
    sourceSecret: buyerRow.secret_key,
    issuerPublicKey: issuerRow.public_key,
    destinationPublicKey,
    amountStr: centsToStellarAmount(amountCents),
    memoText,
  });
}

export async function verifyChargeOnHorizon(
  charge: ChargeRow,
): Promise<{
  found: boolean;
  totalReceivedCents: number;
  latestTxHash: string | null;
  opIndex: number;
}> {
  const server = getHorizonServer();
  try {
    const page = await server
      .payments()
      .forAccount(charge.destination)
      .order('desc')
      .limit(20)
      .call();

    let totalReceivedCents = 0;
    let latestTxHash: string | null = null;

    for (const record of page.records) {
      if (record.type !== 'payment') continue;
      if (record.to !== charge.destination) continue;
      if (
        record.asset_code !== charge.asset_code ||
        record.asset_issuer !== charge.asset_issuer
      ) {
        continue;
      }

      const tx = await record.transaction();
      if (tx.memo !== charge.reference && tx.memo !== charge.memo) {
        continue;
      }

      const cents = stellarAmountToCents(record.amount);
      totalReceivedCents += cents;
      if (!latestTxHash) {
        latestTxHash = record.transaction_hash;
      }
    }

    return {
      found: totalReceivedCents > 0,
      totalReceivedCents,
      latestTxHash,
      opIndex: 0,
    };
  } catch (err) {
    console.error('[horizon] verifyChargeOnHorizon failed:', err);
    return {
      found: false,
      totalReceivedCents: 0,
      latestTxHash: null,
      opIndex: 0,
    };
  }
}
