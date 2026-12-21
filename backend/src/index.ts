import path from 'node:path';
import { buildServer } from './server.js';

// Load the project root .env (where ElevenLabs onboarding stored the key) and any
// backend-specific .env. Missing files are fine; process env defaults still apply.
for (const envFile of [
  path.resolve(process.cwd(), '../.env'),
  path.resolve(process.cwd(), '.env'),
]) {
  try {
    process.loadEnvFile?.(envFile);
  } catch {
    // Optional env file not present; continue.
  }
}

async function main(): Promise<void> {
  const { app, config } = await buildServer();

  // Strictly bind to 127.0.0.1 (never expose local server or Ollama)
  await app.listen({ host: config.host, port: config.port });
  app.log.info(`Amapolas backend listening on http://${config.host}:${config.port}`);
}

main().catch((err) => {
  console.error('Failed to start Amapolas backend:', err);
  process.exit(1);
});
