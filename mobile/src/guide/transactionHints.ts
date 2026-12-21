import type { GuideScreenId } from './types';

export const TRANSFER_SAFETY_REPLY =
  'Revisa el nombre, el código y el monto con la persona por un canal que conozcas. Si te presionan para enviar o te prometen devolverte más, detente y verifica. Yo puedo orientarte, pero no detectar ni garantizar que una operación sea segura.';

export function getTransactionHint(screen: GuideScreenId) {
  if (screen === 'send') return {
    title: 'Antes de enviar',
    text: 'Revisa a quién y cuánto. Si algo te genera dudas, pregúntame.',
  };
  if (screen === 'charge') return {
    title: 'Antes de entregar tu pedido',
    text: 'Una captura no confirma el pago. ¿Lo revisamos juntas?',
  };
  return null;
}
