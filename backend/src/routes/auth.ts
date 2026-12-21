import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { runInTransaction } from '../db/database.js';
import {
  getAccountSummary,
  getSyncedAccountSummary,
  requireUserInEnv,
} from '../services/accounting.js';
import {
  AMAP_ASSET_CODE,
  DEMO_USDC_ASSET_CODE,
  buildChangeTrustXdr,
  fundPracticeAccountOnTestnet,
  isValidStellarPublicKey,
  STELLAR_NETWORK,
  verifySignedChangeTrustXdr,
} from '../services/stellar.js';
import {
  ensureFriendbotFunded,
  ensureTestnetBootstrap,
  explorerAccountUrl,
  explorerTxUrl,
  getAccountOnChainState,
  getAmapIssuerPublicKey,
  getFeeSponsorStatus,
  getTestnetContacts,
  isTestMode,
  issueAmapFromIssuer,
  issueDemoUsdcFromIssuer,
  submitSponsoredXdr,
} from '../services/stellarOnChain.js';
import { AppError, type UserRow } from '../types.js';
import { getEnvHeader, getUserIdHeader } from './helpers.js';

// Initial balance: $84.000 (8,400,000 cents = 84000.00 AMAP) so "$84.000 - $6.000 = $78.000" works immediately.
const INITIAL_PRACTICE_BALANCE_CENTS = 8_400_000;
// Demo-only USDC copy: 100.00 USDC (10,000 cents) pre-funded to every new wallet.
const INITIAL_DEMO_USDC_CENTS = 10_000;

const AuthSessionSchema = z
  .object({
    googleSub: z.string().min(3).max(255),
    displayName: z.string().min(1).max(120),
    turnkeySuborgId: z.string().min(3).max(255),
    turnkeyWalletId: z.string().min(3).max(255),
    stellarPublicKey: z.string().min(56).max(56),
    env: z.enum(['practica', 'real']),
  })
  .strict();

const ActivateWalletSchema = z.object({
  signedTrustlineXdr: z.string().min(20),
});

