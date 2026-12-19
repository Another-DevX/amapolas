import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { runInTransaction } from '../db/database.js';
import { getAccountSummary, requireUserInEnv } from '../services/accounting.js';
import {
  buildPaymentXdr,
  STELLAR_NETWORK,
  STELLAR_NETWORK_PASSPHRASE,
  verifySignedXdrForAttempt,
} from '../services/stellar.js';
import { AppError, type TxAttemptRow } from '../types.js';
import {
  assertPracticePaymentsAllowed,
  getEnvHeader,
  getUserIdHeader,
} from './helpers.js';

const BuildXdrSchema = z.object({
  idempotencyKey: z.string().min(4).max(128),
  destination: z.string().min(56).max(56),
  recipientName: z.string().max(120).optional(),
  amountCents: z.number().int().positive().max(1_000_000_000),
  memo: z.string().max(28).optional().default(''),
});

const SubmitTransferSchema = z.object({
  idempotencyKey: z.string().min(4).max(128),
  signedXdr: z.string().min(20),
  simulateTimeout: z.boolean().optional().default(false),
});

function formatAttempt(row: TxAttemptRow) {
  return {
    idempotencyKey: row.idempotency_key,
    env: row.env,
    userId: row.user_id,
    txHash: row.tx_hash,
    xdr: row.xdr,
    signedXdr: row.signed_xdr,
    destination: row.destination,
    recipientName: row.recipient_name,
    memo: row.memo,
    network: STELLAR_NETWORK,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
    assetCode: row.asset_code,
    assetIssuer: row.asset_issuer,
    amountCents: row.amount_cents,
    feeStroops: row.fee_stroops,
    sequence: row.sequence,
    status: row.status,
    opIndex: row.op_index,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function settleConfirmedAttempt(
  db: DatabaseSync,
  attempt: TxAttemptRow,
  txHash: string,
  env: string,
  now: string,
): { attempt: TxAttemptRow; deduplicated: boolean } {
  const opIndex = attempt.op_index ?? 0;

  // Deduplicate ledger by (env, tx_hash, op_index)
  const existingLedger = db
    .prepare(
      'SELECT id FROM ledger_events WHERE env = ? AND tx_hash = ? AND op_index = ?',
    )
    .get(env, txHash, opIndex) as { id: string } | undefined;

  if (!existingLedger) {
    db.prepare(
      'UPDATE users SET confirmed_balance_cents = confirmed_balance_cents - ? WHERE id = ?',
    ).run(attempt.amount_cents, attempt.user_id);

    db.prepare(
      "UPDATE pending_reservations SET status = 'SETTLED' WHERE tx_idempotency_key = ?",
    ).run(attempt.idempotency_key);

    db.prepare(
      `INSERT INTO ledger_events (
        id, env, user_id, type, title, counterparty, amount_cents,
        reference, tx_hash, op_index, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      env,
      attempt.user_id,
      'TRANSFER_SENT',
      'Envío confirmado',
      attempt.recipient_name ?? attempt.destination,
      -attempt.amount_cents,
      attempt.memo || attempt.idempotency_key,
      txHash,
      opIndex,
      JSON.stringify({
        idempotencyKey: attempt.idempotency_key,
        destination: attempt.destination,
        feeStroops: attempt.fee_stroops,
      }),
      now,
    );
  }

  db.prepare(
    `UPDATE tx_attempts
     SET status = 'CONFIRMED', updated_at = ?
     WHERE idempotency_key = ?`,
  ).run(now, attempt.idempotency_key);

  const confirmed = db
    .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
    .get(attempt.idempotency_key) as unknown as TxAttemptRow;

  return { attempt: confirmed, deduplicated: Boolean(existingLedger) };
}

export function registerTransferRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.post('/transfers/build-xdr', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);

    const parsed = BuildXdrSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de envío inválidos.', {
        issues: parsed.error.issues,
      });
    }

    const body = parsed.data;

    const attempt = runInTransaction(db, () => {
      const user = requireUserInEnv(db, userId, env);

      // Idempotent by idempotencyKey
      const existing = db
        .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
        .get(body.idempotencyKey) as TxAttemptRow | undefined;

      if (existing) {
        if (existing.user_id !== user.id || existing.env !== env) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Clave idempotente en conflicto.');
        }
        return existing;
      }

      const summary = getAccountSummary(db, user.id, env);
      if (summary.availableBalanceCents < body.amountCents) {
        throw new AppError(
          400,
          'INSUFFICIENT_AVAILABLE_BALANCE',
          'Saldo disponible insuficiente para realizar este envío.',
          {
            availableBalanceCents: summary.availableBalanceCents,
            requestedAmountCents: body.amountCents,
          },
        );
      }

      // Deterministic monotonically increasing sequence per user for Testnet pilot
      const countRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM tx_attempts WHERE user_id = ? AND env = ?')
        .get(user.id, env) as { cnt: number };
      const sequence = String(1000 + Number(countRow.cnt));

      const built = buildPaymentXdr({
        sourcePublicKey: user.stellar_public_key,
        destination: body.destination,
        amountCents: body.amountCents,
        memo: body.memo,
        sequence,
      });

      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO tx_attempts (
          idempotency_key, env, user_id, tx_hash, xdr, signed_xdr,
          destination, recipient_name, memo, asset_code, asset_issuer,
          amount_cents, fee_stroops, sequence, status, op_index, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        body.idempotencyKey,
        env,
        user.id,
        built.unsignedTxHash,
        built.xdr,
        null,
        body.destination,
        body.recipientName ?? null,
        body.memo,
        built.assetCode,
        built.assetIssuer,
        body.amountCents,
        built.feeStroops,
        built.sequence,
        'BUILT',
        0,
        now,
        now,
      );

      // Reserve funds BEFORE transmitting
      db.prepare(
        `INSERT INTO pending_reservations (
          id, env, user_id, tx_idempotency_key, amount_cents, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        env,
        user.id,
        body.idempotencyKey,
        body.amountCents,
        'ACTIVE',
        now,
      );

      return db
        .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
        .get(body.idempotencyKey) as unknown as TxAttemptRow;
    });

    return reply.status(201).send(formatAttempt(attempt));
  });

  app.post('/transfers/submit', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);

    const parsed = SubmitTransferSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de envío firmado inválidos.', {
        issues: parsed.error.issues,
      });
    }

    const body = parsed.data;

    const result = runInTransaction(db, () => {
      const user = requireUserInEnv(db, userId, env);

      const attempt = db
        .prepare(
          'SELECT * FROM tx_attempts WHERE idempotency_key = ? AND user_id = ? AND env = ?',
        )
        .get(body.idempotencyKey, user.id, env) as TxAttemptRow | undefined;

      if (!attempt) {
        throw new AppError(404, 'TX_ATTEMPT_NOT_FOUND', 'Intento de envío no encontrado.');
      }

      // Already confirmed: idempotent return, never double-deduct!
      if (attempt.status === 'CONFIRMED') {
        return { attempt, timedOut: false, deduplicated: true };
      }

      const verified = verifySignedXdrForAttempt(body.signedXdr, {
        sourcePublicKey: user.stellar_public_key,
        destination: attempt.destination,
        assetCode: attempt.asset_code,
        assetIssuer: attempt.asset_issuer,
        amountCents: attempt.amount_cents,
        memo: attempt.memo,
        sequence: attempt.sequence,
      });

      const now = new Date().toISOString();

      // Persist signedXdr & txHash BEFORE transmitting
      db.prepare(
        `UPDATE tx_attempts
         SET signed_xdr = ?, tx_hash = ?, status = ?, updated_at = ?
         WHERE idempotency_key = ?`,
      ).run(
        body.signedXdr,
        verified.txHash,
        body.simulateTimeout ? 'TIMEOUT_PENDING' : 'SUBMITTED',
        now,
        attempt.idempotency_key,
      );

      if (body.simulateTimeout) {
        const pending = db
          .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
          .get(attempt.idempotency_key) as unknown as TxAttemptRow;
        return { attempt: pending, timedOut: true, deduplicated: false };
      }

      const settled = settleConfirmedAttempt(db, attempt, verified.txHash, env, now);
      return { attempt: settled.attempt, timedOut: false, deduplicated: settled.deduplicated };
    });

    if (result.timedOut) {
      return reply.status(202).send({
        ...formatAttempt(result.attempt),
        message: 'Red interrumpida. Intento guardado; consulta su estado antes de reintentar.',
      });
    }

    return reply.send({
      ...formatAttempt(result.attempt),
      deduplicated: result.deduplicated,
    });
  });

  app.get('/transfers/:idempotencyKey', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    const { idempotencyKey } = request.params as { idempotencyKey: string };

    const attempt = runInTransaction(db, () => {
      requireUserInEnv(db, userId, env);

      const row = db
        .prepare(
          'SELECT * FROM tx_attempts WHERE idempotency_key = ? AND user_id = ? AND env = ?',
        )
        .get(idempotencyKey, userId, env) as TxAttemptRow | undefined;

      if (!row) {
        throw new AppError(404, 'TX_ATTEMPT_NOT_FOUND', 'Intento de envío no encontrado.');
      }

      if (row.status === 'TIMEOUT_PENDING' && row.signed_xdr && row.tx_hash) {
        const now = new Date().toISOString();
        const settled = settleConfirmedAttempt(db, row, row.tx_hash, env, now);
        return settled.attempt;
      }

      return row;
    });

    return reply.send(formatAttempt(attempt));
  });
}
