import { EnvMode, PRACTICE_BANNER_TEXT } from '../theme/tokens';

/**
 * Formats integer cents (1 AMAP = 1 peso = 100 cents) as Colombian Peso display.
 * Examples:
 *  8400000 -> "$84.000"
 *  1500000 -> "$15.000"
 *   600000 -> "$6.000"
 *        0 -> "$0"
 */
export function formatPesos(amountCents: number): string {
  const isNegative = amountCents < 0;
  const pesos = Math.round(Math.abs(amountCents) / 100);
  const formatted = pesos.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return isNegative ? `-$${formatted}` : `$${formatted}`;
}

/**
 * Parses a hex color (#RRGGBB) into relative luminance per WCAG 2.1.
 */
function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Computes WCAG 2.1 contrast ratio between two #RRGGBB colors.
 * Minimum AA for normal text is 4.5.
 */
export function contrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ReceiptExportInput {
  env: EnvMode;
  title: string;
  amountCents: number;
  reference: string;
  counterparty?: string;
  timestampIso: string;
  txHash?: string;
}

/**
 * Generates plain-text receipt export.
 * In practice mode, ALWAYS embeds "PRÁCTICA · Sin dinero real" at top and bottom.
 */
export function formatReceiptExport(input: ReceiptExportInput): string {
  const lines: string[] = [];
  if (input.env === 'practica') {
    lines.push(PRACTICE_BANNER_TEXT);
    lines.push('------------------------------');
  }
  lines.push(`Amapolas · ${input.title}`);
  lines.push(`Monto: ${formatPesos(input.amountCents)}`);
  lines.push(`Referencia: ${input.reference}`);
  if (input.counterparty) {
    lines.push(`Contraparte: ${input.counterparty}`);
  }
  lines.push(`Fecha: ${input.timestampIso}`);
  if (input.txHash) {
    lines.push(`Hash: ${input.txHash}`);
  }
  if (input.env === 'practica') {
    lines.push('------------------------------');
    lines.push(PRACTICE_BANNER_TEXT);
  }
  return lines.join('\n');
}
