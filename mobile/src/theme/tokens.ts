export type EnvMode = 'real' | 'practica';

/**
 * Bundled brand typography.
 * Gelasio is metric-compatible with Georgia (the portfolio's editorial serif)
 * and Manrope gives the interface a warm, highly legible sans for Android.
 * Each weight is a separate family, so styles select weight through FONTS.*.
 */
export const FONTS = {
  serif: 'Gelasio_400Regular',
  serifMedium: 'Gelasio_500Medium',
  serifSemiBold: 'Gelasio_600SemiBold',
  serifBold: 'Gelasio_700Bold',
  sans: 'Manrope_400Regular',
  sansMedium: 'Manrope_500Medium',
  sansSemiBold: 'Manrope_600SemiBold',
  sansBold: 'Manrope_700Bold',
} as const;

export interface Palette {
  // Exact Amapolas-A37/ui.cjs palette tokens
  ink: string;
  cta: string;
  light: string;
  soft: string;
  bg: string;
  line: string;
  accent: string;
  petal: string;
  shade: string;
  leaf: string;
  stem: string;
  // Semantic aliases for backward compatibility & WCAG tests
  background: string;
  surface: string;
  surfaceAlt: string;
  primary: string;
  primaryText: string;
  text: string;
  textMuted: string;
  border: string;
  bannerBg: string;
  bannerText: string;
  danger: string;
  dangerBg: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  pointer: string;
}

const REAL_BASE = {
  ink: '#07372b',
  cta: '#064331',
  light: '#fbefda',
  soft: '#e6eddc',
  bg: '#fffbf5',
  line: '#dbdace',
  accent: '#b53920',
  petal: '#e4532b',
  shade: '#9c2714',
  leaf: '#748041',
  stem: '#475727',
} as const;

const PRACTICA_BASE = {
  ink: '#302256',
  cta: '#473186',
  light: '#ece5ff',
  soft: '#e7e2f5',
  bg: '#faf8ff',
  line: '#d5cee9',
  accent: '#6a37ad',
  petal: '#9867d8',
  shade: '#562488',
  leaf: '#816ba5',
  stem: '#4f477c',
} as const;

function buildPalette(base: typeof REAL_BASE | typeof PRACTICA_BASE): Palette {
  return {
    ...base,
    background: base.bg,
    surface: base.light,
    surfaceAlt: base.soft,
    primary: base.cta,
    primaryText: '#ffffff',
    text: base.ink,
    textMuted: base.ink,
    border: base.line,
    bannerBg: base.cta,
    bannerText: '#ffffff',
    danger: base.accent,
    dangerBg: base.soft,
    success: base.cta,
    successBg: base.soft,
    warning: base.accent,
    warningBg: base.light,
    pointer: base.accent,
  };
}

export const PALETTES: Record<EnvMode, Palette> = {
  real: buildPalette(REAL_BASE),
  practica: buildPalette(PRACTICA_BASE),
};

export const CANVAS_REFERENCE = {
  width: 390,
  height: 845,
} as const;

export const TYPOGRAPHY = {
  caption: 18,
  body: 18,
  bodyLarge: 20,
  label: 18,
  heading: 24,
  title: 27,
  amount: 46,
  amountLarge: 56,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 28,
} as const;

export const LAYOUT = {
  minTouchTarget: 52,
  screenPaddingX: 22,
  screenPaddingTop: 14,
  sectionGap: 16,
  cardRadius: 21,
  buttonRadius: 15,
  flowerSlotHeight: 108,
} as const;

export const PRACTICE_BANNER_TEXT = 'PRÁCTICA  ·  Sin dinero real';
export const PRACTICE_BANNER_A11Y_LABEL = 'Modo práctica, sin dinero real';

export function getPalette(env: EnvMode): Palette {
  return PALETTES[env];
}
