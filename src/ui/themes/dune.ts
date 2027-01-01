import { FONTS } from './fonts';
import { mix } from './color';
import type { ThemeDef } from './types';

/** Warm sand and terracotta in daylight; deep espresso charcoal at night. */
export const dune: ThemeDef = {
  id: 'dune',
  name: 'Dune',
  blurb: 'Warm sand, terracotta and soft espresso.',
  accents: ['#B8502C', '#8F6A2E', '#4F775A', '#9A3F4A', '#5C6282'],
  light: {
    bg: '#F7EFE4',
    surface: '#FFFBF5',
    surfaceAlt: '#EFE3D3',
    text: '#2D2016',
    textMuted: '#6D5846',
    border: '#E1D1BC',
    header: '#F2E6D6',
    tabBar: '#FFFBF5',
    danger: '#B42318',
    success: '#266B43',
    warning: '#9A5B13',
  },
  dark: {
    bg: '#16110D',
    surface: '#221A14',
    surfaceAlt: '#2E231B',
    text: '#F5E9DC',
    textMuted: '#B39B84',
    border: '#3A2C21',
    header: '#1B140F',
    tabBar: '#1B140F',
    bubbleIn: '#2A2018',
    danger: '#F97066',
    success: '#6CE9A6',
    warning: '#FEC84B',
  },
  radii: { card: 20, button: 14, chip: 10, sheet: 28, bubble: 16, avatar: 'squircle' },
  elevation: { card: 1, raised: 5, shadow: 0.09 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: -0.2 },
  motion: { pressScale: 0.975, spring: { damping: 20, stiffness: 210, mass: 1 }, enterMs: 280, stagger: 26 },
  deco: { rowStyle: 'card', tabIndicator: 'pill' },
  tweak: (c, mode, accent) => ({
    ...c,
    header: mode === 'dark' ? '#1B140F' : mix(accent, '#F7EFE4', 0.9),
  }),
};
