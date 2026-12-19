import React from 'react';
import { StyleSheet, Text, TextStyle } from 'react-native';
import { EnvMode, getPalette, TYPOGRAPHY } from '../theme/tokens';
import { formatPesos } from '../utils/format';

export interface AmountTextProps {
  amountCents: number;
  env: EnvMode;
  size?: 'normal' | 'large';
  style?: TextStyle;
  accessibilityLabel?: string;
  testID?: string;
}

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

  return (
    <Text
      style={[
        styles.base,
        {
          color: palette.text,
          fontSize: size === 'large' ? TYPOGRAPHY.amountLarge : TYPOGRAPHY.amount,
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
    fontWeight: '800',
    letterSpacing: -0.5,
  },
});
