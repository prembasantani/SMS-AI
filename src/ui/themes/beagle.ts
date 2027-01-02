import { BeagleMascot, Bone, DogEarsFloppy } from './dogs';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Bright tri-colour chestnut & meadow cream with cheerful rust and sage accents. */
export const beagle: ThemeDef = {
  id: 'beagle',
  name: 'Beagle',
  blurb: 'Chestnut coat, crisp white & meadow green.',
  group: 'dogs',
  accents: ['#963E1A', '#1E704D', '#295C8A', '#7A4C22', '#8E354A', '#4E5E24'],
  light: { bg: '#FAF4EC', surface: '#FFFFFF', surfaceAlt: '#F0E4D4', text: '#2D2016', textMuted: '#6A5342', border: '#E1D0BC', bubbleIn: '#FFFFFF' },
  dark: { bg: '#16110D', surface: '#211A14', surfaceAlt: '#2E251D', text: '#F6ECE2', textMuted: '#BEA591', border: '#3D3127', bubbleIn: '#2A211A' },
  radii: { card: 20, button: 20, chip: 13, sheet: 26, bubble: 19, avatar: 'squircle' },
  elevation: { card: 1, raised: 5, shadow: 0.1 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'none', headingTracking: 0 },
  motion: { pressScale: 0.96, spring: { damping: 13, stiffness: 245, mass: 1 }, enterMs: 310, stagger: 32 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', Mascot: BeagleMascot, TitleAccent: DogEarsFloppy, Ornament: Bone },
};
