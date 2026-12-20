import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Charge } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { AmountKeypad } from '@/components/AmountKeypad';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { LucideIcon } from '@/components/LucideIcon';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { ScreenShell } from '@/components/ScreenShell';
import { StateView } from '@/components/StateView';
import { CheckpointHelpButton, GuideTarget, useFlowerGuide } from '@/guide';
import { useChargeStatus, useCreateCharge } from '@/hooks/useAmapolasApi';
import { FONTS, getPalette, PRACTICE_BANNER_TEXT } from '@/theme/tokens';
import { formatPesos, formatReceiptExport } from '@/utils/format';
import { hapticSuccess } from '@/utils/haptics';

export default function ChargeScreen() {
  const router = useRouter();
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler } = useFlowerGuide();

  const [rawPesos, setRawPesos] = useState('15000');
  const [note, setNote] = useState('');
  const [activeCharge, setActiveCharge] = useState<Charge | null>(null);
  const createCharge = useCreateCharge();

  const amountPesos = Number(rawPesos) || 0;
  const amountCents = amountPesos * 100;

  const shouldPoll =
    Boolean(activeCharge) &&
    activeCharge?.status !== 'CONFIRMED' &&
    activeCharge?.status !== 'EXPIRED' &&
    activeCharge?.status !== 'FAILED';

  const polled = useChargeStatus(activeCharge?.id ?? null, shouldPoll);
  const currentCharge = polled.data ?? activeCharge;

  useEffect(() => {
    if (currentCharge?.status === 'CONFIRMED') {
      hapticSuccess();
    }
  }, [currentCharge?.status]);

  useFocusEffect(
    useCallback(() => {
      registerScreen(
        'charge',
        ['charge_amount_input', 'charge_note_input', 'charge_generate_btn'],
        ['amount', 'note'],
      );
    }, [registerScreen]),
  );

  useEffect(() => {
    const unsubAmount = registerFieldHandler('amount', {
      getValue: () => rawPesos,
      setValue: (v) => setRawPesos(v.replace(/[^\d]/g, '').slice(0, 8)),
    });
    const unsubNote = registerFieldHandler('note', {
      getValue: () => note,
      setValue: (v) => setNote(v.slice(0, 28)),
    });
    return () => {
      unsubAmount();
      unsubNote();
    };
  }, [registerFieldHandler, rawPesos, note]);

  const handleDigit = (digit: string) => {
    setRawPesos((prev) => {
      const next = prev === '0' ? digit : `${prev}${digit}`;
      return next.slice(0, 8);
    });
  };

  const handleBackspace = () => {
    setRawPesos((prev) => (prev.length <= 1 ? '' : prev.slice(0, -1)));
  };

  const handleCreateCharge = async () => {
    if (amountPesos < 100) return;
    try {
      const created = await createCharge.mutateAsync({
        amountCents,
        note: note.trim() || undefined,
      });
      setActiveCharge(created);
    } catch {
      // Error message is rendered from createCharge.error below the input.
    }
  };

  const handleShareLink = async (charge: Charge) => {
    const prefix = env === 'practica' ? `${PRACTICE_BANNER_TEXT}\n` : '';
    const message = `${prefix}Enlace de cobro Amapolas\nValor de la venta: ${formatPesos(charge.amountCents)}\nRef: ${charge.reference}\nNo incluye tu saldo.`;
    await Share.share({ message });
  };

  const handleShareReceipt = async (charge: Charge) => {
    const text = formatReceiptExport({
      env: charge.env,
      title: 'Recibo de venta confirmada',
      amountCents: charge.amountCents,
      reference: charge.reference,
      timestampIso: charge.confirmedAt || charge.createdAt,
      txHash: charge.txHash || undefined,
    });
    await Share.share({ message: text });
  };

  const resetCharge = () => {
    setActiveCharge(null);
    setRawPesos('15000');
    setNote('');
  };

  // Step 3b: CONFIRMED receipt
  if (currentCharge && currentCharge.status === 'CONFIRMED') {
    const explorerUrl = currentCharge.txHash
      ? `https://stellar.expert/explorer/testnet/tx/${currentCharge.txHash}`
      : null;
    return (
      <ScreenShell hideHeader env={env}>
        <StateView
          icon="Check"
          title="Pago recibido"
          amount={formatPesos(currentCharge.amountCents)}
          message={currentCharge.note || `Ref. ${currentCharge.reference}`}
          primaryLabel="Listo"
          onPrimary={() => router.replace('/(app)')}
          secondaryLabel="Compartir recibo"
          onSecondary={() => handleShareReceipt(currentCharge)}
          secondaryVariant="secondary"
          env={env}
          testID="charge-confirmed-receipt"
        />
        {explorerUrl ? (
          <BigButton
            label="Ver en Stellar Expert ↗"
            onPress={() => void Linking.openURL(explorerUrl)}
            env={env}
            variant="ghost"
          />
        ) : null}
      </ScreenShell>
    );
  }

  // Step 3a: UNDERPAID warning (clearly NOT confirmed)
  if (currentCharge && currentCharge.status === 'UNDERPAID') {
    const missingCents = Math.max(
      0,
      currentCharge.amountCents - currentCharge.receivedAmountCents,
    );
    return (
      <ScreenShell title="Verificar pago" onBack={resetCharge} env={env}>
        <StateView
          icon="CircleAlert"
          title="Falta una parte"
          message={`Recibiste ${formatPesos(currentCharge.receivedAmountCents)} de ${formatPesos(currentCharge.amountCents)}.|Faltan ${formatPesos(missingCents)}.`}
          primaryLabel="Ver movimientos"
          onPrimary={() => router.replace('/(app)/history')}
          secondaryLabel="Volver a consultar"
          onSecondary={() => polled.refetch()}
          secondaryVariant="secondary"
          env={env}
          testID="charge-underpaid-warning"
        />
      </ScreenShell>
    );
  }

  // Step 2: QR & Waiting (PENDING)
  if (currentCharge) {
    const qrPayload = `web+stellar:pay?destination=${currentCharge.destination}&amount=${(
      currentCharge.amountCents / 100
    ).toFixed(2)}&asset_code=${currentCharge.assetCode}&asset_issuer=${
      currentCharge.assetIssuer
    }&memo=${encodeURIComponent(currentCharge.memo || currentCharge.reference)}`;

    return (
      <ScreenShell
        title="Cobrar"
        onBack={resetCharge}
        rightAction={<CheckpointHelpButton checkpoint="charge" />}
        env={env}
      >
        <View style={styles.qrStep}>
          <AmountText
            amountCents={currentCharge.amountCents}
            env={env}
            size={48}
            style={styles.centerText}
          />

          <View style={styles.qrWrap}>
            <QrCodeSvg
              value={qrPayload}
              env={env}
              size={236}
              accessibilityLabel={`Código QR para cobrar ${formatPesos(currentCharge.amountCents)}`}
            />
          </View>

          <View style={styles.waitingRow}>
            <LucideIcon name="Clock" size={22} color={palette.accent} />
            <Text
              style={[styles.waitingText, { color: palette.ink }]}
              maxFontSizeMultiplier={2}
            >
              Esperando el pago
            </Text>
          </View>

          <Text
            style={[styles.refCaption, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            Ref: {currentCharge.reference}
          </Text>

          <View style={styles.fullWidth}>
            <BigButton
              label="Compartir enlace"
              icon="Share2"
              onPress={() => handleShareLink(currentCharge)}
              env={env}
              variant="secondary"
            />
          </View>
        </View>
      </ScreenShell>
    );
  }

  // Step 1: Amount Keypad Form
  return (
    <ScreenShell
      title="Cobrar"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(app)'))}
      rightAction={<CheckpointHelpButton checkpoint="charge" />}
      env={env}
    >
      <View style={styles.amountStep}>
        <Text
          style={[styles.prompt, { color: palette.ink }]}
          maxFontSizeMultiplier={2}
        >
          ¿Cuánto vas a cobrar?
        </Text>

        <GuideTarget targetId="charge_amount_input">
          <AmountText
            amountCents={amountCents}
            env={env}
            size={52}
            style={styles.centerText}
            testID="charge-amount-input"
          />
        </GuideTarget>

        <GuideTarget targetId="charge_note_input">
          <TextInput
            style={[
              styles.noteInput,
              { backgroundColor: palette.light, color: palette.ink },
            ]}
            placeholder="Nota opcional (ej. Venta)"
            placeholderTextColor={palette.ink}
            value={note}
            onChangeText={(t) => setNote(t.slice(0, 28))}
            maxLength={28}
            accessibilityLabel="Nota opcional"
            testID="charge-note-input"
          />
        </GuideTarget>

        {createCharge.isError ? (
          <Text
            style={[styles.errorText, { color: palette.accent }]}
            maxFontSizeMultiplier={2}
          >
            {createCharge.error.message}
          </Text>
        ) : null}

        <GuideTarget targetId="charge_generate_btn">
          <AmountKeypad
            env={env}
            onDigit={handleDigit}
            onBackspace={handleBackspace}
            ctaLabel="Revisar"
            onSubmit={handleCreateCharge}
            ctaDisabled={amountPesos < 100}
            ctaLoading={createCharge.isPending}
            testID="charge-generate-btn"
          />
        </GuideTarget>
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  amountStep: {
    gap: 14,
  },
  prompt: {
    fontFamily: FONTS.sans,
    fontSize: 19,
    textAlign: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  noteInput: {
    minHeight: 56,
    borderRadius: 14,
    paddingHorizontal: 16,
    fontFamily: FONTS.sans,
    fontSize: 18,
    textAlign: 'center',
  },
  errorText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'center',
  },
  qrStep: {
    alignItems: 'center',
    gap: 16,
  },
  qrWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  waitingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  waitingText: {
    fontFamily: FONTS.sans,
    fontSize: 19,
  },
  refCaption: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
    opacity: 0.78,
  },
  fullWidth: {
    width: '100%',
    marginTop: 4,
  },
});
