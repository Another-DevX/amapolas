import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';

// Warm, bright pre-made voice; speaks Spanish via the multilingual v4 model.
const DEFAULT_ELEVENLABS_VOICE_ID = 'hpp4J3VqNfWAUOO0d1Us'; // Bella
const DEFAULT_ELEVENLABS_MODEL_ID = 'eleven_v4';

let cachedClient: ElevenLabsClient | null = null;
let cachedKey: string | null = null;

function getClient(): ElevenLabsClient | null {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new ElevenLabsClient({ apiKey });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function isElevenLabsTtsConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY?.trim());
}

export async function synthesizeElevenLabsSpanish(text: string): Promise<Buffer> {
  const client = getClient();
  if (!client) {
    throw new Error('ELEVENLABS_API_KEY no está configurada.');
  }

  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_ELEVENLABS_VOICE_ID;
  const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || DEFAULT_ELEVENLABS_MODEL_ID;

  const audioStream = await client.textToSpeech.convert(
    voiceId,
    {
      text,
      modelId,
      languageCode: 'es',
      outputFormat: 'mp3_44100_128',
      voiceSettings: {
        stability: 0.5,
        similarityBoost: 0.78,
        useSpeakerBoost: true,
      },
    },
    { timeoutInSeconds: 25 },
  );

  const chunks: Buffer[] = [];
  const reader = audioStream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(Buffer.from(value));
    }
  }

  const audio = Buffer.concat(chunks);
  if (audio.length === 0) {
    throw new Error('ElevenLabs devolvió audio vacío.');
  }
  return audio;
}
