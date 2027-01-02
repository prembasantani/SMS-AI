/**
 * Theme context: the active ThemeDef (themes/), light or dark mode, the picked accent and Reduce motion.
 * Screens use useTheme().colors for colour, .radii / .type / .motion / .deco for the rest.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, useColorScheme, type TextStyle } from 'react-native';

import { setSetting } from '../db/repo';
import { buildColors, DEFAULT_THEME, getTheme, mix, onColor, readable, type Colors, type ThemeDef } from './themes';

export type { Colors } from './themes';
export type ThemePref = 'system' | 'light' | 'dark';

export interface ThemeInit {
  mode: ThemePref;
  themeId: string;
  accent: string | null;
}

export const SETTING_THEME = 'ui.theme';
export const SETTING_ACCENT = 'ui.accent';
export const SETTING_MODE = 'ui.mode';

export interface ThemeCtx {
  colors: Colors;
  dark: boolean;
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
  theme: ThemeDef;
  setThemeId: (id: string) => void;
  accent: string;
  setAccent: (hex: string) => void;
  radii: ThemeDef['radii'];
  elevation: ThemeDef['elevation'];
  type: ThemeDef['type'];
  motion: ThemeDef['motion'];
  deco: ThemeDef['deco'];
  reduceMotion: boolean;
  /** ready-made text styles for the theme's fonts */
  fonts: { display: TextStyle; heading: TextStyle; mono: TextStyle };
}

function fontStyle(family: string | undefined, fallbackWeight: TextStyle['fontWeight']): TextStyle {
  // a bundled bold face must not get a synthetic bold on top of it
  return family ? { fontFamily: family, fontWeight: 'normal' } : { fontWeight: fallbackWeight };
}

function makeCtx(theme: ThemeDef, dark: boolean, accentIn: string | null, pref: ThemePref, reduceMotion: boolean, setters: Pick<ThemeCtx, 'setPref' | 'setThemeId' | 'setAccent'>): ThemeCtx {
  const accent = accentIn && theme.accents.includes(accentIn) ? accentIn : theme.accents[0];
  const isDark = dark || !!theme.alwaysDark;
  return {
    colors: buildColors(theme, isDark ? 'dark' : 'light', accent),
    dark: isDark,
    pref,
    theme,
    accent,
    radii: theme.radii,
    elevation: theme.elevation,
    type: theme.type,
    motion: theme.motion,
    deco: theme.deco,
    reduceMotion,
    fonts: {
      display: fontStyle(theme.type.display, '800'),
      heading: { ...fontStyle(theme.type.heading, '700'), letterSpacing: theme.type.headingTracking },
      mono: fontStyle(theme.type.mono, '700'),
    },
    ...setters,
  };
}

const noop = () => undefined;
const Ctx = createContext<ThemeCtx>(makeCtx(getTheme(DEFAULT_THEME), false, null, 'system', false, { setPref: noop, setThemeId: noop, setAccent: noop }));

/** Live "Reduce motion" / "Remove animations" system setting. */
export function useReduceMotionSetting(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => alive && setReduce(!!v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => setReduce(!!v));
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

export function ThemeProvider({ initial, children }: { initial: ThemeInit; children: React.ReactNode }) {
  const system = useColorScheme();
  const reduceMotion = useReduceMotionSetting();
  const [pref, setPrefState] = useState<ThemePref>(initial.mode);
  const [themeId, setThemeIdState] = useState(initial.themeId);
  const [accent, setAccentState] = useState<string | null>(initial.accent);

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    void setSetting(SETTING_MODE, p);
  }, []);
  const setThemeId = useCallback((id: string) => {
    setThemeIdState(id);
    void setSetting(SETTING_THEME, id);
    // each theme has its own swatches; start from its default accent
    setAccentState(null);
    void setSetting(SETTING_ACCENT, null);
  }, []);
  const setAccent = useCallback((hex: string) => {
    setAccentState(hex);
    void setSetting(SETTING_ACCENT, hex);
  }, []);

  const isDark = pref === 'dark' || (pref === 'system' && system === 'dark');
  const value = useMemo(
    () => makeCtx(getTheme(themeId), isDark, accent, pref, reduceMotion, { setPref, setThemeId, setAccent }),
    [themeId, isDark, accent, pref, reduceMotion, setPref, setThemeId, setAccent],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  return useContext(Ctx);
}

