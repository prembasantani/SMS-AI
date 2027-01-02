import type React from 'react';

export type Mode = 'light' | 'dark';

/** Every colour a screen may use. Screens read these from useTheme().colors, never hard-code them. */
export interface Colors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  /** the accent, adjusted to be readable as text and icon colour on `surface` */
  primary: string;
  onPrimary: string;
  primarySoft: string;
  onPrimarySoft: string;
  /** the accent as picked, for fills (buttons, sent bubbles, indicator) */
  accent: string;
  onAccent: string;
  danger: string;
  onDanger: string;
  dangerSoft: string;
  success: string;
  onSuccess: string;
  successSoft: string;
  warning: string;
  onWarning: string;
  warningSoft: string;
  onSurface: string;
  onSurfaceAlt: string;
  backdrop: string;
  bubbleIn: string;
  onBubbleIn: string;
  bubbleOut: string;
  onBubbleOut: string;
  /** muted text inside a sent bubble (time, ticks) */
  onBubbleOutMuted: string;
  header: string;
  onHeader: string;
  tabBar: string;
  onTabBar: string;
  shadow: string;
}

/** Neutral base for one mode; the accent-derived colours are filled in by buildColors(). */
export interface BasePalette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  header?: string;
  tabBar?: string;
  bubbleIn?: string;
  danger?: string;
  success?: string;
  warning?: string;
}

export interface Radii {
  card: number;
  button: number;
  chip: number;
  sheet: number;
  bubble: number;
  /** avatars: full circle or rounded square */
  avatar: 'circle' | 'squircle';
}

export interface Elevation {
  card: number;
  raised: number;
  /** 0..1, shadow opacity for iOS / web */
  shadow: number;
}

export interface Typography {
  /** wordmark and big numbers */
  display?: string;
  /** screen and section titles */
  heading?: string;
  /** tech labels, OTP codes, masked numbers */
  mono?: string;
  /** section titles: uppercase tracking or sentence case */
  sectionCase: 'upper' | 'none';
  /** letter spacing of headings */
  headingTracking: number;
}

export interface Motion {
  /** scale of a pressed card or button */
  pressScale: number;
  spring: { damping: number; stiffness: number; mass: number };
  /** list entrance */
  enterMs: number;
  stagger: number;
}

export type MascotMood = 'hello' | 'sleep' | 'peek' | 'happy' | 'head';

export interface MascotProps {
  size: number;
  mood?: MascotMood;
  colors: Colors;
  dark: boolean;
}

export interface Decorations {
  /** message rows: separate cards, or a flat list with inset dividers */
  rowStyle: 'card' | 'divider';
  /** tab indicator shape */
  tabIndicator: 'bar' | 'pill';
  /** animal mascot for the splash and empty states */
  Mascot?: React.ComponentType<MascotProps>;
  /** drawn on top of the screen title (e.g. cat ears), positioned by the title */
  TitleAccent?: React.ComponentType<{ color: string; size: number }>;
  /** drawn in an 8 px strip (page colour) right under the top bar, e.g. a wave or a rule */
  HeaderEdge?: React.ComponentType<{ color: string; width: number }>;
  /** small ornament used in day separators and empty states (e.g. a paw print) */
  Ornament?: React.ComponentType<{ color: string; size: number }>;
}

export interface ThemeDef {
  id: string;
  name: string;
  /** one line for the theme picker */
  blurb: string;
  /** accent swatches for Settings; the first one is the default */
  accents: string[];
  light: BasePalette;
  dark: BasePalette;
  radii: Radii;
  elevation: Elevation;
  type: Typography;
  motion: Motion;
  deco: Decorations;
  /** optional section group in Settings (e.g. 'dogs') */
  group?: 'dogs';
  /** the theme has a single dark palette and ignores the light / dark setting */
  alwaysDark?: boolean;
  /** optional hook to tweak the derived colours (e.g. a tinted header) */
  tweak?: (c: Colors, mode: Mode, accent: string) => Colors;
}
