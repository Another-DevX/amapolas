import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { runInTransaction } from '../db/database.js';
import { getAccountSummary } from '../services/accounting.js';
import {
  AMAP_ASSET_CODE,
  AMAP_ISSUER,
  fundPracticeAccountOnTestnet,
  isValidStellarPublicKey,
  STELLAR_NETWORK,
} from '../services/stellar.js';
import { AppError, type UserRow } from '../types.js';
import { getEnvHeader, getUserIdHeader } from './helpers.js';

// Initial practice balance: $84.000 (8,400,000 cents) so "$84.000 - $6.000 = $78.000" works immediately.
const INITIAL_PRACTICE_BALANCE_CENTS = 8_400_000;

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
      const initialBalance =
        body.env === 'practica' ? INITIAL_PRACTICE_BALANCE_CENTS : 0;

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

      if (body.env === 'practica') {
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
          JSON.stringify({ assetCode: AMAP_ASSET_CODE, assetIssuer: AMAP_ISSUER }),
          now,
        );
      }

      const createdUser = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(id) as unknown as UserRow;

      return { user: createdUser, created: true };
    });

    if (result.created && body.env === 'practica' && config.enableFriendbot) {
      // Non-blocking Testnet Friendbot funding so offline demos never fail
      void fundPracticeAccountOnTestnet(body.stellarPublicKey);
    }

    const summary = getAccountSummary(db, result.user.id, result.user.env);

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
        assetIssuer: AMAP_ISSUER,
      },
      summary,
      created: result.created,
    });
  });

  app.get('/account/summary', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    const summary = getAccountSummary(db, userId, env);
    return reply.send(summary);
  });
}
