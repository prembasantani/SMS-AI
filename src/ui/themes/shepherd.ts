import { Bone, DogEarsPointy, ShepherdMascot } from './dogs';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Bold saddle-tan & charcoal with confident forest & copper accents. */
export const shepherd: ThemeDef = {
  id: 'shepherd',
  name: 'German Shepherd',
  blurb: 'Saddle tan, crisp charcoal & copper.',
  group: 'dogs',
  accents: ['#7D4316', '#2D6A4F', '#8F391B', '#3E4C59', '#6B4226', '#1F5F7A'],
  light: { bg: '#F7EFE5', surface: '#FFFBF6', surfaceAlt: '#EBDEC9', text: '#261C15', textMuted: '#635042', border: '#D9C8B0', bubbleIn: '#FFFFFF' },
  dark: { bg: '#14100D', surface: '#1E1914', surfaceAlt: '#2C241D', text: '#F4EAE0', textMuted: '#B8A28E', border: '#3B3128', bubbleIn: '#28211B' },
  radii: { card: 16, button: 14, chip: 10, sheet: 24, bubble: 16, avatar: 'squircle' },
  elevation: { card: 2, raised: 6, shadow: 0.12 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.96, spring: { damping: 16, stiffness: 270, mass: 1 }, enterMs: 280, stagger: 28 },
  deco: { rowStyle: 'card', tabIndicator: 'bar', Mascot: ShepherdMascot, TitleAccent: DogEarsPointy, Ornament: Bone },
};
