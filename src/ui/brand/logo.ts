/**
 * SMS AI logo geometry: the single source of truth for the in-app <Logo/> and for tools/brand/build.ts,
 * which renders the icon, adaptive icon, splash and notification PNGs from these paths.
 *
 * The mark is a message bubble whose ruled lines form the rupee sign: the two bars of ₹ run across the
 * bubble like the lines of a ledger page, and the bowl and leg of ₹ drop from them. A marigold dot on the
 * top-right corner is the "new, sorted" signal. All coordinates are on a 100 x 100 grid.
 */

export const BRAND = {
  /** deep forest: icon and splash background */
  ink: '#0F3B2E',
  /** warm paper: the bubble */
  paper: '#F7F1E3',
  /** marigold: the signal dot */
  marigold: '#F2A93B',
  /** splash background, identical to the system splash so the JS splash continues it */
  splashBg: '#0F3B2E',
} as const;

/** Bubble with a short tail at the bottom left. */
export const BUBBLE_PATH =
  'M33 17 H67 A19 19 0 0 1 86 36 V55 A19 19 0 0 1 67 74 H45 L27.5 86.2 C25.6 87.5 23.6 86.1 24.1 83.9 L26.4 73.1 C19 70.4 14 63.3 14 55 V36 A19 19 0 0 1 33 17 Z';

/** The two ledger lines / rupee bars (stroked). */
export const RUPEE_BARS = ['M29 32.5 H71', 'M29 43.5 H62'];

/** Bowl of the rupee, from the top bar, round on the right, back to the stem, then the leg (stroked). */
export const RUPEE_BOWL = 'M41 32.5 C54 32.5 57.5 37 57.5 43.5 C57.5 50.5 52 54.5 42 54.5 H39.5 L57 66.5';

export const RUPEE_STROKE = 7.2;

/** Signal dot, with a ring in the background colour so it reads apart from the bubble. */
export const DOT = { cx: 82.5, cy: 20.5, r: 8.2, ring: 4 };

/**
 * System splash: assets/splash-icon.png is a 1024 px canvas with the 100-unit mark box drawn at
 * SPLASH_MARK_PX, shown SPLASH_IMAGE_WIDTH dp wide (app.json). The JS splash draws its first frame with the
 * same numbers so it continues the system splash without a jump.
 */
export const SPLASH_IMAGE_WIDTH = 200;
export const SPLASH_CANVAS_PX = 1024;
export const SPLASH_MARK_PX = 600;
/** Size in dp of the mark box on the system splash. */
export const SPLASH_MARK_DP = (SPLASH_IMAGE_WIDTH * SPLASH_MARK_PX) / SPLASH_CANVAS_PX;
/** The build script draws the mark 1.5 units below the box centre (optical centre, the tail pulls it up). */
export const OPTICAL_OFFSET_UNITS = 1.5;

export const TAGLINE = 'ON-DEVICE · OFFLINE · PRIVATE';
export const APP_NAME = 'SMS AI';

export interface MarkColors {
  bubble: string;
  glyph: string;
  dot: string;
  /** colour of the ring around the dot; normally the background behind the mark */
  ring: string;
}

/** Standalone SVG markup for the mark, placed in a box of `size` at (x, y). Used by the build script. */
export function markSvg(c: MarkColors, opts: { x?: number; y?: number; size?: number; dot?: boolean } = {}): string {
  const { x = 0, y = 0, size = 100, dot = true } = opts;
  const s = size / 100;
  const stroke = `stroke="${c.glyph}" stroke-width="${RUPEE_STROKE}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  return [
    `<g transform="translate(${x} ${y}) scale(${s})">`,
    `<path d="${BUBBLE_PATH}" fill="${c.bubble}"/>`,
    ...RUPEE_BARS.map((d) => `<path d="${d}" ${stroke}/>`),
    `<path d="${RUPEE_BOWL}" ${stroke}/>`,
    dot ? `<circle cx="${DOT.cx}" cy="${DOT.cy}" r="${DOT.r + DOT.ring}" fill="${c.ring}"/>` : '',
    dot ? `<circle cx="${DOT.cx}" cy="${DOT.cy}" r="${DOT.r}" fill="${c.dot}"/>` : '',
    `</g>`,
  ].join('');
}
