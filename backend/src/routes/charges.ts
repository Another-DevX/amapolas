import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { runInTransaction } from '../db/database.js';
import { requireUserInEnv } from '../services/accounting.js';
import { AMAP_ASSET_CODE, STELLAR_NETWORK } from '../services/stellar.js';
import {
  ensureTestnetBootstrap,
  explorerTxUrl,
  getAmapIssuerPublicKey,
  isTestMode,
  sendOperatorAmapPayment,
  verifyChargeOnHorizon,
} from '../services/stellarOnChain.js';
import { AppError, type ChargeRow } from '../types.js';
import {
  assertPracticePaymentsAllowed,
  getEnvHeader,
  getUserIdHeader,
} from './helpers.js';

const CreateChargeSchema = z.object({
  amountCents: z.number().int().positive().max(1_000_000_000),
  note: z.string().max(120).optional(),
});

const OperatorTriggerSchema = z.object({
  chargeId: z.string().min(1),
  amountCents: z.number().int().positive().optional(),
  txHash: z.string().min(16).max(128).optional(),
  opIndex: z.number().int().min(0).optional().default(0),
  payerName: z.string().max(120).optional().default('Cliente de prueba'),
  assetCode: z.string().optional().default(AMAP_ASSET_CODE),
  assetIssuer: z.string().optional(),
  memo: z.string().optional(),
  destination: z.string().optional(),
});

function formatCharge(row: ChargeRow) {
  return {
    id: row.id,
    reference: row.reference,
    env: row.env,
    userId: row.user_id,
    destination: row.destination,
    network: STELLAR_NETWORK,
    assetCode: row.asset_code,
    assetIssuer: row.asset_issuer,
    amountCents: row.amount_cents,
    receivedAmountCents: row.received_amount_cents,
    memo: row.memo,
    note: row.note,
    status: row.status,
    txHash: row.tx_hash,
    explorerUrl: row.tx_hash ? explorerTxUrl(row.tx_hash) : null,
    opIndex: row.op_index,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    qrPayload: JSON.stringify({
      protocol: 'amapolas-stellar-testnet-v1',
      env: row.env,
      network: STELLAR_NETWORK,
      destination: row.destination,
      assetCode: row.asset_code,
      assetIssuer: row.asset_issuer,
      amountCents: row.amount_cents,
      memo: row.memo,
      reference: row.reference,
    }),
  };
}

