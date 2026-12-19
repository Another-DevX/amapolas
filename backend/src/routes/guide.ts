import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import {
  askGuide,
  GuideHistoryTurnSchema,
  synthesizeSpanishTts,
  transcribeAudioBuffer,
  type GuideHistoryTurn,
} from '../services/guide.js';
import { AppError } from '../types.js';
import { getEnvHeader } from './helpers.js';

const GuideHistoryArraySchema = z.array(GuideHistoryTurnSchema).max(6);

const GuideTextSchema = z.object({
  text: z.string().trim().min(1).max(600),
  screen: z.string().trim().min(1).max(80).optional().default('home'),
  history: GuideHistoryArraySchema.optional(),
  practiceMode: z.boolean().optional().default(false),
  allowedTargets: z.array(z.string().min(1).max(80)).max(30).optional(),
  allowedFields: z.array(z.string().min(1).max(80)).max(30).optional(),
});

const GuideTtsSchema = z.object({
  text: z.string().trim().min(1).max(600),
  voice: z.string().trim().min(2).max(80).optional().default('es-CO-SalomeNeural'),
});

function parseStringListField(raw: string): string[] | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === 'string' && v.length > 0).slice(0, 30);
    }
  } catch {
    // Comma-separated fallback
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);
  }
  return undefined;
}

function parseHistoryField(raw: string): GuideHistoryTurn[] | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    const sliced = parsed.slice(-6);
    const validated = GuideHistoryArraySchema.safeParse(sliced);
    return validated.success ? validated.data : undefined;
  } catch {
    return undefined;
  }
}

function parseBooleanField(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function registerGuideRoutes(app: FastifyInstance, config: AppConfig): void {
  app.post('/guide/ask', async (request, reply) => {
    const env = getEnvHeader(request);

    if (request.isMultipart()) {
      const parts = request.parts();
      let screen = 'home';
      let audioBuffer: Buffer | null = null;
      let filename = 'clip.m4a';
      let history: GuideHistoryTurn[] | undefined;
      let practiceMode = false;
      let allowedTargets: string[] | undefined;
      let allowedFields: string[] | undefined;

      for await (const part of parts) {
        if (part.type === 'file') {
          filename = part.filename || filename;
          audioBuffer = await part.toBuffer();
        } else if (typeof part.value === 'string') {
          if (part.fieldname === 'screen') {
            screen = part.value.slice(0, 80) || 'home';
          } else if (part.fieldname === 'history') {
            history = parseHistoryField(part.value);
          } else if (part.fieldname === 'practiceMode') {
            practiceMode = parseBooleanField(part.value);
          } else if (part.fieldname === 'allowedTargets') {
            allowedTargets = parseStringListField(part.value);
          } else if (part.fieldname === 'allowedFields') {
            allowedFields = parseStringListField(part.value);
          }
        }
      }

      if (!audioBuffer) {
        throw new AppError(400, 'MISSING_AUDIO', 'No se recibió archivo de audio.');
      }

      let transcript = '';
      try {
        transcript = await transcribeAudioBuffer(audioBuffer, filename, config);
      } catch {
        const fallback = await askGuide({
          text: 'ayuda',
          screen,
          env,
          config,
          history,
          practiceMode,
          allowedTargets,
          allowedFields,
        });
        return reply.send({
          ...fallback,
          reply:
            'No pude transcribir el audio en este momento, pero puedes escribirme o elegir una opción local.',
          source: 'local_fallback',
        });
      }

      const response = await askGuide({
        text: transcript || 'ayuda',
        screen,
        env,
        config,
        transcript,
        history,
        practiceMode,
        allowedTargets,
        allowedFields,
      });

      return reply.send(response);
    }

    const parsed = GuideTextSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Pregunta inválida para la guía.', {
        issues: parsed.error.issues,
      });
    }

    const response = await askGuide({
      text: parsed.data.text,
      screen: parsed.data.screen,
      env,
      config,
      history: parsed.data.history,
      practiceMode: parsed.data.practiceMode,
      allowedTargets: parsed.data.allowedTargets,
      allowedFields: parsed.data.allowedFields,
    });

    return reply.send(response);
  });

  app.post('/guide/tts', async (request, reply) => {
    const parsed = GuideTtsSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_REQUEST', 'Texto inválido para síntesis de voz.', {
        issues: parsed.error.issues,
      });
    }

    const mp3Buffer = await synthesizeSpanishTts(parsed.data.text, parsed.data.voice);
    return reply
      .header('Content-Type', 'audio/mpeg')
      .header('Cache-Control', 'no-store')
      .send(mp3Buffer);
  });
}
