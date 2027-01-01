import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Clean and quiet: cool neutrals, forest accent, soft cards. The default. */
export const classic: ThemeDef = {
  id: 'classic',
  name: 'Classic',
  blurb: 'Clean and calm. The default.',
  accents: ['#0B7A5C', '#1F63C6', '#C2410C', '#B4235A', '#8A6A00', '#3F4A55'],
  light: { bg: '#F1F4F2', surface: '#FFFFFF', surfaceAlt: '#E9EEEB', text: '#13201A', textMuted: '#5A6A63', border: '#DFE6E2' },
  dark: { bg: '#0B110F', surface: '#131B18', surfaceAlt: '#1B2521', text: '#E5EDE9', textMuted: '#91A39B', border: '#24312C', bubbleIn: '#1B2521' },
  radii: { card: 16, button: 14, chip: 10, sheet: 24, bubble: 18, avatar: 'circle' },
  elevation: { card: 1, raised: 6, shadow: 0.08 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'upper', headingTracking: 0 },
  motion: { pressScale: 0.975, spring: { damping: 18, stiffness: 260, mass: 1 }, enterMs: 260, stagger: 28 },
  deco: { rowStyle: 'card', tabIndicator: 'bar' },
};
