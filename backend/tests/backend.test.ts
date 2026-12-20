import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { buildServer, type ServerBundle } from '../src/server.js';
import { sanitizeGuideResponse } from '../src/services/guide.js';
import { getConfiguredExternalLlmProviders } from '../src/services/guide.js';

describe('Amapolas Backend Pilot Suite', () => {
  let bundle: ServerBundle;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    bundle = await buildServer({
      dbPath: ':memory:',
      operatorSecret: 'test-operator-secret',
      ollamaUrl: 'http://127.0.0.1:1', // unreachable port to test fast fallback
      enableFriendbot: false,
    });
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  async function createPracticeUser(
    googleSub = 'google-sub-ana',
    keypair = Keypair.random(),
  ) {
    const res = await bundle.app.inject({
      method: 'POST',
      url: '/auth/session',
      headers: { 'x-env': 'practica' },
      payload: {
        googleSub,
        displayName: 'Ana Flores',
        turnkeySuborgId: `suborg-${googleSub}`,
        turnkeyWalletId: `wallet-${googleSub}`,
        stellarPublicKey: keypair.publicKey(),
        env: 'practica',
      },
    });
    return { res, keypair, body: res.json() };
  }

  it('0. External LLM provider priority and OpenAI-compatible endpoint URLs are correct', () => {
    const prev = {
      vitest: process.env.VITEST,
      gemini: process.env.GEMINI_API_KEY,
      groq: process.env.GROQ_API_KEY,
      openai: process.env.OPENAI_API_KEY,
    };
    try {
      delete process.env.VITEST;
      process.env.GEMINI_API_KEY = 'gem-key';
      process.env.GROQ_API_KEY = 'groq-key';
      process.env.OPENAI_API_KEY = 'oa-key';
      const providers = getConfiguredExternalLlmProviders();
      expect(providers.map((p) => p.name)).toEqual(['gemini', 'groq', 'openai']);
      expect(providers[0]?.endpoint).toContain('/v1beta/models/gemini-2.5-flash:generateContent');
      expect(providers[1]?.endpoint).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(providers[2]?.endpoint).toBe('https://api.openai.com/v1/chat/completions');
      expect(providers[2]?.endpoint).not.toContain('/openai/v1');
    } finally {
      if (prev.vitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = prev.vitest;
      for (const [key, value] of [
        ['GEMINI_API_KEY', prev.gemini],
        ['GROQ_API_KEY', prev.groq],
        ['OPENAI_API_KEY', prev.openai],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('1. Auth session creation, re-login same G..., account mismatch (409), env discrepancy (409), real mode block (403)', async () => {
    const { res, keypair, body } = await createPracticeUser();
    expect(res.statusCode).toBe(201);
    expect(body.user.stellarPublicKey).toBe(keypair.publicKey());
    expect(body.summary.confirmedBalanceCents).toBe(8_400_000);
    expect(body.summary.availableBalanceCents).toBe(8_400_000);

    // Re-login returns same G... address
    const relogin = await bundle.app.inject({
      method: 'POST',
      url: '/auth/session',
      headers: { 'x-env': 'practica' },
      payload: {
        googleSub: 'google-sub-ana',
        displayName: 'Ana Flores',
        turnkeySuborgId: 'suborg-google-sub-ana',
        turnkeyWalletId: 'wallet-google-sub-ana',
        stellarPublicKey: keypair.publicKey(),
        env: 'practica',
      },
    });
    expect(relogin.statusCode).toBe(200);
    expect(relogin.json().user.id).toBe(body.user.id);
    expect(relogin.json().user.stellarPublicKey).toBe(keypair.publicKey());

    // Account mismatch: same googleSub trying to swap wallet -> 409
    const otherKp = Keypair.random();
    const swapWallet = await bundle.app.inject({
      method: 'POST',
      url: '/auth/session',
      headers: { 'x-env': 'practica' },
      payload: {
        googleSub: 'google-sub-ana',
        displayName: 'Ana Flores',
        turnkeySuborgId: 'suborg-google-sub-ana',
        turnkeyWalletId: 'wallet-other',
        stellarPublicKey: otherKp.publicKey(),
        env: 'practica',
      },
    });
    expect(swapWallet.statusCode).toBe(409);
    expect(swapWallet.json().error.code).toBe('ACCOUNT_MISMATCH');

    // Account mismatch: different googleSub trying to claim existing wallet -> 409
    const stealWallet = await bundle.app.inject({
      method: 'POST',
      url: '/auth/session',
      headers: { 'x-env': 'practica' },
      payload: {
        googleSub: 'google-sub-intruder',
        displayName: 'Intruder',
        turnkeySuborgId: 'suborg-intruder',
        turnkeyWalletId: 'wallet-intruder',
        stellarPublicKey: keypair.publicKey(),
        env: 'practica',
      },
    });
    expect(stealWallet.statusCode).toBe(409);
    expect(stealWallet.json().error.code).toBe('ACCOUNT_MISMATCH');

    // Env discrepancy: practice user calling with X-Env: real -> 409
    const envMismatch = await bundle.app.inject({
      method: 'GET',
      url: '/account/summary',
      headers: {
        'x-env': 'real',
        'x-user-id': body.user.id,
      },
    });
    expect(envMismatch.statusCode).toBe(409);
    expect(envMismatch.json().error.code).toBe('ENV_DISCREPANCY');

    // Real mode payment block -> 403
    const realCharge = await bundle.app.inject({
      method: 'POST',
      url: '/charges',
      headers: {
        'x-env': 'real',
        'x-user-id': body.user.id,
      },
      payload: { amountCents: 1_500_000 },
    });
    expect(realCharge.statusCode).toBe(403);
    expect(realCharge.json().error.code).toBe('REAL_PAYMENTS_DISABLED_IN_PILOT');

    // Real mode pocket creation block -> 403
    const realPocket = await bundle.app.inject({
      method: 'POST',
      url: '/pockets',
      headers: {
        'x-env': 'real',
        'x-user-id': body.user.id,
      },
      payload: { name: 'Arriendo' },
    });
    expect(realPocket.statusCode).toBe(403);
    expect(realPocket.json().error.code).toBe('REAL_PAYMENTS_DISABLED_IN_PILOT');
  });

  it('2. Exact $15.000 sale -> CONFIRMED; underpaid $10.000 -> UNDERPAID; deduplication by (tx_hash, op_index)', async () => {
    const { body: auth } = await createPracticeUser();
    const userId = auth.user.id as string;

    // Create $15.000 (1,500,000 cents) charge
    const createCharge = await bundle.app.inject({
      method: 'POST',
      url: '/charges',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { amountCents: 1_500_000, note: 'Ramo de flores' },
    });
    expect(createCharge.statusCode).toBe(201);
    const charge = createCharge.json();
    expect(charge.status).toBe('PENDING');

    // Operator triggers exact payment
    const txHash = 'a'.repeat(64);
    const trigger1 = await bundle.app.inject({
      method: 'POST',
      url: '/operator/trigger-test-payment',
      headers: { 'x-operator-secret': 'test-operator-secret' },
      payload: { chargeId: charge.id, amountCents: 1_500_000, txHash, opIndex: 0 },
    });
    expect(trigger1.statusCode).toBe(200);
    expect(trigger1.json().charge.status).toBe('CONFIRMED');
    expect(trigger1.json().deduplicated).toBe(false);

    // Duplicate trigger with same (txHash, opIndex) must deduplicate and not double-credit
    const triggerDup = await bundle.app.inject({
      method: 'POST',
      url: '/operator/trigger-test-payment',
      headers: { 'x-operator-secret': 'test-operator-secret' },
      payload: { chargeId: charge.id, amountCents: 1_500_000, txHash, opIndex: 0 },
    });
    expect(triggerDup.statusCode).toBe(200);
    expect(triggerDup.json().deduplicated).toBe(true);

    const summaryAfterExact = await bundle.app.inject({
      method: 'GET',
      url: '/account/summary',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(summaryAfterExact.json().confirmedBalanceCents).toBe(8_400_000 + 1_500_000);

    // Underpaid $10.000 on a $15.000 charge -> UNDERPAID (never CONFIRMED)
    const charge2Res = await bundle.app.inject({
      method: 'POST',
      url: '/charges',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { amountCents: 1_500_000 },
    });
    const charge2 = charge2Res.json();

    const underpay = await bundle.app.inject({
      method: 'POST',
      url: '/operator/trigger-test-payment',
      headers: { 'x-operator-secret': 'test-operator-secret' },
      payload: {
        chargeId: charge2.id,
        amountCents: 1_000_000,
        txHash: 'b'.repeat(64),
        opIndex: 0,
      },
    });
    expect(underpay.statusCode).toBe(200);
    expect(underpay.json().charge.status).toBe('UNDERPAID');
    expect(underpay.json().charge.receivedAmountCents).toBe(1_000_000);

    const checkCharge2 = await bundle.app.inject({
      method: 'GET',
      url: `/charges/${charge2.id}`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(checkCharge2.json().status).toBe('UNDERPAID');
  });

  it('3. Transfer build-xdr (valid Testnet XDR), submit with simulated timeout + recovery & retry without double deduction', async () => {
    const { keypair, body: auth } = await createPracticeUser();
    const userId = auth.user.id as string;
    const recipient = Keypair.random();
    const idempotencyKey = 'tx-demo-001';

    // Build XDR for $10.000 (1,000,000 cents)
    const buildRes = await bundle.app.inject({
      method: 'POST',
      url: '/transfers/build-xdr',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: {
        idempotencyKey,
        destination: recipient.publicKey(),
        recipientName: 'María Proveedora',
        amountCents: 1_000_000,
        memo: 'PAGO-FLORES',
      },
    });
    expect(buildRes.statusCode).toBe(201);
    const built = buildRes.json();
    expect(built.network).toBe('TESTNET');
    expect(built.assetCode).toBe('AMAP');

    // Verify pending reservation reduced available balance immediately
    const midSummary = await bundle.app.inject({
      method: 'GET',
      url: '/account/summary',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(midSummary.json().pendingReservationsCents).toBe(1_000_000);
    expect(midSummary.json().availableBalanceCents).toBe(7_400_000);

    // Client signs the XDR with user's keypair (backend NEVER signs)
    const tx = TransactionBuilder.fromXDR(built.xdr, Networks.TESTNET);
    tx.sign(keypair);
    const signedXdr = tx.toXDR();

    // Submit with simulated timeout
    const submitTimeout = await bundle.app.inject({
      method: 'POST',
      url: '/transfers/submit',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { idempotencyKey, signedXdr, simulateTimeout: true },
    });
    expect(submitTimeout.statusCode).toBe(202);
    expect(submitTimeout.json().status).toBe('TIMEOUT_PENDING');

    // Recover attempt via GET /transfers/:idempotencyKey -> settles TIMEOUT_PENDING cleanly to CONFIRMED
    const recovered = await bundle.app.inject({
      method: 'GET',
      url: `/transfers/${idempotencyKey}`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(recovered.statusCode).toBe(200);
    expect(recovered.json().status).toBe('CONFIRMED');
    expect(recovered.json().txHash).toBeTruthy();

    // Second GET /transfers/:idempotencyKey must remain CONFIRMED and never double-deduct
    const recoveredAgain = await bundle.app.inject({
      method: 'GET',
      url: `/transfers/${idempotencyKey}`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(recoveredAgain.statusCode).toBe(200);
    expect(recoveredAgain.json().status).toBe('CONFIRMED');

    // Retry same submission -> idempotent, no double deduction
    const submitRetry = await bundle.app.inject({
      method: 'POST',
      url: '/transfers/submit',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { idempotencyKey, signedXdr, simulateTimeout: false },
    });
    expect(submitRetry.statusCode).toBe(200);
    expect(submitRetry.json().deduplicated).toBe(true);

    const finalSummary = await bundle.app.inject({
      method: 'GET',
      url: '/account/summary',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(finalSummary.json().confirmedBalanceCents).toBe(7_400_000);
    expect(finalSummary.json().pendingReservationsCents).toBe(0);
    expect(finalSummary.json().availableBalanceCents).toBe(7_400_000);
  });

  it('3b. Releasing an unsigned BUILT attempt frees reserved funds and is idempotent', async () => {
    const { body: auth } = await createPracticeUser();
    const userId = auth.user.id as string;
    const recipient = Keypair.random();
    const key = 'tx-release-001';

    const buildRes = await bundle.app.inject({
      method: 'POST',
      url: '/transfers/build-xdr',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: {
        idempotencyKey: key,
        destination: recipient.publicKey(),
        recipientName: 'María Proveedora',
        amountCents: 1_500_000,
        memo: 'RELEASE-TEST',
      },
    });
    expect(buildRes.statusCode).toBe(201);

    const afterBuild = await bundle.app.inject({
      method: 'GET',
      url: '/account/summary',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(afterBuild.json().pendingReservationsCents).toBe(1_500_000);
    expect(afterBuild.json().availableBalanceCents).toBe(6_900_000);

    const release = await bundle.app.inject({
      method: 'POST',
      url: `/transfers/${key}/release`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(release.statusCode).toBe(200);
    expect(release.json().released).toBe(true);

    const restored = await bundle.app.inject({
      method: 'GET',
      url: '/account/summary',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(restored.json().pendingReservationsCents).toBe(0);
    expect(restored.json().availableBalanceCents).toBe(8_400_000);

    const releaseAgain = await bundle.app.inject({
      method: 'POST',
      url: `/transfers/${key}/release`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(releaseAgain.statusCode).toBe(200);
    expect(releaseAgain.json().released).toBe(true);
  });

  it('4. Accounting math: $84.000 confirmed, deposit $6.000 to pocket -> $78.000 available; cannot overspend', async () => {
    const { body: auth } = await createPracticeUser();
    const userId = auth.user.id as string;

    const createPocket = await bundle.app.inject({
      method: 'POST',
      url: '/pockets',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { name: 'Arriendo' },
    });
    expect(createPocket.statusCode).toBe(201);
    const pocketId = createPocket.json().pocket.id as string;

    // Deposit $6.000 (600,000 cents)
    const deposit = await bundle.app.inject({
      method: 'POST',
      url: `/pockets/${pocketId}/deposit`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { amountCents: 600_000 },
    });
    expect(deposit.statusCode).toBe(200);
    expect(deposit.json().summary.confirmedBalanceCents).toBe(8_400_000);
    expect(deposit.json().summary.pocketsTotalCents).toBe(600_000);
    expect(deposit.json().summary.availableBalanceCents).toBe(7_800_000);

    // Attempt to overspend available balance ($80.000 > $78.000) -> 400
    const overspend = await bundle.app.inject({
      method: 'POST',
      url: '/transfers/build-xdr',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: {
        idempotencyKey: 'tx-overspend',
        destination: Keypair.random().publicKey(),
        amountCents: 8_000_000,
        memo: 'TOO-MUCH',
      },
    });
    expect(overspend.statusCode).toBe(400);
    expect(overspend.json().error.code).toBe('INSUFFICIENT_AVAILABLE_BALANCE');
  });

  it('5. MockRamp simulated flow (quote -> order -> advance -> completed receipt)', async () => {
    const { body: auth } = await createPracticeUser();
    const userId = auth.user.id as string;

    const quote = await bundle.app.inject({
      method: 'POST',
      url: '/mockramp/quotes',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { direction: 'CASH_OUT', amountCents: 2_000_000 },
    });
    expect(quote.statusCode).toBe(200);
    expect(quote.json().simulated).toBe(true);

    const orderRes = await bundle.app.inject({
      method: 'POST',
      url: '/mockramp/orders',
      headers: { 'x-env': 'practica', 'x-user-id': userId },
      payload: { direction: 'CASH_OUT', amountCents: 2_000_000 },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderId = orderRes.json().id as string;
    expect(orderRes.json().status).toBe('QUOTED');

    // Advance through PENDING_VERIFICATION -> READY_FOR_PICKUP -> COMPLETED
    const s1 = await bundle.app.inject({
      method: 'POST',
      url: `/mockramp/orders/${orderId}/advance`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(s1.json().status).toBe('PENDING_VERIFICATION');

    const s2 = await bundle.app.inject({
      method: 'POST',
      url: `/mockramp/orders/${orderId}/advance`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(s2.json().status).toBe('READY_FOR_PICKUP');

    const s3 = await bundle.app.inject({
      method: 'POST',
      url: `/mockramp/orders/${orderId}/advance`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(s3.json().status).toBe('COMPLETED');

    const fetched = await bundle.app.inject({
      method: 'GET',
      url: `/mockramp/orders/${orderId}`,
      headers: { 'x-env': 'practica', 'x-user-id': userId },
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().status).toBe('COMPLETED');
  });

  it('6. Guide safety filter strips forbidden targets and gracefully falls back when Ollama is unreachable', async () => {
    const sanitized = sanitizeGuideResponse(
      {
        reply: 'Aquí tienes ayuda.',
        needsClarification: false,
        actions: [
          { type: 'highlight', targetId: 'confirm_send' },
          { type: 'highlight', targetId: 'login_google' },
          { type: 'highlight', targetId: 'switch_env_button' },
          {
            type: 'fill',
            fillFields: {
              amount: '15000',
              operator_secret: 'nope',
            },
          },
        ],
      },
      'practica',
      'ollama',
    );

    expect(sanitized.actions).toHaveLength(1);
    expect(sanitized.actions[0]?.type).toBe('fill');
    expect(sanitized.actions[0]?.fillFields).toEqual({ amount: '15000' });

    // Unreachable Ollama -> graceful local_fallback with navigate + suggestedReplies
    const askRes = await bundle.app.inject({
      method: 'POST',
      url: '/guide/ask',
      headers: { 'x-env': 'practica' },
      payload: {
        text: '¿Cómo cobro una venta?',
        screen: 'home',
        practiceMode: true,
        history: [
          { role: 'assistant', content: '¡Hola! ¿Qué quieres practicar hoy?' },
        ],
      },
    });
    expect(askRes.statusCode).toBe(200);
    const guide = askRes.json();
    expect(guide.source).toBe('local_fallback');
    expect(guide.env).toBe('practica');
    expect(guide.reply).toContain('PRÁCTICA');
    expect(guide.actions).toEqual(
      expect.arrayContaining([
        { type: 'navigate', route: '/(app)/charge' },
        { type: 'highlight', targetId: 'charge_amount_input' },
      ]),
    );
    expect(Array.isArray(guide.suggestedReplies)).toBe(true);
    expect(guide.suggestedReplies.length).toBeGreaterThan(0);

    // Whitelisted navigate + suggestedReplies preserved by sanitizer
    const navSanitized = sanitizeGuideResponse(
      {
        reply: 'Vamos a cobros.',
        needsClarification: false,
        actions: [
          { type: 'navigate', route: '/(app)/charge' },
          { type: 'navigate', route: '/(auth)/login' as unknown as '/(app)/charge' },
        ],
        suggestedReplies: ['Cobrar 15 mil', 'Generar QR'],
      },
      'practica',
      'ollama',
    );
    expect(navSanitized.actions).toEqual([{ type: 'navigate', route: '/(app)/charge' }]);
    expect(navSanitized.suggestedReplies).toEqual(['Cobrar 15 mil', 'Generar QR']);
  });
});
