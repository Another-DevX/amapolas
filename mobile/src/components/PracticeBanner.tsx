import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  EnvMode,
  getPalette,
  PRACTICE_BANNER_A11Y_LABEL,
  PRACTICE_BANNER_TEXT,
  TYPOGRAPHY,
} from '../theme/tokens';

export interface PracticeBannerProps {
  env: EnvMode;
}

/**
 * Persistent, unmovable banner rendered in practice mode across ALL screens,
 * receipts, review modals, error screens, and TalkBack announcements.
 */
export function PracticeBanner({ env }: PracticeBannerProps) {
  if (env !== 'practica') {
    return null;
  }

  const palette = getPalette(env);

  return (
    <View
      style={[styles.container, { backgroundColor: palette.bannerBg }]}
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
  container: {
    width: '100%',
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
});
