import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSession } from '../auth/SessionContext';
import { EnvMode, getPalette, LAYOUT, TYPOGRAPHY } from '../theme/tokens';
import { BigButton } from './BigButton';
import { PracticeBanner } from './PracticeBanner';

export interface ScreenShellProps {
  title: string;
  subtitle?: string;
  env?: EnvMode;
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
 * - Consistent header hierarchy
 * - Reserved bottom padding for the centered fixed FlowerGuide
 * - Full blocking Env Discrepancy Guard
 */
export function ScreenShell({
  title,
  subtitle,
  env: envOverride,
  scrollable = true,
  reserveFlowerSpace = true,
  discrepancyError,
  children,
}: ScreenShellProps) {
  const { env: sessionEnv, envDiscrepancyError, clearEnvDiscrepancy } = useSession();
  const activeEnv = envOverride ?? sessionEnv;
  const palette = getPalette(activeEnv);

  const blockingError = discrepancyError || envDiscrepancyError;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: palette.bg }]}
      edges={['top', 'left', 'right', 'bottom']}
    >
      <PracticeBanner env={activeEnv} />

      {blockingError ? (
        <View
          style={[styles.blockedContainer, { backgroundColor: palette.dangerBg }]}
          accessible
          accessibilityRole="alert"
          testID="env-discrepancy-guard"
        >
          <Text
            style={[styles.blockedTitle, { color: palette.danger }]}
            maxFontSizeMultiplier={2}
          >
            Operación bloqueada
          </Text>
          <Text
            style={[styles.blockedBody, { color: palette.text }]}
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
              <View style={styles.header}>
                <Text
                  style={[styles.title, { color: palette.text }]}
                  accessibilityRole="header"
                  maxFontSizeMultiplier={2}
                >
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[styles.subtitle, { color: palette.textMuted }]}
                    maxFontSizeMultiplier={2}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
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
              <View style={styles.header}>
                <Text
                  style={[styles.title, { color: palette.text }]}
                  accessibilityRole="header"
                  maxFontSizeMultiplier={2}
                >
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[styles.subtitle, { color: palette.textMuted }]}
                    maxFontSizeMultiplier={2}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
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
  header: {
    gap: 6,
  },
  title: {
    fontSize: TYPOGRAPHY.title,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: TYPOGRAPHY.body,
  },
  blockedContainer: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 16,
  },
  blockedTitle: {
    fontSize: TYPOGRAPHY.title,
    fontWeight: '800',
  },
  blockedBody: {
    fontSize: TYPOGRAPHY.body,
    lineHeight: 26,
  },
});
