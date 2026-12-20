import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { TransferBuildResponse, TransferSubmitResponse } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { useTurnkeyBridge } from '@/auth/TurnkeyBridge';
import { AmountKeypad } from '@/components/AmountKeypad';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { ListRow } from '@/components/ListRow';
import { LucideIcon } from '@/components/LucideIcon';
import { ScreenShell } from '@/components/ScreenShell';
import { StateView } from '@/components/StateView';
import { SummaryCard } from '@/components/SummaryCard';
import { CheckpointHelpButton, GuideTarget, useFlowerGuide } from '@/guide';
import {
  useAccountSummary,
  useBuildTransfer,
  useContacts,
  useRecoverTransfer,
  useReleaseTransfer,
  useSubmitTransfer,
} from '@/hooks/useAmapolasApi';
import { verifyTransferXdr, XdrVerificationResult } from '@/stellar/xdrVerifier';
import { FONTS, getPalette } from '@/theme/tokens';
import { formatPesos, formatReceiptExport } from '@/utils/format';
import { hapticSuccess } from '@/utils/haptics';

interface Contact {
  id: string;
  name: string;
  shortCode: string;
  address: string;
}

const CONTACTS: Contact[] = [
  {
    id: 'c1',
    name: 'Ana Ruiz',
    shortCode: 'AR-27',
    address: 'GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPV6LY4UV2GL6VJGIQRXFDNMADI',
  },
  {
    id: 'c2',
    name: 'Marta Gil',
    shortCode: 'MG-15',
    address: 'GCZJM35NKGVK47BB4SPBDV25477PZYIYPVVG453LPYFNXLS3FGHDXOCM',
  },
  {
    id: 'c3',
    name: 'Ana Gil',
    shortCode: 'AG-82',
    address: 'GBA6NRWP7CWFX7KAF3YCP33OSGNKINXHTE6LMMKEV2VLYKIQKQOWKJHN',
  },
];

