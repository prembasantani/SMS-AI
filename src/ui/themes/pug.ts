import { DogEarsFloppy, PugMascot } from './dogs';
import { Paw } from './art';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Cozy warm fawn & playful berry-plum accents. */
export const pug: ThemeDef = {
  id: 'pug',
  name: 'Pug',
  blurb: 'Cozy fawn & playful berry.',
  group: 'dogs',
  accents: ['#7E3658', '#8F4C1E', '#3A6B5C', '#5C4B8A', '#9E3342', '#3F5C73'],
  light: { bg: '#FAF1EB', surface: '#FFFDFB', surfaceAlt: '#F0E1D6', text: '#2E221D', textMuted: '#6A564D', border: '#E3CFC1', bubbleIn: '#FFFFFF' },
  dark: { bg: '#181312', surface: '#231C1A', surfaceAlt: '#312724', text: '#F5EAE4', textMuted: '#BDA59B', border: '#403430', bubbleIn: '#2C2320' },
  radii: { card: 24, button: 24, chip: 16, sheet: 30, bubble: 22, avatar: 'circle' },
  elevation: { card: 1, raised: 5, shadow: 0.1 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.95, spring: { damping: 12, stiffness: 230, mass: 1 }, enterMs: 320, stagger: 34 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', Mascot: PugMascot, TitleAccent: DogEarsFloppy, Ornament: Paw },
};
