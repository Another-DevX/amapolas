import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_ELEVENLABS_VOICE_ID } from '../src/services/elevenLabsTts.js';
import { describe, expect, it } from 'vitest';
import {
  clearTtsCache,
  synthesizeSpanishTtsDetailed,
} from '../src/services/guide.js';
import {
  getPrerecordedGuideAudio,
  resolveGuideAudioDir,
  type PrerecordedGuideAudioManifest,
} from '../src/services/prerecordedGuideAudio.js';

describe('pre-recorded default guide audio', () => {
  it('bundles ElevenLabs MP3 files for every default guide phrase', async () => {
    const dir = await resolveGuideAudioDir();
    const manifest = JSON.parse(
      await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'),
    ) as PrerecordedGuideAudioManifest;

    expect(manifest.engine).toBe('elevenlabs');
    expect(manifest.model).toBe('eleven_v4');
    expect(manifest.voice).toBe(DEFAULT_ELEVENLABS_VOICE_ID);
    const entries = Object.entries(manifest.entries);
    // 17 quick-option replies + 6 offline screens + 1 clarification + 5 practice steps.
    expect(entries.length).toBeGreaterThanOrEqual(29);

    for (const [key, entry] of entries) {
      expect(key).toBe(entry.text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase());
      expect(entry.engine).toBe('elevenlabs');
      const audio = await fs.readFile(path.join(dir, entry.file));
      expect(audio.byteLength).toBe(entry.bytes);
      expect(audio.byteLength).toBeGreaterThan(1_000);
      const header = audio.subarray(0, 3).toString('latin1');
      const looksLikeMp3 =
        header === 'ID3' || (audio[0] === 0xff && (audio[1]! & 0xe0) === 0xe0);
      expect(looksLikeMp3).toBe(true);
    }
  });

  it('serves default phrases from the pre-recorded catalog without invoking the API', async () => {
    clearTtsCache();
    const result = await synthesizeSpanishTtsDetailed(
      'Toca Cobrar para elegir el valor de la venta.',
    );
    expect(result.source).toBe('prerecorded');
    expect(result.audio.byteLength).toBeGreaterThan(1_000);

    // Listen-mode replies are dynamic and must not resolve to a bundled file.
    await expect(
      getPrerecordedGuideAudio('Respuesta dinámica exclusiva del modo escucha.'),
    ).resolves.toBeNull();
  });
});
