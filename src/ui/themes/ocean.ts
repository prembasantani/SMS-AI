import { mix } from './color';
import { WaveEdge, WaveOrnament } from './art';
import { FONTS } from './fonts';
import type { ThemeDef } from './types';

/** Cool sea greens with a wavy header edge. */
export const ocean: ThemeDef = {
  id: 'ocean',
  name: 'Ocean',
  blurb: 'Cool sea greens and a wavy edge.',
  accents: ['#0B7285', '#E0674F', '#15803D', '#B7791F', '#1D5FA8'],
  light: { bg: '#EDF5F6', surface: '#FFFFFF', surfaceAlt: '#E0EDEF', text: '#0C2A33', textMuted: '#4D6A73', border: '#D1E3E6' },
  dark: { bg: '#061A20', surface: '#0C252D', surfaceAlt: '#12313A', text: '#E2F1F4', textMuted: '#8DB0B9', border: '#1A3C46', bubbleIn: '#12313A' },
  radii: { card: 18, button: 18, chip: 12, sheet: 26, bubble: 18, avatar: 'circle' },
  elevation: { card: 1, raised: 6, shadow: 0.08 },
  type: { display: FONTS.grotesk, heading: FONTS.grotesk, mono: FONTS.mono, sectionCase: 'upper', headingTracking: 0 },
  motion: { pressScale: 0.97, spring: { damping: 16, stiffness: 200, mass: 1 }, enterMs: 300, stagger: 30 },
  deco: { rowStyle: 'card', tabIndicator: 'pill', HeaderEdge: WaveEdge, Ornament: WaveOrnament },
  // the header takes a light wash of the accent so the wave reads against the page
  tweak: (c, mode, accent) => {
    const header = mode === 'dark' ? '#0C252D' : mix(accent, '#FFFFFF', 0.9);
    return { ...c, header };
  },
};

