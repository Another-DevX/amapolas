import React, { useEffect, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { TransferBuildResponse, TransferSubmitResponse } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { useTurnkeyBridge } from '@/auth/TurnkeyBridge';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PracticeBanner } from '@/components/PracticeBanner';
import { ScreenShell } from '@/components/ScreenShell';
import { GuideTarget, useFlowerGuide } from '@/guide';
import {
  useBuildTransfer,
  useRecoverTransfer,
  useSubmitTransfer,
} from '@/hooks/useAmapolasApi';
import { verifyTransferXdr, XdrVerificationResult } from '@/stellar/xdrVerifier';
import { getPalette, LAYOUT, TYPOGRAPHY } from '@/theme/tokens';
import { formatPesos, formatReceiptExport } from '@/utils/format';

interface DemoContact {
  id: string;
  name: string;
  address: string;
}

const DEMO_CONTACTS: DemoContact[] = [
  {
    id: 'c1',
    name: 'María Gómez',
    address: 'GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPV6LY4UV2GL6VJGIQRXFDNMADI',
  },
  {
    id: 'c2',
    name: 'María Rojas',
    address: 'GCZJM35NKGVK47BB4SPBDV25477PZYIYPVVG453LPYFNXLS3FGHDXOCM',
  },
  {
    id: 'c3',
    name: 'Proveedor Café',
    address: 'GBA6NRWP7CWFX7KAF3YCP33OSGNKINXHTE6LMMKEV2VLYKIQKQOWKJHN',
  },
];

const sendSchema = z.object({
  recipientName: z.string().trim().min(1, 'Selecciona o escribe un destinatario.'),
  destination: z
    .string()
    .trim()
    .regex(/^G[A-Z2-7]{55}$/, 'Ingresa una dirección Stellar válida (empieza por G).'),
  amount: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 100, {
      message: 'Ingresa un monto válido en pesos (mínimo $100).',
    }),
  memo: z.string().max(28, 'Máximo 28 caracteres').optional(),
});

type SendFormValues = z.infer<typeof sendSchema>;

