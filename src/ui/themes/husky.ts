import { DogEarsPointy, HuskyMascot } from './dogs';
import { Paw } from './art';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Crisp snow-white & arctic slate with bright ice-blue accents. */
export const husky: ThemeDef = {
  id: 'husky',
  name: 'Husky',
  blurb: 'Snow crisp, slate & bright glacier blue.',
  group: 'dogs',
  accents: ['#1D5FA7', '#0B7285', '#4950A8', '#3B5BDB', '#5A6778', '#9C366B'],
  light: { bg: '#F2F6FB', surface: '#FFFFFF', surfaceAlt: '#E2EBF5', text: '#16212E', textMuted: '#4E6075', border: '#CBD8E8', bubbleIn: '#FFFFFF' },
  dark: { bg: '#0E1520', surface: '#162030', surfaceAlt: '#202E42', text: '#EDF3FA', textMuted: '#9FB3C8', border: '#2D3E55', bubbleIn: '#1E2A3D' },
  radii: { card: 18, button: 18, chip: 12, sheet: 24, bubble: 18, avatar: 'squircle' },
  elevation: { card: 1, raised: 5, shadow: 0.1 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.96, spring: { damping: 14, stiffness: 250, mass: 1 }, enterMs: 300, stagger: 30 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', Mascot: HuskyMascot, TitleAccent: DogEarsPointy, Ornament: Paw },
};
