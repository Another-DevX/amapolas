import React from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { type EnvMode, FONTS, getPalette } from '../theme/tokens';
import { hapticLight } from '../utils/haptics';
import { BigButton } from './BigButton';
import { LucideIcon } from './LucideIcon';

export interface AmountKeypadProps {
  env: EnvMode;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onSubmit?: () => void;
  ctaLabel?: string;
  ctaDisabled?: boolean;
  ctaLoading?: boolean;
  style?: ViewStyle;
  testID?: string;
}

const ROWS: ReadonlyArray<readonly (string | null)[]> = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  [null, '0', 'DEL'],
];

/**
 * Exact match to Amapolas-A37/ui.cjs `keypad()`:
 * - 3x4 grid of `light` rounded-13 buttons (minHeight: 54)
 * - Bold 28sp digits 1..9, empty bottom-left, 0, Delete icon
 * - Full-width BigButton (`ctaLabel`, default "Revisar") underneath
 */
export function AmountKeypad({
  env,
  onDigit,
  onBackspace,
  onSubmit,
  ctaLabel = 'Revisar',
  ctaDisabled = false,
  ctaLoading = false,
  style,
  testID,
}: AmountKeypadProps) {
  const palette = getPalette(env);

  return (
    <View style={[styles.container, style]} testID={testID}>
      <View style={styles.grid}>
        {ROWS.map((row, rIdx) => (
          <View key={rIdx} style={styles.row}>
            {row.map((cell, cIdx) => {
              if (cell === null) {
                return <View key={cIdx} style={styles.keyEmpty} />;
              }

              const isDelete = cell === 'DEL';

              return (
                <Pressable
                  key={cIdx}
                  onPress={() => {
                    hapticLight();
                    if (isDelete) {
                      onBackspace();
                    } else {
                      onDigit(cell);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={isDelete ? 'Borrar último dígito' : cell}
                  style={({ pressed }) => [
                    styles.key,
                    {
                      backgroundColor: palette.light,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  {isDelete ? (
                    <LucideIcon name="Delete" size={24} color={palette.ink} />
                  ) : (
                    <Text
                      style={[styles.digit, { color: palette.ink }]}
                      maxFontSizeMultiplier={1.5}
                    >
                      {cell}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {onSubmit ? (
        <BigButton
          label={ctaLabel}
          onPress={onSubmit}
          env={env}
          disabled={ctaDisabled}
          loading={ctaLoading}
          style={styles.cta}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },
  grid: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  key: {
    flex: 1,
    minHeight: 54,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyEmpty: {
    flex: 1,
    minHeight: 54,
  },
  digit: {
    fontFamily: FONTS.sans,
    fontSize: 28,
    fontWeight: '700',
  },
  cta: {
    marginTop: 4,
  },
});
