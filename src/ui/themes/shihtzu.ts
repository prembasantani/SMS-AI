import { ShihTzuBow, ShihTzuMascot } from './dogs';
import { Paw } from './art';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Fluffy pearl-white & caramel with signature rosy ribbon-bow accents. */
export const shihtzu: ThemeDef = {
  id: 'shihtzu',
  name: 'Shih Tzu',
  blurb: 'Fluffy pearl, caramel & ribbon rose.',
  group: 'dogs',
  accents: ['#A1365A', '#734599', '#1D7470', '#9E5422', '#2B5EA3', '#6A5844'],
  light: { bg: '#FDF4F6', surface: '#FFFFFF', surfaceAlt: '#F4E3E7', text: '#312025', textMuted: '#70525B', border: '#E8CDD4', bubbleIn: '#FFFFFF' },
  dark: { bg: '#191114', surface: '#241A1E', surfaceAlt: '#33252B', text: '#F8ECF0', textMuted: '#C4A2AE', border: '#423037', bubbleIn: '#2E2126' },
  radii: { card: 26, button: 24, chip: 16, sheet: 30, bubble: 22, avatar: 'circle' },
  elevation: { card: 1, raised: 5, shadow: 0.09 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.95, spring: { damping: 12, stiffness: 235, mass: 1 }, enterMs: 320, stagger: 34 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', Mascot: ShihTzuMascot, TitleAccent: ShihTzuBow, Ornament: Paw },
};
