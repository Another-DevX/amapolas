import type { DatabaseSync } from 'node:sqlite';
import { AppError, type AppEnv, type UserRow } from '../types.js';
import { AMAP_ASSET_CODE, DEMO_USDC_ASSET_CODE, STELLAR_NETWORK } from './stellar.js';
import {
  explorerAccountUrl,
  getAccountOnChainState,
  getAmapIssuerPublicKey,
  isTestMode,
} from './stellarOnChain.js';

export interface AccountSummary {
  userId: string;
  env: AppEnv;
  displayName: string;
  stellarPublicKey: string;
  network: typeof STELLAR_NETWORK;
  assetCode: string;
  assetIssuer: string;
  confirmedBalanceCents: number;
  pocketsTotalCents: number;
  pendingReservationsCents: number;
  availableBalanceCents: number;
  xlmBalance?: string;
  usdcBalance?: string;
  demoUsdcAssetCode?: string;
  horizonSynced?: boolean;
  explorerAccountUrl: string;
}

export function requireUserInEnv(db: DatabaseSync, userId: string, env: AppEnv): UserRow {
  const user = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(userId) as UserRow | undefined;

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Usuaria no encontrada.');
  }

  if (user.env !== env) {
    throw new AppError(
      409,
      'ENV_DISCREPANCY',
      `Discrepancia de entorno: la sesión pertenece a '${user.env}', pero se solicitó '${env}'. Operación bloqueada.`,
      { userEnv: user.env, requestedEnv: env },
    );
  }

  return user;
}

export function getAccountSummary(
  db: DatabaseSync,
  userId: string,
  env: AppEnv,
  extras?: { xlmBalance?: string; usdcBalance?: string; horizonSynced?: boolean },
): AccountSummary {
  const user = requireUserInEnv(db, userId, env);

  const pocketsRow = db
    .prepare(
      'SELECT COALESCE(SUM(balance_cents), 0) AS total FROM pockets WHERE user_id = ? AND env = ?',
    )
    .get(userId, env) as { total: number };

  const pendingRow = db
    .prepare(
      "SELECT COALESCE(SUM(amount_cents), 0) AS total FROM pending_reservations WHERE user_id = ? AND env = ? AND status = 'ACTIVE'",
    )
    .get(userId, env) as { total: number };

  const confirmedBalanceCents = Number(user.confirmed_balance_cents);
  const pocketsTotalCents = Number(pocketsRow.total);
  const pendingReservationsCents = Number(pendingRow.total);
  const availableBalanceCents =
    confirmedBalanceCents - pocketsTotalCents - pendingReservationsCents;

  return {
    userId: user.id,
    env: user.env,
    displayName: user.display_name,
    stellarPublicKey: user.stellar_public_key,
    network: STELLAR_NETWORK,
    assetCode: AMAP_ASSET_CODE,
    assetIssuer: getAmapIssuerPublicKey(db),
    demoUsdcAssetCode: DEMO_USDC_ASSET_CODE,
    confirmedBalanceCents,
    pocketsTotalCents,
    pendingReservationsCents,
    availableBalanceCents,
    ...(extras?.xlmBalance !== undefined ? { xlmBalance: extras.xlmBalance } : {}),
    ...(extras?.usdcBalance !== undefined ? { usdcBalance: extras.usdcBalance } : {}),
    ...(extras?.horizonSynced !== undefined ? { horizonSynced: extras.horizonSynced } : {}),
    explorerAccountUrl: explorerAccountUrl(user.stellar_public_key),
  };
}

export async function getSyncedAccountSummary(
  db: DatabaseSync,
  userId: string,
  env: AppEnv,
): Promise<AccountSummary> {
  if (isTestMode()) {
    return getAccountSummary(db, userId, env, { horizonSynced: false });
  }

  const user = requireUserInEnv(db, userId, env);
  const issuer = getAmapIssuerPublicKey(db);

  try {
    const onChain = await getAccountOnChainState(user.stellar_public_key, issuer);
    const usdcBalance = (onChain.usdcBalanceCents / 100).toFixed(2);
    if (onChain.exists && onChain.hasAmapTrustline) {
      db.prepare('UPDATE users SET confirmed_balance_cents = ? WHERE id = ?').run(
        onChain.amapBalanceCents,
        user.id,
      );
      return getAccountSummary(db, userId, env, {
        xlmBalance: onChain.xlmBalance,
        usdcBalance,
        horizonSynced: true,
      });
    }
    return getAccountSummary(db, userId, env, {
      xlmBalance: onChain.xlmBalance,
      usdcBalance,
      horizonSynced: onChain.exists,
    });
  } catch (err) {
    console.error('[horizon] getSyncedAccountSummary failed:', err);
    return getAccountSummary(db, userId, env, { horizonSynced: false });
  }
}