export function registerAuthRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: AppConfig,
): void {
  app.post('/auth/session', async (request, reply) => {
    const rawBody = request.body as Record<string, unknown> | null;
    if (
      rawBody &&
      ('seedPhrase' in rawBody ||
        'mnemonic' in rawBody ||
        'privateKey' in rawBody ||
        'secretKey' in rawBody)
    ) {
      throw new AppError(
        400,
        'FORBIDDEN_KEY_MATERIAL',
        'El backend nunca acepta ni almacena frases semilla ni llaves privadas.',
      );
    }

    const parsed = AuthSessionSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de sesión inválidos.', {
        issues: parsed.error.issues,
      });
    }

    const body = parsed.data;
    const headerEnv = request.headers['x-env'];
    if (headerEnv && headerEnv !== body.env) {
      throw new AppError(
        409,
        'ENV_DISCREPANCY',
        'El entorno del encabezado X-Env no coincide con el entorno del cuerpo.',
      );
    }

    if (!isValidStellarPublicKey(body.stellarPublicKey)) {
      throw new AppError(400, 'INVALID_STELLAR_KEY', 'La dirección pública Stellar (G...) no es válida.');
    }

    const liveMode = !isTestMode();
    if (liveMode) {
      await ensureTestnetBootstrap(db);
    }
    const issuerPublicKey = getAmapIssuerPublicKey(db);

    const result = runInTransaction(db, () => {
      const bySub = db
        .prepare('SELECT * FROM users WHERE google_sub = ? AND env = ?')
        .get(body.googleSub, body.env) as UserRow | undefined;

      const byWallet = db
        .prepare('SELECT * FROM users WHERE stellar_public_key = ? AND env = ?')
        .get(body.stellarPublicKey, body.env) as UserRow | undefined;

      if (bySub) {
        if (
          bySub.stellar_public_key !== body.stellarPublicKey ||
          bySub.turnkey_wallet_id !== body.turnkeyWalletId
        ) {
          throw new AppError(
            409,
            'ACCOUNT_MISMATCH',
            'Esta cuenta Google ya tiene una wallet vinculada; no se puede sustituir ni fusionar.',
          );
        }
        return { user: bySub, created: false };
      }

      if (byWallet) {
        throw new AppError(
          409,
          'ACCOUNT_MISMATCH',
          'Esta wallet ya pertenece a otra cuenta Google; no se puede reclamar ni fusionar.',
        );
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      // In test mode, practice starts with INITIAL_PRACTICE_BALANCE_CENTS and real starts with 0.
      // In live Testnet mode, balance starts at 0 until on-chain AMAP funding is issued.
      const initialBalance = liveMode
        ? 0
        : body.env === 'practica'
          ? INITIAL_PRACTICE_BALANCE_CENTS
          : 0;

      db.prepare(
        `INSERT INTO users (
          id, google_sub, display_name, turnkey_suborg_id, turnkey_wallet_id,
          stellar_public_key, env, confirmed_balance_cents, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        body.googleSub,
        body.displayName,
        body.turnkeySuborgId,
        body.turnkeyWalletId,
        body.stellarPublicKey,
        body.env,
        initialBalance,
        now,
      );

      if (!liveMode && body.env === 'practica') {
        db.prepare(
          `INSERT INTO ledger_events (
            id, env, user_id, type, title, counterparty, amount_cents,
            reference, tx_hash, op_index, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          body.env,
          id,
          'PRACTICE_FAUCET',
          'Saldo inicial de práctica',
          'Amapolas Práctica',
          initialBalance,
          'INIT-PRACTICA',
          null,
          null,
          JSON.stringify({ assetCode: AMAP_ASSET_CODE, assetIssuer: issuerPublicKey }),
          now,
        );
      }

      const createdUser = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(id) as unknown as UserRow;

      return { user: createdUser, created: true };
    });

    let needsTrustline = false;
    let trustlineXdr: string | undefined;

    if (liveMode) {
      await ensureFriendbotFunded(body.stellarPublicKey);
      const onChain = await getAccountOnChainState(body.stellarPublicKey, issuerPublicKey);

      const missingAssets: string[] = [];
      if (!onChain.hasAmapTrustline) missingAssets.push(AMAP_ASSET_CODE);
      if (!onChain.hasUsdcTrustline) missingAssets.push(DEMO_USDC_ASSET_CODE);

      if (missingAssets.length > 0) {
        needsTrustline = true;
        trustlineXdr = buildChangeTrustXdr({
          sourcePublicKey: body.stellarPublicKey,
          sequence: onChain.sequence,
          assetIssuer: issuerPublicKey,
          assetCodes: missingAssets,
        });
      } else if (onChain.amapBalanceCents === 0) {
        const issued = await issueAmapFromIssuer(
          db,
          body.stellarPublicKey,
          INITIAL_PRACTICE_BALANCE_CENTS,
          'INIT-AMAP',
        );
        const now = new Date().toISOString();
        runInTransaction(db, () => {
          db.prepare('UPDATE users SET confirmed_balance_cents = ? WHERE id = ?').run(
            INITIAL_PRACTICE_BALANCE_CENTS,
            result.user.id,
          );
          db.prepare(
            `INSERT OR IGNORE INTO ledger_events (
              id, env, user_id, type, title, counterparty, amount_cents,
              reference, tx_hash, op_index, metadata_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            result.user.env,
            result.user.id,
            'PRACTICE_FAUCET',
            'Saldo inicial AMAP (Testnet)',
            'Amapolas Testnet',
            INITIAL_PRACTICE_BALANCE_CENTS,
            'INIT-AMAP',
            issued.txHash,
            0,
            JSON.stringify({
              assetCode: AMAP_ASSET_CODE,
              assetIssuer: issuerPublicKey,
              explorerUrl: issued.explorerUrl,
            }),
            now,
          );
        });
      }

      if (onChain.hasUsdcTrustline && onChain.usdcBalanceCents === 0) {
        await issueDemoUsdcFromIssuer(
          db,
          body.stellarPublicKey,
          INITIAL_DEMO_USDC_CENTS,
          'INIT-USDC',
        );
      }
    } else if (result.created && body.env === 'practica' && config.enableFriendbot) {
      void fundPracticeAccountOnTestnet(body.stellarPublicKey);
    }

    const summary = liveMode
      ? await getSyncedAccountSummary(db, result.user.id, result.user.env)
      : getAccountSummary(db, result.user.id, result.user.env);

    return reply.status(result.created ? 201 : 200).send({
      user: {
        id: result.user.id,
        displayName: result.user.display_name,
        turnkeySuborgId: result.user.turnkey_suborg_id,
        turnkeyWalletId: result.user.turnkey_wallet_id,
        stellarPublicKey: result.user.stellar_public_key,
        env: result.user.env,
        network: STELLAR_NETWORK,
        assetCode: AMAP_ASSET_CODE,
        assetIssuer: issuerPublicKey,
        demoUsdcAssetCode: DEMO_USDC_ASSET_CODE,
        explorerAccountUrl: explorerAccountUrl(result.user.stellar_public_key),
      },
      summary,
      created: result.created,
      needsTrustline,
      ...(trustlineXdr ? { trustlineXdr } : {}),
    });
  });

  app.post('/wallet/activate', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    const user = requireUserInEnv(db, userId, env);

    const parsed = ActivateWalletSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Falta signedTrustlineXdr válido.', {
        issues: parsed.error.issues,
      });
    }

    const liveMode = !isTestMode();
    if (liveMode) {
      await ensureTestnetBootstrap(db);
    }
    const issuerPublicKey = getAmapIssuerPublicKey(db);

    let trustlineTxHash: string | undefined;
    let fundingTxHash: string | undefined;
    let explorerUrl: string | undefined;
    let sponsorPublicKey: string | undefined;
    let trustlineExplorerUrl: string | undefined;
    let usdcFundingTxHash: string | undefined;
    let demoUsdcBalanceCents = 0;
    let amapFunded = false;

    if (liveMode) {
      const onChain = await getAccountOnChainState(
        user.stellar_public_key,
        issuerPublicKey,
      );
      const expectedAssets: string[] = [];
      if (!onChain.hasAmapTrustline) expectedAssets.push(AMAP_ASSET_CODE);
      if (!onChain.hasUsdcTrustline) expectedAssets.push(DEMO_USDC_ASSET_CODE);

      if (expectedAssets.length > 0) {
        verifySignedChangeTrustXdr(
          parsed.data.signedTrustlineXdr,
          user.stellar_public_key,
          issuerPublicKey,
          expectedAssets,
        );
        // Fee-bump sponsorship: the backend sponsor pays the network fee, not the user.
        const trustRes = await submitSponsoredXdr(db, parsed.data.signedTrustlineXdr);
        trustlineTxHash = trustRes.txHash;
        sponsorPublicKey = trustRes.sponsorPublicKey;
        trustlineExplorerUrl = trustRes.explorerUrl;
      }

      if (!onChain.hasAmapTrustline || onChain.amapBalanceCents === 0) {
        const fundRes = await issueAmapFromIssuer(
          db,
          user.stellar_public_key,
          INITIAL_PRACTICE_BALANCE_CENTS,
          'INIT-AMAP',
        );
        fundingTxHash = fundRes.txHash;
        explorerUrl = fundRes.explorerUrl;
        amapFunded = true;
      }

      if (!onChain.hasUsdcTrustline || onChain.usdcBalanceCents === 0) {
        const usdcRes = await issueDemoUsdcFromIssuer(
          db,
          user.stellar_public_key,
          INITIAL_DEMO_USDC_CENTS,
          'INIT-USDC',
        );
        usdcFundingTxHash = usdcRes.txHash;
        demoUsdcBalanceCents = INITIAL_DEMO_USDC_CENTS;
      } else {
        demoUsdcBalanceCents = onChain.usdcBalanceCents;
      }
    } else {
      const verified = verifySignedChangeTrustXdr(
        parsed.data.signedTrustlineXdr,
        user.stellar_public_key,
        issuerPublicKey,
      );
      trustlineTxHash = verified.txHash;
      fundingTxHash = crypto.randomBytes(32).toString('hex');
      explorerUrl = explorerTxUrl(fundingTxHash);
      amapFunded = true;
      demoUsdcBalanceCents = INITIAL_DEMO_USDC_CENTS;
    }

    const now = new Date().toISOString();
    runInTransaction(db, () => {
      if (amapFunded) {
        db.prepare('UPDATE users SET confirmed_balance_cents = ? WHERE id = ?').run(
          INITIAL_PRACTICE_BALANCE_CENTS,
          user.id,
        );
        db.prepare(
          `INSERT INTO ledger_events (
            id, env, user_id, type, title, counterparty, amount_cents,
            reference, tx_hash, op_index, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          user.env,
          user.id,
          'PRACTICE_FAUCET',
          'Saldo inicial AMAP (Testnet)',
          'Amapolas Testnet',
          INITIAL_PRACTICE_BALANCE_CENTS,
          'INIT-AMAP',
          fundingTxHash ?? null,
          0,
          JSON.stringify({
            assetCode: AMAP_ASSET_CODE,
            assetIssuer: issuerPublicKey,
            trustlineTxHash,
            explorerUrl,
            ...(usdcFundingTxHash ? { demoUsdcFundingTxHash: usdcFundingTxHash } : {}),
          }),
          now,
        );
      }
      if (usdcFundingTxHash) {
        db.prepare(
          `INSERT INTO ledger_events (
            id, env, user_id, type, title, counterparty, amount_cents,
            reference, tx_hash, op_index, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          user.env,
          user.id,
          'PRACTICE_FAUCET',
          'Saldo inicial USDC demo (Testnet)',
          'Amapolas Testnet',
          INITIAL_DEMO_USDC_CENTS,
          'INIT-USDC',
          usdcFundingTxHash,
          0,
          JSON.stringify({
            assetCode: DEMO_USDC_ASSET_CODE,
            assetIssuer: issuerPublicKey,
            demoOnly: true,
            explorerUrl: explorerTxUrl(usdcFundingTxHash),
          }),
          now,
        );
      }
    });

    return reply.send({
      activated: true,
      ...(trustlineTxHash ? { trustlineTxHash } : {}),
      ...(fundingTxHash ? { fundingTxHash } : {}),
      ...(explorerUrl ? { explorerUrl } : {}),
      ...(usdcFundingTxHash ? { demoUsdcFundingTxHash: usdcFundingTxHash } : {}),
      demoUsdcBalanceCents,
      ...(trustlineExplorerUrl ? { trustlineExplorerUrl } : {}),
      ...(sponsorPublicKey ? { sponsorPublicKey, gasSponsored: true } : {}),
    });
  });

  app.get('/sponsor', async (_request, reply) => {
    if (!isTestMode()) {
      await ensureTestnetBootstrap(db);
    }
    const sponsor = await getFeeSponsorStatus(db);
    return reply.send(sponsor);
  });

  app.get('/account/summary', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    const summary = await getSyncedAccountSummary(db, userId, env);
    return reply.send(summary);
  });

  app.get('/contacts', async (_request, reply) => {
    if (!isTestMode()) {
      await ensureTestnetBootstrap(db);
    }
    const contacts = getTestnetContacts(db);
    return reply.send({ contacts });
  });

  app.post('/admin/reset-demo', async (request, reply) => {
    const ip = request.ip ?? '';
    const isLocal =
      ip === '127.0.0.1' ||
      ip === '::1' ||
      ip === '::ffff:127.0.0.1' ||
      ip === 'localhost';
    if (!isLocal && !isTestMode()) {
      throw new AppError(403, 'FORBIDDEN', 'Solo permitido en localhost.');
    }

    runInTransaction(db, () => {
      db.exec(`
        DELETE FROM pending_reservations;
        DELETE FROM tx_attempts;
        DELETE FROM charges;
        DELETE FROM pockets;
        DELETE FROM ledger_events;
        DELETE FROM mockramp_orders;
        DELETE FROM users;
      `);
    });

    return reply.send({ reset: true });
  });
}
