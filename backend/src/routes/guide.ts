import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { askGuide, transcribeAudioBuffer } from '../services/guide.js';
import { AppError } from '../types.js';
import { getEnvHeader } from './helpers.js';

const GuideTextSchema = z.object({
  text: z.string().trim().min(1).max(600),
  screen: z.string().trim().min(1).max(80).optional().default('home'),
});

export function registerGuideRoutes(app: FastifyInstance, config: AppConfig): void {
  app.post('/guide/ask', async (request, reply) => {
    const env = getEnvHeader(request);

    if (request.isMultipart()) {
      const parts = request.parts();
      let screen = 'home';
      let audioBuffer: Buffer | null = null;
      let filename = 'clip.m4a';

      for await (const part of parts) {
        if (part.type === 'file') {
          filename = part.filename || filename;
          audioBuffer = await part.toBuffer();
        } else if (part.fieldname === 'screen' && typeof part.value === 'string') {
          screen = part.value.slice(0, 80) || 'home';
        }
      }

      if (!audioBuffer) {
        throw new AppError(400, 'MISSING_AUDIO', 'No se recibió archivo de audio.');
      }

      let transcript = '';
      try {
        transcript = await transcribeAudioBuffer(audioBuffer, filename, config);
      } catch {
        // Graceful fallback if whisper/ffmpeg is unavailable
        const fallback = await askGuide({
          text: 'ayuda',
          screen,
          env,
          config,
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
    });

    return reply.send(response);
  });
}
