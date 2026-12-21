import type { GuideScreenId } from './types';

export type PracticeCheckpoint =
  | 'home'
  | 'charge'
  | 'send'
  | 'pockets'
  | 'history'
  | 'cash';

export interface PracticeTourStep {
  checkpoint: PracticeCheckpoint;
  route: '/(app)' | '/(app)/charge' | '/(app)/send' | '/(app)/pockets' | '/(app)/history' | '/(app)/cash';
  targetId: string | null;
  spokenText: string;
  nextLabel: string;
  demoFill?: {
    field: string;
    value: string;
  };
}

/**
 * Pre-scripted, interactive 5-step guided practice journey across Amapolas.
 * Each step navigates to the live screen, highlights the exact control, narrates
 * via pre-recorded ElevenLabs audio, and offers clear interactive buttons.
 */
export const GUIDED_PRACTICE_PATH: PracticeTourStep[] = [
  {
    checkpoint: 'home',
    route: '/(app)',
    targetId: 'home_balance_card',
    spokenText:
      'Aquí ves tu plata disponible. Vamos a practicar cómo cobrar una venta.',
    nextLabel: 'Practicar cobro',
  },
  {
    checkpoint: 'charge',
    route: '/(app)/charge',
    targetId: 'charge_amount_input',
    demoFill: { field: 'amount', value: '15000' },
    spokenText:
      'En Cobrar escribes el valor, como quince mil pesos, y generas tu código QR.',
    nextLabel: 'Ver envíos',
  },
  {
    checkpoint: 'send',
    route: '/(app)/send',
    targetId: 'transfer_recipient_list',
    spokenText:
      'En Enviar eliges el contacto y siempre revisas el resumen antes de confirmar.',
    nextLabel: 'Ver apartados',
  },
  {
    checkpoint: 'pockets',
    route: '/(app)/pockets',
    targetId: 'pocket_list',
    spokenText:
      'Con Apartados guardas plata para materiales sin sacarla de tu cuenta.',
    nextLabel: 'Ver movimientos',
  },
  {
    checkpoint: 'history',
    route: '/(app)/history',
    targetId: 'history_list',
    spokenText:
      'Aquí revisas cada venta y recibo. Ya puedes usar Amapolas con tranquilidad.',
    nextLabel: 'Terminar práctica',
  },
];

/** Static spoken lines for the default guided practice tour. */
export function getPracticeTourPhrases(): string[] {
  return GUIDED_PRACTICE_PATH.map((step) => step.spokenText);
}

export const PRACTICE_TOURS: Record<PracticeCheckpoint, PracticeTourStep[]> = {
  home: GUIDED_PRACTICE_PATH,
  charge: GUIDED_PRACTICE_PATH,
  send: GUIDED_PRACTICE_PATH,
  pockets: GUIDED_PRACTICE_PATH,
  history: GUIDED_PRACTICE_PATH,
  cash: GUIDED_PRACTICE_PATH,
};

export const PRACTICE_SUGGESTED_REPLIES: Record<PracticeCheckpoint, string[]> = {
  home: ['Practicar cobro de $15.000', 'Ver cómo enviar', 'Cómo apartar plata'],
  charge: ['Cobrar $15.000', 'Cómo muestro el QR', 'Volver al inicio'],
  send: ['Cómo reviso antes de confirmar', 'Ir a cobrar', 'Volver al inicio'],
  pockets: ['Apartar $6.000 para materiales', 'Cómo liberar un apartado', 'Volver al inicio'],
  history: ['Dónde veo el recibo', 'Practicar un cobro', 'Volver al inicio'],
  cash: ['Cómo funciona el efectivo', 'Volver al inicio'],
};

export function checkpointToStartIndex(checkpoint: PracticeCheckpoint): number {
  const idx = GUIDED_PRACTICE_PATH.findIndex((step) => step.checkpoint === checkpoint);
  return idx >= 0 ? idx : 0;
}

export function screenIdToCheckpoint(screenId: GuideScreenId): PracticeCheckpoint {
  switch (screenId) {
    case 'charge':
      return 'charge';
    case 'send':
      return 'send';
    case 'pockets':
      return 'pockets';
    case 'history':
      return 'history';
    case 'cash':
      return 'cash';
    default:
      return 'home';
  }
}
