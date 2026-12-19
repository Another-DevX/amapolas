import type { GuideScreenId } from './types';

export type PracticeCheckpoint =
  | 'home'
  | 'charge'
  | 'send'
  | 'pockets'
  | 'history'
  | 'cash';

export interface PracticeTourStep {
  targetId: string | null;
  spokenText: string;
}

export const PRACTICE_TOURS: Record<PracticeCheckpoint, PracticeTourStep[]> = {
  home: [
    {
      targetId: 'home_balance_card',
      spokenText:
        'Estás en modo práctica. Aquí arriba ves tu saldo disponible y lo que tienes guardado en apartados.',
    },
    {
      targetId: 'action_charge',
      spokenText:
        'Toca Cobrar para crear un código QR y recibir pagos de tus clientes al instante.',
    },
    {
      targetId: 'action_transfer',
      spokenText:
        'Usa Enviar para pasar dinero a tus contactos o a cualquier cuenta Stellar.',
    },
    {
      targetId: 'action_pockets',
      spokenText:
        'En Apartados puedes separar plata para arriendo, insumos o metas sin gastarla por error.',
    },
  ],
  charge: [
    {
      targetId: 'charge_amount_input',
      spokenText:
        'Escribe aquí el valor que vas a cobrar usando el teclado numérico.',
    },
    {
      targetId: 'charge_note_input',
      spokenText:
        'Si quieres, agrega una nota corta para recordar qué vendiste.',
    },
    {
      targetId: 'charge_generate_btn',
      spokenText:
        'Cuando estés lista, toca Crear código QR para mostrárselo a tu cliente.',
    },
  ],
  send: [
    {
      targetId: 'transfer_recipient_list',
      spokenText:
        'Elige un contacto de tu lista o pega una dirección Stellar de destino.',
    },
    {
      targetId: 'transfer_amount_input',
      spokenText:
        'Ingresa el monto que quieres enviar. Siempre te mostraremos un resumen antes de confirmar.',
    },
    {
      targetId: 'transfer_review_btn',
      spokenText:
        'Toca Revisar para verificar el destinatario y el valor antes de firmar el envío.',
    },
  ],
  pockets: [
    {
      targetId: 'pockets_summary',
      spokenText:
        'Aquí ves cuánto dinero tienes separado en tus apartados y cuánto queda libre.',
    },
    {
      targetId: 'pockets_create_btn',
      spokenText:
        'Toca Crear apartado para separar plata con un nombre, como Arriendo o Ahorro.',
    },
  ],
  history: [
    {
      targetId: 'history_filters',
      spokenText:
        'Usa estos filtros para ver solo entradas, salidas, apartados o movimientos de efectivo.',
    },
    {
      targetId: 'history_list',
      spokenText:
        'Aquí aparecen todos tus cobros, envíos y movimientos. Toca cualquiera para ver su recibo.',
    },
  ],
  cash: [
    {
      targetId: 'cash_direction_toggle',
      spokenText:
        'Elige si quieres Ingresar efectivo a tu billetera o Retirar efectivo en un punto.',
    },
    {
      targetId: 'cash_amount_input',
      spokenText:
        'Escribe el monto y revisa la cotización antes de generar tu código de retiro.',
    },
  ],
};

export const PRACTICE_SUGGESTED_REPLIES: Record<PracticeCheckpoint, string[]> = {
  home: [
    'Practicar cobro de $15.000',
    'Muéstrame cómo enviar',
    '¿Cómo aparto plata?',
  ],
  charge: [
    'Cobrar $25.000 por arepas',
    '¿Cómo muestro el QR?',
    'Volver al inicio',
  ],
  send: [
    'Enviar $10.000 a María',
    '¿Cómo reviso antes de firmar?',
    'Ir a cobrar',
  ],
  pockets: [
    'Apartar $50.000 para arriendo',
    '¿Puedo sacar plata del apartado?',
    'Volver al inicio',
  ],
  history: [
    '¿Cómo veo solo mis cobros?',
    '¿Dónde está el recibo?',
    'Practicar un cobro',
  ],
  cash: [
    'Retirar $30.000 en efectivo',
    '¿Cómo ingreso efectivo?',
    'Volver al inicio',
  ],
};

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
