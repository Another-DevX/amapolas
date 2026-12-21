import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import type { DatabaseSync } from 'node:sqlite';
import { loadConfig, type AppConfig } from './config.js';
import { createDatabase } from './db/database.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerChargeRoutes } from './routes/charges.js';
import { registerTransferRoutes } from './routes/transfers.js';
import { registerPocketRoutes } from './routes/pockets.js';
import { registerMockRampRoutes } from './routes/mockramp.js';
import { registerGuideRoutes } from './routes/guide.js';
import { AMAP_ASSET_CODE, STELLAR_NETWORK } from './services/stellar.js';
import { getAmapIssuerPublicKey } from './services/stellarOnChain.js';
import { AppError } from './types.js';

export interface ServerBundle {
  app: FastifyInstance;
  db: DatabaseSync;
  config: AppConfig;
}

export async function buildServer(
  configOverrides?: Partial<AppConfig>,
): Promise<ServerBundle> {
  const config = loadConfig(configOverrides);
  const db = createDatabase(config.dbPath);

  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  });

  await app.register(multipart, {
    limits: {
      fileSize: 2 * 1024 * 1024, // 2MB max for <=15s audio clips
      files: 1,
    },
  });

  app.setErrorHandler((error, _request, reply) => {
    if (!(error instanceof AppError)) {
      console.error('[server] unhandled error:', error);
    }
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }

    const statusCode =
      typeof (error as { statusCode?: number }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;

    return reply.status(statusCode).send({
      error: {
        code: statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST',
        message:
          statusCode >= 500
            ? 'Ocurrió un error interno en el servidor.'
            : (error as Error).message,
      },
    });
  });

  app.get('/health', async () => ({
    status: 'ok',
    service: 'amapolas-backend',
    network: STELLAR_NETWORK,
    assetCode: AMAP_ASSET_CODE,
    assetIssuer: getAmapIssuerPublicKey(db),
    timestamp: new Date().toISOString(),
  }));

  registerAuthRoutes(app, db, config);
  registerChargeRoutes(app, db, config);
  registerTransferRoutes(app, db);
  registerPocketRoutes(app, db);
  registerMockRampRoutes(app, db);
  registerGuideRoutes(app, config);

  app.addHook('onClose', async () => {
    db.close();
  });

  return { app, db, config };
}
