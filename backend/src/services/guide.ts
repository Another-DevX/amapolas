import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { AppError, type AppEnv } from '../types.js';

const execFileAsync = promisify(execFile);

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // ~2MB sanity cap for <=15s mobile clip

const FORBIDDEN_PATTERNS = [
  'confirm',
  'send',
  'sign',
  'switch_env',
  'login',
  'credentials',
  'operator',
  'submit_transfer',
  'logout',
];

function isForbiddenIdentifier(value: string): boolean {
  const lower = value.toLowerCase();
  return FORBIDDEN_PATTERNS.some((pattern) => lower.includes(pattern));
}

const GuideActionSchema = z.object({
  type: z.enum(['highlight', 'fill', 'explain', 'ask_clarification']),
  targetId: z.string().min(1).max(80).optional(),
  fillFields: z.record(z.string(), z.string()).optional(),
});

const GuideModelResponseSchema = z.object({
  reply: z.string().min(1).max(600),
  needsClarification: z.boolean().optional().default(false),
  actions: z.array(GuideActionSchema).max(3).optional().default([]),
});

export interface SafeGuideResponse {
  reply: string;
  transcript?: string;
  needsClarification: boolean;
  actions: Array<{
    type: 'highlight' | 'fill' | 'explain' | 'ask_clarification';
    targetId?: string;
    fillFields?: Record<string, string>;
  }>;
  source: 'ollama' | 'local_fallback';
  env: AppEnv;
}

export function sanitizeGuideResponse(
  raw: z.infer<typeof GuideModelResponseSchema>,
  env: AppEnv,
  source: 'ollama' | 'local_fallback',
  transcript?: string,
): SafeGuideResponse {
  const safeActions: SafeGuideResponse['actions'] = [];

  for (const action of raw.actions) {
    if (action.targetId && isForbiddenIdentifier(action.targetId)) {
      continue;
    }

    let safeFillFields: Record<string, string> | undefined;
    if (action.fillFields) {
      const filteredEntries = Object.entries(action.fillFields).filter(
        ([key]) => !isForbiddenIdentifier(key),
      );
      if (filteredEntries.length > 0) {
        safeFillFields = Object.fromEntries(filteredEntries);
      }
    }

    if (action.type === 'highlight' && !action.targetId) {
      continue;
    }
    if (action.type === 'fill' && !safeFillFields) {
      continue;
    }

    safeActions.push({
      type: action.type,
      ...(action.targetId ? { targetId: action.targetId } : {}),
      ...(safeFillFields ? { fillFields: safeFillFields } : {}),
    });
  }

  return {
    reply: raw.reply,
    ...(transcript ? { transcript } : {}),
    needsClarification: raw.needsClarification,
    actions: safeActions,
    source,
    env,
  };
}

export function buildLocalFallbackResponse(
  prompt: string,
  screen: string,
  env: AppEnv,
  transcript?: string,
): SafeGuideResponse {
  const lower = prompt.toLowerCase();
  const modeNote =
    env === 'practica'
      ? 'Estás en modo PRÁCTICA (sin dinero real).'
      : 'Estás en cuenta real (solo consulta en el piloto).';

  if (lower.includes('cobr') || lower.includes('venta') || lower.includes('qr')) {
    return {
      reply: `${modeNote} Para cobrar una venta, escribe el monto en el campo de cobro y genera el QR. La venta solo se confirma cuando llega el monto exacto.`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions: [{ type: 'highlight', targetId: 'charge_amount_input' }],
      source: 'local_fallback',
      env,
    };
  }

  if (lower.includes('apart') || lower.includes('bolsillo') || lower.includes('ahorr')) {
    return {
      reply: `${modeNote} Los apartados reservan una parte de tu saldo confirmado para que no la gastes por error. Puedes mover dinero entre tu saldo disponible y tus apartados cuando quieras.`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions: [{ type: 'highlight', targetId: 'pockets_section' }],
      source: 'local_fallback',
      env,
    };
  }

  if (lower.includes('envi') || lower.includes('pagar') || lower.includes('transfer')) {
    return {
      reply: `${modeNote} Para enviar, revisa siempre destinatario, monto y nota. Recuerda que yo nunca confirmo ni firmo envíos por ti; solo tú puedes confirmar.`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions: [{ type: 'highlight', targetId: 'transfer_amount_input' }],
      source: 'local_fallback',
      env,
    };
  }

  return {
    reply: `${modeNote} Estoy aquí para ayudarte en la pantalla "${screen}". Puedo explicarte cómo cobrar una venta, revisar tus apartados o llenar un campo de borrador si me lo pides.`,
    ...(transcript ? { transcript } : {}),
    needsClarification: false,
    actions: [{ type: 'explain' }],
    source: 'local_fallback',
    env,
  };
}

