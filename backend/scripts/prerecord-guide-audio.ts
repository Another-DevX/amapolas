import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  cleanTextForSpeech,
} from '../src/services/guide.js';
import {
  getElevenLabsVoiceProfile,
  isElevenLabsTtsConfigured,
  synthesizeElevenLabsSpanish,
} from '../src/services/elevenLabsTts.js';
import {
  guideAudioFileName,
  normalizeGuideAudioKey,
  resolveGuideAudioDir,
  type PrerecordedGuideAudioEntry,
  type PrerecordedGuideAudioManifest,
} from '../src/services/prerecordedGuideAudio.js';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');

for (const envFile of [
  path.resolve(repoRoot, '.env'),
  path.resolve(repoRoot, 'backend', '.env'),
]) {
  try {
    process.loadEnvFile?.(envFile);
  } catch {
    // Optional env file not present.
  }
}

const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const checkOnly = args.has('--check');
const concurrencyArg = process.argv.find((arg) => arg.startsWith('--concurrency='));
const concurrency = Math.max(
  1,
  Math.min(4, Number(concurrencyArg?.split('=')[1] ?? 2) || 2),
);

async function loadDefaultPhrases(): Promise<string[]> {
  const localScriptsUrl = pathToFileURL(
    path.join(repoRoot, 'mobile', 'src', 'guide', 'localScripts.ts'),
  ).href;
  const practiceToursUrl = pathToFileURL(
    path.join(repoRoot, 'mobile', 'src', 'guide', 'practiceTours.ts'),
  ).href;

  const localScripts = (await import(localScriptsUrl)) as {
    getDefaultGuidePhrases: () => string[];
  };
  const practiceTours = (await import(practiceToursUrl)) as {
    getPracticeTourPhrases: () => string[];
  };

  const unique = new Map<string, string>();
  for (const phrase of [
    ...localScripts.getDefaultGuidePhrases(),
    ...practiceTours.getPracticeTourPhrases(),
  ]) {
    // Normalize speech markdown/emoji exactly like runtime before hashing.
    const clean = cleanTextForSpeech(phrase) || phrase.trim();
    const key = normalizeGuideAudioKey(clean);
    if (key && !unique.has(key)) {
      unique.set(key, clean);
    }
  }
  return [...unique.values()];
}

async function readExistingManifest(manifestPath: string): Promise<PrerecordedGuideAudioManifest | null> {
  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    return JSON.parse(raw) as PrerecordedGuideAudioManifest;
  } catch {
    return null;
  }
}

async function fileExistsNonEmpty(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const phrases = await loadDefaultPhrases();
  const dir = await resolveGuideAudioDir();
  const manifestPath = path.join(dir, 'manifest.json');
  const profile = getElevenLabsVoiceProfile();

  if (checkOnly) {
    const manifest = await readExistingManifest(manifestPath);
    if (manifest?.voice !== profile.voice || manifest?.model !== profile.model) {
      throw new Error('El catálogo no corresponde a la voz activa. Ejecuta npm run tts:prerecord.');
    }
    const missing: string[] = [];
    for (const phrase of phrases) {
      const key = normalizeGuideAudioKey(phrase);
      const entry = manifest?.entries?.[key];
      if (!entry?.file || !(await fileExistsNonEmpty(path.join(dir, path.basename(entry.file))))) {
        missing.push(phrase);
      }
    }
    if (missing.length > 0) {
      console.error(
        `Faltan ${missing.length} audios pregrabados en ${dir}:\n${missing
          .map((text) => ` - ${text}`)
          .join('\n')}`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(`OK: ${phrases.length} audios pregrabados presentes en ${dir}`);
    return;
  }

  if (!isElevenLabsTtsConfigured()) {
    throw new Error(
      'ELEVENLABS_API_KEY no está configurada. Agrega la clave en .env antes de pregrabar.',
    );
  }

  await fs.mkdir(dir, { recursive: true });
  const existing = await readExistingManifest(manifestPath);
  const profileChanged = existing?.voice !== profile.voice || existing?.model !== profile.model;
  const entries: Record<string, PrerecordedGuideAudioEntry> = {
    ...(existing?.entries ?? {}),
  };

  const pending: Array<{ key: string; text: string; file: string }> = [];
  for (const phrase of phrases) {
    const key = normalizeGuideAudioKey(phrase);
    const file = entries[key]?.file ?? guideAudioFileName(phrase);
    const exists = await fileExistsNonEmpty(path.join(dir, file));
    if (!force && !profileChanged && entries[key] && exists) {
      continue;
    }
    pending.push({ key, text: phrase, file });
    if (!exists) {
      // Remove a partial file if present before writing the new audio.
      await fs.rm(path.join(dir, file), { force: true });
    }
  }

  console.log(
    `Pregrabando ${pending.length}/${phrases.length} frases con ElevenLabs (${concurrency} en paralelo) en ${dir}`,
  );

  let cursor = 0;
  let completed = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      const item = pending[index];
      if (!item) return;

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const audio = await synthesizeElevenLabsSpanish(item.text);
          if (audio.length === 0) {
            throw new Error('ElevenLabs devolvió audio vacío');
          }
          await fs.writeFile(path.join(dir, item.file), audio);
          entries[item.key] = {
            text: item.text,
            file: item.file,
            engine: 'elevenlabs',
            bytes: audio.length,
          };
          completed += 1;
          console.log(`[${completed}/${pending.length}] ${item.text}`);
          break;
        } catch (err) {
          if (attempt === 3) {
            throw new Error(`No se pudo pregrabar "${item.text}": ${String(err)}`);
          }
          console.warn(
            `Reintento ${attempt + 1}/3 para "${item.text}": ${String(err)}`,
          );
          await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const sortedEntries: Record<string, PrerecordedGuideAudioEntry> = {};
  for (const key of Object.keys(entries).sort()) {
    const entry = entries[key];
    if (entry) {
      sortedEntries[key] = entry;
    }
  }

  const manifest: PrerecordedGuideAudioManifest = {
    version: 1,
    engine: 'elevenlabs',
    voice: profile.voice,
    model: profile.model,
    entries: sortedEntries,
  };

  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  // Remove stale audio files that are no longer referenced by the manifest.
  const referenced = new Set(
    Object.values(sortedEntries).map((entry) => path.basename(entry.file)),
  );
  for (const name of await fs.readdir(dir)) {
    if (name.endsWith('.mp3') && !referenced.has(name)) {
      await fs.rm(path.join(dir, name), { force: true });
    }
  }

  console.log(
    `Listo: catálogo con ${Object.keys(sortedEntries).length} audios pregrabados (${dir})`,
  );
}

main().catch((err) => {
  console.error('[prerecord-guide-audio]', err);
  process.exit(1);
});
