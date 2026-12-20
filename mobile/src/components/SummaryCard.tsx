import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { type EnvMode, FONTS, getPalette } from '../theme/tokens';

export interface SummaryCardProps {
  rows: ReadonlyArray<readonly [string, string]>;
  env: EnvMode;
  style?: ViewStyle;
  testID?: string;
}

/**
 * Exact match to Amapolas-A37/ui.cjs `summary()`:
 * - borderRadius: 19, backgroundColor: `light`
 * - Clean rows of [label, value] with 17sp left / 18sp bold right
 */
export function SummaryCard({ rows, env, style, testID }: SummaryCardProps) {
  const palette = getPalette(env);

  return (
    <View
      style={[styles.card, { backgroundColor: palette.light }, style]}
      testID={testID}
    >
      {rows.map(([label, value], idx) => (
        <View
          key={`${label}-${idx}`}
          style={styles.row}
          accessible
          accessibilityLabel={`${label}: ${value}`}
        >
          <Text
            style={[styles.label, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {label}
          </Text>
          <Text
            style={[styles.value, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8,
  },
  label: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
    flex: 1,
  },
  value: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
    lineHeight: 25,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    flexShrink: 1,
    maxWidth: '62%',
  },
});
