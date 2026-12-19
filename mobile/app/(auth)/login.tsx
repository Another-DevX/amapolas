import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AccountMismatchError } from '@/api/client';
import { useSession } from '@/auth/SessionContext';
import { getPendingSignup, PendingSignupState } from '@/auth/turnkeyWallet';
import { BigButton } from '@/components/BigButton';
import { ScreenShell } from '@/components/ScreenShell';
import { getPalette, LAYOUT, TYPOGRAPHY } from '@/theme/tokens';

type QaScenario = 'normal' | 'cancel' | 'timeout' | 'different_google';

export default function LoginScreen() {
  const router = useRouter();
  const { signIn, env, session, providerMode } = useSession();
  const palette = getPalette(env);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingSignup, setPendingSignup] = useState<PendingSignupState | null>(null);

  // Subtle hackathon QA helper ONLY for pilot-blocking tests (never real payments or seeds)
  const [showPilotQa, setShowPilotQa] = useState(false);
  const [qaScenario, setQaScenario] = useState<QaScenario>('normal');

  useEffect(() => {
    if (session) {
      router.replace('/(app)');
    }
  }, [session, router]);

  useEffect(() => {
    getPendingSignup().then(setPendingSignup).catch(() => {});
  }, []);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const result = await signIn({
        env: 'practica',
        cancelled: qaScenario === 'cancel',
        simulateTimeout: qaScenario === 'timeout',
        googleSub:
          qaScenario === 'different_google'
            ? 'google-sub-otra-cuenta-999'
            : undefined,
      });

      if (!result) {
        setStatusMessage(
          'Cancelaste el inicio con Google. Sigues fuera de tu cuenta.',
        );
        return;
      }

      setPendingSignup(null);
      router.replace('/(app)');
    } catch (err) {
      const nextPending = await getPendingSignup().catch(() => null);
      setPendingSignup(nextPending);

      if (err instanceof AccountMismatchError) {
        setErrorMessage(err.message);
      } else if (err instanceof Error) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('No pudimos completar el inicio con Google.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenShell
      title="Amapolas"
      subtitle="Entra con tu cuenta de Google para practicar ventas y apartados sin administrar llaves."
      env="practica"
      reserveFlowerSpace={false}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text
          style={[styles.cardTitle, { color: palette.text }]}
          maxFontSizeMultiplier={2}
        >
          Acceso único y seguro
        </Text>
        <Text
          style={[styles.cardBody, { color: palette.textMuted }]}
          maxFontSizeMultiplier={2}
        >
          El selector y el consentimiento pertenecen a Google. No guardamos
          frases semilla en tu teléfono.
        </Text>

        <View
          style={[
            styles.providerPill,
            { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
          ]}
          testID="turnkey-provider-pill"
        >
          <Text
            style={[styles.providerPillText, { color: palette.textMuted }]}
            maxFontSizeMultiplier={2}
          >
            {providerMode === 'turnkey_wallet_kit'
              ? 'Proveedor: Turnkey WalletKit (Google OAuth)'
              : 'Proveedor: Turnkey WalletKit (modo demo local sin llaves .env)'}
          </Text>
        </View>

        {pendingSignup ? (
          <View
            style={[
              styles.noticeBox,
              { backgroundColor: palette.surfaceAlt, borderColor: palette.accent },
            ]}
            accessible
            accessibilityRole="alert"
          >
            <Text
              style={[styles.noticeTitle, { color: palette.text }]}
              maxFontSizeMultiplier={2}
            >
              Alta pendiente detectada
            </Text>
            <Text
              style={[styles.noticeBody, { color: palette.textMuted }]}
              maxFontSizeMultiplier={2}
            >
              Recuperaremos tu registro pendiente antes de crear uno nuevo.
            </Text>
          </View>
        ) : null}

        {statusMessage ? (
          <View
            style={[
              styles.noticeBox,
              { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
            ]}
            accessible
            accessibilityRole="alert"
          >
            <Text
              style={[styles.noticeBody, { color: palette.text }]}
              maxFontSizeMultiplier={2}
            >
              {statusMessage}
            </Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View
            style={[
              styles.noticeBox,
              { backgroundColor: palette.dangerBg, borderColor: palette.danger },
            ]}
            accessible
            accessibilityRole="alert"
          >
            <Text
              style={[styles.noticeBody, { color: palette.danger }]}
              maxFontSizeMultiplier={2}
            >
              {errorMessage}
            </Text>
          </View>
        ) : null}

        {/* Login button is strictly NEVER wrapped in GuideTarget */}
        <BigButton
          label={
            pendingSignup
              ? 'Recuperar y continuar con Google'
              : 'Continuar con Google'
          }
          onPress={handleGoogleSignIn}
          env="practica"
          loading={busy}
          accessibilityHint="Abre el acceso con tu cuenta de Google en modo práctica"
          testID="google-login-button"
        />
      </View>

      <View
        style={[
          styles.qaCard,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <View style={styles.qaHeader}>
          <Text
            style={[styles.qaLabel, { color: palette.textMuted }]}
            maxFontSizeMultiplier={2}
          >
            Pruebas piloto (Práctica)
          </Text>
          <Switch
            value={showPilotQa}
            onValueChange={(val) => {
              setShowPilotQa(val);
              if (!val) setQaScenario('normal');
            }}
            accessibilityLabel="Mostrar opciones de pruebas piloto en práctica"
          />
        </View>

        {showPilotQa ? (
          <View style={styles.qaOptions}>
            {(
              [
                { id: 'normal', label: 'Flujo normal (Google + Stellar)' },
                { id: 'cancel', label: 'Simular cancelación de Google' },
                { id: 'timeout', label: 'Simular timeout (alta pendiente)' },
                { id: 'different_google', label: 'Simular otra cuenta Google' },
              ] as const
            ).map((opt) => {
              const selected = qaScenario === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setQaScenario(opt.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[
                    styles.qaChip,
                    {
                      backgroundColor: selected
                        ? palette.surfaceAlt
                        : palette.surface,
                      borderColor: selected ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.qaChipText,
                      {
                        color: selected ? palette.primary : palette.text,
                        fontWeight: selected ? '700' : '500',
                      },
                    ]}
                    maxFontSizeMultiplier={2}
                  >
                    {selected ? '● ' : '○ '}
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1.5,
    borderRadius: LAYOUT.cardRadius,
    padding: 20,
    gap: 16,
  },
  cardTitle: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
  },
  cardBody: {
    fontSize: TYPOGRAPHY.body,
    lineHeight: 26,
  },
  providerPill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  providerPillText: {
    fontSize: 14,
    fontWeight: '600',
  },
  noticeBox: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },
  noticeTitle: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '800',
  },
  noticeBody: {
    fontSize: TYPOGRAPHY.body,
    lineHeight: 25,
  },
  qaCard: {
    borderWidth: 1,
    borderRadius: LAYOUT.cardRadius,
    padding: 16,
    gap: 12,
  },
  qaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: LAYOUT.minTouchTarget,
  },
  qaLabel: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
  },
  qaOptions: {
    gap: 10,
  },
  qaChip: {
    minHeight: LAYOUT.minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: 'center',
  },
  qaChipText: {
    fontSize: TYPOGRAPHY.body,
  },
});