export async function transcribeAudioBuffer(
  audioBuffer: Buffer,
  originalFilename: string,
  config: AppConfig,
): Promise<string> {
  if (audioBuffer.length === 0) {
    throw new AppError(400, 'EMPTY_AUDIO', 'El audio está vacío.');
  }
  if (audioBuffer.length > MAX_AUDIO_BYTES) {
    throw new AppError(
      400,
      'AUDIO_TOO_LARGE',
      'El clip de audio supera el límite permitido de 15 segundos.',
    );
  }

  const id = crypto.randomUUID();
  const ext = path.extname(originalFilename || '.m4a') || '.m4a';
  const inputPath = path.join(os.tmpdir(), `amapolas-audio-${id}${ext}`);
  const wavPath = path.join(os.tmpdir(), `amapolas-audio-${id}.wav`);

  try {
    await fs.writeFile(inputPath, audioBuffer);

    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', inputPath, '-t', '15', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath],
      { timeout: 8000 },
    );

    const { stdout } = await execFileAsync(
      config.whisperBin,
      ['-m', config.whisperModel, '-f', wavPath, '-l', 'auto', '--no-timestamps'],
      { timeout: 12000 },
    );

    return stdout.trim();
  } finally {
    await Promise.allSettled([
      fs.unlink(inputPath),
      fs.unlink(wavPath),
    ]);
  }
}

export async function askGuide(params: {
  text: string;
  screen: string;
  env: AppEnv;
  config: AppConfig;
  transcript?: string;
}): Promise<SafeGuideResponse> {
  const { text, screen, env, config, transcript } = params;

  const systemPrompt = [
    'Eres la guía de Amapolas, una app financiera sencilla en español.',
    `Entorno actual: ${env === 'practica' ? 'PRÁCTICA (sin dinero real)' : 'REAL'}.`,
    `Pantalla actual: ${screen}.`,
    'Reglas estrictas:',
    '- Responde SIEMPRE en JSON válido con el esquema: {"reply": string, "needsClarification": boolean, "actions": [{"type": "highlight"|"fill"|"explain"|"ask_clarification", "targetId"?: string, "fillFields"?: Record<string,string>}]}.',
    '- NUNCA señales ni ejecutes acciones prohibidas: confirm, send, sign, switch_env, login, credentials, operator, submit_transfer, logout.',
    '- Ante importes dudosos u homónimos, pide aclaración (needsClarification: true).',
    '- Sé breve, clara y amable.',
  ].join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`${config.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.ollamaModel,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text },
        ],
      }),
    });

    if (!res.ok) {
      return buildLocalFallbackResponse(text, screen, env, transcript);
    }

    const data = (await res.json()) as { message?: { content?: string } };
    const content = data.message?.content;
    if (!content) {
      return buildLocalFallbackResponse(text, screen, env, transcript);
    }

    const parsedJson = JSON.parse(content) as unknown;
    const validated = GuideModelResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      return buildLocalFallbackResponse(text, screen, env, transcript);
    }

    return sanitizeGuideResponse(validated.data, env, 'ollama', transcript);
  } catch {
    return buildLocalFallbackResponse(text, screen, env, transcript);
  } finally {
    clearTimeout(timeout);
  }
}
