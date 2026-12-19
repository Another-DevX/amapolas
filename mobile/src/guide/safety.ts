/**
 * Hard safety blocklist for the Flower Guide.
 * The guide must NEVER point at, register, fill, or execute any target or field
 * matching these patterns (SPEC.md: "Nunca señalar Confirmar, enviar, firmar,
 * cambiar de entorno, manejar login o solicitar credenciales.").
 */
export const FORBIDDEN_TARGET_PATTERNS: readonly string[] = [
  'confirm',
  'send',
  'sign',
  'switch_env',
  'login',
  'cred',
  'operator',
  'submit',
  'logout',
  'env_toggle',
] as const;

export function isForbiddenGuideTarget(id: string): boolean {
  const normalized = id.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return FORBIDDEN_TARGET_PATTERNS.some((pattern) => normalized.includes(pattern));
}

export function filterAllowedTargets(targets: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const target of targets) {
    const trimmed = target.trim();
    if (!trimmed || seen.has(trimmed) || isForbiddenGuideTarget(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function filterAllowedFields(fields: readonly string[]): string[] {
  return filterAllowedTargets(fields);
}
