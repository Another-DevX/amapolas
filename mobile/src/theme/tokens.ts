export type EnvMode = 'real' | 'practica';

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  primary: string;
  primaryText: string;
  text: string;
  textMuted: string;
  accent: string;
  border: string;
  danger: string;
  dangerBg: string;
  bannerBg: string;
  bannerText: string;
}

export const PALETTES: Record<EnvMode, Palette> = {
  real: {
    bg: '#F4FAF6',
    surface: '#FFFFFF',
    surfaceAlt: '#E6F4EA',
    primary: '#14532D',
    primaryText: '#FFFFFF',
    text: '#0F291A',
    textMuted: '#2D523B',
    accent: '#166534',
    border: '#86B89A',
    danger: '#991B1B',
    dangerBg: '#FEF2F2',
    bannerBg: '#14532D',
    bannerText: '#FFFFFF',
  },
  practica: {
    bg: '#FFF9F0',
    surface: '#FFFFFF',
    surfaceAlt: '#FCECD2',
    primary: '#9A3412',
    primaryText: '#FFFFFF',
    text: '#3B1A08',
    textMuted: '#6E3514',
    accent: '#B45309',
    border: '#D99B66',
    danger: '#991B1B',
    dangerBg: '#FEF2F2',
    bannerBg: '#9A3412',
    bannerText: '#FFFFFF',
  },
};

export const CANVAS_REFERENCE = {
  width: 390,
  height: 845,
} as const;

export const TYPOGRAPHY = {
  body: 18,
  bodyLarge: 20,
  label: 18,
  heading: 24,
  title: 28,
  amount: 40,
  amountLarge: 44,
} as const;

export const LAYOUT = {
  minTouchTarget: 52,
  screenPaddingX: 20,
  screenPaddingTop: 16,
  sectionGap: 16,
  cardRadius: 16,
  buttonRadius: 14,
  flowerSlotHeight: 96,
} as const;

export const PRACTICE_BANNER_TEXT = 'PRÁCTICA · Sin dinero real';
export const PRACTICE_BANNER_A11Y_LABEL = 'Modo práctica, sin dinero real';

export function getPalette(env: EnvMode): Palette {
  return PALETTES[env];
}
