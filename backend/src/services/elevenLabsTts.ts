import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';

// Lina: native Colombian Spanish, warm conversational Paisa delivery.
export const DEFAULT_ELEVENLABS_VOICE_ID = 'yfUfwZTRubVrsUZWqzwp';
const DEFAULT_ELEVENLABS_MODEL_ID = 'eleven_v4';

export function getElevenLabsVoiceProfile() {
  return {
    voice: process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_ELEVENLABS_VOICE_ID,
    model: process.env.ELEVENLABS_MODEL_ID?.trim() || DEFAULT_ELEVENLABS_MODEL_ID,
    settings: {
      stability: 0.45,
      similarityBoost: 0.75,
      style: 0,
      useSpeakerBoost: true,
      speed: 0.96,
    },
  };
}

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

  const profile = getElevenLabsVoiceProfile();

  const audioStream = await client.textToSpeech.convert(
    profile.voice,
    {
      text,
      modelId: profile.model,
      languageCode: 'es',
      outputFormat: 'mp3_44100_128',
      voiceSettings: profile.settings,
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
