import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getElevenLabsVoiceProfile } from './elevenLabsTts.js';

export interface PrerecordedGuideAudioEntry {
  text: string;
  file: string;
  engine: string;
  bytes: number;
}

export interface PrerecordedGuideAudioManifest {
  version: number;
  engine: string;
  voice: string;
  model: string;
  entries: Record<string, PrerecordedGuideAudioEntry>;
}

const MODULE_ASSET_DIR = fileURLToPath(
  new URL('../../assets/guide-audio/', import.meta.url),
);
const FALLBACK_ASSET_DIR = path.resolve(process.cwd(), 'assets', 'guide-audio');

let manifestPromise: Promise<PrerecordedGuideAudioManifest | null> | null = null;
const prerecordedAudioCache = new Map<string, Buffer>();

/**
 * Canonical lookup key for pre-recorded guide audio. Whitespace, Unicode
 * composition and case are normalized so mobile and backend always agree.
 */
export function normalizeGuideAudioKey(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function guideAudioFileName(text: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(normalizeGuideAudioKey(text))
    .digest('hex')
    .slice(0, 20);
  return `${digest}.mp3`;
}

async function resolveGuideAudioDirs(): Promise<string[]> {
  const dirs = [
    process.env.GUIDE_AUDIO_DIR?.trim(),
    MODULE_ASSET_DIR,
    FALLBACK_ASSET_DIR,
  ].filter((value): value is string => Boolean(value));
  return [...new Set(dirs)];
}

export async function resolveGuideAudioDir(): Promise<string> {
  const dirs = await resolveGuideAudioDirs();
  for (const dir of dirs) {
    try {
      await fs.access(path.join(dir, 'manifest.json'));
      return dir;
    } catch {
      // Try the next candidate.
    }
  }
  return dirs[0] ?? MODULE_ASSET_DIR;
}

async function loadPrerecordedManifest(): Promise<PrerecordedGuideAudioManifest | null> {
  if (!manifestPromise) {
    manifestPromise = (async () => {
      const dirs = await resolveGuideAudioDirs();
      for (const dir of dirs) {
        try {
          const raw = await fs.readFile(path.join(dir, 'manifest.json'), 'utf8');
          const parsed = JSON.parse(raw) as PrerecordedGuideAudioManifest;
          if (parsed && parsed.entries && typeof parsed.entries === 'object') {
            return parsed;
          }
        } catch {
          // Missing or invalid manifest in this candidate; try the next.
        }
      }
      return null;
    })();
  }
  return manifestPromise;
}

/**
 * Looks up a default guide phrase in the committed ElevenLabs catalog.
 * Returns null for dynamic/listen-mode replies, which must call the API.
 */
export async function getPrerecordedGuideAudio(
  normalizedText: string,
): Promise<Buffer | null> {
  const key = normalizeGuideAudioKey(normalizedText);
  const profile = getElevenLabsVoiceProfile();
  const manifest = await loadPrerecordedManifest();
  if (manifest?.voice !== profile.voice || manifest?.model !== profile.model) {
    return null;
  }
  const cacheKey = `${profile.voice}:${profile.model}:${key}`;
  const cached = prerecordedAudioCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const entry = manifest?.entries[key];
  if (!entry?.file) {
    return null;
  }

  const dir = await resolveGuideAudioDir();
  try {
    const audio = await fs.readFile(path.join(dir, path.basename(entry.file)));
    if (audio.length === 0) {
      return null;
    }
    prerecordedAudioCache.set(cacheKey, audio);
    return audio;
  } catch {
    return null;
  }
}

export function clearPrerecordedGuideAudioCache(): void {
  prerecordedAudioCache.clear();
  manifestPromise = null;
}
