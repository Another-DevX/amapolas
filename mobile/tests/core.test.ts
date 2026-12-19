import { describe, expect, it } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from '@stellar/stellar-base';
import { parseErrorEnvelope } from '../src/api/client';
import { evaluateDeepLink } from '../src/auth/deepLinkGuard';
import { verifyTransferXdr } from '../src/stellar/xdrVerifier';
import { PALETTES, PRACTICE_BANNER_TEXT } from '../src/theme/tokens';
import { contrastRatio, formatPesos, formatReceiptExport } from '../src/utils/format';

function buildTestXdr(opts?: {
  destination?: string;
  amount?: string;
  memo?: string;
  assetCode?: string;
  assetIssuer?: string;
  fee?: string;
  sequence?: string;
  networkPassphrase?: string;
}) {
  const sourceKp = Keypair.random();
  const destKp = Keypair.random();
  const issuerKp = Keypair.random();

  const destination = opts?.destination ?? destKp.publicKey();
  const assetCode = opts?.assetCode ?? 'AMAP';
  const assetIssuer = opts?.assetIssuer ?? issuerKp.publicKey();
  const amount = opts?.amount ?? '15000.0000000';
  const memo = opts?.memo ?? 'VENTA-001';
  const fee = opts?.fee ?? '100';
  const sequence = opts?.sequence ?? '1000';
  const networkPassphrase = opts?.networkPassphrase ?? Networks.TESTNET;

  const account = new Account(sourceKp.publicKey(), sequence);
  const tx = new TransactionBuilder(account, {
    fee,
    networkPassphrase,
  })
    .addOperation(
      Operation.payment({
        destination,
        asset: new Asset(assetCode, assetIssuer),
        amount,
      }),
    )
    .addMemo(Memo.text(memo))
    .setTimeout(300)
    .build();

  return {
    xdr: tx.toXDR(),
    expected: {
      destination,
      network: 'TESTNET' as const,
      memo,
      assetCode,
      assetIssuer,
      amountCents: Math.round(Number(amount) * 100),
      feeStroops: fee,
      sequence: String(BigInt(sequence) + 1n),
    },
  };
}

describe('Independent Client-Side XDR Verifier', () => {
  it('passes when XDR matches every reviewed field on TESTNET', () => {
    const { xdr, expected } = buildTestXdr();
    const res = verifyTransferXdr(xdr, expected);
    expect(res.isValid).toBe(true);
    expect(res.mismatches).toEqual([]);
    expect(res.decoded?.amountCents).toBe(1500000);
    expect(res.decoded?.assetCode).toBe('AMAP');
  });

  it('fails when destination is tampered', () => {
    const { xdr, expected } = buildTestXdr();
    const attackerDest = Keypair.random().publicKey();
    const res = verifyTransferXdr(xdr, { ...expected, destination: attackerDest });
    expect(res.isValid).toBe(false);
    expect(res.mismatches.some((m) => m.field === 'destination')).toBe(true);
  });

  it('fails when amount is tampered', () => {
    const { xdr, expected } = buildTestXdr({ amount: '20000.0000000' });
    const res = verifyTransferXdr(xdr, { ...expected, amountCents: 1500000 });
    expect(res.isValid).toBe(false);
    expect(res.mismatches.some((m) => m.field === 'amountCents')).toBe(true);
  });

  it('fails when memo is tampered', () => {
    const { xdr, expected } = buildTestXdr({ memo: 'OTRA-REF' });
    const res = verifyTransferXdr(xdr, { ...expected, memo: 'VENTA-001' });
    expect(res.isValid).toBe(false);
    expect(res.mismatches.some((m) => m.field === 'memo')).toBe(true);
  });

  it('fails when assetCode or assetIssuer is tampered', () => {
    const { xdr, expected } = buildTestXdr({ assetCode: 'FAKE' });
    const res = verifyTransferXdr(xdr, { ...expected, assetCode: 'AMAP' });
    expect(res.isValid).toBe(false);
    expect(res.mismatches.some((m) => m.field === 'assetCode')).toBe(true);
  });

  it('fails when network is not TESTNET', () => {
    const { xdr, expected } = buildTestXdr();
    const res = verifyTransferXdr(xdr, {
      ...expected,
      network: 'PUBLIC' as unknown as 'TESTNET',
    });
    expect(res.isValid).toBe(false);
    expect(res.mismatches.some((m) => m.field === 'network')).toBe(true);
  });
});

