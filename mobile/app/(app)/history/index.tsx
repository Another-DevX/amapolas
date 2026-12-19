import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { LedgerEvent } from '@/api/types';
import { useSession } from '@/auth/SessionContext';
import { AmountText } from '@/components/AmountText';
import { BigButton } from '@/components/BigButton';
import { PracticeBanner } from '@/components/PracticeBanner';
import { ScreenShell } from '@/components/ScreenShell';
import { GuideTarget, useFlowerGuide } from '@/guide';
import { useLedger } from '@/hooks/useAmapolasApi';
import { getPalette, LAYOUT, TYPOGRAPHY } from '@/theme/tokens';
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
      return 'Saldo inicial de práctica';
    case 'SALE_CONFIRMED':
      return 'Venta cobrada';
    case 'SALE_UNDERPAID':
      return 'Pago parcial recibido';
    case 'TRANSFER_SENT':
      return 'Envío de plata';
    case 'POCKET_DEPOSIT':
      return 'Apartado guardado';
    case 'POCKET_WITHDRAW':
      return 'Retiro de apartado';
    case 'MOCKRAMP_CASH_IN':
      return 'Efectivo simulado recibido';
    case 'MOCKRAMP_CASH_OUT':
      return 'Efectivo simulado retirado';
  }
}

export default function HistoryScreen() {
  const { env } = useSession();
  const palette = getPalette(env);
  const { registerScreen } = useFlowerGuide();

  const ledger = useLedger();
  const [filter, setFilter] = useState<FilterId>('ALL');
  const [selected, setSelected] = useState<LedgerEvent | null>(null);

  useEffect(() => {
    registerScreen('history', ['history_filters', 'history_list'], []);
  }, [registerScreen]);

  const filtered = useMemo(() => {
    const items = ledger.data ?? [];
    if (filter === 'ALL') return items;
    if (filter === 'IN')
      return items.filter(
        (e) =>
          e.type === 'SALE_CONFIRMED' ||
          e.type === 'SALE_UNDERPAID' ||
          e.type === 'PRACTICE_FAUCET',
      );
    if (filter === 'OUT') return items.filter((e) => e.type === 'TRANSFER_SENT');
    if (filter === 'POCKETS')
      return items.filter(
        (e) => e.type === 'POCKET_DEPOSIT' || e.type === 'POCKET_WITHDRAW',
      );
    return items.filter(
      (e) => e.type === 'MOCKRAMP_CASH_IN' || e.type === 'MOCKRAMP_CASH_OUT',
    );
  }, [ledger.data, filter]);

  const handleExport = async (event: LedgerEvent) => {
    const message = formatReceiptExport({
      env: event.env,
      title: labelForType(event.type),
      amountCents: event.amountCents,
      reference: event.reference || event.id,
      timestampIso: event.createdAt,
      txHash: event.txHash || undefined,
    });
    await Share.share({ message });
  };

  return (
    <ScreenShell
      title="Historial y recibos"
      subtitle="Toca cualquier movimiento para ver su recibo y exportarlo."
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
                    backgroundColor: active ? palette.primary : palette.surface,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? palette.primaryText : palette.text },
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
        <View style={styles.list}>
          {filtered.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text
                style={[styles.emptyText, { color: palette.textMuted }]}
                maxFontSizeMultiplier={2}
              >
                No hay movimientos en esta categoría todavía.
              </Text>
            </View>
          ) : (
            filtered.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => setSelected(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title || labelForType(item.type)} por ${formatPesos(item.amountCents)}`}
                style={[
                  styles.itemCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <View style={styles.itemLeft}>
                  <Text
                    style={[styles.itemTitle, { color: palette.text }]}
                    maxFontSizeMultiplier={2}
                  >
                    {item.title || labelForType(item.type)}
                  </Text>
                  <Text
                    style={[styles.itemMeta, { color: palette.textMuted }]}
                    maxFontSizeMultiplier={2}
                  >
                    {item.reference || item.id}
                    {item.counterparty ? ` · ${item.counterparty}` : ''}
                  </Text>
                </View>
                <Text
                  style={[styles.itemAmount, { color: palette.primary }]}
                  maxFontSizeMultiplier={2}
                >
                  {formatPesos(item.amountCents)}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      </GuideTarget>

      <Modal
        visible={Boolean(selected)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelected(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: palette.surface, borderColor: palette.primary },
            ]}
            accessible
          >
            <PracticeBanner env={selected?.env ?? env} />
            <Text style={[styles.modalTitle, { color: palette.text }]} maxFontSizeMultiplier={2}>
              {selected ? labelForType(selected.type) : ''}
            </Text>
            {selected ? <AmountText amountCents={selected.amountCents} env={selected.env} /> : null}

            <View style={styles.detailRow}>
              <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
                Referencia
              </Text>
              <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
                {selected?.reference || selected?.id}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
                Tipo
              </Text>
              <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
                {selected?.type}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={[styles.detailKey, { color: palette.textMuted }]} maxFontSizeMultiplier={2}>
                Fecha
              </Text>
              <Text style={[styles.detailVal, { color: palette.text }]} maxFontSizeMultiplier={2}>
                {selected?.createdAt}
              </Text>
            </View>

            {selected?.txHash ? (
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
                  {selected.txHash}
                </Text>
              </View>
            ) : null}

            {selected ? (
              <BigButton
                label="Exportar recibo"
                onPress={() => handleExport(selected)}
                env={selected.env}
              />
            ) : null}
            <BigButton
              label="Cerrar"
              onPress={() => setSelected(null)}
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
  filterWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: LAYOUT.minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
  },
  list: {
    gap: 12,
  },
  emptyCard: {
    borderWidth: 1.5,
    borderRadius: LAYOUT.cardRadius,
    padding: 20,
  },
  emptyText: {
    fontSize: TYPOGRAPHY.body,
  },
  itemCard: {
    minHeight: 68,
    borderWidth: 1.5,
    borderRadius: LAYOUT.cardRadius,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  itemLeft: {
    flex: 1,
    gap: 4,
  },
  itemTitle: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '800',
  },
  itemMeta: {
    fontSize: 16,
  },
  itemAmount: {
    fontSize: TYPOGRAPHY.bodyLarge,
    fontWeight: '800',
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
  modalTitle: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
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
});
