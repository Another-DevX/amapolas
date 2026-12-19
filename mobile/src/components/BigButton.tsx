import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { EnvMode, FONTS, getPalette } from '../theme/tokens';
import { hapticLight, hapticMedium } from '../utils/haptics';
import { type IconName, LucideIcon } from './LucideIcon';

export interface BigButtonProps {
  label: string;
  onPress: () => void;
  env: EnvMode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: ViewStyle;
  testID?: string;
}

/**
 * Exact match to Amapolas-A37/ui.cjs `btn()`:
 * - minHeight: 58, borderRadius: 15, serif bold 20sp
 * - primary: solid `cta` fill, white text & icon
 * - secondary: `bg` fill, 1.5px `cta` border, `ink` text & icon
 * - ghost: transparent fill, no border, `ink` serif bold text
 * - danger: solid `accent` fill, white text & icon
 */
export function BigButton({
  label,
  onPress,
  env,
  variant = 'primary',
  icon,
  disabled = false,
  loading = false,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}: BigButtonProps) {
  const palette = getPalette(env);
  const isDisabled = disabled || loading;

  const backgroundColor =
    variant === 'primary'
      ? palette.cta
      : variant === 'danger'
        ? palette.accent
        : variant === 'secondary'
          ? palette.bg
          : 'transparent';

  const textColor =
    variant === 'primary' || variant === 'danger' ? '#ffffff' : palette.ink;

  const borderColor = variant === 'secondary' ? palette.cta : 'transparent';
  const borderWidth = variant === 'secondary' ? 1.5 : 0;

  return (
    <Pressable
      onPress={() => {
        if (variant === 'primary' || variant === 'danger') {
          hapticMedium();
        } else {
          hapticLight();
        }
        onPress();
      }}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor,
          borderColor,
          borderWidth,
          opacity: isDisabled ? 0.55 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <View style={styles.inner}>
          {icon ? <LucideIcon name={icon} size={23} color={textColor} /> : null}
          <Text
            style={[styles.label, { color: textColor }]}
            maxFontSizeMultiplier={2}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 58,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  label: {
    fontFamily: FONTS.serif,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
});
