import fs from 'node:fs/promises';
import path from 'node:path';
import { synthesizeElevenLabsSpanish, getElevenLabsVoiceProfile } from '../src/services/elevenLabsTts.js';

for (const file of ['../.env', '.env']) {
  try { process.loadEnvFile(file); } catch { /* optional */ }
}
const root = path.resolve(process.cwd(), '..');
const story = JSON.parse(await fs.readFile(path.join(root, 'docs/video/storyboard.json'), 'utf8'));
const out = path.join(root, 'demo-captures/video/audio');
await fs.mkdir(out, { recursive: true });
console.log('Narrator:', getElevenLabsVoiceProfile().voice);
for (const scene of story.scenes) {
  const file = path.join(out, `${scene.id}.mp3`);
  try {
    await fs.access(file);
    console.log('Already generated:', scene.id);
  } catch {
    const audio = await synthesizeElevenLabsSpanish(scene.narration);
    await fs.writeFile(file, audio);
    console.log('Generated:', scene.id, audio.length);
  }
}
