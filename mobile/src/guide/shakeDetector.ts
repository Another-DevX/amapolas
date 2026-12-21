export interface AccelerationSample {
  x: number;
  y: number;
  z: number;
}

export interface ShakeDetectorOptions {
  /** Magnitude (in G) above which a sample counts as a shake spike. */
  threshold?: number;
  /** Minimum time between two shake triggers. */
  cooldownMs?: number;
}

export interface ShakeDetector {
  push: (sample: AccelerationSample, nowMs: number) => boolean;
  reset: () => void;
}

/**
 * Pure, testable shake detector. Accelerometer samples include gravity (~1 G),
 * so a vigorous phone shake pushes the magnitude well above threshold.
 */
export function createShakeDetector(options: ShakeDetectorOptions = {}): ShakeDetector {
  const threshold = options.threshold ?? 1.75;
  const cooldownMs = options.cooldownMs ?? 1800;
  let lastTriggerMs = Number.NEGATIVE_INFINITY;
  let previousMagnitude: number | null = null;

  return {
    push(sample, nowMs) {
      const magnitude = Math.sqrt(
        sample.x * sample.x + sample.y * sample.y + sample.z * sample.z,
      );
      const jerk =
        previousMagnitude === null ? 0 : Math.abs(magnitude - previousMagnitude);
      previousMagnitude = magnitude;

      if (nowMs - lastTriggerMs < cooldownMs) {
        return false;
      }
      if (magnitude >= threshold || jerk >= threshold * 0.7) {
        lastTriggerMs = nowMs;
        return true;
      }
      return false;
    },
    reset() {
      lastTriggerMs = Number.NEGATIVE_INFINITY;
      previousMagnitude = null;
    },
  };
}
