import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MockRampOrder } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { AmountKeypad } from '@/components/AmountKeypad';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PoppyPlantSvg } from '@/components/BotanicalArt';
import { ScreenShell } from '@/components/ScreenShell';
import { StateView } from '@/components/StateView';
import { SummaryCard } from '@/components/SummaryCard';
import { CheckpointHelpButton, GuideTarget, useFlowerGuide } from '@/guide';
import {
  useAdvanceMockRampOrder,
  useCreateMockRampOrder,
} from '@/hooks/useAmapolasApi';
import { FONTS, getPalette } from '@/theme/tokens';
import { formatPesos } from '@/utils/format';

type CashStep = 'ramp' | 'amount' | 'quote' | 'provider' | 'pending' | 'done';

export default function CashMockRampScreen() {
  const router = useRouter();
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler, setExternalProtectedView } =
    useFlowerGuide();

  const [step, setStep] = useState<CashStep>('ramp');
  const [direction, setDirection] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [rawPesos, setRawPesos] = useState('40000');
  const [order, setOrder] = useState<MockRampOrder | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const createOrder = useCreateMockRampOrder();
  const advanceOrder = useAdvanceMockRampOrder();

  const amountPesos = Number(rawPesos) || 0;
  const amountCents = amountPesos * 100;

  useFocusEffect(
    useCallback(() => {
      registerScreen('cash', ['cash_amount_input', 'cash_quote_btn'], ['amount']);
    }, [registerScreen]),
  );

  useEffect(() => {
    const unsub = registerFieldHandler('amount', {
      getValue: () => rawPesos,
      setValue: (v) => setRawPesos(v.replace(/[^\d]/g, '').slice(0, 8)),
    });
    return unsub;
  }, [registerFieldHandler, rawPesos]);

  // Hide FlowerGuide during simulated external verification view
  useEffect(() => {
    setExternalProtectedView(step === 'provider');
    return () => setExternalProtectedView(false);
  }, [step, setExternalProtectedView]);

  const handleDigit = (digit: string) => {
    setRawPesos((prev) => {
      const next = prev === '0' ? digit : `${prev}${digit}`;
      return next.slice(0, 8);
    });
  };

  const handleBackspace = () => {
    setRawPesos((prev) => (prev.length <= 1 ? '' : prev.slice(0, -1)));
  };

  const handleCreateQuote = async () => {
    if (amountPesos < 1000) return;
    setActionError(null);
    try {
      const created = await createOrder.mutateAsync({
        direction,
        amountCents,
      });
      setOrder(created);
      setStep('quote');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No pudimos crear la cotización simulada.',
      );
    }
  };

  const handleProviderContinue = async () => {
    if (!order) return;
    setActionError(null);
    try {
      const updated = await advanceOrder.mutateAsync({ order });
      setOrder(updated);
      setStep('pending');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No pudimos avanzar la simulación.',
      );
    }
  };

  const handleCheckStatus = async () => {
    if (!order) return;
    setActionError(null);
    try {
      const updated = await advanceOrder.mutateAsync({ order });
      setOrder(updated);
      if (updated.status === 'COMPLETED') {
        setStep('done');
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No pudimos consultar el estado simulado.',
      );
    }
  };

  const isCashIn = direction === 'CASH_IN';

  // Step 6: Done
  if (step === 'done' && order) {
    return (
      <ScreenShell hideHeader env={env}>
        <StateView
          icon="Check"
          title={isCashIn ? 'Ingreso completado' : 'Retiro completado'}
          amount={formatPesos(order.amountCents)}
          message={
            isCashIn ? 'Recibidos en tu cuenta' : 'Entregados en efectivo'
          }
          primaryLabel="Listo"
          onPrimary={() => router.replace('/(app)')}
          env={env}
        />
      </ScreenShell>
    );
  }

  // Step 5: Pending
  if (step === 'pending' && order) {
    return (
      <ScreenShell
        title={isCashIn ? 'Ingreso pendiente' : 'Retiro pendiente'}
        onBack={() => setStep('ramp')}
        env={env}
      >
        <StateView
          icon="Banknote"
          title={isCashIn ? 'Entrega el efectivo' : 'Recoge el efectivo'}
          message={`${order.pickupCode ? `Código simulado: ${order.pickupCode}|` : ''}${actionError ?? 'Sigue las instrucciones del punto autorizado.'}`}
          primaryLabel="Consultar estado"
          onPrimary={handleCheckStatus}
          env={env}
        />
      </ScreenShell>
    );
  }

  // Step 4: Provider external protected view (FlowerGuide hidden)
  if (step === 'provider' && order) {
    return (
      <ScreenShell
        title="Proveedor"
        onBack={() => setStep('quote')}
        env={env}
        reserveFlowerSpace={false}
      >
        <StateView
          icon="ShieldCheck"
          title="Verifica tu identidad"
          message="El proveedor te pedirá tus datos.|La guía no puede verlos."
          primaryLabel="Ver instrucciones"
          onPrimary={handleProviderContinue}
          env={env}
        />
      </ScreenShell>
    );
  }

  // Step 3: Quote review
  if (step === 'quote' && order) {
    return (
      <ScreenShell
        title={isCashIn ? 'Revisa el ingreso' : 'Revisa el retiro'}
        onBack={() => setStep('amount')}
        env={env}
      >
        <View style={styles.sectionWrap}>
          <Text
            style={[styles.prompt, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {isCashIn ? 'Entregas en efectivo' : 'Recibes en efectivo'}
          </Text>

          <AmountText
            amountCents={order.amountCents}
            env={env}
            size={52}
            style={styles.centerText}
          />

          <SummaryCard
            env={env}
            rows={[
              ['Cambio', '1 AMAP = $1'],
              ['Comisión', formatPesos(order.feeCents)],
              [
                isCashIn ? 'Recibes' : 'Total a descontar',
                formatPesos(order.totalCents),
              ],
              ['Validez', '2 minutos'],
            ]}
          />

          {actionError ? (
            <Text style={[styles.errorText, { color: palette.accent }]}>
              {actionError}
            </Text>
          ) : null}

          <BigButton
            label="Continuar"
            onPress={() => setStep('provider')}
            env={env}
          />
          <BigButton
            label="Cancelar"
            onPress={() => {
              setOrder(null);
              setStep('ramp');
            }}
            env={env}
            variant="ghost"
          />
        </View>
      </ScreenShell>
    );
  }

  // Step 2: Amount keypad
  if (step === 'amount') {
    return (
      <ScreenShell
        title={isCashIn ? 'Ingresar efectivo' : 'Retirar efectivo'}
        onBack={() => setStep('ramp')}
        env={env}
      >
        <View style={styles.sectionWrap}>
          <Text
            style={[styles.prompt, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {isCashIn ? '¿Cuánto vas a entregar?' : '¿Cuánto quieres recibir?'}
          </Text>

          <GuideTarget targetId="cash_amount_input">
            <AmountText
              amountCents={amountCents}
              env={env}
              size={52}
              style={styles.centerText}
            />
          </GuideTarget>

          <GuideTarget targetId="cash_quote_btn">
            <AmountKeypad
              env={env}
              onDigit={handleDigit}
              onBackspace={handleBackspace}
              ctaLabel="Revisar"
              onSubmit={handleCreateQuote}
              ctaDisabled={amountPesos < 1000}
              ctaLoading={createOrder.isPending}
            />
          </GuideTarget>

          {actionError ? (
            <Text style={[styles.errorText, { color: palette.accent }]}>
              {actionError}
            </Text>
          ) : null}
        </View>
      </ScreenShell>
    );
  }

  // Step 1: Ramp landing
  return (
    <ScreenShell
      title="Ingresar o retirar"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(app)'))}
      rightAction={<CheckpointHelpButton checkpoint="cash" />}
      env={env}
    >
      <View style={styles.landingWrap}>
        <View style={styles.plantWrap}>
          <PoppyPlantSvg env={env} width={140} height={220} />
        </View>

        <Text
          style={[styles.simCaption, { color: palette.ink }]}
          maxFontSizeMultiplier={2}
        >
          Simulación MockRamp · Sin dinero real, sin documentos ni disponibilidad en
          Colombia.
        </Text>

        <View style={styles.landingButtons}>
          <BigButton
            label="Ingresar efectivo"
            icon="ArrowDownLeft"
            onPress={() => {
              setDirection('CASH_IN');
              setRawPesos('40000');
              setStep('amount');
            }}
            env={env}
            variant="primary"
          />
          <BigButton
            label="Retirar efectivo"
            icon="ArrowUpRight"
            onPress={() => {
              setDirection('CASH_OUT');
              setRawPesos('40000');
              setStep('amount');
            }}
            env={env}
            variant="secondary"
          />
        </View>
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  landingWrap: {
    alignItems: 'center',
    gap: 18,
    paddingTop: 8,
  },
  plantWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  simCaption: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'center',
    opacity: 0.82,
    paddingHorizontal: 8,
  },
  landingButtons: {
    width: '100%',
    gap: 12,
    marginTop: 6,
  },
  sectionWrap: {
    gap: 16,
  },
  prompt: {
    fontFamily: FONTS.sans,
    fontSize: 19,
    textAlign: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  errorText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'center',
  },
});
