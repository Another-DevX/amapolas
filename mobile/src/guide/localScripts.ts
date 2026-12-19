import type { GuideScreenId, NormalizedGuideReply } from './types';

export interface LocalQuickOption {
  id: string;
  label: string;
  responseText: string;
  targetId?: string;
}

/**
 * Up to 3 local quick options in Spanish per screen (SPEC.md:
 * "Hasta tres opciones locales según la vista, más hablar y escribir.").
 * Every targetId here is strictly non-forbidden.
 */
export const LOCAL_QUICK_OPTIONS: Record<GuideScreenId, readonly LocalQuickOption[]> = {
  home: [
    {
      id: 'home_balance',
      label: '¿Qué es mi disponible?',
      responseText:
        'Tu saldo disponible es el saldo confirmado menos lo que apartaste y lo que está pendiente.',
      targetId: 'home_balance_card',
    },
    {
      id: 'home_charge',
      label: '¿Cómo cobro una venta?',
      responseText:
        'Toca el botón Cobrar para crear un código con el monto de tu venta.',
      targetId: 'action_charge',
    },
    {
      id: 'home_pockets',
      label: '¿Para qué sirven los apartados?',
      responseText:
        'Los apartados te ayudan a separar plata de tu disponible sin perder el control.',
      targetId: 'action_pockets',
    },
  ],
  charge: [
    {
      id: 'charge_amount',
      label: '¿Dónde pongo el monto?',
      responseText:
        'Escribe el valor de tu venta en el campo de monto. Puedes dictármelo si quieres que lo llene.',
      targetId: 'charge_amount_input',
    },
    {
      id: 'charge_ref',
      label: '¿Qué pongo en referencia?',
      responseText:
        'La referencia es una nota corta para recordar qué vendiste, como "Almuerzo" o "Flores".',
      targetId: 'charge_note_input',
    },
    {
      id: 'charge_status',
      label: '¿Cuándo queda pagado?',
      responseText:
        'Solo cuando el estado cambie a Confirmado. Nunca te fíes solo de una captura.',
      targetId: 'charge_generate_btn',
    },
  ],
  send: [
    {
      id: 'transfer_recipient',
      label: '¿A quién puedo enviar?',
      responseText:
        'Elige un contacto o pega la dirección pública de destino en el campo Destinatario.',
      targetId: 'transfer_recipient_list',
    },
    {
      id: 'transfer_amount',
      label: '¿Cómo ingreso el monto?',
      responseText:
        'Ingresa el monto en pesos. Siempre revisa antes de tocar cualquier botón final.',
      targetId: 'transfer_amount_input',
    },
    {
      id: 'transfer_memo',
      label: '¿Para qué sirve el mensaje?',
      responseText:
        'El mensaje o memo ayuda a identificar el motivo del pago en el recibo.',
      targetId: 'transfer_memo_input',
    },
  ],
  pockets: [
    {
      id: 'pockets_name',
      label: '¿Cómo nombro un apartado?',
      responseText:
        'Ponle un nombre claro a tu apartado, por ejemplo "Arriendo" o "Insumos".',
      targetId: 'pocket_create_input',
    },
    {
      id: 'pockets_amount',
      label: '¿Cuánto puedo apartar?',
      responseText:
        'Puedes apartar cualquier monto hasta tu saldo disponible actual.',
      targetId: 'pocket_amount_input',
    },
    {
      id: 'pockets_effect',
      label: '¿Se bloquea mi dinero?',
      responseText:
        'No se envía afuera. Solo se reserva en tu cuenta para que no lo gastes por error.',
      targetId: 'pocket_list',
    },
  ],
  history: [
    {
      id: 'history_filter',
      label: '¿Cómo leo mis movimientos?',
      responseText:
        'Aquí ves tus cobros, envíos y apartados ordenados del más reciente al más antiguo.',
      targetId: 'history_list',
    },
    {
      id: 'history_pending',
      label: '¿Cómo filtro mis recibos?',
      responseText:
        'Usa los botones de filtro arriba para ver solo entradas, salidas, apartados o efectivo.',
      targetId: 'history_filters',
    },
    {
      id: 'history_practice',
      label: '¿Estos datos son reales?',
      responseText:
        'Si ves la banda PRÁCTICA arriba, todos los montos y recibos son de ejemplo.',
      targetId: 'history_list',
    },
  ],
  cash: [
    {
      id: 'cash_sim',
      label: '¿Esto es efectivo real?',
      responseText:
        'No. Esta vista es una simulación de MockRamp con montos ficticios para practicar.',
      targetId: 'cash_quote_btn',
    },
    {
      id: 'cash_amount',
      label: '¿Cómo simulo un monto?',
      responseText:
        'Escribe un monto de ejemplo para ver cómo sería una cotización y su costo.',
      targetId: 'cash_amount_input',
    },
    {
      id: 'cash_docs',
      label: '¿Debo subir documentos?',
      responseText:
        'Nunca subas documentos reales aquí. En el piloto todo es simulado.',
      targetId: 'cash_quote_btn',
    },
  ],
};

export function getLocalQuickOptions(screenId: GuideScreenId): LocalQuickOption[] {
  const options = LOCAL_QUICK_OPTIONS[screenId] ?? LOCAL_QUICK_OPTIONS.home;
  return options.slice(0, 3);
}

const SCREEN_FALLBACK_TEXT: Record<GuideScreenId, string> = {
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

export function getOfflineFallbackAnswer(
  screenId: GuideScreenId,
  question: string,
): NormalizedGuideReply {
  const q = question.trim().toLowerCase();

  // Ask for clarification on ambiguous amounts or homonyms (SPEC.md)
  if (/\b(quince|veinte|cien|mil)\b/.test(q) && !/\d/.test(q)) {
    return {
      responseText:
        'Escuché un monto en palabras y quiero evitar errores. ¿Me confirmas el número exacto en pesos?',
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
