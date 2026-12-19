import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { type EnvMode, FONTS, getPalette } from '../theme/tokens';
import { BigButton } from './BigButton';
import { type IconName, LucideIcon } from './LucideIcon';

export interface StateViewProps {
  icon: IconName;
  title: string;
  /** Optional formatted amount string (e.g. "$15.000" or "9,50 USDC"). */
  amount?: string;
  /** Message lines (supports `|`-delimited or `\n`-delimited lines like views.cjs). */
  message?: string;
  env: EnvMode;
  primaryLabel?: string;
  onPrimary?: () => void;
  primaryIcon?: IconName;
  secondaryLabel?: string;
  onSecondary?: () => void;
  secondaryVariant?: 'secondary' | 'ghost';
  style?: ViewStyle;
  testID?: string;
}

/**
 * Exact match to Amapolas-A37/ui.cjs `state()` and `views.cjs` `success()`:
 * - Centered 104x104 `soft` circle with 48px LucideIcon
 * - Centered serif bold title (29sp, or 24sp if title.length > 19)
 * - Optional huge serif amount
 * - Centered 19sp message lines
 * - Primary & optional secondary BigButtons at bottom
 */
export function StateView({
  icon,
  title,
  amount,
  message,
  env,
  primaryLabel,
  onPrimary,
  primaryIcon,
  secondaryLabel,
  onSecondary,
  secondaryVariant = 'ghost',
  style,
  testID,
}: StateViewProps) {
  const palette = getPalette(env);
  const titleFontSize = title.length > 19 ? 24 : 29;
  const amountFontSize = amount?.includes('USDC') ? 48 : 56;
  const lines = message
    ? message.split(/\||\n/).map((l) => l.trim()).filter(Boolean)
    : [];

  return (
    <View style={[styles.container, style]} testID={testID}>
      <View style={styles.body}>
        <View style={[styles.circle, { backgroundColor: palette.soft }]}>
          <LucideIcon name={icon} size={48} color={palette.ink} />
        </View>

        <Text
          style={[
            styles.title,
            { color: palette.ink, fontSize: titleFontSize },
          ]}
          accessibilityRole="header"
          maxFontSizeMultiplier={2}
        >
          {title}
        </Text>

        {amount ? (
          <Text
            style={[
              styles.amount,
              { color: palette.ink, fontSize: amountFontSize },
            ]}
            maxFontSizeMultiplier={2}
          >
            {amount}
          </Text>
        ) : null}

        {lines.length > 0 ? (
          <View style={styles.messageWrap}>
            {lines.map((line, idx) => (
              <Text
                key={idx}
                style={[styles.message, { color: palette.ink }]}
                maxFontSizeMultiplier={2}
              >
                {line}
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      {(primaryLabel && onPrimary) || (secondaryLabel && onSecondary) ? (
        <View style={styles.actions}>
          {primaryLabel && onPrimary ? (
            <BigButton
              label={primaryLabel}
              onPress={onPrimary}
              env={env}
              icon={primaryIcon}
            />
          ) : null}
          {secondaryLabel && onSecondary ? (
            <BigButton
              label={secondaryLabel}
              onPress={onSecondary}
              env={env}
              variant={secondaryVariant}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingVertical: 16,
    gap: 24,
  },
  body: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 24,
    gap: 16,
  },
  circle: {
    width: 104,
    height: 104,
    borderRadius: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: {
    fontFamily: FONTS.serif,
    fontWeight: '700',
    textAlign: 'center',
  },
  amount: {
    fontFamily: FONTS.serif,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  messageWrap: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
  },
  message: {
    fontFamily: FONTS.sans,
    fontSize: 19,
    lineHeight: 27,
    textAlign: 'center',
  },
  actions: {
    gap: 10,
    width: '100%',
  },
});
