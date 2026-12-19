import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { runInTransaction } from '../db/database.js';
import { getAccountSummary, requireUserInEnv } from '../services/accounting.js';
import { AppError, type MockRampOrderRow } from '../types.js';
import {
  assertPracticePaymentsAllowed,
  getEnvHeader,
  getUserIdHeader,
} from './helpers.js';

const QuoteSchema = z.object({
  direction: z.enum(['CASH_IN', 'CASH_OUT']),
  amountCents: z.number().int().positive().max(1_000_000_000),
});

const CreateOrderSchema = z.object({
  direction: z.enum(['CASH_IN', 'CASH_OUT']),
  amountCents: z.number().int().positive().max(1_000_000_000),
});

const STATUS_PROGRESSION: Record<MockRampOrderRow['status'], MockRampOrderRow['status'] | null> = {
  QUOTED: 'PENDING_VERIFICATION',
  PENDING_VERIFICATION: 'READY_FOR_PICKUP',
  READY_FOR_PICKUP: 'COMPLETED',
  COMPLETED: null,
};

function computeMockFeeCents(amountCents: number): number {
  // Simulated 2% fee with minimum $500 (50,000 cents)
  return Math.max(50_000, Math.round(amountCents * 0.02));
}

function formatOrder(row: MockRampOrderRow) {
  return {
    id: row.id,
    env: row.env,
    userId: row.user_id,
    direction: row.direction,
    amountCents: row.amount_cents,
    feeCents: row.fee_cents,
    totalCents: row.total_cents,
    pickupCode: row.pickup_code,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    simulated: true,
    disclaimer:
      'Simulación educativa con importes ficticios. Sin solicitud de documentos ni disponibilidad comercial.',
  };
}

export function registerMockRampRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.post('/mockramp/quotes', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);
    requireUserInEnv(db, userId, env);

    const parsed = QuoteSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de cotización inválidos.', {
        issues: parsed.error.issues,
      });
    }

    const { direction, amountCents } = parsed.data;
    const feeCents = computeMockFeeCents(amountCents);
    const totalCents = direction === 'CASH_OUT' ? amountCents + feeCents : amountCents;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    return reply.send({
      env,
      direction,
      amountCents,
      feeCents,
      totalCents,
      expiresAt,
      simulated: true,
      disclaimer:
        'Cotización simulada con importes ficticios. No requiere documentos.',
    });
  });

  app.post('/mockramp/orders', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);

    const parsed = CreateOrderSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de orden inválidos.', {
        issues: parsed.error.issues,
      });
    }

    const { direction, amountCents } = parsed.data;

    const order = runInTransaction(db, () => {
      const summary = getAccountSummary(db, userId, env);
      const feeCents = computeMockFeeCents(amountCents);
      const totalCents = direction === 'CASH_OUT' ? amountCents + feeCents : amountCents;

      if (direction === 'CASH_OUT' && totalCents > summary.availableBalanceCents) {
        throw new AppError(
          400,
          'INSUFFICIENT_AVAILABLE_BALANCE',
          'Saldo disponible insuficiente para esta orden simulada.',
        );
      }

      const id = crypto.randomUUID();
      const pickupCode = `SIM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      db.prepare(
        `INSERT INTO mockramp_orders (
          id, env, user_id, direction, amount_cents, fee_cents, total_cents,
          pickup_code, status, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        env,
        userId,
        direction,
        amountCents,
        feeCents,
        totalCents,
        pickupCode,
        'QUOTED',
        expiresAt,
        now,
        now,
      );

      return db
        .prepare('SELECT * FROM mockramp_orders WHERE id = ?')
        .get(id) as unknown as MockRampOrderRow;
    });

    return reply.status(201).send(formatOrder(order));
  });

  app.get('/mockramp/orders/:id', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    requireUserInEnv(db, userId, env);

    const { id } = request.params as { id: string };
    const order = db
      .prepare('SELECT * FROM mockramp_orders WHERE id = ? AND user_id = ? AND env = ?')
      .get(id, userId, env) as MockRampOrderRow | undefined;

    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Orden simulada no encontrada.');
    }

    return reply.send(formatOrder(order));
  });

  app.post('/mockramp/orders/:id/advance', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);
    const { id } = request.params as { id: string };

    const updated = runInTransaction(db, () => {
      requireUserInEnv(db, userId, env);

      const order = db
        .prepare('SELECT * FROM mockramp_orders WHERE id = ? AND user_id = ? AND env = ?')
        .get(id, userId, env) as MockRampOrderRow | undefined;

      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Orden simulada no encontrada.');
      }

      const nextStatus = STATUS_PROGRESSION[order.status];
      if (!nextStatus) {
        return order;
      }

      const now = new Date().toISOString();

      db.prepare(
        'UPDATE mockramp_orders SET status = ?, updated_at = ? WHERE id = ?',
      ).run(nextStatus, now, order.id);

      if (nextStatus === 'COMPLETED') {
        const delta =
          order.direction === 'CASH_IN' ? order.amount_cents : -order.total_cents;

        db.prepare(
          'UPDATE users SET confirmed_balance_cents = confirmed_balance_cents + ? WHERE id = ?',
        ).run(delta, userId);

        db.prepare(
          `INSERT INTO ledger_events (
            id, env, user_id, type, title, counterparty, amount_cents,
            reference, tx_hash, op_index, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          env,
          userId,
          order.direction === 'CASH_IN' ? 'MOCKRAMP_CASH_IN' : 'MOCKRAMP_CASH_OUT',
          order.direction === 'CASH_IN'
            ? 'Efectivo simulado recibido'
            : 'Efectivo simulado retirado',
          'Punto simulado (MockRamp)',
          delta,
          order.pickup_code,
          null,
          null,
          JSON.stringify({ orderId: order.id, simulated: true }),
          now,
        );
      }

      return db
        .prepare('SELECT * FROM mockramp_orders WHERE id = ?')
        .get(order.id) as unknown as MockRampOrderRow;
    });

    return reply.send(formatOrder(updated));
  });
}
