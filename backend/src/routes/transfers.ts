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
import {
  buildSponsoredFeeBump,
  confirmTxOnHorizon,
  ensureTestnetBootstrap,
  explorerTxUrl,
  getAccountOnChainState,
  getAmapIssuerPublicKey,
  isTestMode,
  submitFeeBumpTransaction,
} from '../services/stellarOnChain.js';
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
    explorerUrl: row.tx_hash ? explorerTxUrl(row.tx_hash) : null,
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
        explorerUrl: explorerTxUrl(txHash),
      }),
      now,
    );
  }

  db.prepare(
    `UPDATE tx_attempts
     SET status = 'CONFIRMED', tx_hash = ?, updated_at = ?
     WHERE idempotency_key = ?`,
  ).run(txHash, now, attempt.idempotency_key);

  const confirmed = db
    .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
    .get(attempt.idempotency_key) as unknown as TxAttemptRow;

  return { attempt: confirmed, deduplicated: Boolean(existingLedger) };
}

function failAttemptAndReleaseReservation(
  db: DatabaseSync,
  attempt: TxAttemptRow,
  now: string,
): TxAttemptRow {
  db.prepare(
    "UPDATE pending_reservations SET status = 'RELEASED' WHERE tx_idempotency_key = ? AND status = 'ACTIVE'",
  ).run(attempt.idempotency_key);
  db.prepare(
    "UPDATE tx_attempts SET status = 'FAILED', updated_at = ? WHERE idempotency_key = ?",
  ).run(now, attempt.idempotency_key);
  return db
    .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
    .get(attempt.idempotency_key) as unknown as TxAttemptRow;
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
    const liveMode = !isTestMode();
    if (liveMode) {
      await ensureTestnetBootstrap(db);
    }
    const issuerPublicKey = getAmapIssuerPublicKey(db);

    // Pre-fetch real on-chain sequence outside SQLite transaction if in live mode
    let liveSequence: string | null = null;
    if (liveMode) {
      const user = requireUserInEnv(db, userId, env);
      const existing = db
        .prepare('SELECT idempotency_key FROM tx_attempts WHERE idempotency_key = ?')
        .get(body.idempotencyKey) as { idempotency_key: string } | undefined;

      if (!existing) {
        const onChain = await getAccountOnChainState(user.stellar_public_key, issuerPublicKey);
        if (!onChain.exists) {
          throw new AppError(
            400,
            'ACCOUNT_NOT_FUNDED_ON_TESTNET',
            'Tu cuenta aún no está activada en Stellar Testnet.',
          );
        }
        liveSequence = onChain.sequence;
      }
    }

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

      let sequence: string;
      if (liveSequence !== null) {
        sequence = liveSequence;
      } else {
        const countRow = db
          .prepare('SELECT COUNT(*) AS cnt FROM tx_attempts WHERE user_id = ? AND env = ?')
          .get(user.id, env) as { cnt: number };
        sequence = String(1000 + Number(countRow.cnt));
      }

      const built = buildPaymentXdr({
        sourcePublicKey: user.stellar_public_key,
        destination: body.destination,
        amountCents: body.amountCents,
        memo: body.memo,
        sequence,
        assetIssuer: issuerPublicKey,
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

  app.post('/transfers/:idempotencyKey/release', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);
    const { idempotencyKey } = request.params as { idempotencyKey: string };

    const result = runInTransaction(db, () => {
      const user = requireUserInEnv(db, userId, env);
      const attempt = db
        .prepare(
          'SELECT * FROM tx_attempts WHERE idempotency_key = ? AND user_id = ? AND env = ?',
        )
        .get(idempotencyKey, user.id, env) as TxAttemptRow | undefined;

      if (!attempt) {
        throw new AppError(404, 'TX_ATTEMPT_NOT_FOUND', 'Intento de envío no encontrado.');
      }

      if (attempt.status === 'CONFIRMED') {
        throw new AppError(
          409,
          'TX_ALREADY_CONFIRMED',
          'El envío ya fue confirmado y no se puede liberar.',
        );
      }

      if (attempt.status === 'SUBMITTED' || attempt.status === 'TIMEOUT_PENDING') {
        throw new AppError(
          409,
          'TX_ALREADY_SUBMITTED',
          'El intento ya fue transmitido; consulta su estado antes de reintentar.',
        );
      }

      if (attempt.status === 'FAILED') {
        // Idempotent retry: make sure no active reservation remains.
        db.prepare(
          "UPDATE pending_reservations SET status = 'RELEASED' WHERE tx_idempotency_key = ? AND status = 'ACTIVE'",
        ).run(attempt.idempotency_key);
        return { idempotencyKey: attempt.idempotency_key, released: true };
      }

      const now = new Date().toISOString();
      failAttemptAndReleaseReservation(db, attempt, now);
      return { idempotencyKey: attempt.idempotency_key, released: true };
    });

    return reply.send(result);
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
    const liveMode = !isTestMode();

    const preCheck = runInTransaction(db, () => {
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
        return {
          attempt,
          alreadyConfirmed: true,
          alreadySubmitted: false,
          txHash: attempt.tx_hash ?? '',
          sponsored: null,
        };
      }

      // Never resend an already transmitted attempt; consult its state instead.
      if (attempt.status === 'SUBMITTED' || attempt.status === 'TIMEOUT_PENDING') {
        return {
          attempt,
          alreadyConfirmed: false,
          alreadySubmitted: true,
          txHash: attempt.tx_hash ?? '',
          sponsored: null,
        };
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

      // In live Testnet mode wrap the user's signed inner tx in a sponsored fee bump.
      const sponsored = liveMode ? buildSponsoredFeeBump(db, body.signedXdr) : null;
      const persistedTxHash = sponsored ? sponsored.txHash : verified.txHash;
      const persistedXdr = sponsored ? sponsored.feeBumpXdr : body.signedXdr;

      // Persist signedXdr & txHash BEFORE transmitting
      db.prepare(
        `UPDATE tx_attempts
         SET signed_xdr = ?, tx_hash = ?, status = ?, updated_at = ?
         WHERE idempotency_key = ?`,
      ).run(
        persistedXdr,
        persistedTxHash,
        body.simulateTimeout ? 'TIMEOUT_PENDING' : 'SUBMITTED',
        now,
        attempt.idempotency_key,
      );

      const updated = db
        .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
        .get(attempt.idempotency_key) as unknown as TxAttemptRow;

      return {
        attempt: updated,
        alreadyConfirmed: false,
        alreadySubmitted: false,
        txHash: persistedTxHash,
        sponsored,
      };
    });

    if (preCheck.alreadyConfirmed) {
      return reply.send({
        ...formatAttempt(preCheck.attempt),
        deduplicated: true,
      });
    }

    if (preCheck.alreadySubmitted) {
      return reply.status(202).send({
        ...formatAttempt(preCheck.attempt),
        message: 'El intento ya fue transmitido; consulta su estado antes de reintentar.',
      });
    }

    if (body.simulateTimeout) {
      return reply.status(202).send({
        ...formatAttempt(preCheck.attempt),
        message: 'Red interrumpida. Intento guardado; consulta su estado antes de reintentar.',
      });
    }

    let finalTxHash = preCheck.txHash;
    if (liveMode) {
      if (!preCheck.sponsored) {
        throw new AppError(500, 'SPONSOR_BUILD_FAILED', 'No se pudo preparar el patrocinio de la transacción.');
      }
      // Fee-bump sponsorship: the backend sponsor pays the network fee, not the user.
      const submitted = await submitFeeBumpTransaction(preCheck.sponsored.feeBump);
      finalTxHash = submitted.txHash;
      const confirmation = await confirmTxOnHorizon(finalTxHash);
      if (!confirmation.confirmed) {
        // Never mark success from NOT_FOUND; keep the attempt for later lookup, never resend on timeout.
        const now = new Date().toISOString();
        db.prepare(
          "UPDATE tx_attempts SET status = 'TIMEOUT_PENDING', tx_hash = ?, updated_at = ? WHERE idempotency_key = ?",
        ).run(finalTxHash, now, preCheck.attempt.idempotency_key);
        const pending = db
          .prepare('SELECT * FROM tx_attempts WHERE idempotency_key = ?')
          .get(preCheck.attempt.idempotency_key) as unknown as TxAttemptRow;
        return reply.status(202).send({
          ...formatAttempt(pending),
          message: 'La red aún no confirma el envío. Consulta su estado antes de reintentar.',
        });
      }
      if (!confirmation.successful) {
        const failed = runInTransaction(db, () =>
          failAttemptAndReleaseReservation(db, preCheck.attempt, new Date().toISOString()),
        );
        return reply.send({
          ...formatAttempt(failed),
          message: 'La red rechazó el envío. No se descontó dinero.',
        });
      }
    }

    const settled = runInTransaction(db, () => {
      const now = new Date().toISOString();
      return settleConfirmedAttempt(db, preCheck.attempt, finalTxHash, env, now);
    });

    return reply.send({
      ...formatAttempt(settled.attempt),
      deduplicated: settled.deduplicated,
      ...(liveMode ? { feeSponsored: true } : {}),
    });
  });

  app.get('/transfers/:idempotencyKey', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    const { idempotencyKey } = request.params as { idempotencyKey: string };
    const liveMode = !isTestMode();

    requireUserInEnv(db, userId, env);

    const row = db
      .prepare(
        'SELECT * FROM tx_attempts WHERE idempotency_key = ? AND user_id = ? AND env = ?',
      )
      .get(idempotencyKey, userId, env) as TxAttemptRow | undefined;

    if (!row) {
      throw new AppError(404, 'TX_ATTEMPT_NOT_FOUND', 'Intento de envío no encontrado.');
    }

    if (row.status === 'TIMEOUT_PENDING' && row.tx_hash) {
      if (liveMode) {
        // Strictly query Horizon. Never resend a timed-out transaction.
        const status = await confirmTxOnHorizon(row.tx_hash);
        if (!status.confirmed) {
          return reply.send({
            ...formatAttempt(row),
            message: 'La red aún no confirma el envío. Puedes volver a consultar sin repetirlo.',
          });
        }
        if (!status.successful) {
          const failed = runInTransaction(db, () =>
            failAttemptAndReleaseReservation(db, row, new Date().toISOString()),
          );
          return reply.send({
            ...formatAttempt(failed),
            message: 'La red rechazó el envío. No se descontó dinero.',
          });
        }
      }

      const attempt = runInTransaction(db, () => {
        const now = new Date().toISOString();
        const settled = settleConfirmedAttempt(db, row, row.tx_hash!, env, now);
        return settled.attempt;
      });
      return reply.send(formatAttempt(attempt));
    }

    return reply.send(formatAttempt(row));
  });
}