describe('Currency formatting & Practice receipt export watermark', () => {
  it('formats Colombian pesos accurately', () => {
    expect(formatPesos(8400000)).toBe('$84.000');
    expect(formatPesos(1500000)).toBe('$15.000');
    expect(formatPesos(600000)).toBe('$6.000');
    expect(formatPesos(0)).toBe('$0');
    expect(formatPesos(-600000)).toBe('-$6.000');
  });

  it('always embeds PRÁCTICA · Sin dinero real in practice receipt exports', () => {
    const exported = formatReceiptExport({
      env: 'practica',
      title: 'Venta confirmada',
      amountCents: 1500000,
      reference: 'VTA-001',
      timestampIso: '2026-12-19T18:00:00Z',
    });
    expect(exported).toContain(PRACTICE_BANNER_TEXT);
    expect(exported).toContain('$15.000');
  });
});

describe('WCAG AA Contrast >= 4.5:1 for both real and practica palettes', () => {
  for (const mode of ['real', 'practica'] as const) {
    it(`meets >= 4.5:1 contrast for all text/background pairs in ${mode} palette`, () => {
      const p = PALETTES[mode];
      expect(contrastRatio(p.text, p.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.text, p.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.text, p.surfaceAlt)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.textMuted, p.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.textMuted, p.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.primaryText, p.primary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.bannerText, p.bannerBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.danger, p.dangerBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.accent, p.surface)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe('Deep-link guard', () => {
  it('blocks test deep links from activating real mode', () => {
    const r1 = evaluateDeepLink('amapolas://pay?env=real&test=1', 'practica');
    expect(r1.allowed).toBe(false);

    const r2 = evaluateDeepLink('amapolas://test/charge?env=real', 'real');
    expect(r2.allowed).toBe(false);

    const r3 = evaluateDeepLink('amapolas://pay?env=real', 'practica');
    expect(r3.allowed).toBe(false);
  });

  it('allows practice deep links in practice mode', () => {
    const r = evaluateDeepLink('amapolas://charge?env=practica&ref=VTA-1', 'practica');
    expect(r.allowed).toBe(true);
  });
});

describe('API error envelope parsing & Demo Stellar keys', () => {
  it('parses nested backend { error: { code, message } } and top-level fallback', () => {
    expect(
      parseErrorEnvelope(
        {
          error: {
            code: 'REAL_PAYMENTS_DISABLED_IN_PILOT',
            message: 'Los pagos reales están deshabilitados.',
          },
        },
        403,
      ),
    ).toEqual({
      code: 'REAL_PAYMENTS_DISABLED_IN_PILOT',
      message: 'Los pagos reales están deshabilitados.',
    });

    expect(
      parseErrorEnvelope(
        { code: 'ENV_DISCREPANCY', message: 'Entorno distinto' },
        409,
      ),
    ).toEqual({
      code: 'ENV_DISCREPANCY',
      message: 'Entorno distinto',
    });
  });

  it('validates all demo contact Stellar Testnet public keys', () => {
    const demoKeys = [
      'GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPV6LY4UV2GL6VJGIQRXFDNMADI',
      'GCZJM35NKGVK47BB4SPBDV25477PZYIYPVVG453LPYFNXLS3FGHDXOCM',
      'GBA6NRWP7CWFX7KAF3YCP33OSGNKINXHTE6LMMKEV2VLYKIQKQOWKJHN',
    ];
    for (const key of demoKeys) {
      expect(StrKey.isValidEd25519PublicKey(key)).toBe(true);
    }
  });
});
