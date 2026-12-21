import type { GuideScreenId, NormalizedGuideReply } from './types';
import { TRANSFER_SAFETY_REPLY } from './transactionHints';

export interface LocalQuickOption {
  id: string;
  label: string;
  responseText: string;
  targetId?: string;
}

/**
 * Exact contextual sheet titles matching Amapolas-A37/views.cjs.
 */
export const SCREEN_GUIDE_TITLE: Record<GuideScreenId, string> = {
  home: '¿Qué necesitas?',
  charge: 'Sobre este cobro',
  send: 'Sobre este envío',
  pockets: 'Sobre apartados',
  history: 'Sobre movimientos',
  cash: 'Sobre el efectivo',
};

/**
 * Up to 3 local quick options in Spanish per screen matching Amapolas-A37/views.cjs.
 * Every targetId here is strictly non-forbidden.
 */
export const LOCAL_QUICK_OPTIONS: Record<GuideScreenId, readonly LocalQuickOption[]> = {
  home: [
    {
      id: 'home_charge',
      label: 'Cómo cobrar',
      responseText: 'Toca Cobrar para elegir el valor de la venta.',
      targetId: 'action_charge',
    },
    {
      id: 'home_pockets',
      label: 'Cómo apartar plata',
      responseText: 'En Apartados puedes guardar plata para materiales.',
      targetId: 'action_pockets',
    },
    {
      id: 'home_balance',
      label: 'Entender mi saldo',
      responseText: 'Es tu saldo menos lo que guardaste en apartados.',
      targetId: 'home_balance_card',
    },
  ],
  charge: [
    {
      id: 'charge_verify',
      label: 'Cómo verificar el pago',
      responseText:
        'Busca la venta y verifica el valor. Una foto no confirma el pago.',
      targetId: 'charge_generate_btn',
    },
    {
      id: 'charge_waiting',
      label: 'Qué pasa si no aparece',
      responseText:
        'Revisa en tu cuenta antes de entregar el pedido.',
      targetId: 'charge_amount_input',
    },
    {
      id: 'charge_qr_info',
      label: 'Qué muestra el QR',
      responseText:
        'El cliente lo escanea para ver cuánto debe pagar y a quién.',
      targetId: 'charge_note_input',
    },
  ],
  send: [
    {
      id: 'transfer_review',
      label: 'Qué debo revisar',
      responseText:
        'Revisa el nombre y el código. Puedes volver y corregirlos.',
      targetId: 'transfer_recipient_list',
    },
    {
      id: 'transfer_safety',
      label: 'Si me presionan para enviar',
      responseText: TRANSFER_SAFETY_REPLY,
    },
    {
      id: 'transfer_draft',
      label: 'Llenar un borrador',
      responseText:
        'Puedes dictar o escribir a quién envías y el valor. Podrás revisar cada dato.',
      targetId: 'transfer_amount_input',
    },
    {
      id: 'transfer_correct',
      label: 'Cómo corregir el valor',
      responseText:
        'Toca Corregir antes de enviar y comprueba el nuevo total.',
      targetId: 'transfer_memo_input',
    },
  ],
  pockets: [
    {
      id: 'pockets_separate',
      label: 'Cómo separar plata',
      responseText:
        'Elige un apartado y escribe cuánto quieres guardar. Tu plata sigue en tu cuenta.',
      targetId: 'pocket_amount_input',
    },
    {
      id: 'pockets_balance',
      label: 'Entender mi saldo',
      responseText:
        'Tu disponible es tu saldo menos lo que guardaste en apartados.',
      targetId: 'pocket_list',
    },
  ],
  history: [
    {
      id: 'history_filter',
      label: 'Cómo leer mis movimientos',
      responseText:
        'Aquí ves tus cobros, envíos y apartados ordenados del más reciente al más antiguo.',
      targetId: 'history_list',
    },
    {
      id: 'history_pending',
      label: 'Cómo filtrar mis recibos',
      responseText:
        'Usa los filtros arriba para ver solo entradas, salidas, apartados o efectivo.',
      targetId: 'history_filters',
    },
    {
      id: 'history_practice',
      label: 'Qué significa la banda superior',
      responseText:
        'Si ves PRÁCTICA arriba, todos los montos y recibos son de ejemplo.',
      targetId: 'history_list',
    },
  ],
  cash: [
    {
      id: 'cash_fee',
      label: 'Qué es la comisión',
      responseText:
        'El proveedor cobra este valor. Revisa el total antes de seguir.',
      targetId: 'cash_quote_btn',
    },
    {
      id: 'cash_rate',
      label: 'Cómo funciona el cambio',
      responseText:
        'En esta simulación cada AMAP equivale a un peso. Revisa siempre el total antes de continuar.',
      targetId: 'cash_amount_input',
    },
  ],
};

