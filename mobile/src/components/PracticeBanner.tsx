import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  EnvMode,
  FONTS,
  getPalette,
  PRACTICE_BANNER_A11Y_LABEL,
  PRACTICE_BANNER_TEXT,
} from '../theme/tokens';

export interface PracticeBannerProps {
  env: EnvMode;
  /**
   * When true, reserves the exact 44px top bar height in both Real and Practice modes
   * so toggling Practice never causes a vertical layout jump (matching Amapolas-A37/ui.cjs).
   */
  reserveSpace?: boolean;
}

/**
 * Persistent, unmovable banner rendered in practice mode across ALL screens,
 * receipts, review modals, error screens, and TalkBack announcements.
 */
export function PracticeBanner({ env, reserveSpace = false }: PracticeBannerProps) {
  const isPractice = env === 'practica';

  if (!isPractice && !reserveSpace) {
    return null;
  }

  const palette = getPalette(env);

  if (!isPractice) {
    return (
      <View
        style={styles.reservedSlot}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
      />
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: palette.cta }]}
      accessible
      accessibilityRole="header"
      accessibilityLabel={PRACTICE_BANNER_A11Y_LABEL}
      testID="practice-banner"
    >
      <Text
        style={[styles.text, { color: palette.bannerText }]}
        maxFontSizeMultiplier={2}
      >
        {PRACTICE_BANNER_TEXT}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  reservedSlot: {
    width: '100%',
    height: 44,
  },
  container: {
    width: '100%',
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
});
