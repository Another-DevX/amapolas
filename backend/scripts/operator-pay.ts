import { loadConfig } from '../src/config.js';

async function main(): Promise<void> {
  const [, , chargeId, amountArg] = process.argv;

  if (!chargeId) {
    console.error('Uso: npm run operator:pay -- <chargeId> [amountCents]');
    process.exit(1);
  }

  const config = loadConfig();
  const baseUrl = `http://${config.host}:${config.port}`;

  const payload: Record<string, unknown> = {
    chargeId,
    payerName: 'Cliente demo (operador)',
  };

  if (amountArg !== undefined) {
    const amountCents = Number(amountArg);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      console.error('amountCents debe ser un entero positivo (ej. 1500000 para $15.000).');
      process.exit(1);
    }
    payload.amountCents = amountCents;
  }

  const res = await fetch(`${baseUrl}/operator/trigger-test-payment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Operator-Secret': config.operatorSecret,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error('Error al disparar pago de prueba:', JSON.stringify(data, null, 2));
    process.exit(1);
  }

  console.log('Pago de prueba procesado:', JSON.stringify(data, null, 2));
}

main().catch((err) => {
  console.error('Error de conexión con el backend local:', err);
  process.exit(1);
});
