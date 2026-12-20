import React, { useCallback, useMemo, useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { LedgerEvent } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { BigButton } from '@/components/BigButton';
import { ListRow } from '@/components/ListRow';
import { type IconName } from '@/components/LucideIcon';
import { ScreenShell } from '@/components/ScreenShell';
import { SummaryCard } from '@/components/SummaryCard';
import { CheckpointHelpButton, GuideTarget, useFlowerGuide } from '@/guide';
import { useLedger } from '@/hooks/useAmapolasApi';
import { FONTS, getPalette } from '@/theme/tokens';
import { formatPesos, formatReceiptExport } from '@/utils/format';

type FilterId = 'ALL' | 'IN' | 'OUT' | 'POCKETS' | 'CASH';

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'IN', label: 'Entradas' },
  { id: 'OUT', label: 'Salidas' },
  { id: 'POCKETS', label: 'Apartados' },
  { id: 'CASH', label: 'Efectivo' },
];

function labelForType(type: LedgerEvent['type']): string {
  switch (type) {
    case 'PRACTICE_FAUCET':
      return 'Saldo inicial';
    case 'SALE_CONFIRMED':
      return 'Venta';
    case 'SALE_UNDERPAID':
      return 'Pago parcial';
    case 'TRANSFER_SENT':
      return 'Envío';
    case 'POCKET_DEPOSIT':
      return 'Apartado';
    case 'POCKET_WITHDRAW':
      return 'Retiro apartado';
    case 'MOCKRAMP_CASH_IN':
      return 'Ingreso efectivo';
    case 'MOCKRAMP_CASH_OUT':
      return 'Retiro efectivo';
  }
}

function iconForType(type: LedgerEvent['type']): IconName {
  switch (type) {
    case 'SALE_CONFIRMED':
    case 'SALE_UNDERPAID':
    case 'PRACTICE_FAUCET':
      return 'Store';
    case 'TRANSFER_SENT':
      return 'ArrowUpRight';
    case 'POCKET_DEPOSIT':
    case 'POCKET_WITHDRAW':
      return 'Layers';
    case 'MOCKRAMP_CASH_IN':
    case 'MOCKRAMP_CASH_OUT':
      return 'Banknote';
  }
}

function isOutgoing(type: LedgerEvent['type']): boolean {
  return (
    type === 'TRANSFER_SENT' ||
    type === 'POCKET_DEPOSIT' ||
    type === 'MOCKRAMP_CASH_OUT'
  );
}

function formatSigned(event: LedgerEvent): string {
  const prefix = isOutgoing(event.type) ? '−' : '+';
  return `${prefix}${formatPesos(Math.abs(event.amountCents))}`;
}

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
}

function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}

function formatDayTime(iso: string): string {
  return [formatDay(iso), formatTime(iso)].filter(Boolean).join(' · ');
}

