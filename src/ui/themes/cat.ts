import { CatEars, CatMascot, Paw } from './art';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Warm and playful: cream paper in light mode, warm espresso in dark mode, green default accent, tabby mascot. */
export const cat: ThemeDef = {
  id: 'cat',
  name: 'Cat',
  blurb: 'Warm, playful, with a ginger tabby.',
  accents: ['#0B7A5C', '#D2642A', '#C24E6E', '#9A6A3A', '#2E8480', '#5B6B7A'],
  light: { bg: '#FBF3E8', surface: '#FFFAF3', surfaceAlt: '#F4E7D6', text: '#3A2A1F', textMuted: '#7F6A59', border: '#EBD9C3', bubbleIn: '#FFFFFF' },
  dark: { bg: '#18120F', surface: '#221A15', surfaceAlt: '#2E241D', text: '#F4E8DC', textMuted: '#B59E8A', border: '#3A2E26', bubbleIn: '#2E241D' },
  radii: { card: 22, button: 22, chip: 14, sheet: 28, bubble: 20, avatar: 'squircle' },
  elevation: { card: 1, raised: 5, shadow: 0.1 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.96, spring: { damping: 13, stiffness: 240, mass: 1 }, enterMs: 320, stagger: 34 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', Mascot: CatMascot, TitleAccent: CatEars, Ornament: Paw },
};
