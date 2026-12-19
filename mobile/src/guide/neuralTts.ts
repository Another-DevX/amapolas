import { AudioModule, createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Speech from 'expo-speech';
import { getDefaultApiBaseUrl } from '../api/client';

let activePlayer: AudioPlayer | null = null;
let activeTempFile: File | null = null;
let activePlaybackToken = 0;

function cleanupActiveAudio(): void {
  if (activePlayer) {
    try {
      activePlayer.pause();
      activePlayer.remove();
    } catch {
      // ignore cleanup errors
    }
    activePlayer = null;
  }
  if (activeTempFile) {
    try {
      if (activeTempFile.exists) {
        activeTempFile.delete();
      }
    } catch {
      // ignore cleanup errors
    }
    activeTempFile = null;
  }
}

export function stopNeuralTts(): void {
  activePlaybackToken += 1;
  cleanupActiveAudio();
  try {
    Speech.stop();
  } catch {
    // ignore
  }
}

export interface SpeakNeuralTtsOptions {
  baseUrl?: string;
  onStart?: () => void;
  onDone?: () => void;
}

/**
 * Speaks Colombian Spanish text using the backend neural TTS endpoint (`POST /guide/tts`).
 * Falls back to `expo-speech` ONLY if `/guide/tts` is unreachable or fails.
 */
export async function speakWithNeuralTts(
  text: string,
  options: SpeakNeuralTtsOptions = {},
): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;

  stopNeuralTts();
  const token = activePlaybackToken;
  const baseUrl = (options.baseUrl || getDefaultApiBaseUrl()).replace(/\/$/, '');

  options.onStart?.();

  try {
    const res = await fetch(`${baseUrl}/guide/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: trimmed }),
    });

    if (token !== activePlaybackToken) return;
    if (!res.ok) {
      throw new Error(`TTS HTTP ${res.status}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    if (token !== activePlaybackToken) return;

    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.byteLength < 64) {
      throw new Error('TTS returned empty audio');
    }

    const tempFile = new File(Paths.cache, `amapolas-tts-${Date.now()}.mp3`);
    tempFile.write(bytes);
    activeTempFile = tempFile;

    await AudioModule.setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
    });

    if (token !== activePlaybackToken) {
      cleanupActiveAudio();
      return;
    }

    const player = createAudioPlayer(tempFile.uri);
    activePlayer = player;

    player.addListener('playbackStatusUpdate', (status) => {
      if (token !== activePlaybackToken) return;
      if (status.didJustFinish) {
        cleanupActiveAudio();
        options.onDone?.();
      }
    });

    player.play();
  } catch {
    if (token !== activePlaybackToken) return;
    cleanupActiveAudio();

    try {
      Speech.speak(trimmed, {
        language: 'es-CO',
        rate: 0.95,
        onDone: () => {
          if (token === activePlaybackToken) options.onDone?.();
        },
        onStopped: () => {
          if (token === activePlaybackToken) options.onDone?.();
        },
        onError: () => {
          if (token === activePlaybackToken) options.onDone?.();
        },
      });
    } catch {
      options.onDone?.();
    }
  }
}
