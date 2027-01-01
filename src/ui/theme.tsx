import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { setSetting } from '../db/repo';

export type ThemePref = 'system' | 'light' | 'dark';

export interface Colors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  onPrimary: string;
  primarySoft: string;
  danger: string;
  success: string;
  warning: string;
  backdrop: string;
  bubbleIn: string;
  bubbleOut: string;
}

const light: Colors = {
  bg: '#F3F5F7',
  surface: '#FFFFFF',
  surfaceAlt: '#EDF1F4',
  text: '#15212B',
  textMuted: '#5E6A75',
  border: '#E1E6EA',
  primary: '#0B7A5C',
  onPrimary: '#FFFFFF',
  primarySoft: '#DCF1E9',
  danger: '#C62828',
  success: '#1B7F3E',
  warning: '#B26A00',
  backdrop: 'rgba(0,0,0,0.45)',
  bubbleIn: '#FFFFFF',
  bubbleOut: '#D3EFE4',
};

const dark: Colors = {
  bg: '#0D1317',
  surface: '#151D22',
  surfaceAlt: '#1D272E',
  text: '#E5EBEE',
  textMuted: '#93A0A9',
  border: '#26323A',
  primary: '#3CCF9D',
  onPrimary: '#04261B',
  primarySoft: '#143A2E',
  danger: '#FF7070',
  success: '#5BD889',
  warning: '#F2B84B',
  backdrop: 'rgba(0,0,0,0.6)',
  bubbleIn: '#1D272E',
  bubbleOut: '#17443A',
};

/** Statement card colours, picked per issuer so an account keeps its colour. */
export const CARD_COLORS = ['#2A7DB5', '#8C3A62', '#2F6690', '#6A4C9C', '#1D7A6B', '#B0522A', '#3A59A3', '#7A5A1C', '#2D6A4F'];

export function colorFor(seed: string, palette = CARD_COLORS): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length];
}

const AVATAR_COLORS = ['#E8F1FB', '#FBEAEA', '#EAF6EE', '#FFF4E0', '#F1ECFA', '#E6F6F6', '#FDEBF3'];
const AVATAR_FG = ['#1F5FA8', '#B3261E', '#1B7F3E', '#A05A00', '#5B3BA8', '#0E7C7B', '#A3245D'];

export function avatarColors(seed: string): { bg: string; fg: string } {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  const i = Math.abs(h) % AVATAR_COLORS.length;
  return { bg: AVATAR_COLORS[i], fg: AVATAR_FG[i] };
}

interface ThemeCtx {
  colors: Colors;
  dark: boolean;
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
}

const Ctx = createContext<ThemeCtx>({ colors: light, dark: false, pref: 'system', setPref: () => undefined });

export function ThemeProvider({ initial, children }: { initial: ThemePref; children: React.ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>(initial);
  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    void setSetting('theme', p);
  }, []);
  const isDark = pref === 'dark' || (pref === 'system' && system === 'dark');
  const value = useMemo(() => ({ colors: isDark ? dark : light, dark: isDark, pref, setPref }), [isDark, pref, setPref]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  return useContext(Ctx);
}
