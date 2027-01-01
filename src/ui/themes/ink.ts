import { DoubleRule } from './art';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Editorial: paper and ink, square corners, mono labels, a masthead rule. High contrast. */
export const ink: ThemeDef = {
  id: 'ink',
  name: 'Ink',
  blurb: 'Paper and ink. Sharp, high contrast.',
  accents: ['#C26A00', '#D23A1E', '#2450C8', '#4D7C0F', '#1A1A1A'],
  light: { bg: '#F4F1EA', surface: '#FFFDF8', surfaceAlt: '#EAE6DC', text: '#111111', textMuted: '#5B574F', border: '#D6D1C6', header: '#F4F1EA', tabBar: '#F4F1EA' },
  dark: { bg: '#0B0B0A', surface: '#151514', surfaceAlt: '#1F1F1D', text: '#F2F0EA', textMuted: '#A09C93', border: '#2E2D2A', header: '#0B0B0A', tabBar: '#0B0B0A' },
  radii: { card: 4, button: 4, chip: 3, sheet: 8, bubble: 6, avatar: 'squircle' },
  elevation: { card: 0, raised: 3, shadow: 0 },
  type: { display: FONTS.grotesk, heading: FONTS.mono, mono: FONTS.mono, sectionCase: 'upper', headingTracking: 0.4 },
  motion: { pressScale: 0.985, spring: { damping: 26, stiffness: 320, mass: 1 }, enterMs: 200, stagger: 20 },
  deco: { rowStyle: 'divider', tabIndicator: 'bar', HeaderEdge: DoubleRule },
  tweak: (c, mode) => ({ ...c, bubbleIn: mode === 'dark' ? '#1F1F1D' : '#FFFFFF' }),
};
