/**
 * Theme registry. A theme is one ThemeDef file in this folder plus one registerTheme() line in index.ts.
 * Animal themes add a Mascot, a TitleAccent and an Ornament under `deco`; everything else is tokens.
 */
import { contrast, alpha, mix, onColor, readable } from './color';
import type { BasePalette, Colors, Mode, ThemeDef } from './types';

const themes: ThemeDef[] = [];

export function registerTheme(def: ThemeDef): void {
  const i = themes.findIndex((t) => t.id === def.id);
  if (i >= 0) themes[i] = def;
  else themes.push(def);
}

export function listThemes(): readonly ThemeDef[] {
  return themes;
}

export const DEFAULT_THEME = 'cat';

export function getTheme(id: string | null | undefined): ThemeDef {
  return themes.find((t) => t.id === id) ?? themes.find((t) => t.id === DEFAULT_THEME) ?? themes[0];
}

const STATUS: Record<Mode, { danger: string; success: string; warning: string }> = {
  light: { danger: '#C4321F', success: '#17803D', warning: '#A85F00' },
  dark: { danger: '#FF7A66', success: '#5CD68A', warning: '#F4B54A' },
};

/** Derives the full palette from a neutral base and one accent colour. */
export function buildColors(def: ThemeDef, mode: Mode, accentIn?: string | null): Colors {
  const base: BasePalette = mode === 'dark' ? def.dark : def.light;
  const accent = accentIn && /^#[0-9a-fA-F]{6}$/.test(accentIn) ? accentIn.toUpperCase() : def.accents[0];
  const dark = mode === 'dark';
  // dark surfaces need a lighter accent to stay readable; fills keep more of the picked colour
  const fill = dark ? mix(accent, '#FFFFFF', 0.12) : accent;
  const primary = readable(dark ? mix(accent, '#FFFFFF', 0.22) : accent, base.surface);
  const danger = base.danger ?? STATUS[mode].danger;
  const success = base.success ?? STATUS[mode].success;
  const warning = base.warning ?? STATUS[mode].warning;
  const bubbleOut = dark ? mix(accent, base.bg, 0.38) : fill;
  const onBubbleOut = onColor(bubbleOut, '#FFFFFF', '#101512');
  const bubbleIn = base.bubbleIn ?? base.surface;
  const primarySoft = mix(accent, base.surface, dark ? 0.78 : 0.88);
  const header = base.header ?? base.surface;
  const tabBar = base.tabBar ?? base.surface;
  const c: Colors = {
    bg: base.bg,
    surface: base.surface,
    surfaceAlt: base.surfaceAlt,
    text: base.text,
    textMuted: base.textMuted,
    border: base.border,
    primary,
    onPrimary: onColor(primary),
    primarySoft,
    onPrimarySoft: readable(primary, primarySoft),
    accent: fill,
    onAccent: onColor(fill),
    danger,
    onDanger: onColor(danger),
    dangerSoft: mix(danger, base.surface, dark ? 0.8 : 0.88),
    success,
    onSuccess: onColor(success),
    successSoft: mix(success, base.surface, dark ? 0.8 : 0.88),
    warning,
    onWarning: onColor(warning),
    warningSoft: mix(warning, base.surface, dark ? 0.8 : 0.86),
    onSurface: readable(base.text, base.surface),
    onSurfaceAlt: readable(base.text, base.surfaceAlt),
    backdrop: dark ? 'rgba(0,0,0,0.62)' : 'rgba(10,16,14,0.42)',
    bubbleIn,
    onBubbleIn: readable(base.text, bubbleIn),
    bubbleOut,
    onBubbleOut,
    onBubbleOutMuted: alpha(onBubbleOut, 0.72),
    header,
    onHeader: readable(base.text, header),
    tabBar,
    onTabBar: readable(base.text, tabBar),
    shadow: dark ? '#000000' : mix(base.text, '#000000', 0.5),
  };
  const out = def.tweak ? def.tweak(c, mode, accent) : c;
  // Guarantee readable foregrounds even if a theme's tweak() altered header, tabBar or bubbles.
  // Coloured fills (buttons, logo tile, sent bubbles) always carry white text: deepen the fill until it reads.
  const deepen = (hex: string) => {
    let v = hex;
    for (let i = 1; i <= 20 && contrast(v, '#FFFFFF') < 4.6; i++) v = mix(hex, '#000000', i * 0.04);
    return v;
  };
  // text colours must read on the page as well as on cards
  const onBoth = (fg: string) => readable(readable(fg, out.surface), out.bg);
  const primaryText = onBoth(out.primary);
  const solid = deepen(out.accent);
  const sent = deepen(out.bubbleOut);
  return {
    ...out,
    primary: primaryText,
    success: onBoth(out.success),
    danger: onBoth(out.danger),
    // on a light primary (dark palettes) the text is the page colour rather than black
    onPrimary: contrast(primaryText, '#FFFFFF') >= 4.5 ? '#FFFFFF' : readable(out.bg, primaryText),
    accent: solid,
    onAccent: '#FFFFFF',
    bubbleOut: sent,
    onBubbleOut: '#FFFFFF',
    onBubbleOutMuted: alpha('#FFFFFF', 0.82),
    onHeader: readable(out.onHeader, out.header),
    onTabBar: readable(out.onTabBar, out.tabBar),
    onBubbleIn: readable(out.onBubbleIn, out.bubbleIn),
    onPrimarySoft: readable(out.onPrimarySoft, out.primarySoft),
  };
}
