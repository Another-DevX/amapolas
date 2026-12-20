import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  Account,
  Asset,
  BASE_FEE,
  FeeBumpTransaction,
  Keypair,
  Memo,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { buildServer, type ServerBundle } from '../src/server.js';
import {
  buildSponsoredFeeBump,
  getOrCreateFeeSponsorAccount,
} from '../src/services/stellarOnChain.js';

describe('Gas sponsorship via Stellar FeeBumpTransaction', () => {
  let bundle: ServerBundle;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    bundle = await buildServer({
      dbPath: ':memory:',
      operatorSecret: 'test-operator-secret',
      ollamaUrl: 'http://127.0.0.1:1',
      enableFriendbot: false,
    });
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  function buildSignedInnerTx() {
    const user = Keypair.random();
    const destination = Keypair.random();
    const issuer = Keypair.random();
    const inner = new TransactionBuilder(new Account(user.publicKey(), '1000'), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.payment({
          destination: destination.publicKey(),
          asset: new Asset('AMAP', issuer.publicKey()),
          amount: '150.00',
        }),
      )
      .addMemo(Memo.text('VENTA-TEST'))
      .setTimeout(60)
      .build();
    inner.sign(user);
    return { inner, user, destination };
  }

  it('wraps the user signed inner transaction with the backend sponsor as fee source', () => {
    const { inner, user, destination } = buildSignedInnerTx();
    const sponsored = buildSponsoredFeeBump(bundle.db, inner.toXDR());
    const sponsor = getOrCreateFeeSponsorAccount(bundle.db);

    expect(sponsored.sponsorPublicKey).toBe(sponsor.public_key);
    expect(sponsored.sponsorPublicKey).not.toBe(user.publicKey());
    expect(sponsored.innerTxHash).toBe(inner.hash().toString('hex'));

    const parsed = TransactionBuilder.fromXDR(sponsored.feeBumpXdr, Networks.TESTNET);
    expect(parsed).toBeInstanceOf(FeeBumpTransaction);
    const feeBump = parsed as FeeBumpTransaction;
    expect(feeBump.feeSource).toBe(sponsor.public_key);
    expect(feeBump.innerTransaction).toBeInstanceOf(Transaction);
    expect(feeBump.innerTransaction.source).toBe(user.publicKey());
    expect(feeBump.innerTransaction.signatures).toHaveLength(1);
    expect(feeBump.signatures).toHaveLength(1);
    expect(feeBump.innerTransaction.operations).toHaveLength(1);
    expect(feeBump.innerTransaction.memo.type).toBe('text');
    expect(feeBump.innerTransaction.memo.value?.toString()).toBe('VENTA-TEST');
    expect(feeBump.innerTransaction.operations[0]?.type).toBe('payment');
    const payment = feeBump.innerTransaction.operations[0];
    if (payment?.type === 'payment') {
      expect(payment.destination).toBe(destination.publicKey());
    }
    expect(sponsored.txHash).toBe(feeBump.hash().toString('hex'));
    expect(sponsored.txHash).not.toBe(sponsored.innerTxHash);
  });

  it('rejects unsigned inner transactions and fee bump envelopes as inner input', () => {
    const { inner, user } = buildSignedInnerTx();
    const unsigned = new TransactionBuilder(new Account(user.publicKey(), '1000'), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.payment({
          destination: user.publicKey(),
          asset: Asset.native(),
          amount: '1.00',
        }),
      )
      .setTimeout(60)
      .build();
    expect(() => buildSponsoredFeeBump(bundle.db, unsigned.toXDR())).toThrow(
      /firmada por la usuaria/,
    );

    const sponsored = buildSponsoredFeeBump(bundle.db, inner.toXDR());
    expect(() => buildSponsoredFeeBump(bundle.db, sponsored.feeBumpXdr)).toThrow(
      /transacciones Stellar estándar/,
    );
  });
});
