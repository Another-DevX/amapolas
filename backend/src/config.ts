import path from 'node:path';
import os from 'node:os';

export interface AppConfig {
  host: string;
  port: number;
  dbPath: string;
  operatorSecret: string;
  ollamaUrl: string;
  ollamaModel: string;
  whisperBin: string;
  whisperModel: string;
  enableFriendbot: boolean;
}

export function loadConfig(overrides?: Partial<AppConfig>): AppConfig {
  const home = os.homedir();
  const isProd = process.env.NODE_ENV === 'production';

  const operatorSecret =
    overrides?.operatorSecret ??
    process.env.OPERATOR_SECRET ??
    (isProd ? '' : 'pilot-operator-dev-secret');

  return {
    // Spec: "No publicar el servidor local ni Ollama" — bind strictly to 127.0.0.1
    host: '127.0.0.1',
    port: overrides?.port ?? Number(process.env.PORT ?? 3000),
    dbPath:
      overrides?.dbPath ??
      process.env.DB_PATH ??
      path.join(process.cwd(), 'data', 'amapolas.sqlite'),
    operatorSecret,
    ollamaUrl: overrides?.ollamaUrl ?? process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
    ollamaModel: overrides?.ollamaModel ?? process.env.OLLAMA_MODEL ?? 'qwen3.5:9b',
    whisperBin: overrides?.whisperBin ?? process.env.WHISPER_BIN ?? '/opt/homebrew/bin/whisper-cli',
    whisperModel:
      overrides?.whisperModel ??
      process.env.WHISPER_MODEL ??
      path.join(home, '.local', 'share', 'whisper.cpp', 'ggml-base.bin'),
    enableFriendbot:
      overrides?.enableFriendbot ?? process.env.ENABLE_FRIENDBOT !== 'false',
  };
}