function isToday(iso: string): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export default function HistoryScreen() {
  const router = useRouter();
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen } = useFlowerGuide();

  const ledger = useLedger();
  const [filter, setFilter] = useState<FilterId>('ALL');
  const [selected, setSelected] = useState<LedgerEvent | null>(null);

  useFocusEffect(
    useCallback(() => {
      registerScreen('history', ['history_filters', 'history_list'], []);
    }, [registerScreen]),
  );

  const filtered = useMemo(() => {
    const items = ledger.data ?? [];
    if (filter === 'ALL') return items;
    if (filter === 'IN') {
      return items.filter(
        (e) =>
          e.type === 'SALE_CONFIRMED' ||
          e.type === 'SALE_UNDERPAID' ||
          e.type === 'PRACTICE_FAUCET',
      );
    }
    if (filter === 'OUT') return items.filter((e) => e.type === 'TRANSFER_SENT');
    if (filter === 'POCKETS') {
      return items.filter(
        (e) => e.type === 'POCKET_DEPOSIT' || e.type === 'POCKET_WITHDRAW',
      );
    }
    return items.filter(
      (e) => e.type === 'MOCKRAMP_CASH_IN' || e.type === 'MOCKRAMP_CASH_OUT',
    );
  }, [ledger.data, filter]);

  const { todayItems, earlierItems } = useMemo(() => {
    const today: LedgerEvent[] = [];
    const earlier: LedgerEvent[] = [];
    for (const item of filtered) {
      if (isToday(item.createdAt)) today.push(item);
      else earlier.push(item);
    }
    return { todayItems: today, earlierItems: earlier };
  }, [filtered]);

  const handleExport = async (event: LedgerEvent) => {
    const message = formatReceiptExport({
      env: event.env,
      title: event.title || labelForType(event.type),
      amountCents: event.amountCents,
      reference: event.reference || event.id,
      counterparty: event.counterparty || undefined,
      timestampIso: event.createdAt,
      txHash: event.txHash || undefined,
    });
    await Share.share({ message });
  };

  // Detail receipt view matching views.cjs `receipt` / `paid`
  if (selected) {
    const rows: [string, string][] = [];
    if (selected.counterparty) {
      rows.push([isOutgoing(selected.type) ? 'Para' : 'De', selected.counterparty]);
    }
    rows.push(['Concepto', selected.title || labelForType(selected.type)]);
    rows.push(['Estado', isOutgoing(selected.type) ? 'Enviado' : 'Recibido']);
    const timeStr = isToday(selected.createdAt)
      ? formatTime(selected.createdAt)
      : formatDayTime(selected.createdAt);
    if (timeStr) rows.push(['Hora', timeStr]);
    if (selected.reference) rows.push(['Referencia', selected.reference]);

    return (
      <ScreenShell
        title="Movimiento"
        onBack={() => setSelected(null)}
        env={selected.env}
      >
        <View style={styles.detailWrap}>
          <Text
            style={[styles.signedAmount, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            {formatSigned(selected)}
          </Text>

          <SummaryCard env={selected.env} rows={rows} />

          <View style={styles.detailActions}>
            <BigButton
              label="Listo"
              onPress={() => setSelected(null)}
              env={selected.env}
              variant="primary"
            />
            <BigButton
              label="Compartir recibo"
              icon="Share2"
              onPress={() => handleExport(selected)}
              env={selected.env}
              variant="secondary"
            />
            {selected.txHash ? (
              <BigButton
                label="Ver en Stellar Expert ↗"
                onPress={() =>
                  void Linking.openURL(
                    selected.explorerUrl ||
                      `https://stellar.expert/explorer/testnet/tx/${selected.txHash}`,
                  )
                }
                env={selected.env}
                variant="ghost"
              />
            ) : null}
          </View>
        </View>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell
      title="Movimientos"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(app)'))}
      rightAction={<CheckpointHelpButton checkpoint="history" />}
      env={env}
    >
      <GuideTarget targetId="history_filters">
        <View style={styles.filterWrap}>
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => setFilter(f.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.cta : palette.light,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? '#ffffff' : palette.ink },
                  ]}
                  maxFontSizeMultiplier={2}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </GuideTarget>

      <GuideTarget targetId="history_list">
        <View style={styles.listWrap}>
          {filtered.length === 0 ? (
            <Text
              style={[styles.emptyText, { color: palette.ink }]}
              maxFontSizeMultiplier={2}
            >
              No hay movimientos en esta categoría todavía.
            </Text>
          ) : (
            <>
              {todayItems.length > 0 ? (
                <View style={styles.group}>
                  <Text
                    style={[styles.groupTitle, { color: palette.ink }]}
                    maxFontSizeMultiplier={2}
                  >
                    Hoy
                  </Text>
                  {todayItems.map((item) => (
                    <ListRow
                      key={item.id}
                      title={item.title || labelForType(item.type)}
                      subtitle={[item.counterparty, formatTime(item.createdAt)]
                        .filter(Boolean)
                        .join(' · ')}
                      value={formatSigned(item)}
                      icon={iconForType(item.type)}
                      env={env}
                      onPress={() => setSelected(item)}
                    />
                  ))}
                </View>
              ) : null}

              {earlierItems.length > 0 ? (
                <View style={styles.group}>
                  <Text
                    style={[styles.groupTitle, { color: palette.ink }]}
                    maxFontSizeMultiplier={2}
                  >
                    Anteriores
                  </Text>
                  {earlierItems.map((item) => (
                    <ListRow
                      key={item.id}
                      title={item.title || labelForType(item.type)}
                      subtitle={[item.counterparty, formatDayTime(item.createdAt)]
                        .filter(Boolean)
                        .join(' · ')}
                      value={formatSigned(item)}
                      icon={iconForType(item.type)}
                      env={env}
                      onPress={() => setSelected(item)}
                    />
                  ))}
                </View>
              ) : null}
            </>
          )}
        </View>
      </GuideTarget>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  filterWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 52,
    borderRadius: 999,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: FONTS.sansBold,
    fontSize: 18,
  },
  listWrap: {
    gap: 18,
  },
  group: {
    gap: 4,
  },
  groupTitle: {
    fontFamily: FONTS.sansBold,
    fontSize: 19,
    marginTop: 6,
  },
  emptyText: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    textAlign: 'center',
    paddingVertical: 24,
    opacity: 0.75,
  },
  detailWrap: {
    gap: 20,
    paddingTop: 8,
  },
  signedAmount: {
    fontFamily: FONTS.serifBold,
    fontSize: 52,
    textAlign: 'center',
  },
  detailActions: {
    gap: 12,
    marginTop: 8,
  },
});
