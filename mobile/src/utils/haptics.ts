import * as Haptics from 'expo-haptics';

/**
 * Tactile feedback helpers wrapped in try/catch so Vitest, web,
 * and non-haptic devices never throw.
 */
export function hapticLight(): void {
  try {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // ignore on unsupported environments
  }
}

export function hapticMedium(): void {
  try {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  } catch {
    // ignore on unsupported environments
  }
}

export function hapticSuccess(): void {
  try {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // ignore on unsupported environments
  }
}

export function hapticWarning(): void {
  try {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  } catch {
    // ignore on unsupported environments
  }
}
