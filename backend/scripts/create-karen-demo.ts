import crypto from 'node:crypto';
import { Keypair, Networks, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';

// Disposable Testnet fixture, not Google OAuth or a recoverable personal wallet.
// The fixture's signer exists only in this CLI process and is never sent to the API.
const keypair = Keypair.random();
const randomId = crypto.randomUUID();
const baseUrl = 'http://127.0.0.1:3000';
const env = 'practica';

async function request(route: string, body?: unknown, userId?: string) {
  const result = await fetch(`${baseUrl}${route}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Env': env,
      ...(userId ? { 'X-User-Id': userId } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await result.json();
  if (!result.ok) throw new Error(`${route}: ${JSON.stringify(data)}`);
  return data;
}

const registered = await request('/auth/session', {
  googleSub: `demo-karen-${randomId}`,
  displayName: 'Karen (demo)',
  turnkeySuborgId: `demo-suborg-${randomId}`,
  turnkeyWalletId: `demo-wallet-${randomId}`,
  stellarPublicKey: keypair.publicKey(),
  env,
});

if (registered.needsTrustline && registered.trustlineXdr) {
  const tx = TransactionBuilder.fromXDR(registered.trustlineXdr, Networks.TESTNET);
  if (!(tx instanceof Transaction) || tx.source !== keypair.publicKey() ||
      tx.operations.length !== 2 ||
      !tx.operations.every((op) => op.type === 'changeTrust' &&
        (!op.source || op.source === keypair.publicKey()) &&
        'code' in op.line && ['AMAP', 'USDC'].includes(op.line.code) &&
        'issuer' in op.line && op.line.issuer === registered.user.assetIssuer)) {
    throw new Error('Unexpected Testnet trustline request; refusing to sign.');
  }
  tx.sign(keypair);
  await request('/wallet/activate', { signedTrustlineXdr: tx.toXDR() }, registered.user.id);
}

const summary = await request('/account/summary', undefined, registered.user.id);
console.log(JSON.stringify({
  persona: 'Karen',
  fictional: true,
  authentication: 'Disposable demo fixture — not a Google account',
  network: 'TESTNET',
  userId: registered.user.id,
  stellarPublicKey: keypair.publicKey(),
  availableBalanceCents: summary.availableBalanceCents,
  usdcBalance: summary.usdcBalance,
  note: 'Read-only demonstration fixture. The one-time signing key was not persisted.',
}, null, 2));
