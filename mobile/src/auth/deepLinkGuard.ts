import { EnvMode } from '../theme/tokens';

export interface DeepLinkCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Blocks any test/practice deep link from activating real mode, and blocks
 * any deep link attempting to switch to real mode during the pilot.
 */
export function evaluateDeepLink(url: string, currentEnv: EnvMode): DeepLinkCheckResult {
  try {
    const parsed = new URL(url);
    const requestedEnv = parsed.searchParams.get('env')?.toLowerCase();
    const isTestLink =
      parsed.searchParams.get('test') === '1' ||
      parsed.searchParams.get('test') === 'true' ||
      parsed.searchParams.get('source') === 'test' ||
      parsed.hostname.includes('test') ||
      parsed.pathname.includes('test') ||
      parsed.pathname.includes('practica');

    if (requestedEnv === 'real' && (isTestLink || currentEnv === 'practica')) {
      return {
        allowed: false,
        reason: 'Nunca se pueden activar pagos reales desde un enlace de prueba o desde modo práctica.',
      };
    }

    if (requestedEnv && requestedEnv !== 'real' && requestedEnv !== 'practica') {
      return {
        allowed: false,
        reason: `Entorno desconocido en el enlace: ${requestedEnv}`,
      };
    }

    return { allowed: true };
  } catch {
    return {
      allowed: false,
      reason: 'Enlace inválido.',
    };
  }
}
