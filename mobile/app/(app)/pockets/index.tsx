import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { useSession } from '@/auth/SessionContext';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PracticeBanner } from '@/components/PracticeBanner';
import { ScreenShell } from '@/components/ScreenShell';
import { GuideTarget, useFlowerGuide } from '@/guide';
import {
  useAccountSummary,
  useCreatePocket,
  usePocketMove,
  usePockets,
} from '@/hooks/useAmapolasApi';
import { getPalette, LAYOUT, TYPOGRAPHY } from '@/theme/tokens';
import { formatPesos } from '@/utils/format';

const pocketSchema = z.object({
  pocketName: z.string().trim().min(2, 'Escribe un nombre para el apartado.'),
  amount: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 100, {
      message: 'Ingresa un monto válido en pesos (mínimo $100).',
    }),
});

type PocketFormValues = z.infer<typeof pocketSchema>;

interface PocketReceipt {
  title: string;
  pocketName: string;
  amountCents: number;
  timestamp: string;
}

export default function PocketsScreen() {
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler } = useFlowerGuide();

  const summary = useAccountSummary();
  const pockets = usePockets();
  const createPocket = useCreatePocket();
  const pocketMove = usePocketMove();

  const [moveAmount, setMoveAmount] = useState('6000');
  const [receipt, setReceipt] = useState<PocketReceipt | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    reset,
    formState: { errors },
  } = useForm<PocketFormValues>({
    resolver: zodResolver(pocketSchema),
    defaultValues: {
      pocketName: '',
      amount: '6000',
    },
  });

  useEffect(() => {
    registerScreen(
      'pockets',
      ['pocket_create_input', 'pocket_amount_input', 'pocket_list'],
      ['pocketName', 'amount'],
    );
  }, [registerScreen]);

  useEffect(() => {
    const unsubName = registerFieldHandler('pocketName', {
      getValue: () => getValues('pocketName'),
      setValue: (v) => setValue('pocketName', v, { shouldValidate: true }),
    });
    const unsubAmount = registerFieldHandler('amount', {
      getValue: () => getValues('amount'),
      setValue: (v) => {
        const clean = v.replace(/[^\d]/g, '');
        setValue('amount', clean, { shouldValidate: true });
        setMoveAmount(clean);
      },
    });
    return () => {
      unsubName();
      unsubAmount();
    };
  }, [registerFieldHandler, getValues, setValue]);

  const onCreatePocket = async (values: PocketFormValues) => {
    setActionError(null);
    const amountCents = Number(values.amount) * 100;
    try {
      const created = await createPocket.mutateAsync({
        name: values.pocketName.trim(),
        initialDepositCents: amountCents,
      });
      setReceipt({
        title: 'Apartado creado',
        pocketName: created.name,
        amountCents,
        timestamp: new Date().toISOString(),
      });
      reset({ pocketName: '', amount: '6000' });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error creando apartado.');
    }
  };

  const handleMove = async (
    pocketId: string,
    pocketName: string,
    direction: 'deposit' | 'withdraw',
  ) => {
    setActionError(null);
    const pesos = Number(moveAmount.replace(/[^\d]/g, ''));
    if (!pesos || pesos < 100) {
      setActionError('Ingresa un monto válido (mínimo $100) para mover.');
      return;
    }
    const amountCents = pesos * 100;
    try {
      await pocketMove.mutateAsync({ pocketId, direction, amountCents });
      setReceipt({
        title: direction === 'deposit' ? 'Dinero apartado' : 'Retiro de apartado',
        pocketName,
        amountCents,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error moviendo apartado.');
    }
  };

  return (
    <ScreenShell
      title="Apartar dinero"
      subtitle="Reserva contable sin bloqueo on-chain. Disponible = confirmado menos apartados."
      env={env}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.sectionLabel, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
          Disponible ahora
        </Text>
        <AmountText
          amountCents={summary.data?.availableBalanceCents ?? 0}
          env={env}
          size="large"
          testID="pockets-available-amount"
        />

        <View style={styles.detailRow}>
          <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
            Saldo confirmado
          </Text>
          <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
            {formatPesos(summary.data?.confirmedBalanceCents ?? 0)}
          </Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
            Total en apartados
          </Text>
          <Text style={[styles.detailVal, { color: palette.primary }]} maxFontSizeMultiplier={2}>
            {formatPesos(summary.data?.pocketsTotalCents ?? 0)}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.cardTitle, { color: palette.text }]} maxFontSizeMultiplier={2}>
          Crear nuevo apartado
        </Text>

        <GuideTarget targetId="pocket_create_input">
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Nombre del apartado
            </Text>
            <Controller
              control={control}
              name="pocketName"
              render={({ field: { onChange, onBlur, value } }) => (
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: palette.text,
                      borderColor: errors.pocketName ? palette.danger : palette.border,
                      backgroundColor: palette.bg,
                    },
                  ]}
                  placeholder="Ej: Arriendo o Insumos"
                  placeholderTextColor={palette.textMuted}
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                />
              )}
            />
            {errors.pocketName ? (
              <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
                {errors.pocketName.message}
              </Text>
            ) : null}
          </View>
        </GuideTarget>

        <GuideTarget targetId="pocket_amount_input">
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Monto inicial en pesos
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
                  placeholder="6000"
                  placeholderTextColor={palette.textMuted}
                  value={value}
                  onBlur={onBlur}
                  onChangeText={(txt) => {
                    onChange(txt);
                    setMoveAmount(txt);
                  }}
                />
              )}
            />
            {errors.amount ? (
              <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
                {errors.amount.message}
              </Text>
            ) : null}

            <BigButton
              label="Usar ejemplo $6.000"
              onPress={() => {
                setValue('amount', '6000', { shouldValidate: true });
                setMoveAmount('6000');
              }}
              env={env}
              variant="secondary"
            />
          </View>
        </GuideTarget>

        {actionError ? (
          <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
            {actionError}
          </Text>
        ) : null}

        <BigButton
          label="Crear apartado y reservar"
          onPress={handleSubmit(onCreatePocket)}
          env={env}
          loading={createPocket.isPending}
        />
      </View>

      <GuideTarget targetId="pocket_list">
        <View style={styles.listSection}>
          <Text style={[styles.cardTitle, { color: palette.text }]} maxFontSizeMultiplier={2}>
            Tus apartados
          </Text>

          {(pockets.data ?? []).length === 0 ? (
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Aún no tienes apartados. Crea uno arriba con $6.000 de ejemplo.
            </Text>
          ) : (
            (pockets.data ?? []).map((p) => (
              <View
                key={p.id}
                style={[
                  styles.card,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <View style={styles.detailRow}>
                  <Text style={[styles.cardTitle, { color: palette.text }]} maxFontSizeMultiplier={2}>
                    {p.name}
                  </Text>
                  <Text style={[styles.detailVal, { color: palette.primary }]} maxFontSizeMultiplier={2}>
                    {formatPesos(p.balanceCents)}
                  </Text>
                </View>

                <View style={styles.moveRow}>
                  <BigButton
                    label={`Apartar ${formatPesos((Number(moveAmount) || 6000) * 100)}`}
                    onPress={() => handleMove(p.id, p.name, 'deposit')}
                    env={env}
                    variant="primary"
                    loading={pocketMove.isPending}
                    style={styles.flexBtn}
                  />
                  <BigButton
                    label="Sacar"
                    onPress={() => handleMove(p.id, p.name, 'withdraw')}
                    env={env}
                    variant="secondary"
                    loading={pocketMove.isPending}
                    style={styles.flexBtn}
                  />
                </View>
              </View>
            ))
          )}
        </View>
      </GuideTarget>

      <Modal
        visible={Boolean(receipt)}
        transparent
        animationType="slide"
        onRequestClose={() => setReceipt(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: palette.surface, borderColor: palette.primary },
            ]}
          >
            <PracticeBanner env={env} />
            <Text style={[styles.cardTitle, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {receipt?.title}
            </Text>
            <AmountText amountCents={receipt?.amountCents ?? 0} env={env} />
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Apartado: {receipt?.pocketName}
            </Text>
            <BigButton
              label="Listo"
              onPress={() => setReceipt(null)}
              env={env}
            />
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1.5,
    borderRadius: LAYOUT.cardRadius,
    padding: 18,
    gap: 12,
  },
  cardTitle: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
  },
  sectionLabel: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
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
  },
  listSection: {
    gap: 12,
  },
  moveRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flexBtn: {
    flex: 1,
  },
  errorText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderWidth: 2,
    borderRadius: LAYOUT.cardRadius,
    padding: 20,
    gap: 14,
  },
});
