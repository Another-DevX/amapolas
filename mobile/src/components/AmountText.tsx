import React from 'react';
import { StyleSheet, Text, TextStyle } from 'react-native';
import { EnvMode, FONTS, getPalette } from '../theme/tokens';
import { formatPesos } from '../utils/format';

export interface AmountTextProps {
  amountCents: number;
  env: EnvMode;
  size?: 'normal' | 'large' | number;
  style?: TextStyle;
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Huge serif bold `ink` amount display matching Amapolas-A37/ui.cjs `amount()`.
 */
export function AmountText({
  amountCents,
  env,
  size = 'normal',
  style,
  accessibilityLabel,
  testID,
}: AmountTextProps) {
  const palette = getPalette(env);
  const formatted = formatPesos(amountCents);
  const fontSize =
    typeof size === 'number' ? size : size === 'large' ? 56 : 46;

  return (
    <Text
      style={[
        styles.base,
        {
          color: palette.ink,
          fontSize,
        },
        style,
      ]}
      accessibilityLabel={accessibilityLabel ?? `${formatted} pesos`}
      maxFontSizeMultiplier={2}
      testID={testID}
    >
      {formatted}
    </Text>
  );
}

const styles = StyleSheet.create({
  base: {
    fontFamily: FONTS.serif,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.4,
  },
});
