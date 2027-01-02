import { CatEars, CatMascot, Paw } from './art';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** The default: deep green pages, white and light-green text, a tabby mascot, cat ears on titles, paw prints. */
const GREEN = {
  bg: '#0F3B2E',
  surface: '#16493A',
  surfaceAlt: '#1E5645',
  text: '#F4FBF6',
  textMuted: '#BFDCCB',
  border: '#2C6652',
  bubbleIn: '#1E5645',
  header: '#0F3B2E',
  tabBar: '#0F3B2E',
  danger: '#FFA596',
  success: '#86E8AE',
  warning: '#FFD27A',
};
/** text on the light fills is the deep green, never black */
const INK = '#08271D';

export const cat: ThemeDef = {
  id: 'cat',
  name: 'Cat',
  blurb: 'Green, playful, with a tabby.',
  accents: ['#B4531A', '#A8456A', '#24707A', '#7D5A2E', '#52657A', '#1F6F4A'],
  // one green palette whatever the phone's light / dark setting
  alwaysDark: true,
  light: GREEN,
  dark: GREEN,
  // links and icons are light green whatever accent is picked; the accent colours the fills
  tweak: (c) => ({ ...c, primary: '#A8F0C6', primarySoft: '#23604C', onPrimarySoft: '#E9FFF2', onDanger: INK, onSuccess: INK, onWarning: INK }),
  radii: { card: 22, button: 22, chip: 14, sheet: 28, bubble: 20, avatar: 'squircle' },
  elevation: { card: 1, raised: 5, shadow: 0.1 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.96, spring: { damping: 13, stiffness: 240, mass: 1 }, enterMs: 320, stagger: 34 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', Mascot: CatMascot, TitleAccent: CatEars, Ornament: Paw },
};
