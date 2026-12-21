import { describe, expect, it } from 'vitest';
import { getTransactionHint, TRANSFER_SAFETY_REPLY } from '../src/guide/transactionHints';
import { getLocalQuickOptions, getDefaultGuidePhrases } from '../src/guide/localScripts';

describe('transaction support without payment authority', () => {
  it('offers relevant help for collections and transfers, not unrelated screens', () => {
    expect(getTransactionHint('send')?.text).toContain('a quién');
    expect(getTransactionHint('charge')?.text).toContain('no confirma el pago');
    expect(getTransactionHint('home')).toBeNull();
    expect(getTransactionHint('history')).toBeNull();
  });
  it('keeps safety advice available and included in the ElevenLabs catalog', () => {
    expect(getLocalQuickOptions('send').map((item) => item.responseText)).toContain(TRANSFER_SAFETY_REPLY);
    expect(getDefaultGuidePhrases()).toContain(TRANSFER_SAFETY_REPLY);
    expect(TRANSFER_SAFETY_REPLY).toContain('no detectar ni garantizar');
  });
});