export function registerChargeRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: AppConfig,
): void {
  app.post('/charges', async (request, reply) => {
    const env = getEnvHeader(request);
    assertPracticePaymentsAllowed(env);
    const userId = getUserIdHeader(request);
    const user = requireUserInEnv(db, userId, env);

    const parsed = CreateChargeSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de cobro inválidos.', {
        issues: parsed.error.issues,
      });
    }

    if (!isTestMode()) {
      await ensureTestnetBootstrap(db);
    }
    const issuerPublicKey = getAmapIssuerPublicKey(db);

    const id = crypto.randomUUID();
    const shortRef = `AMA-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO charges (
        id, reference, env, user_id, destination, asset_code, asset_issuer,
        amount_cents, received_amount_cents, memo, note, status, tx_hash, op_index,
        created_at, confirmed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      shortRef,
      env,
      user.id,
      user.stellar_public_key,
      AMAP_ASSET_CODE,
      issuerPublicKey,
      parsed.data.amountCents,
      0,
      shortRef,
      parsed.data.note ?? null,
      'PENDING',
      null,
      null,
      now,
      null,
    );

    const charge = db.prepare('SELECT * FROM charges WHERE id = ?').get(id) as unknown as ChargeRow;
    return reply.status(201).send(formatCharge(charge));
  });

  app.get('/charges/:id', async (request, reply) => {
    const env = getEnvHeader(request);
    const userId = getUserIdHeader(request);
    requireUserInEnv(db, userId, env);

    const { id } = request.params as { id: string };
    let charge = db
      .prepare('SELECT * FROM charges WHERE id = ? AND user_id = ? AND env = ?')
      .get(id, userId, env) as ChargeRow | undefined;

    if (!charge) {
      throw new AppError(404, 'CHARGE_NOT_FOUND', 'Cobro no encontrado.');
    }

    // In live Testnet mode, verify incoming payments on real Horizon
    if (!isTestMode() && charge.status !== 'CONFIRMED') {
      const horizonCheck = await verifyChargeOnHorizon(charge);
      if (
        horizonCheck.found &&
        horizonCheck.latestTxHash &&
        horizonCheck.totalReceivedCents > charge.received_amount_cents
      ) {
        const deltaCents = horizonCheck.totalReceivedCents - charge.received_amount_cents;
        const nextStatus: ChargeRow['status'] =
          horizonCheck.totalReceivedCents >= charge.amount_cents ? 'CONFIRMED' : 'UNDERPAID';
        const now = new Date().toISOString();
        const confirmedAt = nextStatus === 'CONFIRMED' ? now : null;

        charge = runInTransaction(db, () => {
          const existingEvent = db
            .prepare(
              'SELECT id FROM ledger_events WHERE env = ? AND tx_hash = ? AND op_index = ?',
            )
            .get(charge!.env, horizonCheck.latestTxHash!, horizonCheck.opIndex) as
            | { id: string }
            | undefined;

          db.prepare(
            `UPDATE charges
             SET received_amount_cents = ?, status = ?, tx_hash = ?, op_index = ?, confirmed_at = COALESCE(confirmed_at, ?)
             WHERE id = ?`,
          ).run(
            horizonCheck.totalReceivedCents,
            nextStatus,
            horizonCheck.latestTxHash,
            horizonCheck.opIndex,
            confirmedAt,
            charge!.id,
          );

          if (!existingEvent) {
            db.prepare(
              'UPDATE users SET confirmed_balance_cents = confirmed_balance_cents + ? WHERE id = ?',
            ).run(deltaCents, charge!.user_id);

            db.prepare(
              `INSERT INTO ledger_events (
                id, env, user_id, type, title, counterparty, amount_cents,
                reference, tx_hash, op_index, metadata_json, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            ).run(
              crypto.randomUUID(),
              charge!.env,
              charge!.user_id,
              nextStatus === 'CONFIRMED' ? 'SALE_CONFIRMED' : 'SALE_UNDERPAID',
              nextStatus === 'CONFIRMED' ? 'Venta cobrada' : 'Pago parcial recibido',
              'Cliente Stellar',
              deltaCents,
              charge!.reference,
              horizonCheck.latestTxHash,
              horizonCheck.opIndex,
              JSON.stringify({
                chargeId: charge!.id,
                expectedAmountCents: charge!.amount_cents,
                receivedAmountCents: horizonCheck.totalReceivedCents,
                status: nextStatus,
                explorerUrl: explorerTxUrl(horizonCheck.latestTxHash!),
              }),
              now,
            );
          }

          return db
            .prepare('SELECT * FROM charges WHERE id = ?')
            .get(charge!.id) as unknown as ChargeRow;
        });
      }
    }

    // Strict verification invariant: never report CONFIRMED unless received_amount_cents >= amount_cents and tx_hash exists
    if (
      charge.status === 'CONFIRMED' &&
      (charge.received_amount_cents < charge.amount_cents || !charge.tx_hash)
    ) {
      throw new AppError(500, 'CHARGE_STATE_INVARIANT_VIOLATION', 'Estado de cobro inconsistente.');
    }

    return reply.send(formatCharge(charge));
  });

  app.post('/operator/trigger-test-payment', async (request, reply) => {
    const secretHeader = request.headers['x-operator-secret'];
    const providedSecret = Array.isArray(secretHeader) ? secretHeader[0] : secretHeader;

    if (!config.operatorSecret || providedSecret !== config.operatorSecret) {
      throw new AppError(403, 'FORBIDDEN_OPERATOR', 'Secreto de operador inválido.');
    }

    const parsed = OperatorTriggerSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Datos de pago de operador inválidos.', {
        issues: parsed.error.issues,
      });
    }

    const body = parsed.data;
    const liveMode = !isTestMode();

    const preCharge = db
      .prepare('SELECT * FROM charges WHERE id = ?')
      .get(body.chargeId) as ChargeRow | undefined;

    if (!preCharge) {
      throw new AppError(404, 'CHARGE_NOT_FOUND', 'Cobro no encontrado.');
    }

    assertPracticePaymentsAllowed(preCharge.env);

    const expectedIssuer = body.assetIssuer ?? getAmapIssuerPublicKey(db);

    if (body.destination && body.destination !== preCharge.destination) {
      throw new AppError(400, 'DESTINATION_MISMATCH', 'El destino no coincide con el cobro.');
    }
    if (body.memo && body.memo !== preCharge.memo) {
      throw new AppError(400, 'MEMO_MISMATCH', 'La referencia/memo no coincide con el cobro.');
    }
    if (body.assetCode !== preCharge.asset_code || expectedIssuer !== preCharge.asset_issuer) {
      throw new AppError(400, 'ASSET_MISMATCH', 'El activo o emisor no coincide con el cobro.');
    }

    const paidAmountCents = body.amountCents ?? preCharge.amount_cents;
    let txHash = body.txHash ?? crypto.randomBytes(32).toString('hex');
    const opIndex = body.opIndex;

    if (liveMode && !body.txHash) {
      const onChainPayment = await sendOperatorAmapPayment(
        db,
        preCharge.destination,
        paidAmountCents,
        preCharge.reference,
      );
      txHash = onChainPayment.txHash;
    }

    const result = runInTransaction(db, () => {
      const charge = db
        .prepare('SELECT * FROM charges WHERE id = ?')
        .get(body.chargeId) as ChargeRow | undefined;

      if (!charge) {
        throw new AppError(404, 'CHARGE_NOT_FOUND', 'Cobro no encontrado.');
      }

      // Deduplicate by (env, tx_hash, op_index)
      const existingEvent = db
        .prepare(
          'SELECT id FROM ledger_events WHERE env = ? AND tx_hash = ? AND op_index = ?',
        )
        .get(charge.env, txHash, opIndex) as { id: string } | undefined;

      if (existingEvent) {
        return { charge, deduplicated: true };
      }

      const newReceived = charge.received_amount_cents + paidAmountCents;
      const now = new Date().toISOString();

      // Exact amount check: partial payment -> UNDERPAID (never CONFIRMED)
      const nextStatus: ChargeRow['status'] =
        newReceived >= charge.amount_cents ? 'CONFIRMED' : 'UNDERPAID';
      const confirmedAt = nextStatus === 'CONFIRMED' ? now : null;

      db.prepare(
        `UPDATE charges
         SET received_amount_cents = ?, status = ?, tx_hash = ?, op_index = ?, confirmed_at = COALESCE(confirmed_at, ?)
         WHERE id = ?`,
      ).run(newReceived, nextStatus, txHash, opIndex, confirmedAt, charge.id);

      // Credit user's confirmed balance by the received amount
      db.prepare(
        'UPDATE users SET confirmed_balance_cents = confirmed_balance_cents + ? WHERE id = ?',
      ).run(paidAmountCents, charge.user_id);

      db.prepare(
        `INSERT INTO ledger_events (
          id, env, user_id, type, title, counterparty, amount_cents,
          reference, tx_hash, op_index, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        charge.env,
        charge.user_id,
        nextStatus === 'CONFIRMED' ? 'SALE_CONFIRMED' : 'SALE_UNDERPAID',
        nextStatus === 'CONFIRMED' ? 'Venta cobrada' : 'Pago parcial recibido',
        body.payerName,
        paidAmountCents,
        charge.reference,
        txHash,
        opIndex,
        JSON.stringify({
          chargeId: charge.id,
          expectedAmountCents: charge.amount_cents,
          receivedAmountCents: newReceived,
          status: nextStatus,
          explorerUrl: explorerTxUrl(txHash),
        }),
        now,
      );

      const updated = db
        .prepare('SELECT * FROM charges WHERE id = ?')
        .get(charge.id) as unknown as ChargeRow;

      return { charge: updated, deduplicated: false };
    });

    return reply.send({
      charge: formatCharge(result.charge),
      deduplicated: result.deduplicated,
    });
  });
}