function makeIdempotencyKey(): string {
  return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function SendScreen() {
  const { env, session } = useSession();
  const { signXdrWithWallet } = useTurnkeyBridge();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler } = useFlowerGuide();

  const [step, setStep] = useState<'form' | 'review' | 'receipt'>('form');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(makeIdempotencyKey);
  const [builtTx, setBuiltTx] = useState<TransferBuildResponse | null>(null);
  const [verification, setVerification] = useState<XdrVerificationResult | null>(null);
  const [submitted, setSubmitted] = useState<TransferSubmitResponse | null>(null);
  const [networkInterrupted, setNetworkInterrupted] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);

  const buildTransfer = useBuildTransfer();
  const submitTransfer = useSubmitTransfer();
  const recoverTransfer = useRecoverTransfer();

  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<SendFormValues>({
    resolver: zodResolver(sendSchema),
    defaultValues: {
      recipientName: '',
      destination: '',
      amount: '',
      memo: '',
    },
  });

  useEffect(() => {
    // NEVER register confirm or sign buttons as guide targets
    registerScreen(
      'send',
      [
        'transfer_recipient_list',
        'transfer_amount_input',
        'transfer_memo_input',
        'transfer_review_btn',
      ],
      ['recipientName', 'amount', 'memo'],
    );
  }, [registerScreen]);

  useEffect(() => {
    const unsubName = registerFieldHandler('recipientName', {
      getValue: () => getValues('recipientName'),
      setValue: (v) => {
        setValue('recipientName', v, { shouldValidate: true });
        const exact = DEMO_CONTACTS.find(
          (c) => c.name.toLowerCase() === v.trim().toLowerCase(),
        );
        if (exact) {
          setValue('destination', exact.address, { shouldValidate: true });
        }
      },
    });
    const unsubAmount = registerFieldHandler('amount', {
      getValue: () => getValues('amount'),
      setValue: (v) =>
        setValue('amount', v.replace(/[^\d]/g, ''), { shouldValidate: true }),
    });
    const unsubMemo = registerFieldHandler('memo', {
      getValue: () => getValues('memo') ?? '',
      setValue: (v) => setValue('memo', v.slice(0, 28), { shouldValidate: true }),
    });
    return () => {
      unsubName();
      unsubAmount();
      unsubMemo();
    };
  }, [registerFieldHandler, getValues, setValue]);

  const invalidateReviewAndEdit = () => {
    setBuiltTx(null);
    setVerification(null);
    setNetworkInterrupted(false);
    setSignError(null);
    setIdempotencyKey(makeIdempotencyKey());
    setStep('form');
  };

  const onBuildReview = async (values: SendFormValues) => {
    setSignError(null);
    setNetworkInterrupted(false);
    const amountCents = Number(values.amount) * 100;
    const memoText = values.memo?.trim() || 'Pago Amapolas';

    const res = await buildTransfer.mutateAsync({
      destination: values.destination.trim(),
      recipientName: values.recipientName.trim() || undefined,
      amountCents,
      memo: memoText,
      idempotencyKey,
    });

    const check = verifyTransferXdr(res.xdr, {
      destination: values.destination.trim(),
      network: 'TESTNET',
      memo: memoText,
      assetCode: res.assetCode,
      assetIssuer: res.assetIssuer,
      amountCents,
      feeStroops: String(res.feeStroops),
      sequence: res.sequence,
    });

    setBuiltTx(res);
    setVerification(check);
    setStep('review');
  };

  // Strictly user-only confirmation & device/Turnkey signing
  const handleConfirmAndSign = async () => {
    if (!builtTx || !verification?.isValid || !session) return;
    setSigning(true);
    setSignError(null);
    setNetworkInterrupted(false);

    try {
      const signedXdr = await signXdrWithWallet(builtTx.xdr, session);
      const res = await submitTransfer.mutateAsync({
        idempotencyKey: builtTx.idempotencyKey,
        signedXdr,
      });
      if (res.status === 'CONFIRMED') {
        setSubmitted(res);
        setStep('receipt');
      } else {
        setNetworkInterrupted(true);
        setSignError(
          `Estado actual: ${res.status}. Usa "Recuperar intento" para comprobar sin duplicar.`,
        );
      }
    } catch (err) {
      setNetworkInterrupted(true);
      setSignError(
        err instanceof Error
          ? err.message
          : 'Red interrumpida al enviar. No reenvíes: recupera el mismo intento.',
      );
    } finally {
      setSigning(false);
    }
  };

  const handleRecoverAttempt = async () => {
    setSignError(null);
    try {
      const res = await recoverTransfer.mutateAsync({ idempotencyKey });
      if (res.status === 'CONFIRMED') {
        setSubmitted(res);
        setNetworkInterrupted(false);
        setStep('receipt');
      } else {
        setSignError(
          `Intento ${idempotencyKey} aún en estado ${res.status}. No se creó ningún duplicado.`,
        );
      }
    } catch (err) {
      setSignError(
        err instanceof Error ? err.message : 'No pudimos consultar el intento.',
      );
    }
  };

  const handleShareReceipt = async () => {
    if (!builtTx || !submitted) return;
    const text = formatReceiptExport({
      env,
      title: 'Recibo de envío confirmado',
      amountCents: builtTx.amountCents,
      reference: builtTx.memo,
      counterparty: getValues('recipientName') || builtTx.destination,
      timestampIso: new Date().toISOString(),
      txHash: submitted.txHash || undefined,
    });
    await Share.share({ message: text });
  };

  // Step 3: Confirmed Receipt
  if (step === 'receipt' && builtTx && submitted) {
    return (
      <ScreenShell
        title="Envío confirmado"
        subtitle="Tu transferencia en Stellar Testnet se completó."
        env={env}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.primary },
          ]}
          testID="send-confirmed-receipt"
        >
          <PracticeBanner env={env} />
          <AmountText amountCents={builtTx.amountCents} env={env} size="large" />

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Destinatario
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {getValues('recipientName')}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
              Memo
            </Text>
            <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {builtTx.memo}
            </Text>
          </View>

          {submitted.txHash ? (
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
                {submitted.txHash}
              </Text>
            </View>
          ) : null}

          <BigButton
            label="Exportar recibo"
            onPress={handleShareReceipt}
            env={env}
            variant="primary"
          />
          <BigButton
            label="Hacer otro envío"
            onPress={() => {
              setSubmitted(null);
              invalidateReviewAndEdit();
            }}
            env={env}
            variant="secondary"
          />
        </View>
      </ScreenShell>
    );
  }

  // Step 2: Independent XDR Review
  if (step === 'review' && builtTx && verification) {
    const isBlocked = !verification.isValid;
    return (
      <ScreenShell
        title="Revisar antes de firmar"
        subtitle="Verificamos cada campo del XDR directamente en tu teléfono."
        env={env}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: isBlocked ? palette.dangerBg : palette.surface,
              borderColor: isBlocked ? palette.danger : palette.primary,
            },
          ]}
        >
          <PracticeBanner env={env} />

          {isBlocked ? (
            <View accessible accessibilityRole="alert" style={styles.fieldGroup}>
              <Text
                style={[styles.warningTitle, { color: palette.danger }]}
                maxFontSizeMultiplier={2}
              >
                Discrepancia detectada en el XDR
              </Text>
              <Text style={[styles.detailKey, { color: palette.text }]} maxFontSizeMultiplier={2}>
                Bloqueamos la firma porque los datos del servidor no coinciden
                con tu intención revisada:
              </Text>
              {verification.mismatches.map((m, idx) => (
                <Text
                  key={`${m.field}-${idx}`}
                  style={[styles.errorText, { color: palette.danger }]}
                  maxFontSizeMultiplier={2}
                >
                  • {m.field}: esperado {m.expected}, recibido {m.actual}
                </Text>
              ))}
            </View>
          ) : (
            <>
              <AmountText amountCents={builtTx.amountCents} env={env} size="large" />

              {[
                { k: 'Destino', v: builtTx.destination },
                { k: 'Red', v: 'Stellar Testnet' },
                { k: 'Memo', v: builtTx.memo },
                { k: 'Activo', v: builtTx.assetCode },
                { k: 'Emisor', v: builtTx.assetIssuer },
                { k: 'Monto', v: formatPesos(builtTx.amountCents) },
                { k: 'Costo (fee)', v: `${builtTx.feeStroops} stroops` },
                { k: 'Secuencia', v: builtTx.sequence },
              ].map((row) => (
                <View key={row.k} style={styles.detailRow}>
                  <Text
                    style={[styles.detailKey, { color: palette.textMuted }]}
                    maxFontSizeMultiplier={2}
                  >
                    {row.k}
                  </Text>
                  <Text
                    style={[styles.detailVal, { color: palette.text }]}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                    maxFontSizeMultiplier={2}
                  >
                    {row.v}
                  </Text>
                </View>
              ))}
            </>
          )}

          {signError ? (
            <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
              {signError}
            </Text>
          ) : null}

          {networkInterrupted ? (
            <BigButton
              label="Red interrumpida — Recuperar intento"
              onPress={handleRecoverAttempt}
              env={env}
              variant="danger"
              loading={recoverTransfer.isPending}
              testID="send-recover-btn"
            />
          ) : null}

          {/* Strictly user-only button: NEVER wrapped in GuideTarget */}
          {!isBlocked ? (
            <BigButton
              label="Confirmar envío"
              onPress={handleConfirmAndSign}
              env={env}
              variant="primary"
              loading={signing || submitTransfer.isPending}
              testID="send-confirm-user-only-btn"
            />
          ) : null}

          <BigButton
            label="Editar datos (invalida revisión)"
            onPress={invalidateReviewAndEdit}
            env={env}
            variant="secondary"
          />
        </View>
      </ScreenShell>
    );
  }

  // Step 1: Recipient & Amount Form
  return (
    <ScreenShell
      title="Enviar plata"
      subtitle="Elige un contacto o pega una dirección Stellar Testnet (G...)."
      env={env}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <GuideTarget targetId="transfer_recipient_list">
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Contactos de ejemplo
            </Text>
            {DEMO_CONTACTS.map((c) => {
              const selected = getValues('destination') === c.address;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    setValue('recipientName', c.name, { shouldValidate: true });
                    setValue('destination', c.address, { shouldValidate: true });
                  }}
                  accessibilityRole="button"
                  style={[
                    styles.contactRow,
                    {
                      backgroundColor: selected
                        ? palette.surfaceAlt
                        : palette.bg,
                      borderColor: selected ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text
                    style={[styles.contactName, { color: palette.text }]}
                    maxFontSizeMultiplier={2}
                  >
                    {c.name}
                  </Text>
                  <Text
                    style={[styles.contactAddr, { color: palette.textMuted }]}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                    maxFontSizeMultiplier={2}
                  >
                    {c.address}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </GuideTarget>

        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
            Nombre del destinatario
          </Text>
          <Controller
            control={control}
            name="recipientName"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: errors.recipientName ? palette.danger : palette.border,
                    backgroundColor: palette.bg,
                  },
                ]}
                placeholder="Ej: María Gómez"
                placeholderTextColor={palette.textMuted}
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
              />
            )}
          />
          {errors.recipientName ? (
            <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
              {errors.recipientName.message}
            </Text>
          ) : null}
        </View>

        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
            Dirección Stellar (G...)
          </Text>
          <Controller
            control={control}
            name="destination"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: errors.destination ? palette.danger : palette.border,
                    backgroundColor: palette.bg,
                  },
                ]}
                placeholder="G..."
                placeholderTextColor={palette.textMuted}
                autoCapitalize="characters"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
              />
            )}
          />
          {errors.destination ? (
            <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
              {errors.destination.message}
            </Text>
          ) : null}
        </View>

        <GuideTarget targetId="transfer_amount_input">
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

        <GuideTarget targetId="transfer_memo_input">
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.text }]} maxFontSizeMultiplier={2}>
              Memo (opcional)
            </Text>
            <Controller
              control={control}
              name="memo"
              render={({ field: { onChange, onBlur, value } }) => (
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: palette.text,
                      borderColor: errors.memo ? palette.danger : palette.border,
                      backgroundColor: palette.bg,
                    },
                  ]}
                  placeholder="Ej: Pago insumos"
                  placeholderTextColor={palette.textMuted}
                  maxLength={28}
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                />
              )}
            />
          </View>
        </GuideTarget>

        {buildTransfer.isError ? (
          <Text style={[styles.errorText, { color: palette.danger }]} maxFontSizeMultiplier={2}>
            {buildTransfer.error.message}
          </Text>
        ) : null}

        <GuideTarget targetId="transfer_review_btn">
          <BigButton
            label="Revisar envío"
            onPress={handleSubmit(onBuildReview)}
            env={env}
            loading={buildTransfer.isPending}
            testID="send-review-btn"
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
  contactRow: {
    minHeight: LAYOUT.minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    gap: 2,
  },
  contactName: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
  },
  contactAddr: {
    fontSize: 15,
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
  warningTitle: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
  },
  errorText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '600',
  },
});
