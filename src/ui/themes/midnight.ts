import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Dark-first deep navy with crisp cyan accents and a cool slate-ice light mode. */
export const midnight: ThemeDef = {
  id: 'midnight',
  name: 'Midnight',
  blurb: 'Deep navy and cyan, crisp slate light mode.',
  accents: ['#06B6D4', '#3B82F6', '#10B981', '#8B5CF6', '#F59E0B'],
  light: {
    bg: '#EEF3F8',
    surface: '#FFFFFF',
    surfaceAlt: '#E2EBF3',
    text: '#0A1929',
    textMuted: '#4A6075',
    border: '#CCD9E6',
    header: '#E7F0F7',
    tabBar: '#FFFFFF',
    danger: '#C62828',
    success: '#15803D',
    warning: '#A16207',
  },
  dark: {
    bg: '#050C18',
    surface: '#0B1628',
    surfaceAlt: '#11223B',
    text: '#E6F1FB',
    textMuted: '#89A4BE',
    border: '#1B3150',
    header: '#071122',
    tabBar: '#071122',
    bubbleIn: '#11223B',
    danger: '#F87171',
    success: '#34D399',
    warning: '#FBBF24',
  },
  radii: { card: 12, button: 10, chip: 8, sheet: 20, bubble: 12, avatar: 'squircle' },
  elevation: { card: 0, raised: 6, shadow: 0.14 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'upper', headingTracking: 0.25 },
  motion: { pressScale: 0.97, spring: { damping: 24, stiffness: 280, mass: 1 }, enterMs: 220, stagger: 20 },
  deco: { rowStyle: 'divider', tabIndicator: 'bar' },
};
