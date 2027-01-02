import { Bone, DogEarsFloppy, GoldenMascot } from './dogs';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Sunny honey-gold coat with warm cream paper and crisp amber accents. */
export const golden: ThemeDef = {
  id: 'golden',
  name: 'Golden Retriever',
  blurb: 'Sunny honey-gold & warm cream.',
  group: 'dogs',
  accents: ['#9C5B00', '#0F766E', '#B44318', '#5E6B1E', '#2B5B84', '#7C3F58'],
  light: { bg: '#FFF7E8', surface: '#FFFDF7', surfaceAlt: '#F6E8CC', text: '#352410', textMuted: '#6E5535', border: '#E8D5B0', bubbleIn: '#FFFFFF' },
  dark: { bg: '#17120A', surface: '#221A10', surfaceAlt: '#302415', text: '#F9EEDB', textMuted: '#BFA782', border: '#3E301D', bubbleIn: '#2C2215' },
  radii: { card: 22, button: 22, chip: 14, sheet: 28, bubble: 20, avatar: 'squircle' },
  elevation: { card: 1, raised: 5, shadow: 0.1 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.96, spring: { damping: 13, stiffness: 240, mass: 1 }, enterMs: 320, stagger: 34 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', Mascot: GoldenMascot, TitleAccent: DogEarsFloppy, Ornament: Bone },
};