function makeIdempotencyKey(): string {
  return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

type SendStep = 'recipient' | 'amount' | 'insufficient' | 'review' | 'offline' | 'receipt';

export default function SendScreen() {
  const router = useRouter();
  const { env, session } = useSession();
  const { signXdrWithWallet } = useTurnkeyBridge();
  const palette = getPalette(env);
  const { registerScreen, registerFieldHandler } = useFlowerGuide();

  const summary = useAccountSummary();
  const contactsQuery = useContacts();
  const availableCents = summary.data?.availableBalanceCents ?? 0;

  const contacts = useMemo<Contact[]>(() => {
    const remote = contactsQuery.data;
    if (!remote || remote.length === 0) return CONTACTS;
    return remote
      .map((c, idx) => ({
        id: c.id || `remote-${idx}`,
        name: c.name,
        shortCode: c.shortCode || c.code || c.name.slice(0, 2).toUpperCase(),
        address:
          c.publicKey || c.destination || c.stellarPublicKey || c.address || '',
      }))
      .filter((c) => c.address.startsWith('G'));
  }, [contactsQuery.data]);

  const [step, setStep] = useState<SendStep>('recipient');
  const [searchQuery, setSearchQuery] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manualAddress, setManualAddress] = useState('');
  const [manualName, setManualName] = useState('');

  const [recipient, setRecipient] = useState<Contact | null>(null);
  const [rawPesos, setRawPesos] = useState('15000');
  const [memo, setMemo] = useState('');

  const [idempotencyKey, setIdempotencyKey] = useState<string>(makeIdempotencyKey);
  const [builtTx, setBuiltTx] = useState<TransferBuildResponse | null>(null);
  const [verification, setVerification] = useState<XdrVerificationResult | null>(null);
  const [submitted, setSubmitted] = useState<TransferSubmitResponse | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);

  const buildTransfer = useBuildTransfer();
  const submitTransfer = useSubmitTransfer();
  const recoverTransfer = useRecoverTransfer();
  const releaseTransfer = useReleaseTransfer();

  const amountPesos = Number(rawPesos) || 0;
  const amountCents = amountPesos * 100;

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.shortCode.toLowerCase().includes(q),
    );
  }, [contacts, searchQuery]);

  useFocusEffect(
    useCallback(() => {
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
    }, [registerScreen]),
  );

  useEffect(() => {
    const unsubName = registerFieldHandler('recipientName', {
      getValue: () => recipient?.name ?? searchQuery,
      setValue: (v) => {
        setSearchQuery(v);
        const exact = CONTACTS.find(
          (c) => c.name.toLowerCase() === v.trim().toLowerCase(),
        );
        if (exact) {
          setRecipient(exact);
          setStep('amount');
        }
      },
    });
    const unsubAmount = registerFieldHandler('amount', {
      getValue: () => rawPesos,
      setValue: (v) => setRawPesos(v.replace(/[^\d]/g, '').slice(0, 8)),
    });
    const unsubMemo = registerFieldHandler('memo', {
      getValue: () => memo,
      setValue: (v) => setMemo(v.slice(0, 28)),
    });
    return () => {
      unsubName();
      unsubAmount();
      unsubMemo();
    };
  }, [registerFieldHandler, recipient, searchQuery, rawPesos, memo]);

  const handleDigit = (digit: string) => {
    setRawPesos((prev) => {
      const next = prev === '0' ? digit : `${prev}${digit}`;
      return next.slice(0, 8);
    });
  };

  const handleBackspace = () => {
    setRawPesos((prev) => (prev.length <= 1 ? '' : prev.slice(0, -1)));
  };

  const releaseBuiltAttempt = async (attemptKey: string | undefined) => {
    if (!attemptKey) return;
    try {
      await releaseTransfer.mutateAsync({ idempotencyKey: attemptKey });
    } catch {
      // Best-effort release; backend only allows releasing unsigned BUILT attempts.
    }
  };

  const invalidateReview = async () => {
    const attemptToRelease = builtTx?.idempotencyKey;
    setBuiltTx(null);
    setVerification(null);
    setSignError(null);
    setIdempotencyKey(makeIdempotencyKey());
    setStep('amount');
    await releaseBuiltAttempt(attemptToRelease);
  };

  const handleCancelReview = async () => {
    const attemptToRelease = builtTx?.idempotencyKey;
    await releaseBuiltAttempt(attemptToRelease);
    router.replace('/(app)');
  };

  const handleSelectManual = () => {
    const addr = manualAddress.trim().toUpperCase();
    if (!/^G[A-Z2-7]{55}$/.test(addr)) return;
    setRecipient({
      id: 'manual',
      name: manualName.trim() || 'Cuenta Stellar',
      shortCode: `${addr.slice(0, 4)}…${addr.slice(-4)}`,
      address: addr,
    });
    setStep('amount');
  };

  const handleBuildReview = async () => {
    if (!recipient || amountPesos < 100) return;
    if (availableCents > 0 && amountCents > availableCents) {
      setStep('insufficient');
      return;
    }

    setSignError(null);
    const memoText = memo.trim() || 'Pago Amapolas';

    try {
      const res = await buildTransfer.mutateAsync({
        destination: recipient.address,
        recipientName: recipient.name,
        amountCents,
        memo: memoText,
        idempotencyKey,
      });

      const check = verifyTransferXdr(res.xdr, {
        destination: recipient.address,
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
    } catch {
      // Error message is rendered from buildTransfer.error on the amount step.
      setIdempotencyKey(makeIdempotencyKey());
    }
  };

  // Strictly user-only confirmation & Turnkey/device signing
  const handleConfirmAndSign = async () => {
    if (!builtTx || !verification?.isValid || !session) return;
    setSigning(true);
    setSignError(null);

    try {
      const signedXdr = await signXdrWithWallet(builtTx.xdr, session);
      const res = await submitTransfer.mutateAsync({
        idempotencyKey: builtTx.idempotencyKey,
        signedXdr,
      });
      if (res.status === 'CONFIRMED') {
        hapticSuccess();
        setSubmitted(res);
        setStep('receipt');
      } else {
        setStep('offline');
      }
    } catch (err) {
      setSignError(
        err instanceof Error ? err.message : 'No pudimos verificar el envío.',
      );
      setStep('offline');
    } finally {
      setSigning(false);
    }
  };

  const handleRecoverAttempt = async () => {
    setSignError(null);
    try {
      const res = await recoverTransfer.mutateAsync({ idempotencyKey });
      if (res.status === 'CONFIRMED') {
        hapticSuccess();
        setSubmitted(res);
        setStep('receipt');
      } else if (res.status === 'FAILED') {
        setSignError(
          'El envío falló. No se descontó dinero. Vuelve al inicio para revisar los datos.',
        );
      } else {
        setSignError(
          'La red aún no confirma el envío. Puedes volver a consultar sin repetir la operación.',
        );
      }
    } catch (err) {
      setSignError(
        err instanceof Error ? err.message : 'No pudimos consultar el intento.',
      );
    }
  };

  const handleShareReceipt = async () => {
    if (!builtTx || !submitted || !recipient) return;
    const text = formatReceiptExport({
      env,
      title: 'Recibo de envío confirmado',
      amountCents: builtTx.amountCents,
      reference: builtTx.memo,
      counterparty: recipient.name,
      timestampIso: new Date().toISOString(),
      txHash: submitted.txHash || undefined,
    });
    await Share.share({ message: text });
  };

  // Step 5: CONFIRMED
  if (step === 'receipt' && builtTx && submitted && recipient) {
    const txHash = submitted.txHash || null;
    const explorerUrl =
      submitted.explorerUrl ||
      (txHash ? `https://stellar.expert/explorer/testnet/tx/${txHash}` : null);
    const shortHash =
      txHash && txHash.length > 14
        ? `${txHash.slice(0, 8)}…${txHash.slice(-6)}`
        : txHash;

    return (
      <ScreenShell hideHeader env={env}>
        <StateView
          icon="Check"
          title="Envío completado"
          amount={formatPesos(builtTx.amountCents)}
          message={
            shortHash
              ? `Para ${recipient.name}|Tx: ${shortHash}`
              : `Para ${recipient.name}`
          }
          primaryLabel="Listo"
          onPrimary={() => router.replace('/(app)')}
          secondaryLabel="Compartir recibo"
          onSecondary={handleShareReceipt}
          secondaryVariant="secondary"
          env={env}
          testID="send-confirmed-receipt"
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

  // Step 4: Offline / Timeout pending recovery
  if (step === 'offline') {
    return (
      <ScreenShell
        title="Estado del envío"
        onBack={() => router.replace('/(app)')}
        env={env}
      >
        <StateView
          icon="Clock"
          title="Verificando el envío"
          message={
            signError || 'No pudimos verificar el envío.|No lo repitas.'
          }
          primaryLabel="Consultar estado"
          onPrimary={handleRecoverAttempt}
          secondaryLabel="Volver al inicio"
          onSecondary={() => router.replace('/(app)')}
          env={env}
          testID="send-recover-btn"
        />
      </ScreenShell>
    );
  }

  // Step 2b: Insufficient balance
  if (step === 'insufficient') {
    return (
      <ScreenShell
        title="Enviar"
        onBack={() => setStep('amount')}
        env={env}
      >
        <StateView
          icon="CircleAlert"
          title="Saldo insuficiente"
          message={`Tienes ${formatPesos(availableCents)} disponibles.|Elige un valor menor.`}
          primaryLabel="Corregir valor"
          onPrimary={() => setStep('amount')}
          env={env}
        />
      </ScreenShell>
    );
  }

  // Step 3: Independent XDR Review
  if (step === 'review' && builtTx && verification && recipient) {
    const isBlocked = !verification.isValid;
    const afterCents = Math.max(0, availableCents - builtTx.amountCents);

    if (isBlocked) {
      return (
        <ScreenShell
          title="Revisa el envío"
          onBack={() => void invalidateReview()}
          env={env}
        >
          <StateView
            icon="CircleAlert"
            title="Discrepancia en el XDR"
            message={`Bloqueamos la firma porque los datos del servidor no coinciden.|${verification.mismatches
              .map((m) => `${m.field}: esperado ${m.expected}`)
              .join(' | ')}`}
            primaryLabel="Corregir"
            onPrimary={() => void invalidateReview()}
            env={env}
          />
        </ScreenShell>
      );
    }

    return (
      <ScreenShell
        title="Revisa el envío"
        onBack={() => void invalidateReview()}
        env={env}
      >
        <View style={styles.reviewWrap}>
          <Text
            style={[styles.whoText, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {recipient.name} · {recipient.shortCode}
          </Text>

          <AmountText
            amountCents={builtTx.amountCents}
            env={env}
            size={52}
            style={styles.centerText}
          />

          <SummaryCard
            env={env}
            rows={[
              ['Nota', builtTx.memo],
              ['Costo de red', 'Patrocinado'],
              ['Te quedarían', formatPesos(afterCents)],
              ['Red', 'Stellar Testnet'],
              ['Activo', builtTx.assetCode],
            ]}
          />

          <Text
            style={[styles.sponsorNote, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            La comisión de red la paga Amapolas con fee bump. Tú no necesitas XLM.
          </Text>

          {signError ? (
            <Text
              style={[styles.errorText, { color: palette.accent }]}
              maxFontSizeMultiplier={2}
            >
              {signError}
            </Text>
          ) : null}

          {/* Strictly user-only button: NEVER wrapped in GuideTarget */}
          <BigButton
            label={`Enviar ${formatPesos(builtTx.amountCents)}`}
            onPress={handleConfirmAndSign}
            env={env}
            variant="primary"
            loading={signing || submitTransfer.isPending}
            testID="send-confirm-user-only-btn"
          />

          <View style={styles.ghostRow}>
            <View style={styles.halfCol}>
              <BigButton
                label="Corregir"
                onPress={() => void invalidateReview()}
                env={env}
                variant="ghost"
              />
            </View>
            <View style={styles.halfCol}>
              <BigButton
                label="Cancelar"
                onPress={() => void handleCancelReview()}
                env={env}
                variant="ghost"
              />
            </View>
          </View>
        </View>
      </ScreenShell>
    );
  }

  // Step 2: Amount Keypad for selected recipient
  if (step === 'amount' && recipient) {
    return (
      <ScreenShell
        title={`Enviar a ${recipient.name}`}
        onBack={() => setStep('recipient')}
        env={env}
      >
        <View style={styles.amountWrap}>
          <Text
            style={[styles.subPrompt, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {recipient.shortCode}  ·  Disponible {formatPesos(availableCents)}
          </Text>

          <GuideTarget targetId="transfer_amount_input">
            <AmountText
              amountCents={amountCents}
              env={env}
              size={52}
              style={styles.centerText}
            />
          </GuideTarget>

          <GuideTarget targetId="transfer_memo_input">
            <TextInput
              style={[
                styles.memoInput,
                { backgroundColor: palette.light, color: palette.ink },
              ]}
              placeholder="Nota opcional (ej. Materiales)"
              placeholderTextColor={palette.ink}
              value={memo}
              onChangeText={(t) => setMemo(t.slice(0, 28))}
              maxLength={28}
              accessibilityLabel="Nota opcional"
            />
          </GuideTarget>

          {buildTransfer.isError ? (
            <Text
              style={[styles.errorText, { color: palette.accent }]}
              maxFontSizeMultiplier={2}
            >
              {buildTransfer.error.message}
            </Text>
          ) : null}

          <GuideTarget targetId="transfer_review_btn">
            <AmountKeypad
              env={env}
              onDigit={handleDigit}
              onBackspace={handleBackspace}
              ctaLabel="Revisar"
              onSubmit={handleBuildReview}
              ctaDisabled={amountPesos < 100}
              ctaLoading={buildTransfer.isPending}
              testID="send-review-btn"
            />
          </GuideTarget>
        </View>
      </ScreenShell>
    );
  }

  // Step 1: Recipient Selection
  return (
    <ScreenShell
      title="Enviar"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(app)'))}
      rightAction={<CheckpointHelpButton checkpoint="send" />}
      env={env}
    >
      <Text
        style={[styles.questionTitle, { color: palette.ink }]}
        maxFontSizeMultiplier={2}
      >
        ¿A quién?
      </Text>

      <View style={[styles.searchBar, { backgroundColor: palette.light }]}>
        <LucideIcon name="Search" size={22} color={palette.ink} />
        <TextInput
          style={[styles.searchInput, { color: palette.ink }]}
          placeholder="Buscar por nombre"
          placeholderTextColor={palette.ink}
          value={searchQuery}
          onChangeText={setSearchQuery}
          accessibilityLabel="Buscar por nombre"
        />
      </View>

      <GuideTarget targetId="transfer_recipient_list">
        <View>
          {filteredContacts.length === 0 ? (
            <Text
              style={[styles.emptyText, { color: palette.ink }]}
              maxFontSizeMultiplier={2}
            >
              No encontramos un contacto con ese nombre. Prueba otra búsqueda o escribe una dirección Stellar.
            </Text>
          ) : (
            filteredContacts.map((c) => (
              <ListRow
                key={c.id}
                title={c.name}
                subtitle={c.shortCode}
                icon="UserRound"
                env={env}
                onPress={() => {
                  setRecipient(c);
                  setStep('amount');
                }}
              />
            ))
          )}
        </View>
      </GuideTarget>

      <Pressable
        onPress={() => setShowManual((v) => !v)}
        accessibilityRole="button"
        style={styles.manualToggle}
      >
        <Text style={[styles.manualToggleText, { color: palette.ink }]}>
          {showManual ? 'Ocultar dirección manual' : 'Usar dirección Stellar (G...)'}
        </Text>
      </Pressable>

      {showManual ? (
        <View style={[styles.manualBox, { backgroundColor: palette.light }]}>
          <TextInput
            style={[styles.manualInput, { color: palette.ink, borderColor: palette.line }]}
            placeholder="Nombre (opcional)"
            placeholderTextColor={palette.ink}
            value={manualName}
            onChangeText={setManualName}
            accessibilityLabel="Nombre del contacto"
            autoCorrect={false}
          />
          <TextInput
            style={[styles.manualInput, { color: palette.ink, borderColor: palette.line }]}
            placeholder="Dirección G..."
            placeholderTextColor={palette.ink}
            autoCapitalize="characters"
            autoCorrect={false}
            value={manualAddress}
            onChangeText={setManualAddress}
            accessibilityLabel="Dirección Stellar G..."
          />
          <BigButton
            label="Continuar"
            onPress={handleSelectManual}
            env={env}
            disabled={!/^G[A-Z2-7]{55}$/.test(manualAddress.trim().toUpperCase())}
          />
        </View>
      ) : null}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  questionTitle: {
    fontFamily: FONTS.sans,
    fontSize: 24,
    textAlign: 'center',
    marginTop: 4,
  },
  searchBar: {
    minHeight: 56,
    borderRadius: 13,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.sans,
    fontSize: 18,
  },
  manualToggle: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: 52,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  manualToggleText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 18,
    opacity: 0.82,
    textDecorationLine: 'underline',
  },
  manualBox: {
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  manualInput: {
    minHeight: 56,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontFamily: FONTS.sans,
    fontSize: 18,
  },
  amountWrap: {
    gap: 14,
  },
  subPrompt: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    textAlign: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  memoInput: {
    minHeight: 56,
    borderRadius: 14,
    paddingHorizontal: 16,
    fontFamily: FONTS.sans,
    fontSize: 18,
    textAlign: 'center',
  },
  reviewWrap: {
    gap: 18,
  },
  whoText: {
    fontFamily: FONTS.sans,
    fontSize: 22,
    textAlign: 'center',
  },
  ghostRow: {
    flexDirection: 'row',
    gap: 12,
  },
  halfCol: {
    flex: 1,
  },
  sponsorNote: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'center',
    opacity: 0.86,
  },
  errorText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'center',
  },
  emptyText: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 26,
    textAlign: 'center',
    opacity: 0.82,
    paddingVertical: 20,
    paddingHorizontal: 8,
  },
});
