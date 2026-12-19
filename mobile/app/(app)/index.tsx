import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSession } from '@/auth/SessionContext';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { ScreenShell } from '@/components/ScreenShell';
import { GuideTarget, useFlowerGuide } from '@/guide';
import { useAccountSummary } from '@/hooks/useAmapolasApi';
import { getPalette, LAYOUT, TYPOGRAPHY } from '@/theme/tokens';
import { formatPesos } from '@/utils/format';

function truncateAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

export default function HomeScreen() {
  const router = useRouter();
  const { session, env, signOut } = useSession();
  const { registerScreen } = useFlowerGuide();
  const palette = getPalette(env);

  const { data: summary, isLoading, isError, refetch } = useAccountSummary();

  useEffect(() => {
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
  }, [registerScreen]);

  const handleLogout = async () => {
    await signOut();
    router.replace('/(auth)/login');
  };

  const publicKey = summary?.stellarPublicKey || session?.stellarPublicKey || 'G...';

  return (
    <ScreenShell
      title="Inicio"
      subtitle={`Hola, ${session?.displayName || 'Emprendedora'}`}
      env={env}
    >
      <GuideTarget targetId="home_balance_card">
        <View
          style={[
            styles.balanceCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          accessible
        >
          <View style={styles.balanceHeader}>
            <Text
              style={[styles.balanceLabel, { color: palette.textMuted }]}
              maxFontSizeMultiplier={2}
            >
              Disponible
            </Text>
            <View
              style={[
                styles.modePill,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
              ]}
            >
              <Text
                style={[styles.modePillText, { color: palette.primary }]}
                maxFontSizeMultiplier={2}
              >
                {env === 'practica' ? 'Práctica · AMAP' : 'Real'}
              </Text>
            </View>
          </View>

          {isLoading && !summary ? (
            <ActivityIndicator size="large" color={palette.primary} />
          ) : (
            <AmountText
              amountCents={summary?.availableBalanceCents ?? 0}
              env={env}
              size="large"
              testID="home-available-amount"
            />
          )}

          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          <View style={styles.breakdownGrid}>
            <View style={styles.breakdownRow}>
              <Text
                style={[styles.breakdownLabel, { color: palette.textMuted }]}
                maxFontSizeMultiplier={2}
              >
                Saldo confirmado
              </Text>
              <Text
                style={[styles.breakdownValue, { color: palette.text }]}
                maxFontSizeMultiplier={2}
              >
                {formatPesos(summary?.confirmedBalanceCents ?? 0)}
              </Text>
            </View>

            <View style={styles.breakdownRow}>
              <Text
                style={[styles.breakdownLabel, { color: palette.textMuted }]}
                maxFontSizeMultiplier={2}
              >
                Apartados
              </Text>
              <Text
                style={[styles.breakdownValue, { color: palette.text }]}
                maxFontSizeMultiplier={2}
              >
                {formatPesos(summary?.pocketsTotalCents ?? 0)}
              </Text>
            </View>

            <View style={styles.breakdownRow}>
              <Text
                style={[styles.breakdownLabel, { color: palette.textMuted }]}
                maxFontSizeMultiplier={2}
              >
                Reservas pendientes
              </Text>
              <Text
                style={[styles.breakdownValue, { color: palette.text }]}
                maxFontSizeMultiplier={2}
              >
                {formatPesos(summary?.pendingReservationsCents ?? 0)}
              </Text>
            </View>
          </View>

          <View style={[styles.addressRow, { backgroundColor: palette.surfaceAlt }]}>
            <Text
              style={[styles.addressLabel, { color: palette.textMuted }]}
              maxFontSizeMultiplier={2}
            >
              Dirección Stellar: {truncateAddress(publicKey)}
            </Text>
          </View>

          {isError ? (
            <BigButton
              label="Reintentar actualizar saldo"
              onPress={() => refetch()}
              env={env}
              variant="secondary"
            />
          ) : null}
        </View>
      </GuideTarget>

      <View style={styles.actions}>
        <GuideTarget targetId="action_charge">
          <BigButton
            label="Cobrar una venta"
            onPress={() => router.push('/(app)/charge')}
            env={env}
            variant="primary"
            testID="home-action-charge"
          />
        </GuideTarget>

        <GuideTarget targetId="action_transfer">
          <BigButton
            label="Enviar plata"
            onPress={() => router.push('/(app)/send')}
            env={env}
            variant="secondary"
            testID="home-action-send"
          />
        </GuideTarget>

        <GuideTarget targetId="action_pockets">
          <BigButton
            label="Apartar dinero"
            onPress={() => router.push('/(app)/pockets')}
            env={env}
            variant="secondary"
            testID="home-action-pockets"
          />
        </GuideTarget>

        <GuideTarget targetId="action_history">
          <BigButton
            label="Historial y recibos"
            onPress={() => router.push('/(app)/history')}
            env={env}
            variant="secondary"
            testID="home-action-history"
          />
        </GuideTarget>

        <GuideTarget targetId="action_cash">
          <BigButton
            label="Efectivo simulado (MockRamp)"
            onPress={() => router.push('/(app)/cash')}
            env={env}
            variant="secondary"
            testID="home-action-cash"
          />
        </GuideTarget>

        <BigButton
          label="Cerrar sesión"
          onPress={handleLogout}
          env={env}
          variant="danger"
          accessibilityHint="Revoca las credenciales locales sin borrar tu wallet"
          testID="home-action-logout"
        />
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  balanceCard: {
    borderWidth: 1.5,
    borderRadius: LAYOUT.cardRadius,
    padding: 20,
    gap: 12,
  },
  balanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  balanceLabel: {
    fontSize: TYPOGRAPHY.bodyLarge,
    fontWeight: '700',
  },
  modePill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  modePillText: {
    fontSize: 16,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
  breakdownGrid: {
    gap: 8,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownLabel: {
    fontSize: TYPOGRAPHY.body,
  },
  breakdownValue: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
  },
  addressRow: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  addressLabel: {
    fontSize: 16,
    fontWeight: '600',
  },
  actions: {
    gap: 12,
  },
});
