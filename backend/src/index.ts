import { buildServer } from './server.js';

try {
  process.loadEnvFile?.();
} catch {
  // Optional backend/.env not present; continue with process.env defaults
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
