import { AudioModule, createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { getDefaultApiBaseUrl } from '../api/client';

let activePlayer: AudioPlayer | null = null;
let activeTempFile: File | null = null;
let activeSafetyTimer: ReturnType<typeof setTimeout> | null = null;
let currentGen = 0;

function cleanupActiveAudio(): void {
  if (activeSafetyTimer) {
    clearTimeout(activeSafetyTimer);
    activeSafetyTimer = null;
  }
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
      // ignore temp file cleanup errors
    }
    activeTempFile = null;
  }
}

export function stopNeuralTts(): void {
  currentGen += 1;
  cleanupActiveAudio();
}

export interface SpeakNeuralTtsOptions {
  baseUrl?: string;
  onStart?: () => void;
  onDone?: () => void;
  onFinish?: () => void;
}

/**
 * Speaks Colombian Spanish text through the backend guide TTS endpoint:
 * pre-recorded ElevenLabs files for default guide phrases and the ElevenLabs
 * API for dynamic listen-mode replies (`GET /guide/tts`).
 * Downloads the complete audio file locally first via native `File.downloadFileAsync` before
 * playing so ExoPlayer plays smoothly from disk with zero HTTP/ADB streaming stutter.
 * If audio is unavailable, keep the written response without changing voices.
 */
export async function speakWithNeuralTts(
  text: string,
  options: SpeakNeuralTtsOptions = {},
): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;

  stopNeuralTts();
  const gen = currentGen;

  const baseUrl = (options.baseUrl || getDefaultApiBaseUrl()).replace(/\/$/, '');

  let finishedFired = false;
  const notifyFinished = () => {
    if (gen !== currentGen || finishedFired) return;
    finishedFired = true;
    options.onDone?.();
    options.onFinish?.();
  };

  options.onStart?.();

  try {
    await AudioModule.setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
    });

    if (gen !== currentGen) {
      cleanupActiveAudio();
      return;
    }

    const ttsUrl = `${baseUrl}/guide/tts?text=${encodeURIComponent(trimmed)}&v=lina-1-${gen}`;
    const destFile = new File(Paths.cache, `amapolas-tts-${Date.now()}-${gen}.mp3`);

    let playbackUri: string;
    try {
      const downloaded = await File.downloadFileAsync(ttsUrl, destFile, { idempotent: true });
      if (gen !== currentGen) {
        try {
          if (downloaded.exists) downloaded.delete();
        } catch {
          // ignore
        }
        return;
      }
      activeTempFile = downloaded;
      playbackUri = downloaded.uri;
    } catch (downloadErr) {
      console.log('[neuralTts] ElevenLabs audio unavailable; keeping written response:', downloadErr);
      if (gen === currentGen) {
        cleanupActiveAudio();
        notifyFinished();
      }
      return;
    }

    if (gen !== currentGen) {
      cleanupActiveAudio();
      return;
    }

    const player = createAudioPlayer({ uri: playbackUri });
    activePlayer = player;

    const safetyMs = Math.max(24000, trimmed.length * 260);
    activeSafetyTimer = setTimeout(() => {
      if (gen !== currentGen || finishedFired) return;
      cleanupActiveAudio();
      notifyFinished();
    }, safetyMs);

    player.addListener('playbackStatusUpdate', (status) => {
      if (gen !== currentGen) return;

      const statusWithError = status as { didJustFinish?: boolean; error?: unknown };
      if (statusWithError.error) {
        console.log('[neuralTts] playback status error:', statusWithError.error);
        cleanupActiveAudio();
        notifyFinished();
        return;
      }

      if (status.didJustFinish && !finishedFired) {
        cleanupActiveAudio();
        notifyFinished();
      }
    });

    player.play();
  } catch (err) {
    console.warn('[neuralTts]', err);
    if (gen === currentGen) {
      cleanupActiveAudio();
      notifyFinished();
    }
  }
}
