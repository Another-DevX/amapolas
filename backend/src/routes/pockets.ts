import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { runInTransaction } from '../db/database.js';
import { getAccountSummary, requireUserInEnv } from '../services/accounting.js';
import { AppError, type LedgerEventRow, type PocketRow } from '../types.js';
import {
  assertPracticePaymentsAllowed,
  getEnvHeader,
  getUserIdHeader,
} from './helpers.js';

const CreatePocketSchema = z.object({
  name: z.string().trim().min(1).max(60),
  initialDepositCents: z.number().int().min(0).max(1_000_000_000).optional().default(0),
});

const PocketAmountSchema = z.object({
  amountCents: z.number().int().positive().max(1_000_000_000),
});

function formatPocket(row: PocketRow) {
  return {
    id: row.id,
    env: row.env,
    userId: row.user_id,
    name: row.name,
    balanceCents: row.balance_cents,
    createdAt: row.created_at,
  };
}

export function registerPocketRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/pockets', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    requireUserInEnv(db, userId, env);

    const rows = db
      .prepare('SELECT * FROM pockets WHERE user_id = ? AND env = ? ORDER BY created_at ASC')
      .all(userId, env) as unknown as PocketRow[];

    const summary = getAccountSummary(db, userId, env);

    return reply.send({
      pockets: rows.map(formatPocket),
      summary,
    });
  });

  app.post('/pockets', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);

    const parsed = CreatePocketSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de apartado inválidos.', {
        issues: parsed.error.issues,
      });
    }

    const body = parsed.data;

    const pocket = runInTransaction(db, () => {
      const summary = getAccountSummary(db, userId, env);
      if (body.initialDepositCents > summary.availableBalanceCents) {
        throw new AppError(
          400,
          'INSUFFICIENT_AVAILABLE_BALANCE',
          'No tienes saldo disponible suficiente para este apartado.',
        );
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO pockets (id, env, user_id, name, balance_cents, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, env, userId, body.name, body.initialDepositCents, now);

      if (body.initialDepositCents > 0) {
        db.prepare(
          `INSERT INTO ledger_events (
            id, env, user_id, type, title, counterparty, amount_cents,
            reference, tx_hash, op_index, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          env,
          userId,
          'POCKET_DEPOSIT',
          `Apartado: ${body.name}`,
          body.name,
          -body.initialDepositCents,
          id,
          null,
          null,
          JSON.stringify({ pocketId: id }),
          now,
        );
      }

      return db.prepare('SELECT * FROM pockets WHERE id = ?').get(id) as unknown as PocketRow;
    });

    const summary = getAccountSummary(db, userId, env);
    return reply.status(201).send({
      pocket: formatPocket(pocket),
      summary,
    });
  });

  app.post('/pockets/:id/deposit', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);
    const { id } = request.params as { id: string };

    const parsed = PocketAmountSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Monto inválido.', {
        issues: parsed.error.issues,
      });
    }

    const { amountCents } = parsed.data;

    const pocket = runInTransaction(db, () => {
      const summary = getAccountSummary(db, userId, env);
      if (amountCents > summary.availableBalanceCents) {
        throw new AppError(
          400,
          'INSUFFICIENT_AVAILABLE_BALANCE',
          'Saldo disponible insuficiente para apartar ese monto.',
        );
      }

      const existing = db
        .prepare('SELECT * FROM pockets WHERE id = ? AND user_id = ? AND env = ?')
        .get(id, userId, env) as PocketRow | undefined;

      if (!existing) {
        throw new AppError(404, 'POCKET_NOT_FOUND', 'Apartado no encontrado.');
      }

      db.prepare('UPDATE pockets SET balance_cents = balance_cents + ? WHERE id = ?').run(
        amountCents,
        existing.id,
      );

      db.prepare(
        `INSERT INTO ledger_events (
          id, env, user_id, type, title, counterparty, amount_cents,
          reference, tx_hash, op_index, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        env,
        userId,
        'POCKET_DEPOSIT',
        `Apartado: ${existing.name}`,
        existing.name,
        -amountCents,
        existing.id,
        null,
        null,
        JSON.stringify({ pocketId: existing.id }),
        new Date().toISOString(),
      );

      return db.prepare('SELECT * FROM pockets WHERE id = ?').get(existing.id) as unknown as PocketRow;
    });

    const summary = getAccountSummary(db, userId, env);
    return reply.send({
      pocket: formatPocket(pocket),
      summary,
    });
  });

  app.post('/pockets/:id/withdraw', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);
    const { id } = request.params as { id: string };

    const parsed = PocketAmountSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Monto inválido.', {
        issues: parsed.error.issues,
      });
    }

    const { amountCents } = parsed.data;

    const pocket = runInTransaction(db, () => {
      requireUserInEnv(db, userId, env);

      const existing = db
        .prepare('SELECT * FROM pockets WHERE id = ? AND user_id = ? AND env = ?')
        .get(id, userId, env) as PocketRow | undefined;

      if (!existing) {
        throw new AppError(404, 'POCKET_NOT_FOUND', 'Apartado no encontrado.');
      }

      if (amountCents > existing.balance_cents) {
        throw new AppError(
          400,
          'INSUFFICIENT_POCKET_BALANCE',
          'El apartado no tiene saldo suficiente para retirar ese monto.',
        );
      }

      db.prepare('UPDATE pockets SET balance_cents = balance_cents - ? WHERE id = ?').run(
        amountCents,
        existing.id,
      );

      db.prepare(
        `INSERT INTO ledger_events (
          id, env, user_id, type, title, counterparty, amount_cents,
          reference, tx_hash, op_index, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        env,
        userId,
        'POCKET_WITHDRAW',
        `Retiro de apartado: ${existing.name}`,
        existing.name,
        amountCents,
        existing.id,
        null,
        null,
        JSON.stringify({ pocketId: existing.id }),
        new Date().toISOString(),
      );

      return db.prepare('SELECT * FROM pockets WHERE id = ?').get(existing.id) as unknown as PocketRow;
    });

    const summary = getAccountSummary(db, userId, env);
    return reply.send({
      pocket: formatPocket(pocket),
      summary,
    });
  });

  app.get('/history', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    requireUserInEnv(db, userId, env);

    const rows = db
      .prepare(
        'SELECT * FROM ledger_events WHERE user_id = ? AND env = ? ORDER BY created_at DESC LIMIT 100',
      )
      .all(userId, env) as unknown as LedgerEventRow[];

    return reply.send({
      env,
      events: rows.map((row) => ({
        id: row.id,
        env: row.env,
        type: row.type,
        title: row.title,
        counterparty: row.counterparty,
        amountCents: row.amount_cents,
        reference: row.reference,
        txHash: row.tx_hash,
        opIndex: row.op_index,
        metadata: row.metadata_json ? (JSON.parse(row.metadata_json) as Record<string, unknown>) : null,
        createdAt: row.created_at,
      })),
    });
  });
}
