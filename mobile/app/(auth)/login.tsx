import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AccountMismatchError } from '@/api/client';
import { useSession } from '@/auth/SessionContext';
import { getPendingSignup, PendingSignupState } from '@/auth/turnkeyWallet';
import { BigButton } from '@/components/BigButton';
import { PoppyFlowerSvg, PoppyPlantSvg } from '@/components/BotanicalArt';
import { ScreenShell } from '@/components/ScreenShell';
import { StateView } from '@/components/StateView';
import { FONTS, getPalette } from '@/theme/tokens';

type QaScenario = 'normal' | 'cancel' | 'timeout' | 'different_google';
type LoginViewState = 'login' | 'loading' | 'cancelled' | 'error';

export default function LoginScreen() {
  const router = useRouter();
  const { signIn, session, env } = useSession();
  const palette = getPalette(env);

  const [viewState, setViewState] = useState<LoginViewState>('login');
  const [errorMessage, setErrorMessage] = useState<string>(
    'Revisa tu conexión e inténtalo|con la misma cuenta de Google.',
  );
  const [pendingSignup, setPendingSignup] = useState<PendingSignupState | null>(null);

  // Subtle pilot QA test toggle hidden in a tiny footer link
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
    setViewState('loading');

    try {
      const result = await signIn({
        env,
        cancelled: qaScenario === 'cancel',
        simulateTimeout: qaScenario === 'timeout',
        googleSub:
          qaScenario === 'different_google'
            ? 'google-sub-otra-cuenta-999'
            : undefined,
      });

      if (!result) {
        setViewState('cancelled');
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
        setErrorMessage(
          'Revisa tu conexión e inténtalo|con la misma cuenta de Google.',
        );
      }
      setViewState('error');
    }
  };

  if (viewState === 'loading') {
    return (
      <ScreenShell title="Acceso" env={env} reserveFlowerSpace={false}>
        <StateView
          icon="RefreshCw"
          title="Abriendo tu billetera…"
          message="Verificando tu cuenta de Google"
          env={env}
          testID="login-loading-state"
        />
      </ScreenShell>
    );
  }

  if (viewState === 'cancelled') {
    return (
      <ScreenShell
        title="Acceso"
        onBack={() => setViewState('login')}
        env={env}
        reserveFlowerSpace={false}
      >
        <StateView
          icon="Lock"
          title="Acceso cancelado"
          message="Tu sesión sigue cerrada."
          primaryLabel="Volver"
          onPrimary={() => setViewState('login')}
          env={env}
          testID="login-cancelled-state"
        />
      </ScreenShell>
    );
  }

  if (viewState === 'error') {
    return (
      <ScreenShell
        title="Acceso"
        onBack={() => setViewState('login')}
        env={env}
        reserveFlowerSpace={false}
      >
        <StateView
          icon="WifiOff"
          title="No pudimos entrar"
          message={errorMessage}
          primaryLabel="Volver a intentar"
          onPrimary={() => setViewState('login')}
          env={env}
          testID="login-error-state"
        />
      </ScreenShell>
    );
  }

  return (
    <ScreenShell hideHeader env={env} reserveFlowerSpace={false}>
      <View style={styles.container}>
        <View style={styles.brandRow}>
          <PoppyFlowerSvg env={env} size={46} />
          <Text
            style={[styles.brandTitle, { color: palette.ink }]}
            accessibilityRole="header"
            maxFontSizeMultiplier={2}
          >
            Amapolas
          </Text>
        </View>

        <View style={styles.plantWrap}>
          <PoppyPlantSvg env={env} width={145} height={235} />
        </View>

        <Text
          style={[styles.subtitle, { color: palette.ink }]}
          maxFontSizeMultiplier={2}
        >
          Tu negocio, en tus manos.
        </Text>

        {/* Login button is strictly NEVER wrapped in GuideTarget */}
        <View style={styles.ctaWrap}>
          <BigButton
            label={
              pendingSignup
                ? 'Recuperar y continuar con Google'
                : 'Continuar con Google'
            }
            onPress={handleGoogleSignIn}
            env={env}
            variant="secondary"
            accessibilityHint="Abre el acceso con tu cuenta de Google en modo práctica"
            testID="google-login-button"
          />
        </View>

        <Text
          style={[styles.caption, { color: palette.ink }]}
          maxFontSizeMultiplier={2}
        >
          Usa siempre la misma cuenta.
        </Text>

        <View style={styles.pilotFooter}>
          <Pressable
            onPress={() => {
              const next = !showPilotQa;
              setShowPilotQa(next);
              if (!next) setQaScenario('normal');
            }}
            accessibilityRole="button"
            hitSlop={10}
            style={styles.pilotToggle}
          >
            <Text style={[styles.pilotToggleText, { color: palette.ink }]}>
              {showPilotQa ? 'Ocultar opciones piloto' : 'Opciones piloto'}
            </Text>
          </Pressable>

          {showPilotQa ? (
            <View
              style={[
                styles.qaBox,
                { backgroundColor: palette.light, borderColor: palette.line },
              ]}
            >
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
                        backgroundColor: selected ? palette.soft : palette.bg,
                        borderColor: selected ? palette.cta : palette.line,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.qaChipText,
                        {
                          color: palette.ink,
                          fontFamily: selected ? FONTS.sansBold : FONTS.sans,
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
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 28,
    paddingBottom: 16,
    gap: 18,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  brandTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 34,
  },
  plantWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  subtitle: {
    fontFamily: FONTS.sans,
    fontSize: 22,
    textAlign: 'center',
    marginTop: 4,
  },
  ctaWrap: {
    width: '100%',
    marginTop: 8,
  },
  caption: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'center',
    opacity: 0.9,
  },
  pilotFooter: {
    width: '100%',
    alignItems: 'center',
    marginTop: 20,
    gap: 10,
  },
  pilotToggle: {
    minHeight: 52,
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  pilotToggleText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 18,
    opacity: 0.78,
    textDecorationLine: 'underline',
  },
  qaBox: {
    width: '100%',
    borderRadius: 15,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  qaChip: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  qaChipText: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
  },
});