export function getLocalQuickOptions(screenId: GuideScreenId): LocalQuickOption[] {
  const options = LOCAL_QUICK_OPTIONS[screenId] ?? LOCAL_QUICK_OPTIONS.home;
  return options.slice(0, 3);
}

export const SCREEN_FALLBACK_TEXT: Record<GuideScreenId, string> = {
  home: 'Estoy sin conexión con el asistente, pero puedes usar los botones de Inicio o elegir una opción rápida arriba.',
  charge:
    'Estoy sin conexión con el asistente. Puedes escribir el monto y la referencia manualmente en los campos de Cobrar.',
  send: 'Estoy sin conexión con el asistente. Puedes llenar destinatario, monto y mensaje manualmente, y revisar todo con calma.',
  pockets:
    'Estoy sin conexión con el asistente. Puedes escribir el nombre y monto del apartado manualmente.',
  history:
    'Estoy sin conexión con el asistente. Aquí puedes revisar tus cobros, envíos y apartados anteriores.',
  cash: 'Estoy sin conexión con el asistente. Recuerda que esta vista de efectivo es solo una simulación de práctica.',
};

export const AMBIGUOUS_AMOUNT_REPLY =
  'Escuché un monto en palabras y quiero evitar errores. ¿Me confirmas el número exacto en pesos?';

/**
 * Every static phrase the guide can speak without calling the assistant API.
 * Used by the backend pre-recording script so default guide audio is always
 * served from pre-generated ElevenLabs files instead of synthesized on demand.
 */
export function getDefaultGuidePhrases(): string[] {
  const phrases = new Set<string>();
  for (const options of Object.values(LOCAL_QUICK_OPTIONS)) {
    for (const option of options) {
      phrases.add(option.responseText);
    }
  }
  for (const text of Object.values(SCREEN_FALLBACK_TEXT)) {
    phrases.add(text);
  }
  phrases.add(AMBIGUOUS_AMOUNT_REPLY);
  return [...phrases];
}

export function getOfflineFallbackAnswer(
  screenId: GuideScreenId,
  question: string,
): NormalizedGuideReply {
  const q = question.trim().toLowerCase();

  // Ask for clarification on ambiguous amounts or homonyms (SPEC.md)
  if (/\b(quince|veinte|cien|mil)\b/.test(q) && !/\d/.test(q)) {
    return {
      responseText: AMBIGUOUS_AMOUNT_REPLY,
      transcript: question.trim() || null,
      pointerTargetId: null,
      suggestedFill: null,
      clarificationPrompt: '¿Cuál es el monto exacto en números (por ejemplo, 15000)?',
      source: 'local_fallback',
    };
  }

  // Match against local quick options if any keyword overlaps
  const options = getLocalQuickOptions(screenId);
  for (const option of options) {
    const keywords = option.label
      .toLowerCase()
      .replace(/[¿?.,]/g, '')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    if (keywords.some((kw) => q.includes(kw))) {
      return {
        responseText: option.responseText,
        transcript: question.trim() || null,
        pointerTargetId: option.targetId ?? null,
        suggestedFill: null,
        clarificationPrompt: null,
        source: 'local_fallback',
      };
    }
  }

  return {
    responseText: SCREEN_FALLBACK_TEXT[screenId] ?? SCREEN_FALLBACK_TEXT.home,
    transcript: question.trim() || null,
    pointerTargetId: null,
    suggestedFill: null,
    clarificationPrompt: null,
    source: 'local_fallback',
  };
}
