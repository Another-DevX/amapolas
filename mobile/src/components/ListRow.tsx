import React from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { type EnvMode, FONTS, getPalette } from '../theme/tokens';
import { type IconName, LucideIcon } from './LucideIcon';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  value?: string;
  icon: IconName;
  env: EnvMode;
  onPress?: () => void;
  showChevron?: boolean;
  hideDivider?: boolean;
  accessibilityLabel?: string;
  style?: ViewStyle;
  testID?: string;
}

/**
 * Exact match to Amapolas-A37/ui.cjs `row()`:
 * - Left LucideIcon, bold 19sp ink title, optional 15sp subtitle
 * - Optional bold 18sp right value OR ChevronRight when interactive
 * - 1px `line` divider at bottom, minHeight: 62
 */
export function ListRow({
  title,
  subtitle,
  value,
  icon,
  env,
  onPress,
  showChevron,
  hideDivider = false,
  accessibilityLabel,
  style,
  testID,
}: ListRowProps) {
  const palette = getPalette(env);
  const shouldShowChevron = showChevron ?? (Boolean(onPress) && !value);

  const content = (
    <View
      style={[
        styles.row,
        !hideDivider && { borderBottomWidth: 1, borderBottomColor: palette.line },
        style,
      ]}
    >
      <View style={styles.leftIcon}>
        <LucideIcon name={icon} size={24} color={palette.ink} />
      </View>

      <View style={styles.textCol}>
        <Text
          style={[styles.title, { color: palette.ink }]}
          maxFontSizeMultiplier={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={[styles.subtitle, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      {value ? (
        <Text
          style={[styles.value, { color: palette.ink }]}
          maxFontSizeMultiplier={2}
        >
          {value}
        </Text>
      ) : shouldShowChevron ? (
        <LucideIcon name="ChevronRight" size={20} color={palette.ink} />
      ) : null}
    </View>
  );

  if (!onPress) {
    return (
      <View
        accessible
        accessibilityLabel={
          accessibilityLabel ??
          [title, subtitle, value].filter(Boolean).join(', ')
        }
        testID={testID}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel ??
        [title, subtitle, value].filter(Boolean).join(', ')
      }
      testID={testID}
      style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    gap: 12,
  },
  leftIcon: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    fontWeight: '600',
  },
  subtitle: {
    fontFamily: FONTS.sans,
    fontSize: 15,
    fontWeight: '400',
    opacity: 0.78,
  },
  value: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
});
