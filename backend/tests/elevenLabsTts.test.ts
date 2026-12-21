import { afterEach, describe, expect, it, vi } from 'vitest';

const convert = vi.hoisted(() => vi.fn());
vi.mock('@elevenlabs/elevenlabs-js', () => ({
  ElevenLabsClient: class {
    textToSpeech = { convert };
  },
}));

import {
  DEFAULT_ELEVENLABS_VOICE_ID,
  getElevenLabsVoiceProfile,
  synthesizeElevenLabsSpanish,
} from '../src/services/elevenLabsTts.js';
import { clearTtsCache, synthesizeSpanishTtsDetailed } from '../src/services/guide.js';
import { getPrerecordedGuideAudio } from '../src/services/prerecordedGuideAudio.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  convert.mockReset();
  clearTtsCache();
});

describe('consistent ElevenLabs voice', () => {
  it('uses native Colombian Lina with conversational pacing', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'test-key');
    vi.stubEnv('ELEVENLABS_VOICE_ID', '');
    vi.stubEnv('ELEVENLABS_MODEL_ID', '');
    convert.mockResolvedValue(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    }));
    expect(await synthesizeElevenLabsSpanish('Vamos paso a paso.')).toEqual(Buffer.from([1, 2, 3]));
    expect(convert).toHaveBeenCalledWith(DEFAULT_ELEVENLABS_VOICE_ID, expect.objectContaining({
      modelId: 'eleven_v4',
      languageCode: 'es',
      voiceSettings: getElevenLabsVoiceProfile().settings,
    }), expect.any(Object));
  });

  it('does not substitute another provider if ElevenLabs fails', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'test-key');
    convert.mockRejectedValue(new Error('ElevenLabs unavailable'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(synthesizeSpanishTtsDetailed('A unique dynamic test response.'))
      .rejects.toThrow('ElevenLabs unavailable');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects prerecorded audio from a different configured voice', async () => {
    vi.stubEnv('ELEVENLABS_VOICE_ID', 'different-voice');
    await expect(getPrerecordedGuideAudio('Toca Cobrar para elegir el valor de la venta.'))
      .resolves.toBeNull();
  });
});
