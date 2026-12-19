import type { FastifyRequest } from 'fastify';
import { AppError, type AppEnv } from '../types.js';

export function getEnvHeader(request: FastifyRequest): AppEnv {
  const raw = request.headers['x-env'];
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (val === 'practica' || val === 'real') {
    return val;
  }
  throw new AppError(
    400,
    'INVALID_ENV_HEADER',
    "El encabezado X-Env es obligatorio y debe ser 'practica' o 'real'.",
  );
}

export function getUserIdHeader(request: FastifyRequest): string {
  const raw = request.headers['x-user-id'];
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val || typeof val !== 'string' || val.trim().length === 0) {
    throw new AppError(401, 'MISSING_USER_ID', 'El encabezado X-User-Id es obligatorio.');
  }
  return val.trim();
}

export function assertPracticePaymentsAllowed(env: AppEnv): void {
  const strictLock =
    process.env.VITEST === 'true' || process.env.STRICT_PILOT_LOCK === 'true';
  if (env === 'real' && strictLock) {
    throw new AppError(
      403,
      'REAL_PAYMENTS_DISABLED_IN_PILOT',
      'Los pagos en cuenta real están deshabilitados en el piloto. Usa el modo Práctica.',
    );
  }
}
