import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { isElevenLabsTtsConfigured, synthesizeElevenLabsSpanish } from './elevenLabsTts.js';
import {
  clearPrerecordedGuideAudioCache,
  getPrerecordedGuideAudio,
} from './prerecordedGuideAudio.js';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { AppError, type AppEnv } from '../types.js';

const execFileAsync = promisify(execFile);

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // ~2MB sanity cap for <=15s mobile clip
const MAX_TTS_CACHE_ENTRIES = 80;
const QWEN_TTS_URL = process.env.QWEN_TTS_URL || 'http://127.0.0.1:8765';
const DEFAULT_EDGE_VOICE = 'es-CO-SalomeNeural';

const WHISPER_HALLUCINATION_PHRASES = [
  'gracias por ver',
  'subtítulos',
  'subtitulos',
  'amara.org',
  'suscríbete',
  'suscribete',
  'música',
  'musica',
  'silencio',
];

const ttsCache = new Map<string, Buffer>();

export function cleanTextForSpeech(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[*_#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanGuideReplyText(text: string): string {
  return cleanTextForSpeech(text)
    .replace(/[¡!]+/g, '')
    .replace(/\s+([.,?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeWhisperTranscript(raw: string): string {
  const withoutTags = raw
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!withoutTags) {
    return '';
  }

  // Strip punctuation-only noise
  const alphaNum = withoutTags.replace(/[^\p{L}\p{N}]/gu, '');
  if (!alphaNum) {
    return '';
  }

  const lower = withoutTags.toLowerCase();
  if (
    lower.length <= 80 &&
    WHISPER_HALLUCINATION_PHRASES.some((phrase) => lower.includes(phrase))
  ) {
    return '';
  }

  return withoutTags;
}

export const ALLOWED_GUIDE_ROUTES = [
  '/(app)',
  '/(app)/charge',
  '/(app)/send',
  '/(app)/pockets',
  '/(app)/history',
  '/(app)/cash',
] as const;

export type AllowedGuideRoute = (typeof ALLOWED_GUIDE_ROUTES)[number];

const ALLOWED_GUIDE_ROUTE_SET = new Set<string>(ALLOWED_GUIDE_ROUTES);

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

export const GuideHistoryTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(600),
});

export type GuideHistoryTurn = z.infer<typeof GuideHistoryTurnSchema>;

export const GuideActionSchema = z.object({
  type: z.enum(['highlight', 'fill', 'navigate', 'explain', 'ask_clarification']),
  targetId: z.string().min(1).max(80).optional(),
  fillFields: z.record(z.string(), z.string()).optional(),
  route: z.enum(ALLOWED_GUIDE_ROUTES).optional(),
});

export const GuideModelResponseSchema = z.object({
  reply: z.string().min(1).max(600),
  needsClarification: z.boolean().optional().default(false),
  actions: z.array(GuideActionSchema).max(3).optional().default([]),
  suggestedReplies: z.array(z.string().min(1).max(60)).max(3).optional().default([]),
});

export interface SafeGuideAction {
  type: 'highlight' | 'fill' | 'navigate' | 'explain' | 'ask_clarification';
  targetId?: string;
  fillFields?: Record<string, string>;
  route?: AllowedGuideRoute;
}

export interface SafeGuideResponse {
  reply: string;
  transcript?: string;
  needsClarification: boolean;
  actions: SafeGuideAction[];
  suggestedReplies: string[];
  source: 'ollama' | 'local_fallback';
  env: AppEnv;
}

export function sanitizeGuideResponse(
  raw: z.input<typeof GuideModelResponseSchema>,
  env: AppEnv,
  source: 'ollama' | 'local_fallback',
  transcript?: string,
): SafeGuideResponse {
  const safeActions: SafeGuideAction[] = [];

  for (const action of raw.actions ?? []) {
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
    if (action.type === 'navigate') {
      if (!action.route || !ALLOWED_GUIDE_ROUTE_SET.has(action.route)) {
        continue;
      }
      safeActions.push({
        type: 'navigate',
        route: action.route,
      });
      continue;
    }

    safeActions.push({
      type: action.type,
      ...(action.targetId ? { targetId: action.targetId } : {}),
      ...(safeFillFields ? { fillFields: safeFillFields } : {}),
    });
  }

  const safeSuggestedReplies = (raw.suggestedReplies ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 60)
    .slice(0, 3);

  return {
    reply: cleanGuideReplyText(raw.reply),
    ...(transcript ? { transcript } : {}),
    needsClarification: raw.needsClarification ?? false,
    actions: safeActions,
    suggestedReplies: safeSuggestedReplies,
    source,
    env,
  };
}

export function buildLocalFallbackResponse(
  prompt: string,
  screen: string,
  env: AppEnv,
  transcript?: string,
  practiceMode = false,
): SafeGuideResponse {
  const lower = prompt.toLowerCase();
  const modeNote =
    env === 'practica'
      ? 'Estás en modo PRÁCTICA (sin dinero real).'
      : 'Estás en tu cuenta Amapolas.';

  if (lower.includes('cobr') || lower.includes('venta') || lower.includes('qr')) {
    const actions: SafeGuideAction[] =
      screen !== 'charge'
        ? [
            { type: 'navigate', route: '/(app)/charge' },
            { type: 'highlight', targetId: 'charge_amount_input' },
          ]
        : [{ type: 'highlight', targetId: 'charge_amount_input' }];

    return {
      reply: practiceMode
        ? `${modeNote} Vamos a practicar un cobro con QR. Escribe el monto en el campo resaltado, ¿qué valor quieres cobrar de prueba?`
        : `${modeNote} Para cobrar una venta, escribe el monto en el campo de cobro y genera el QR. ¿Quieres probar con un monto de ejemplo?`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions,
      suggestedReplies: ['Cobrar 15 mil', 'Generar QR', 'Practicar apartados'],
      source: 'local_fallback',
      env,
    };
  }

  if (lower.includes('apart') || lower.includes('bolsillo') || lower.includes('ahorr')) {
    const actions: SafeGuideAction[] =
      screen !== 'pockets'
        ? [
            { type: 'navigate', route: '/(app)/pockets' },
            { type: 'highlight', targetId: 'pocket_list' },
          ]
        : [{ type: 'highlight', targetId: 'pocket_list' }];

    return {
      reply: practiceMode
        ? `${modeNote} Los apartados protegen parte de tu saldo para gastos fijos. ¿Quieres crear un apartado nuevo o mover saldo a uno existente?`
        : `${modeNote} Los apartados reservan una parte de tu saldo confirmado para que no la gastes por error. ¿Te muestro cómo apartar un monto?`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions,
      suggestedReplies: ['Crear apartado', 'Practicar cobro', 'Ver movimientos'],
      source: 'local_fallback',
      env,
    };
  }

  if (lower.includes('envi') || lower.includes('pagar') || lower.includes('transfer')) {
    const actions: SafeGuideAction[] =
      screen !== 'send'
        ? [
            { type: 'navigate', route: '/(app)/send' },
            { type: 'highlight', targetId: 'transfer_amount_input' },
          ]
        : [{ type: 'highlight', targetId: 'transfer_amount_input' }];

    return {
      reply: practiceMode
        ? `${modeNote} Vamos a preparar un envío de prueba sin confirmar nada todavía. ¿A quién y cuánto quieres enviar?`
        : `${modeNote} Para enviar, revisa siempre destinatario, monto y nota. Yo nunca confirmo ni firmo envíos por ti; solo tú puedes confirmar.`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions,
      suggestedReplies: ['Enviar 10 mil', 'Practicar cobro', 'Volver al inicio'],
      source: 'local_fallback',
      env,
    };
  }

  if (lower.includes('movimient') || lower.includes('historial') || lower.includes('recibo')) {
    const actions: SafeGuideAction[] =
      screen !== 'history'
        ? [{ type: 'navigate', route: '/(app)/history' }]
        : [{ type: 'explain' }];

    return {
      reply: `${modeNote} Aquí puedes revisar tus cobros, envíos y recibos recientes. ¿Quieres practicar un cobro o revisar tus apartados?`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions,
      suggestedReplies: ['Practicar cobro', 'Ver apartados', 'Volver al inicio'],
      source: 'local_fallback',
      env,
    };
  }

  if (lower.includes('efectiv') || lower.includes('retir') || lower.includes('consign')) {
    const actions: SafeGuideAction[] =
      screen !== 'cash'
        ? [{ type: 'navigate', route: '/(app)/cash' }]
        : [{ type: 'explain' }];

    return {
      reply: `${modeNote} En la sección de efectivo puedes simular retiros o ingresos paso a paso. ¿Quieres ver cómo funciona un retiro de prueba?`,
      ...(transcript ? { transcript } : {}),
      needsClarification: false,
      actions,
      suggestedReplies: ['Simular retiro', 'Practicar cobro', 'Volver al inicio'],
      source: 'local_fallback',
      env,
    };
  }

  return {
    reply: `${modeNote} Estoy aquí para guiarte en la pantalla "${screen}". ¿Quieres practicar cómo cobrar una venta, enviar dinero o crear un apartado?`,
    ...(transcript ? { transcript } : {}),
    needsClarification: false,
    actions: [{ type: 'explain' }],
    suggestedReplies: ['Practicar cobro', 'Cómo apartar', 'Cómo enviar'],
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
      [
        '-y',
        '-i',
        inputPath,
        '-t',
        '15',
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-c:a',
        'pcm_s16le',
        wavPath,
      ],
      { timeout: 10000 },
    );

    const { stdout } = await execFileAsync(
      config.whisperBin,
      ['-m', config.whisperModel, '-f', wavPath, '-l', 'es', '-nt'],
      { timeout: 15000 },
    );

    return sanitizeWhisperTranscript(stdout);
  } catch (err) {
    console.error('[whisper]', err);
    throw err;
  } finally {
    await Promise.allSettled([fs.unlink(inputPath), fs.unlink(wavPath)]);
  }
}

export async function askGuide(params: {
  text: string;
  screen: string;
  env: AppEnv;
  config: AppConfig;
  transcript?: string;
  history?: GuideHistoryTurn[];
  practiceMode?: boolean;
  allowedTargets?: string[];
  allowedFields?: string[];
}): Promise<SafeGuideResponse> {
  const {
    text,
    screen,
    env,
    config,
    transcript,
    history = [],
    practiceMode = false,
    allowedTargets,
    allowedFields,
  } = params;

  const targetsLine =
    allowedTargets && allowedTargets.length > 0
      ? `Objetivos válidos para highlight (targetId): ${allowedTargets.join(', ')}.`
      : 'Objetivos comunes para highlight (targetId): charge_amount_input, pocket_list, transfer_amount_input, recipient_input, note_input.';

  const fieldsLine =
    allowedFields && allowedFields.length > 0
      ? `Campos válidos para fill (fillFields): ${allowedFields.join(', ')}.`
      : 'Campos comunes para fill (fillFields): amount, note, recipient, pocketName.';

  const practiceInstructions = practiceMode
    ? [
        'MODO TUTOR DE PRÁCTICA ACTIVO:',
        '- Eres una tutora de voz colombiana cálida, serena y clara que guía paso a paso por Amapolas.',
        '- NUNCA uses emojis. NUNCA uses signos de exclamación (¡ ni !).',
        '- Mantén "reply" en 1 sola frase corta y cálida (máximo 16 palabras), pensada para escucharse rápido por voz, SIN markdown ni listas.',
        '- Mueve el foco visual con "highlight" y navega con "navigate" cuando el usuario quiera practicar un flujo:',
        '  * cobrar / venta / QR -> route "/(app)/charge"',
        '  * enviar / pagar / transferir -> route "/(app)/send"',
        '  * apartar / bolsillo / ahorrar -> route "/(app)/pockets"',
        '  * movimientos / historial -> route "/(app)/history"',
        '  * efectivo / retirar -> route "/(app)/cash"',
        '  * inicio / saldo -> route "/(app)"',
        '- Si el usuario pide llenar un monto o dato de prueba, usa "fill" solo con campos permitidos.',
        '- Incluye SIEMPRE 2 o 3 opciones cortas en "suggestedReplies" y termina "reply" con una pregunta breve para continuar.',
      ]
    : [
        'Eres la guía de voz de Amapolas, una app financiera sencilla en español colombiano, cálida, serena y clara.',
        '- NUNCA uses emojis. NUNCA uses signos de exclamación (¡ ni !).',
        '- Mantén "reply" en máximo 2 frases cortas (menos de 28 palabras en total), natural para voz, SIN markdown ni asteriscos.',
        '- Usa "highlight" para señalar campos, "navigate" para llevar a una pantalla permitida si el usuario lo pide, y sugiere 2 o 3 respuestas cortas en "suggestedReplies".',
      ];

  const systemPrompt = [
    ...practiceInstructions,
    `Entorno actual: ${env === 'practica' ? 'PRÁCTICA (sin dinero real)' : 'REAL'}.`,
    `Pantalla actual: ${screen}.`,
    `Rutas permitidas para navigate (route): ${ALLOWED_GUIDE_ROUTES.join(', ')}.`,
    targetsLine,
    fieldsLine,
    'Reglas estrictas:',
    '- Responde SIEMPRE en JSON válido con el esquema exacto: {"reply": string, "needsClarification": boolean, "actions": [{"type": "highlight"|"fill"|"navigate"|"explain"|"ask_clarification", "targetId"?: string, "fillFields"?: Record<string,string>, "route"?: string}], "suggestedReplies": string[]}.',
    '- NUNCA señales ni ejecutes acciones prohibidas: confirm, send, sign, switch_env, login, credentials, operator, submit_transfer, logout.',
    '- Ante importes dudosos u homónimos, pide aclaración (needsClarification: true).',
  ].join('\n');

  const recentHistory = history.slice(-6).map((turn) => ({
    role: turn.role,
    content: turn.content,
  }));

  const externalResult = await callFastExternalLlm({
    systemPrompt,
    history: recentHistory,
    text,
    env,
    transcript,
  });
  if (externalResult) {
    return externalResult;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(`${config.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.ollamaModel,
        stream: false,
        think: false,
        format: 'json',
        messages: [
          { role: 'system', content: systemPrompt },
          ...recentHistory,
          { role: 'user', content: text },
        ],
      }),
    });

    if (!res.ok) {
      console.error('[ollama] non-OK response:', res.status);
      return buildLocalFallbackResponse(text, screen, env, transcript, practiceMode);
    }

    const data = (await res.json()) as { message?: { content?: string } };
    const content = data.message?.content;
    if (!content) {
      console.error('[ollama] empty content in response');
      return buildLocalFallbackResponse(text, screen, env, transcript, practiceMode);
    }

    const parsedJson = JSON.parse(content) as unknown;
    const validated = GuideModelResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      console.error('[ollama] schema validation failed:', validated.error.issues);
      return buildLocalFallbackResponse(text, screen, env, transcript, practiceMode);
    }

    return sanitizeGuideResponse(validated.data, env, 'ollama', transcript);
  } catch (err) {
    console.error('[ollama]', err);
    return buildLocalFallbackResponse(text, screen, env, transcript, practiceMode);
  } finally {
    clearTimeout(timeout);
  }
}

interface ExternalLlmProvider {
  name: 'gemini' | 'groq' | 'openai';
  endpoint: string;
  apiKey: string;
  model: string;
}

/**
 * Ordered list of optional external reasoning providers.
 * Priority: Gemini -> Groq -> OpenAI. Empty when none are configured.
 */
export function getConfiguredExternalLlmProviders(): ExternalLlmProvider[] {
  if (process.env.VITEST === 'true') {
    return [];
  }

  const providers: ExternalLlmProvider[] = [];
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
    providers.push({
      name: 'gemini',
      endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      apiKey: geminiKey,
      model,
    });
  }
  if (groqKey) {
    providers.push({
      name: 'groq',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      model: process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
    });
  }
  if (openaiKey) {
    providers.push({
      name: 'openai',
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey: openaiKey,
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    });
  }

  return providers;
}

async function requestExternalProvider(
  provider: ExternalLlmProvider,
  params: {
    systemPrompt: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    text: string;
  },
  signal: AbortSignal,
): Promise<string | null> {
  if (provider.name === 'gemini') {
    const contents = [
      ...params.history.map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      })),
      { role: 'user', parts: [{ text: params.text }] },
    ];
    const res = await fetch(provider.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.4,
          maxOutputTokens: 320,
        },
      }),
    });
    if (!res.ok) {
      console.error(`[external-llm:${provider.name}] HTTP`, res.status);
      return null;
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
  }

  const res = await fetch(provider.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
    },
    signal,
    body: JSON.stringify({
      model: provider.model,
      response_format: { type: 'json_object' },
      temperature: 0.4,
      max_tokens: 320,
      messages: [
        { role: 'system', content: params.systemPrompt },
        ...params.history,
        { role: 'user', content: params.text },
      ],
    }),
  });
  if (!res.ok) {
    console.error(`[external-llm:${provider.name}] HTTP`, res.status);
    return null;
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content ?? null;
}

async function callFastExternalLlm(params: {
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  text: string;
  env: AppEnv;
  transcript?: string;
}): Promise<SafeGuideResponse | null> {
  const providers = getConfiguredExternalLlmProviders();
  if (providers.length === 0) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    for (const provider of providers) {
      try {
        const rawContent = await requestExternalProvider(provider, params, controller.signal);
        if (!rawContent) {
          continue;
        }

        const parsedJson = JSON.parse(rawContent) as unknown;
        const validated = GuideModelResponseSchema.safeParse(parsedJson);
        if (!validated.success) {
          console.error(
            `[external-llm:${provider.name}] schema validation failed:`,
            validated.error.issues,
          );
          continue;
        }

        return sanitizeGuideResponse(validated.data, params.env, 'ollama', params.transcript);
      } catch (err) {
        console.error(`[external-llm:${provider.name}]`, err);
      }
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function getTtsCacheKey(voice: string, text: string): string {
  const normalizedText = text.trim().replace(/\s+/g, ' ').toLowerCase();
  return `${voice}:${normalizedText}`;
}

function setTtsCache(key: string, audio: Buffer): void {
  if (ttsCache.has(key)) {
    ttsCache.delete(key);
  } else if (ttsCache.size >= MAX_TTS_CACHE_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey !== undefined) {
      ttsCache.delete(oldestKey);
    }
  }
  ttsCache.set(key, audio);
}

export function clearTtsCache(): void {
  ttsCache.clear();
  clearPrerecordedGuideAudioCache();
}

export type TtsAudioSource =
  | 'prerecorded'
  | 'cache'
  | 'elevenlabs'
  | 'qwen'
  | 'edge'
  | 'say';

export interface SynthesizedTtsAudio {
  audio: Buffer;
  source: TtsAudioSource;
}

export async function synthesizeSpanishTtsDetailed(
  text: string,
  voice = DEFAULT_EDGE_VOICE,
): Promise<SynthesizedTtsAudio> {
  const cleanText = cleanTextForSpeech(text) || text.trim();

  // Default guide phrases are pre-generated with ElevenLabs and served from
  // local committed assets. Only dynamic/listen-mode replies hit the API.
  const prerecorded = await getPrerecordedGuideAudio(cleanText);
  if (prerecorded) {
    return { audio: prerecorded, source: 'prerecorded' };
  }

  const cacheKey = getTtsCacheKey(voice, cleanText);
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    // Refresh LRU recency
    ttsCache.delete(cacheKey);
    ttsCache.set(cacheKey, cached);
    return { audio: cached, source: 'cache' };
  }

  // Primary: ElevenLabs multilingual voice (best naturalness) when the API key is configured.
  if (isElevenLabsTtsConfigured()) {
    try {
      const audio = await synthesizeElevenLabsSpanish(cleanText);
      if (audio.length > 0) {
        setTtsCache(cacheKey, audio);
        return { audio, source: 'elevenlabs' };
      }
    } catch (err) {
      console.warn('[tts] ElevenLabs unavailable, falling back to Qwen3-TTS:', err);
    }
  }

  // Fallback 1: local persistent Qwen3-TTS VoiceDesign bf16 MLX server (Colombian Spanish voice)
  const qwenController = new AbortController();
  const qwenTimeout = setTimeout(() => qwenController.abort(), 30000);
  try {
    const res = await fetch(`${QWEN_TTS_URL}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: qwenController.signal,
      body: JSON.stringify({ text: cleanText }),
    });

    if (res.ok) {
      const audio = Buffer.from(await res.arrayBuffer());
      if (audio.length > 0) {
        setTtsCache(cacheKey, audio);
        return { audio, source: 'qwen' };
      }
    }
    console.warn('[tts] Qwen3-TTS returned non-OK or empty audio, falling back to msedge-tts:', res.status);
  } catch (err) {
    console.warn('[tts] Qwen3-TTS unavailable, falling back to msedge-tts:', err);
  } finally {
    clearTimeout(qwenTimeout);
  }

  // Fallback 2: Microsoft Edge Neural TTS (native Colombian Spanish voice)
  const edgeVoice = voice || DEFAULT_EDGE_VOICE;
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(cleanText);

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => resolve());
      audioStream.on('error', (err: Error) => reject(err));
    });

    const mp3 = Buffer.concat(chunks);
    if (mp3.length > 0) {
      setTtsCache(cacheKey, mp3);
      return { audio: mp3, source: 'edge' };
    }
    throw new Error('msedge-tts returned empty audio stream');
  } catch (err) {
    console.error('[tts] msedge-tts failed, falling back to macOS say:', err);
  }

  // Fallback 3: macOS `say -v Paulina` -> ffmpeg -> MP3
  const id = crypto.randomUUID();
  const aiffPath = path.join(os.tmpdir(), `tts-${id}.aiff`);
  const mp3Path = path.join(os.tmpdir(), `tts-${id}.mp3`);

  try {
    await execFileAsync('say', ['-v', 'Paulina', '-o', aiffPath, cleanText], { timeout: 10000 });
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', aiffPath, '-ac', '1', '-ar', '24000', '-b:a', '48k', mp3Path],
      { timeout: 10000 },
    );
    const mp3 = await fs.readFile(mp3Path);
    if (mp3.length > 0) {
      setTtsCache(cacheKey, mp3);
    }
    return { audio: mp3, source: 'say' };
  } finally {
    await Promise.allSettled([fs.unlink(aiffPath), fs.unlink(mp3Path)]);
  }
}

export async function synthesizeSpanishTts(
  text: string,
  voice = DEFAULT_EDGE_VOICE,
): Promise<Buffer> {
  const result = await synthesizeSpanishTtsDetailed(text, voice);
  return result.audio;
}
