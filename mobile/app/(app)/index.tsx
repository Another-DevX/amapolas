import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSession } from '@/auth/SessionContext';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PoppyFlowerSvg, PoppyPlantSvg } from '@/components/BotanicalArt';
import { ListRow } from '@/components/ListRow';
import { LucideIcon } from '@/components/LucideIcon';
import { ScreenShell } from '@/components/ScreenShell';
import { CheckpointHelpButton, GuideTarget, useFlowerGuide } from '@/guide';
import { useAccountSummary } from '@/hooks/useAmapolasApi';
import { FONTS, getPalette } from '@/theme/tokens';

function truncateAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

export default function HomeScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session, env, signOut, switchEnv, resetFlow } = useSession();
  const { registerScreen, openGuide, startPracticeTour, preferences, setPreference } =
    useFlowerGuide();
  const palette = getPalette(env);

  const [balanceHidden, setBalanceHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuView, setMenuView] = useState<'menu' | 'preferences'>('menu');

  const { data: summary, isLoading, isError, refetch } = useAccountSummary();

  useFocusEffect(
    useCallback(() => {
      registerScreen(
        'home',
        [
          'home_balance_card',
          'action_charge',
          'action_transfer',
          'action_pockets',
          'action_history',
          'action_cash',
        ],
        [],
      );
    }, [registerScreen]),
  );

  const closeMenu = () => {
    setMenuOpen(false);
    setMenuView('menu');
  };

  const handleLogout = async () => {
    closeMenu();
    await signOut();
    router.replace('/(auth)/login');
  };

  const handleResetFlow = async () => {
    closeMenu();
    await resetFlow();
    queryClient.clear();
    router.replace('/(auth)/login');
  };

  const confirmResetFlow = () => {
    Alert.alert(
      '¿Reiniciar flujo?',
      'Se borrarán los datos de prueba de este teléfono y volverás al acceso con Google.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Reiniciar',
          style: 'destructive',
          onPress: () => void handleResetFlow(),
        },
      ],
    );
  };

  const handleStartPractice = async () => {
    const returnEnv = env;
    closeMenu();
    if (env !== 'practica') {
      await switchEnv('practica');
    }
    startPracticeTour('home', returnEnv);
  };

  const handleToggleEnv = async () => {
    const nextEnv = env === 'practica' ? 'real' : 'practica';
    await switchEnv(nextEnv);
  };

  const publicKey =
    summary?.stellarPublicKey || session?.stellarPublicKey || 'G...';
  const explorerAccountUrl =
    summary?.explorerAccountUrl ||
    (publicKey.startsWith('G')
      ? `https://stellar.expert/explorer/testnet/account/${publicKey}`
      : null);

  return (
    <ScreenShell hideHeader env={env}>
      {/* Brand bar matching Amapolas-A37/ui.cjs brand() */}
      <View style={styles.brandBar}>
        <View style={styles.brandLeft}>
          <PoppyFlowerSvg env={env} size={42} />
          <Text
            style={[styles.brandName, { color: palette.ink }]}
            accessibilityRole="header"
            maxFontSizeMultiplier={2}
          >
            Amapolas
          </Text>
        </View>

        <View style={styles.brandActions}>
          <CheckpointHelpButton checkpoint="home" />
          <Pressable
            onPress={() => setMenuOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Mi billetera"
            hitSlop={10}
            style={styles.bellBtn}
            testID="home-menu-btn"
          >
            <LucideIcon name="Bell" size={26} color={palette.ink} />
          </Pressable>
        </View>
      </View>

      {/* Hero Balance Card matching Amapolas-A37/ui.cjs home() */}
      <GuideTarget targetId="home_balance_card">
        <View
          style={[styles.heroCard, { backgroundColor: palette.light }]}
          accessible
        >
          <View style={styles.plantBackdrop} pointerEvents="none">
            <PoppyPlantSvg env={env} size={145} />
          </View>

          <View style={styles.heroTopRow}>
            <Text
              style={[styles.heroLabel, { color: palette.ink }]}
              maxFontSizeMultiplier={2}
            >
              Disponible
            </Text>
            <Pressable
              onPress={() => setBalanceHidden((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={balanceHidden ? 'Mostrar saldo' : 'Ocultar saldo'}
              hitSlop={12}
              style={styles.eyeBtn}
              testID="home-toggle-balance-btn"
            >
              <LucideIcon
                name={balanceHidden ? 'EyeOff' : 'Eye'}
                size={21}
                color={palette.ink}
              />
            </Pressable>
          </View>

          <View style={styles.heroAmountWrap}>
            {isLoading && !summary ? (
              <ActivityIndicator size="large" color={palette.cta} />
            ) : balanceHidden ? (
              <Text
                style={[styles.hiddenAmount, { color: palette.ink }]}
                accessibilityLabel="Saldo oculto"
                maxFontSizeMultiplier={2}
                testID="home-available-amount"
              >
                ••••••
              </Text>
            ) : (
              <AmountText
                amountCents={summary?.availableBalanceCents ?? 0}
                env={env}
                size={44}
                testID="home-available-amount"
              />
            )}
          </View>

          <GuideTarget targetId="action_history">
            <Pressable
              onPress={() => router.push('/(app)/history')}
              accessibilityRole="button"
              accessibilityLabel="Ver movimientos"
              hitSlop={8}
              style={styles.historyLink}
              testID="home-action-history"
            >
              <Text
                style={[styles.historyLinkText, { color: palette.ink }]}
                maxFontSizeMultiplier={2}
              >
                Ver movimientos
              </Text>
              <LucideIcon name="ChevronRight" size={19} color={palette.ink} />
            </Pressable>
          </GuideTarget>
        </View>
      </GuideTarget>

      {isError ? (
        <BigButton
          label="Reintentar actualizar saldo"
          onPress={() => refetch()}
          env={env}
          variant="secondary"
        />
      ) : null}

      {/* Side-by-side Primary Action Buttons */}
      <View style={styles.primaryRow}>
        <View style={styles.halfCol}>
          <GuideTarget targetId="action_charge">
            <BigButton
              label="Cobrar"
              icon="ArrowDownLeft"
              onPress={() => router.push('/(app)/charge')}
              env={env}
              variant="primary"
              testID="home-action-charge"
            />
          </GuideTarget>
        </View>

        <View style={styles.halfCol}>
          <GuideTarget targetId="action_transfer">
            <BigButton
              label="Enviar"
              icon="ArrowUpRight"
              onPress={() => router.push('/(app)/send')}
              env={env}
              variant="primary"
              testID="home-action-send"
            />
          </GuideTarget>
        </View>
      </View>

      {/* Clean List Rows */}
      <View style={styles.listSection}>
        <GuideTarget targetId="action_pockets">
          <ListRow
            title="Apartados"
            icon="Layers"
            env={env}
            onPress={() => router.push('/(app)/pockets')}
            testID="home-action-pockets"
          />
        </GuideTarget>

        <GuideTarget targetId="action_cash">
          <ListRow
            title="Ingresar o retirar"
            icon="Wallet"
            env={env}
            onPress={() => router.push('/(app)/cash')}
            testID="home-action-cash"
          />
        </GuideTarget>
      </View>

      {/* Mi billetera Modal */}
      <Modal
        visible={menuOpen}
        animationType="slide"
        onRequestClose={() => {
          if (menuView === 'preferences') {
            setMenuView('menu');
          } else {
            closeMenu();
          }
        }}
      >
        {menuView === 'preferences' ? (
          <ScreenShell
            title="Preferencias"
            onBack={() => setMenuView('menu')}
            env={env}
            reserveFlowerSpace={false}
          >
            <Text
              style={[styles.preferencesIntro, { color: palette.ink }]}
              maxFontSizeMultiplier={2}
            >
              Ajusta cómo te acompaña la guía en tus consultas y en el recorrido guiado.
            </Text>
            <View style={styles.menuList}>
              <ListRow
                title="Leer en voz alta"
                subtitle="La guía y el recorrido hablan con voz colombiana"
                icon="Volume2"
                value={preferences.readAloud ? 'Sí' : 'No'}
                env={env}
                accessibilityLabel={`Leer en voz alta: ${preferences.readAloud ? 'Sí' : 'No'}. Tocar para cambiar`}
                onPress={() => setPreference('readAloud', !preferences.readAloud)}
              />
              <ListRow
                title="Reducir movimiento"
                subtitle="Sin animaciones de cursor, avatar ni destellos"
                icon="Pause"
                value={preferences.reduceMotion ? 'Sí' : 'No'}
                env={env}
                accessibilityLabel={`Reducir movimiento: ${preferences.reduceMotion ? 'Sí' : 'No'}. Tocar para cambiar`}
                onPress={() => setPreference('reduceMotion', !preferences.reduceMotion)}
              />
              <ListRow
                title="Guía visual"
                subtitle="Resalta el control señalado en la pantalla"
                icon="Eye"
                value={preferences.showGuideVisual ? 'Sí' : 'No'}
                env={env}
                accessibilityLabel={`Guía visual: ${preferences.showGuideVisual ? 'Sí' : 'No'}. Tocar para cambiar`}
                onPress={() => setPreference('showGuideVisual', !preferences.showGuideVisual)}
              />
              <ListRow
                title="Reiniciar flujo"
                subtitle="Borra los datos de prueba y vuelve al acceso"
                icon="RefreshCw"
                env={env}
                onPress={confirmResetFlow}
              />
            </View>
          </ScreenShell>
        ) : (
          <ScreenShell
            title="Mi billetera"
            onBack={closeMenu}
            env={env}
            reserveFlowerSpace={false}
          >
            <View style={[styles.addressBox, { backgroundColor: palette.light }]}>
              <View style={styles.walletStatusRow}>
                <Text
                  style={[styles.addressTitle, { color: palette.ink }]}
                  maxFontSizeMultiplier={2}
                >
                  {summary?.horizonSynced
                    ? 'Stellar Testnet · En línea'
                    : 'Stellar Testnet'}
                </Text>
                {summary?.xlmBalance ? (
                  <Text style={[styles.xlmPill, { color: palette.accent }]}>
                    {Number(summary.xlmBalance).toFixed(2)} XLM
                  </Text>
                ) : null}
              </View>

              {summary?.usdcBalance ? (
                <View style={[styles.demoAssetRow, { borderColor: palette.line }]}>
                  <Text
                    style={[styles.demoAssetLabel, { color: palette.textMuted }]}
                    maxFontSizeMultiplier={2}
                  >
                    USDC demo (sin valor real)
                  </Text>
                  <Text
                    style={[styles.demoAssetValue, { color: palette.ink }]}
                    maxFontSizeMultiplier={2}
                    testID="wallet-usdc-balance"
                  >
                    {Number(summary.usdcBalance).toFixed(2)} USDC
                  </Text>
                </View>
              ) : null}

              <Pressable
                onPress={() => void Share.share({ message: publicKey })}
                accessibilityRole="button"
                accessibilityLabel="Compartir dirección Stellar"
                style={styles.addressCopy}
              >
                <Text
                  style={[styles.addressValue, { color: palette.ink }]}
                  maxFontSizeMultiplier={2}
                >
                  {truncateAddress(publicKey)}
                </Text>
              </Pressable>

              {explorerAccountUrl ? (
                <Pressable
                  onPress={() => void Linking.openURL(explorerAccountUrl)}
                  accessibilityRole="link"
                  style={styles.explorerLink}
                >
                  <Text style={[styles.explorerLinkText, { color: palette.cta }]}>
                    Ver cuenta en Stellar Expert ↗
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.menuList}>
              <ListRow
                title={
                  env === 'practica'
                    ? 'Repetir recorrido guiado'
                    : 'Probar en modo práctica'
                }
                subtitle="5 pasos con voz · Sin dinero real"
                icon="Play"
                env={env}
                onPress={() => void handleStartPractice()}
                testID="home-action-practice"
              />
              <ListRow
                title={
                  env === 'practica'
                    ? 'Ver cuenta real (revisión)'
                    : 'Cambiar a modo práctica'
                }
                subtitle={
                  env === 'practica'
                    ? 'Verde · Pagos reales deshabilitados'
                    : 'Morado · Sin dinero real'
                }
                icon={env === 'practica' ? 'Eye' : 'RefreshCw'}
                env={env}
                onPress={() => void handleToggleEnv()}
                testID="home-action-env"
              />
              <ListRow
                title="Preferencias de guía"
                subtitle="Voz, movimiento y guía visual"
                icon="Settings"
                env={env}
                onPress={() => setMenuView('preferences')}
              />
              <ListRow
                title="Ayuda"
                subtitle="Preguntas frecuentes y guía por voz"
                icon="CircleHelp"
                env={env}
                onPress={() => {
                  closeMenu();
                  openGuide();
                }}
              />
              <ListRow
                title="Cerrar sesión"
                icon="LogOut"
                env={env}
                onPress={handleLogout}
                testID="home-action-logout"
              />
            </View>
          </ScreenShell>
        )}
      </Modal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  brandBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandName: {
    fontFamily: FONTS.serifBold,
    fontSize: 31,
  },
  brandActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bellBtn: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    borderRadius: 22,
    minHeight: 220,
    padding: 20,
    overflow: 'hidden',
    justifyContent: 'space-between',
    position: 'relative',
  },
  plantBackdrop: {
    position: 'absolute',
    right: -4,
    top: -6,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroLabel: {
    fontFamily: FONTS.serif,
    fontSize: 21,
  },
  eyeBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAmountWrap: {
    marginVertical: 6,
  },
  hiddenAmount: {
    fontFamily: FONTS.serifBold,
    fontSize: 44,
    letterSpacing: 2,
  },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    minHeight: 52,
    paddingVertical: 8,
    paddingRight: 8,
  },
  historyLinkText: {
    fontFamily: FONTS.serif,
    fontSize: 18,
  },
  primaryRow: {
    flexDirection: 'row',
    gap: 13,
    marginTop: 4,
  },
  halfCol: {
    flex: 1,
  },
  listSection: {
    marginTop: 4,
  },
  menuList: {
    marginTop: 8,
  },
  preferencesIntro: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 26,
    opacity: 0.86,
  },
  addressBox: {
    borderRadius: 16,
    padding: 16,
    gap: 6,
    marginTop: 4,
  },
  addressCopy: {
    minHeight: 52,
    justifyContent: 'center',
  },
  walletStatusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  demoAssetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 12,
  },
  demoAssetLabel: {
    fontFamily: FONTS.sans,
    fontSize: 16,
    flexShrink: 1,
  },
  demoAssetValue: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
  },
  xlmPill: {
    fontFamily: FONTS.sansBold,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  explorerLink: {
    marginTop: 4,
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: 4,
  },
  explorerLinkText: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
  },
  addressTitle: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
    opacity: 0.82,
  },
  addressValue: {
    fontFamily: FONTS.sansBold,
    fontSize: 18,
    lineHeight: 25,
  },
});
