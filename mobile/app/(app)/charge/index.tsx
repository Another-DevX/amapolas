import React, { useEffect, useState } from 'react';
import { Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { Charge } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PracticeBanner } from '@/components/PracticeBanner';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { ScreenShell } from '@/components/ScreenShell';
import { GuideTarget, useFlowerGuide } from '@/guide';
import { useChargeStatus, useCreateCharge } from '@/hooks/useAmapolasApi';
import { getPalette, LAYOUT, TYPOGRAPHY } from '@/theme/tokens';
import { formatPesos, formatReceiptExport } from '@/utils/format';

const chargeSchema = z.object({
  amount: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 100, {
      message: 'Ingresa un monto válido en pesos (mínimo $100).',
    }),
  note: z.string().max(28, 'Máximo 28 caracteres').optional(),
});

type ChargeFormValues = z.infer<typeof chargeSchema>;

export default function ChargeScreen() {
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler } = useFlowerGuide();

  const [activeCharge, setActiveCharge] = useState<Charge | null>(null);
  const createCharge = useCreateCharge();

  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<ChargeFormValues>({
    resolver: zodResolver(chargeSchema),
    defaultValues: {
      amount: '',
      note: '',
    },
  });

  const shouldPoll =
    Boolean(activeCharge) &&
    activeCharge?.status !== 'CONFIRMED' &&
    activeCharge?.status !== 'EXPIRED' &&
    activeCharge?.status !== 'FAILED';

  const polled = useChargeStatus(activeCharge?.id ?? null, shouldPoll);
  const currentCharge = polled.data ?? activeCharge;

  useEffect(() => {
    registerScreen(
      'charge',
      ['charge_amount_input', 'charge_note_input', 'charge_generate_btn'],
      ['amount', 'note'],
    );
  }, [registerScreen]);

  useEffect(() => {
    const unsubAmount = registerFieldHandler('amount', {
      getValue: () => getValues('amount'),
      setValue: (v) => setValue('amount', v.replace(/[^\d]/g, ''), { shouldValidate: true }),
    });
    const unsubNote = registerFieldHandler('note', {
      getValue: () => getValues('note') ?? '',
      setValue: (v) => setValue('note', v.slice(0, 28), { shouldValidate: true }),
    });
    return () => {
      unsubAmount();
      unsubNote();
    };
  }, [registerFieldHandler, getValues, setValue]);

  const onSubmit = async (values: ChargeFormValues) => {
    const amountCents = Number(values.amount) * 100;
    const created = await createCharge.mutateAsync({
      amountCents,
      note: values.note?.trim() || undefined,
    });
    setActiveCharge(created);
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
    setValue('amount', '');
    setValue('note', '');
  };

  // Step 3b: CONFIRMED receipt
  if (currentCharge && currentCharge.status === 'CONFIRMED') {
    return (
      <ScreenShell
        title="Venta confirmada"
        subtitle="El pago en Stellar Testnet fue verificado."
        env={env}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.primary },
          ]}
          testID="charge-confirmed-receipt"
        >
          <PracticeBanner env={env} />
          <Text
            style={[styles.sectionLabel, { color: palette.primary }]}
            maxFontSizeMultiplier={2}
          >
            Monto exacto recibido
          </Text>
          <AmountText amountCents={currentCharge.amountCents} env={env} size="large" />

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Referencia
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {currentCharge.reference}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Activo
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {currentCharge.assetCode} (Testnet)
            </Text>
          </View>

          {currentCharge.txHash ? (
            <View style={styles.detailRow}>
              <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
                Hash
              </Text>
              <Text
                style={[styles.detailVal, { color: palette.text }]}
                numberOfLines={1}
                ellipsizeMode="middle"
                maxFontSizeMultiplier={2}
              >
                {currentCharge.txHash}
              </Text>
            </View>
          ) : null}

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Fecha
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {currentCharge.confirmedAt || currentCharge.createdAt}
            </Text>
          </View>

          <BigButton
            label="Exportar recibo"
            onPress={() => handleShareReceipt(currentCharge)}
            env={env}
            variant="primary"
          />
          <BigButton
            label="Nuevo cobro"
            onPress={resetCharge}
            env={env}
            variant="secondary"
          />
        </View>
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
      <ScreenShell
        title="Pago incompleto"
        subtitle="Esta venta NO está confirmada."
        env={env}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: palette.dangerBg, borderColor: palette.danger },
          ]}
          accessible
          accessibilityRole="alert"
          testID="charge-underpaid-warning"
        >
          <PracticeBanner env={env} />
          <Text
            style={[styles.warningTitle, { color: palette.danger }]}
            maxFontSizeMultiplier={2}
          >
            Importe menor al esperado
          </Text>
          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Esperado
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {formatPesos(currentCharge.amountCents)}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Recibido
            </Text>
            <Text style={[styles.detailVal, { color: palette.danger }]} maxFontSizeMultiplier={2}>
              {formatPesos(currentCharge.receivedAmountCents)}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Faltante
            </Text>
            <Text style={[styles.detailVal, { color: palette.danger }]} maxFontSizeMultiplier={2}>
              {formatPesos(missingCents)}
            </Text>
          </View>

          <Text style={[styles.helperText, { color: palette.text }]} maxFontSizeMultiplier={2}>
            No entregues el producto hasta completar el valor total.
          </Text>

          <BigButton
            label="Volver a verificar estado"
            onPress={() => polled.refetch()}
            env={env}
            variant="danger"
          />
          <BigButton
            label="Cancelar y crear otro cobro"
            onPress={resetCharge}
            env={env}
            variant="secondary"
          />
        </View>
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
        title="Esperando pago"
        subtitle="Muestra este código QR. Verificamos cada 2 segundos en Testnet."
        env={env}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.qrCenter}>
            <QrCodeSvg
              value={qrPayload}
              size={220}
              fgColor={palette.text}
              bgColor="#FFFFFF"
              accessibilityLabel={`Código QR para cobrar ${formatPesos(currentCharge.amountCents)}`}
            />
          </View>

          <AmountText
            amountCents={currentCharge.amountCents}
            env={env}
            style={{ textAlign: 'center' }}
          />

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Estado
            </Text>
            <Text style={[styles.detailVal, { color: palette.primary }]} maxFontSizeMultiplier={2}>
              Pendiente (no confirmado)
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Referencia
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {currentCharge.reference}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Activo
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {currentCharge.assetCode} (Testnet)
            </Text>
          </View>

          <BigButton
            label="Cancelar cobro"
            onPress={resetCharge}
            env={env}
            variant="secondary"
          />
        </View>
      </ScreenShell>
    );
  }

  // Step 1: Charge Form
  return (
    <ScreenShell
      title="Cobrar una venta"
      subtitle="Ingresa el valor en pesos ficticios (AMAP) para generar un QR único."
      env={env}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <GuideTarget targetId="charge_amount_input">
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Monto en pesos
            </Text>
            <Controller
              control={control}
              name="amount"
              render={({ field: { onChange, onBlur, value } }) => (
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: palette.text,
                      borderColor: errors.amount ? palette.danger : palette.border,
                      backgroundColor: palette.bg,
                    },
                  ]}
                  keyboardType="numeric"
                  placeholder="Ej: 15000"
                  placeholderTextColor={palette.textMuted}
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  accessibilityLabel="Monto en pesos"
                  testID="charge-amount-input"
                />
              )}
            />
            {errors.amount ? (
              <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
                {errors.amount.message}
              </Text>
            ) : null}

            <BigButton
              label="Usar ejemplo $15.000"
              onPress={() => setValue('amount', '15000', { shouldValidate: true })}
              env={env}
              variant="secondary"
            />
          </View>
        </GuideTarget>

        <GuideTarget targetId="charge_note_input">
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Nota o referencia (opcional)
            </Text>
            <Controller
              control={control}
              name="note"
              render={({ field: { onChange, onBlur, value } }) => (
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: palette.text,
                      borderColor: errors.note ? palette.danger : palette.border,
                      backgroundColor: palette.bg,
                    },
                  ]}
                  placeholder="Ej: Almuerzo del día"
                  placeholderTextColor={palette.textMuted}
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  maxLength={28}
                  accessibilityLabel="Nota o referencia opcional"
                  testID="charge-note-input"
                />
              )}
            />
          </View>
        </GuideTarget>

        {createCharge.isError ? (
          <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
            {createCharge.error.message}
          </Text>
        ) : null}

        <GuideTarget targetId="charge_generate_btn">
          <BigButton
            label="Generar QR de cobro"
            onPress={handleSubmit(onSubmit)}
            env={env}
            loading={createCharge.isPending}
            testID="charge-generate-btn"
          />
        </GuideTarget>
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
  fieldGroup: {
    gap: 10,
  },
  label: {
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
  },
  input: {
    minHeight: LAYOUT.minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: TYPOGRAPHY.bodyLarge,
  },
  errorText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '600',
  },
  qrCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  detailKey: {
    fontSize: TYPOGRAPHY.body,
  },
  detailVal: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  sectionLabel: {
    fontSize: TYPOGRAPHY.bodyLarge,
    fontWeight: '800',
  },
  warningTitle: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
  },
  helperText: {
    fontSize: TYPOGRAPHY.body,
    lineHeight: 26,
  },
});
