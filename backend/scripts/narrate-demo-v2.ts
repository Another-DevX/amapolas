import fs from 'node:fs/promises';
import path from 'node:path';
import { getElevenLabsVoiceProfile, synthesizeElevenLabsSpanish } from '../src/services/elevenLabsTts.js';

for (const file of ['../.env', '.env']) {
  try { process.loadEnvFile(file); } catch { /* optional */ }
}
const root = path.resolve(process.cwd(), '..');
const story = JSON.parse(await fs.readFile(path.join(root, 'docs/video/storyboard-v2.json'), 'utf8'));
const out = path.join(root, 'demo-captures/video/audio-v2');
await fs.mkdir(out, { recursive: true });
console.log('Narrator:', getElevenLabsVoiceProfile().voice);
for (const line of story.lines) {
  const file = path.join(out, `${line.id}.mp3`);
  try {
    await fs.access(file);
    console.log('Already generated:', line.id);
  } catch {
    const audio = await synthesizeElevenLabsSpanish(line.text);
    await fs.writeFile(file, audio);
    console.log('Generated:', line.id, audio.length);
  }
}