/** Statement card colours, picked per issuer so an account keeps its colour. */
export const CARD_COLORS = ['#2A7DB5', '#8C3A62', '#2F6690', '#5E5A9C', '#1D7A6B', '#B0522A', '#3A59A3', '#7A5A1C', '#2D6A4F'];

function hash(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function colorFor(seed: string, palette = CARD_COLORS): string {
  return palette[hash(seed) % palette.length];
}

/** Brand colours for common Indian senders, so a bank's avatar looks like the bank. */
const BRANDS: Array<[RegExp, string]> = [
  [/\bhdfc\b/i, '#004C8F'],
  [/\bicici\b/i, '#AE282E'],
  [/\bsbi\b|state bank/i, '#1A4B9B'],
  [/\baxis\b/i, '#97144D'],
  [/\bkotak\b/i, '#E4202E'],
  [/\bpnb\b|punjab national/i, '#A20A3A'],
  [/\bbob\b|baroda/i, '#E2621B'],
  [/\bcanara\b/i, '#0079B8'],
  [/\bunion bank\b/i, '#D71920'],
  [/\bidfc\b/i, '#9C1D26'],
  [/\bindusind\b/i, '#8B1B1F'],
  [/\byes bank\b/i, '#00518F'],
  [/\brbl\b/i, '#21409A'],
  [/\bfederal\b/i, '#C98A00'],
  [/\bidbi\b/i, '#00836C'],
  [/\bau small|\bau bank\b/i, '#E0481F'],
  [/\bbank of india\b/i, '#E86E12'],
  [/\bhsbc\b/i, '#DB0011'],
  [/standard chartered/i, '#0067C5'],
  [/\bciti/i, '#056DAE'],
  [/\bamazon\b/i, '#E88A00'],
  [/\bswiggy\b/i, '#F0741A'],
  [/\bzomato\b/i, '#E23744'],
  [/\bpaytm\b/i, '#00A5E0'],
  [/\bphonepe\b/i, '#5F259F'],
  [/\bgoogle|\bgpay\b/i, '#1A73E8'],
  [/\bairtel\b/i, '#E40000'],
  [/\bjio\b/i, '#0F3CC9'],
  [/\bflipkart\b/i, '#2874F0'],
  [/\birctc\b/i, '#1F3C88'],
  [/\bact fibernet\b/i, '#E3262B'],
  [/\bbescom|electricity|power\b/i, '#C77700'],
];

export function brandColor(name: string): string | null {
  for (const [re, c] of BRANDS) if (re.test(name)) return c;
  return null;
}

const AVATAR_HUES = ['#1F5FA8', '#B3261E', '#1B7F3E', '#A05A00', '#6A4FA0', '#0E7C7B', '#A3245D', '#52606D'];

/** Avatar colours: a known brand gets its colour filled; others a soft tint that suits the mode. */
export function avatarColors(seed: string, opts: { name?: string; colors?: Colors; dark?: boolean } = {}): { bg: string; fg: string } {
  const brand = opts.name ? brandColor(opts.name) : null;
  if (brand) return { bg: brand, fg: onColor(brand) };
  const hue = AVATAR_HUES[hash(seed) % AVATAR_HUES.length];
  const surface = opts.colors?.surface ?? '#FFFFFF';
  const bg = mix(hue, surface, opts.dark ? 0.7 : 0.86);
  return { bg, fg: readable(opts.dark ? mix(hue, '#FFFFFF', 0.55) : hue, bg) };
}
