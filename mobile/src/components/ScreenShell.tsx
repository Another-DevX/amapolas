import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSession } from '../auth/SessionContext';
import { EnvMode, FONTS, getPalette, LAYOUT, TYPOGRAPHY } from '../theme/tokens';
import { BigButton } from './BigButton';
import { LucideIcon } from './LucideIcon';
import { PracticeBanner } from './PracticeBanner';

export interface ScreenShellProps {
  title?: string;
  subtitle?: string;
  env?: EnvMode;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  hideHeader?: boolean;
  scrollable?: boolean;
  reserveFlowerSpace?: boolean;
  /** Optional explicit discrepancy message to trigger the full blocking guard. */
  discrepancyError?: string | null;
  children: React.ReactNode;
}

/**
 * Shared screen wrapper enforcing Real/Practice structural parity:
 * - SafeAreaView + KeyboardAvoidingView
 * - Persistent PracticeBanner (also preserved on blocking error screens)
 * - Centered serif header matching Amapolas-A37/ui.cjs `header()` with optional back ArrowLeft
 * - Reserved bottom padding for the centered fixed FlowerGuide badge
 * - Full blocking Env Discrepancy Guard
 */
export function ScreenShell({
  title = '',
  subtitle,
  env: envOverride,
  onBack,
  rightAction,
  hideHeader = false,
  scrollable = true,
  reserveFlowerSpace = true,
  discrepancyError,
  children,
}: ScreenShellProps) {
  const { env: sessionEnv, envDiscrepancyError, clearEnvDiscrepancy } = useSession();
  const activeEnv = envOverride ?? sessionEnv;
  const palette = getPalette(activeEnv);

  const blockingError = discrepancyError || envDiscrepancyError;
  const titleFontSize = title.length > 18 ? 23 : 27;

  const renderHeader = () => {
    if (hideHeader || !title) {
      return null;
    }
    return (
      <View style={styles.headerWrap}>
        <View style={styles.headerRow}>
          {onBack ? (
            <Pressable
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Volver"
              hitSlop={8}
              style={styles.backBtn}
            >
              <LucideIcon name="ArrowLeft" size={27} color={palette.ink} />
            </Pressable>
          ) : (
            <View style={styles.backPlaceholder} />
          )}

          <Text
            style={[
              styles.title,
              { color: palette.ink, fontSize: titleFontSize },
            ]}
            accessibilityRole="header"
            numberOfLines={2}
            maxFontSizeMultiplier={2}
          >
            {title}
          </Text>

          {rightAction ? (
            <View style={styles.rightActionSlot}>{rightAction}</View>
          ) : (
            <View style={styles.backPlaceholder} />
          )}
        </View>

        {subtitle ? (
          <Text
            style={[styles.subtitle, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: palette.bg }]}
      edges={['top', 'left', 'right', 'bottom']}
    >
      <PracticeBanner env={activeEnv} reserveSpace />

      {blockingError ? (
        <View
          style={[styles.blockedContainer, { backgroundColor: palette.soft }]}
          accessible
          accessibilityRole="alert"
          testID="env-discrepancy-guard"
        >
          <Text
            style={[styles.blockedTitle, { color: palette.accent }]}
            maxFontSizeMultiplier={2}
          >
            Operación bloqueada
          </Text>
          <Text
            style={[styles.blockedBody, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {blockingError}
          </Text>
          <BigButton
            label="Entendido, volver a modo seguro"
            onPress={clearEnvDiscrepancy}
            env={activeEnv}
            variant="danger"
          />
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          {scrollable ? (
            <ScrollView
              contentContainerStyle={[
                styles.content,
                reserveFlowerSpace && { paddingBottom: LAYOUT.flowerSlotHeight + 24 },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              {renderHeader()}
              {children}
            </ScrollView>
          ) : (
            <View
              style={[
                styles.content,
                styles.flex,
                reserveFlowerSpace && { paddingBottom: LAYOUT.flowerSlotHeight + 24 },
              ]}
            >
              {renderHeader()}
              {children}
            </View>
          )}
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: LAYOUT.screenPaddingX,
    paddingTop: LAYOUT.screenPaddingTop,
    gap: LAYOUT.sectionGap,
  },
  headerWrap: {
    gap: 6,
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: LAYOUT.minTouchTarget,
  },
  backBtn: {
    width: LAYOUT.minTouchTarget,
    height: LAYOUT.minTouchTarget,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  backPlaceholder: {
    width: LAYOUT.minTouchTarget,
    height: LAYOUT.minTouchTarget,
  },
  rightActionSlot: {
    minWidth: LAYOUT.minTouchTarget,
    minHeight: LAYOUT.minTouchTarget,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontFamily: FONTS.serifBold,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: FONTS.sans,
    fontSize: TYPOGRAPHY.body,
    lineHeight: 26,
    textAlign: 'center',
    opacity: 0.9,
  },
  blockedContainer: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 16,
  },
  blockedTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: TYPOGRAPHY.title,
  },
  blockedBody: {
    fontFamily: FONTS.sans,
    fontSize: TYPOGRAPHY.body,
    lineHeight: 27,
  },
});
