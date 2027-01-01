/** Small hex colour helpers for deriving theme palettes from one accent colour. */

function parse(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

/** Mixes `a` towards `b`; t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

/** "#RRGGBB" plus alpha as "#RRGGBBAA" (react-native and the web both accept it). */
export function alpha(hex: string, a: number): string {
  const [r, g, b] = parse(hex);
  return `${toHex(r, g, b)}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0').toUpperCase()}`;
}

export function luminance(hex: string): number {
  const ch = parse(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Text colour for a filled background: picks light/dark with higher contrast, falling back to pure black/white if needed. */
export function onColor(bg: string, light = '#FFFFFF', dark = '#111814'): string {
  const cl = contrast(bg, light);
  const cd = contrast(bg, dark);
  const best = cl >= cd ? light : dark;
  if (Math.max(cl, cd) >= 4.5) return best;
  return contrast(bg, '#FFFFFF') >= contrast(bg, '#000000') ? '#FFFFFF' : '#000000';
}

/** Alias for `onColor`: picks crisp light or dark foreground text for any background hex. */
export function contrastText(bg: string, light = '#FFFFFF', dark = '#111814'): string {
  return onColor(bg, light, dark);
}

/**
 * Makes `fg` readable on `bg` (WCAG AA for text, 4.5:1) by stepping it towards white or black.
 * Picks whichever endpoint actually yields higher contrast against `bg`.
 * Used so any accent the user picks still works as link and label colour in light and dark mode.
 */
export function readable(fg: string, bg: string, min = 4.5): string {
  if (contrast(fg, bg) >= min) return fg;
  const target = contrast(bg, '#FFFFFF') >= contrast(bg, '#000000') ? '#FFFFFF' : '#000000';
  for (let t = 0.1; t <= 1; t += 0.1) {
    const c = mix(fg, target, t);
    if (contrast(c, bg) >= min) return c;
  }
  return target;
}
