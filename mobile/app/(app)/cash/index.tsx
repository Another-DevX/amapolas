import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { MockRampOrder } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PracticeBanner } from '@/components/PracticeBanner';
import { ScreenShell } from '@/components/ScreenShell';
import { GuideTarget, useFlowerGuide } from '@/guide';
import {
  useAdvanceMockRampOrder,
  useCreateMockRampOrder,
} from '@/hooks/useAmapolasApi';
import { getPalette, LAYOUT, TYPOGRAPHY } from '@/theme/tokens';
import { formatPesos } from '@/utils/format';

const cashSchema = z.object({
  amount: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 1000, {
      message: 'Ingresa un monto de práctica desde $1.000.',
    }),
});

type CashFormValues = z.infer<typeof cashSchema>;

export default function CashMockRampScreen() {
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler, setExternalProtectedView } =
    useFlowerGuide();

  const [direction, setDirection] = useState<'CASH_OUT' | 'CASH_IN'>('CASH_OUT');
  const [order, setOrder] = useState<MockRampOrder | null>(null);
  const [externalModalOpen, setExternalModalOpen] = useState(false);

  const createOrder = useCreateMockRampOrder();
  const advanceOrder = useAdvanceMockRampOrder();

  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<CashFormValues>({
    resolver: zodResolver(cashSchema),
    defaultValues: { amount: '20000' },
  });

  useEffect(() => {
    registerScreen('cash', ['cash_amount_input', 'cash_quote_btn'], ['amount']);
  }, [registerScreen]);

  useEffect(() => {
    const unsub = registerFieldHandler('amount', {
      getValue: () => getValues('amount'),
      setValue: (v) =>
        setValue('amount', v.replace(/[^\d]/g, ''), { shouldValidate: true }),
    });
    return unsub;
  }, [registerFieldHandler, getValues, setValue]);

  // Hide FlowerGuide during simulated external verification view
  useEffect(() => {
    setExternalProtectedView(externalModalOpen);
    return () => setExternalProtectedView(false);
  }, [externalModalOpen, setExternalProtectedView]);

  const onCreateQuote = async (values: CashFormValues) => {
    const amountCents = Number(values.amount) * 100;
    const created = await createOrder.mutateAsync({
      direction,
      amountCents,
    });
    setOrder(created);
  };

  const handleAdvance = async () => {
    if (!order) return;
    const updated = await advanceOrder.mutateAsync({ order });
    setOrder(updated);
  };

  return (
    <ScreenShell
      title="Efectivo simulado"
      subtitle="MockRamp · Flujo educativo de cotización, verificación y entrega ficticia."
      env={env}
    >
      <View
        style={[
          styles.noticeBanner,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.accent },
        ]}
        accessible
        accessibilityRole="text"
      >
        <Text style={[styles.noticeText, { color: palette.text }]} maxFontSizeMultiplier={2}>
          Simulación MockRamp · Solo práctica, sin MoneyGram real, sin
          documentos ni disponibilidad en Colombia.
        </Text>
      </View>

      {!order ? (
        <View
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.dirRow}>
            <BigButton
              label="Retiro simulado"
              onPress={() => setDirection('CASH_OUT')}
              env={env}
              variant={direction === 'CASH_OUT' ? 'primary' : 'secondary'}
              style={styles.flexBtn}
            />
            <BigButton
              label="Ingreso simulado"
              onPress={() => setDirection('CASH_IN')}
              env={env}
              variant={direction === 'CASH_IN' ? 'primary' : 'secondary'}
              style={styles.flexBtn}
            />
          </View>

          <GuideTarget targetId="cash_amount_input">
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
                Monto ficticio en pesos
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
                    placeholder="20000"
                    placeholderTextColor={palette.textMuted}
                    value={value}
                    onBlur={onBlur}
                    onChangeText={onChange}
                  />
                )}
              />
              {errors.amount ? (
                <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
                  {errors.amount.message}
                </Text>
              ) : null}
            </View>
          </GuideTarget>

          <GuideTarget targetId="cash_quote_btn">
            <BigButton
              label="Cotizar en MockRamp"
              onPress={handleSubmit(onCreateQuote)}
              env={env}
              loading={createOrder.isPending}
            />
          </GuideTarget>
        </View>
      ) : (
        <View
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.primary },
          ]}
        >
          <PracticeBanner env={env} />
          <Text style={[styles.cardTitle, { color: palette.text }]} maxFontSizeMultiplier={2}>
            Estado: {order.status}
          </Text>
          <AmountText amountCents={order.amountCents} env={env} />

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Proveedor
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              MockRamp (Simulado)
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Costo simulado
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {formatPesos(order.feeCents)}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Total
            </Text>
            <Text style={[styles.detailVal, { color: palette.primary }]} maxFontSizeMultiplier={2}>
              {formatPesos(order.totalCents)}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Vence
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {order.expiresAt}
            </Text>
          </View>

          {order.pickupCode ? (
            <View
              style={[
                styles.codeBox,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.primary },
              ]}
            >
              <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
                Código de entrega simulado
              </Text>
              <Text style={[styles.codeText, { color: palette.primary }]} maxFontSizeMultiplier={2}>
                {order.pickupCode}
              </Text>
            </View>
          ) : null}

          {order.status === 'QUOTED' ? (
            <BigButton
              label="Abrir verificación externa simulada"
              onPress={() => setExternalModalOpen(true)}
              env={env}
            />
          ) : null}

          {order.status === 'PENDING_VERIFICATION' || order.status === 'READY_FOR_PICKUP' ? (
            <BigButton
              label={
                order.status === 'PENDING_VERIFICATION'
                  ? 'Avanzar a código listo'
                  : 'Completar entrega simulada'
              }
              onPress={handleAdvance}
              env={env}
              loading={advanceOrder.isPending}
            />
          ) : null}

          <BigButton
            label={order.status === 'COMPLETED' ? 'Nueva simulación' : 'Cancelar simulación'}
            onPress={() => setOrder(null)}
            env={env}
            variant="secondary"
          />
        </View>
      )}

      <Modal
        visible={externalModalOpen}
        animationType="slide"
        onRequestClose={() => setExternalModalOpen(false)}
      >
        <View style={[styles.externalScreen, { backgroundColor: palette.bg }]}>
          <PracticeBanner env={env} />
          <View style={styles.externalBody}>
            <Text style={[styles.cardTitle, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Vista externa protegida (Simulada)
            </Text>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              La flor guía se oculta automáticamente en vistas externas. No
              pedimos cédula ni documentos reales.
            </Text>
            <BigButton
              label="Confirmar verificación simulada"
              onPress={async () => {
                setExternalModalOpen(false);
                await handleAdvance();
              }}
              env={env}
            />
            <BigButton
              label="Volver sin verificar"
              onPress={() => setExternalModalOpen(false)}
              env={env}
              variant="secondary"
            />
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  noticeBanner: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 14,
  },
  noticeText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
    lineHeight: 25,
  },
  card: {
    borderWidth: 1.5,
    borderRadius: LAYOUT.cardRadius,
    padding: 20,
    gap: 14,
  },
  cardTitle: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
  },
  dirRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flexBtn: {
    flex: 1,
  },
  fieldGroup: {
    gap: 8,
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
  codeBox: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    gap: 6,
  },
  codeText: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  externalScreen: {
    flex: 1,
  },
  externalBody: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 16,
  },
});
