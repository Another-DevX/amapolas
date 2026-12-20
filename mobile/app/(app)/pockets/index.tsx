import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Pocket } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { AmountKeypad } from '@/components/AmountKeypad';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PoppyPlantSvg } from '@/components/BotanicalArt';
import { LucideIcon } from '@/components/LucideIcon';
import { ScreenShell } from '@/components/ScreenShell';
import { StateView } from '@/components/StateView';
import { SummaryCard } from '@/components/SummaryCard';
import { CheckpointHelpButton, GuideTarget, useFlowerGuide } from '@/guide';
import {
  useAccountSummary,
  useCreatePocket,
  usePocketMove,
  usePockets,
} from '@/hooks/useAmapolasApi';
import { FONTS, getPalette } from '@/theme/tokens';
import { formatPesos } from '@/utils/format';

type PocketStep = 'list' | 'create' | 'deposit' | 'review' | 'reserved' | 'release';

export default function PocketsScreen() {
  const router = useRouter();
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler } = useFlowerGuide();

  const summary = useAccountSummary();
  const pockets = usePockets();
  const createPocket = useCreatePocket();
  const pocketMove = usePocketMove();

  const availableCents = summary.data?.availableBalanceCents ?? 0;
  const confirmedCents = summary.data?.confirmedBalanceCents ?? 0;

  const [step, setStep] = useState<PocketStep>('list');
  const [newName, setNewName] = useState('Materiales');
  const [activePocket, setActivePocket] = useState<Pocket | null>(null);
  const [rawPesos, setRawPesos] = useState('6000');
  const [actionError, setActionError] = useState<string | null>(null);

  const amountPesos = Number(rawPesos) || 0;
  const amountCents = amountPesos * 100;

  useFocusEffect(
    useCallback(() => {
      registerScreen(
        'pockets',
        ['pocket_create_input', 'pocket_amount_input', 'pocket_list'],
        ['pocketName', 'amount'],
      );
    }, [registerScreen]),
  );

  useEffect(() => {
    const unsubName = registerFieldHandler('pocketName', {
      getValue: () => newName,
      setValue: (v) => setNewName(v.slice(0, 32)),
    });
    const unsubAmount = registerFieldHandler('amount', {
      getValue: () => rawPesos,
      setValue: (v) => setRawPesos(v.replace(/[^\d]/g, '').slice(0, 8)),
    });
    return () => {
      unsubName();
      unsubAmount();
    };
  }, [registerFieldHandler, newName, rawPesos]);

  const handleDigit = (digit: string) => {
    setRawPesos((prev) => {
      const next = prev === '0' ? digit : `${prev}${digit}`;
      return next.slice(0, 8);
    });
  };

  const handleBackspace = () => {
    setRawPesos((prev) => (prev.length <= 1 ? '' : prev.slice(0, -1)));
  };

  const handleCreateNamedPocket = async (nameToCreate: string) => {
    const trimmed = nameToCreate.trim();
    if (trimmed.length < 2) return;
    setActionError(null);
    try {
      const created = await createPocket.mutateAsync({
        name: trimmed,
        initialDepositCents: 0,
      });
      setActivePocket(created);
      setRawPesos('6000');
      setStep('deposit');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No pudimos crear el apartado.',
      );
    }
  };

  const handleConfirmDeposit = async () => {
    if (!activePocket || amountPesos < 100) return;
    setActionError(null);
    try {
      const updated = await pocketMove.mutateAsync({
        pocketId: activePocket.id,
        direction: 'deposit',
        amountCents,
      });
      setActivePocket(updated);
      setStep('reserved');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No pudimos apartar ese monto.',
      );
    }
  };

  const handleWithdrawAll = async () => {
    if (!activePocket || activePocket.balanceCents <= 0) {
      setStep('list');
      return;
    }
    setActionError(null);
    try {
      const updated = await pocketMove.mutateAsync({
        pocketId: activePocket.id,
        direction: 'withdraw',
        amountCents: activePocket.balanceCents,
      });
      setActivePocket(updated);
      setStep('list');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No pudimos liberar el apartado.',
      );
    }
  };

  // Step 6: Release confirmation
  if (step === 'release' && activePocket) {
    return (
      <ScreenShell
        title={activePocket.name}
        onBack={() => setStep('reserved')}
        env={env}
      >
        <StateView
          icon="Layers"
          title={`Liberar ${formatPesos(activePocket.balanceCents)}`}
          message={`Volverías a tener ${formatPesos(availableCents + activePocket.balanceCents)}|disponibles en tu cuenta.`}
          primaryLabel="Confirmar"
          onPrimary={handleWithdrawAll}
          secondaryLabel="Cancelar"
          onSecondary={() => setStep('reserved')}
          env={env}
        />
      </ScreenShell>
    );
  }

  // Step 5: Reserved state
  if (step === 'reserved' && activePocket) {
    return (
      <ScreenShell
        title={activePocket.name}
        onBack={() => setStep('list')}
        env={env}
      >
        <View style={styles.sectionWrap}>
          <AmountText
            amountCents={activePocket.balanceCents}
            env={env}
            size={52}
            style={styles.centerText}
          />
          <Text
            style={[styles.prompt, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            Plata apartada
          </Text>

          <SummaryCard
            env={env}
            rows={[
              ['Disponible', formatPesos(availableCents)],
              ['Total', formatPesos(confirmedCents)],
            ]}
          />

          <BigButton
            label="Devolver al disponible"
            onPress={() => setStep('release')}
            env={env}
            variant="secondary"
            disabled={activePocket.balanceCents <= 0}
          />
          <BigButton
            label="Listo"
            onPress={() => setStep('list')}
            env={env}
            variant="ghost"
          />
        </View>
      </ScreenShell>
    );
  }

  // Step 4: Review deposit
  if (step === 'review' && activePocket) {
    const afterAvail = Math.max(0, availableCents - amountCents);
    return (
      <ScreenShell
        title="Revisa el apartado"
        onBack={() => setStep('deposit')}
        env={env}
      >
        <View style={styles.sectionWrap}>
          <Text
            style={[styles.whoText, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {activePocket.name}
          </Text>

          <AmountText
            amountCents={amountCents}
            env={env}
            size={52}
            style={styles.centerText}
          />

          <SummaryCard
            env={env}
            rows={[
              ['Te quedarían', formatPesos(afterAvail)],
              ['Total en tu cuenta', formatPesos(confirmedCents)],
            ]}
          />

          <Text
            style={[styles.prompt, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            Tu plata sigue en tu cuenta.
          </Text>

          {actionError ? (
            <Text style={[styles.errorText, { color: palette.accent }]}>
              {actionError}
            </Text>
          ) : null}

          <BigButton
            label="Confirmar apartado"
            onPress={handleConfirmDeposit}
            env={env}
            loading={pocketMove.isPending}
          />

          <View style={styles.ghostRow}>
            <View style={styles.halfCol}>
              <BigButton
                label="Corregir"
                onPress={() => setStep('deposit')}
                env={env}
                variant="ghost"
              />
            </View>
            <View style={styles.halfCol}>
              <BigButton
                label="Cancelar"
                onPress={() => setStep('list')}
                env={env}
                variant="ghost"
              />
            </View>
          </View>
        </View>
      </ScreenShell>
    );
  }

  // Step 3: Deposit keypad
  if (step === 'deposit' && activePocket) {
    return (
      <ScreenShell
        title={activePocket.name}
        onBack={() => setStep('list')}
        env={env}
      >
        <View style={styles.sectionWrap}>
          <Text
            style={[styles.prompt, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            ¿Cuánto quieres apartar?
          </Text>

          <GuideTarget targetId="pocket_amount_input">
            <AmountText
              amountCents={amountCents}
              env={env}
              size={52}
              style={styles.centerText}
            />
          </GuideTarget>

          <AmountKeypad
            env={env}
            onDigit={handleDigit}
            onBackspace={handleBackspace}
            ctaLabel="Revisar"
            onSubmit={() => setStep('review')}
            ctaDisabled={amountPesos < 100}
          />
        </View>
      </ScreenShell>
    );
  }

  // Step 2: Create pocket name
  if (step === 'create') {
    return (
      <ScreenShell
        title="Crear apartado"
        onBack={() => setStep('list')}
        env={env}
      >
        <View style={styles.sectionWrap}>
          <Text
            style={[styles.prompt, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            ¿Cómo quieres llamarlo?
          </Text>

          <GuideTarget targetId="pocket_create_input">
            <TextInput
              style={[
                styles.nameInput,
                { backgroundColor: palette.light, color: palette.ink },
              ]}
              placeholder="Materiales"
              placeholderTextColor={palette.ink}
              value={newName}
              onChangeText={(t) => setNewName(t.slice(0, 32))}
              accessibilityLabel="Nombre del apartado"
            />
          </GuideTarget>

          {actionError ? (
            <Text style={[styles.errorText, { color: palette.accent }]}>
              {actionError}
            </Text>
          ) : null}

          <BigButton
            label="Guardar nombre"
            onPress={() => handleCreateNamedPocket(newName)}
            env={env}
            loading={createPocket.isPending}
            disabled={newName.trim().length < 2}
          />
        </View>
      </ScreenShell>
    );
  }

  // Step 1: Pockets List
  const pocketList = pockets.data ?? [];

  return (
    <ScreenShell
      title="Apartados"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(app)'))}
      rightAction={<CheckpointHelpButton checkpoint="pockets" />}
      env={env}
    >
      <GuideTarget targetId="pocket_list">
        <View style={styles.cardsWrap}>
          {pocketList.length === 0 ? (
            <View
              style={[styles.emptyCard, { backgroundColor: palette.light }]}
              accessible
              accessibilityLabel="Sin apartados todavía. Separa plata para materiales o metas sin sacarla de tu cuenta."
            >
              <View style={[styles.emptyIcon, { backgroundColor: palette.soft }]}>
                <LucideIcon name="Layers" size={36} color={palette.ink} />
              </View>
              <Text
                style={[styles.emptyTitle, { color: palette.ink }]}
                maxFontSizeMultiplier={2}
              >
                Sin apartados todavía
              </Text>
              <Text
                style={[styles.emptyBody, { color: palette.ink }]}
                maxFontSizeMultiplier={2}
              >
                Separa plata para materiales o metas sin sacarla de tu cuenta.
              </Text>
            </View>
          ) : (
            pocketList.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => {
                  setActivePocket(p);
                  if (p.balanceCents > 0) {
                    setStep('reserved');
                  } else {
                    setRawPesos('6000');
                    setStep('deposit');
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={`${p.name}, ${formatPesos(p.balanceCents)}`}
                style={({ pressed }) => [
                  styles.potCard,
                  { backgroundColor: palette.light, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <View style={styles.plantBackdrop} pointerEvents="none">
                  <PoppyPlantSvg env={env} size={140} />
                </View>
                <Text
                  style={[styles.potTitle, { color: palette.ink }]}
                  maxFontSizeMultiplier={2}
                >
                  {p.name}
                </Text>
                <AmountText amountCents={p.balanceCents} env={env} size={48} />
              </Pressable>
            ))
          )}
        </View>
      </GuideTarget>

      <BigButton
        label="Crear apartado"
        icon="Plus"
        onPress={() => {
          setNewName('Materiales');
          setStep('create');
        }}
        env={env}
        variant="secondary"
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  cardsWrap: {
    gap: 14,
  },
  potCard: {
    borderRadius: 21,
    minHeight: 190,
    padding: 22,
    justifyContent: 'center',
    gap: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  plantBackdrop: {
    position: 'absolute',
    right: -4,
    top: -4,
  },
  emptyCard: {
    borderRadius: 21,
    minHeight: 190,
    padding: 22,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 23,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 26,
    textAlign: 'center',
    opacity: 0.86,
  },
  potTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 23,
  },
  sectionWrap: {
    gap: 16,
  },
  prompt: {
    fontFamily: FONTS.sans,
    fontSize: 19,
    textAlign: 'center',
  },
  whoText: {
    fontFamily: FONTS.sans,
    fontSize: 23,
    textAlign: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  nameInput: {
    minHeight: 68,
    borderRadius: 14,
    paddingHorizontal: 18,
    fontFamily: FONTS.sans,
    fontSize: 22,
  },
  ghostRow: {
    flexDirection: 'row',
    gap: 12,
  },
  halfCol: {
    flex: 1,
  },
  errorText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'center',
  },
});
