import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/ui/themes/fonts', () => ({
  FONTS: { grotesk: 'SpaceGrotesk-Bold', mono: 'SpaceMono-Bold' },
  FONT_FILES: {},
}));
vi.mock('../src/ui/themes/art', () => ({
  CatEars: () => null,
  CatMascot: () => null,
  Paw: () => null,
  WaveEdge: () => null,
  WaveOrnament: () => null,
  DoubleRule: () => null,
}));

const { buildColors, contrast, DEFAULT_THEME, getTheme, listThemes, onColor, readable } = await import('../src/ui/themes/index');

describe('theme contrast invariants', () => {
  it('ensures every theme × mode × accent has readable on* foreground tokens', () => {
    const modes = ['light', 'dark'] as const;
    const themes = listThemes();
    expect(themes.length).toBe(6);
    for (const def of themes) {
      for (const mode of modes) {
        for (const accent of def.accents) {
          const c = buildColors(def, mode, accent);
          const pairs: Array<[string, string, string, number]> = [
            ['onPrimary/primary', c.onPrimary, c.primary, 4.5],
            ['onAccent/accent', c.onAccent, c.accent, 4.5],
            ['onPrimarySoft/primarySoft', c.onPrimarySoft, c.primarySoft, 4.5],
            ['onDanger/danger', c.onDanger, c.danger, 4.5],
            ['onSuccess/success', c.onSuccess, c.success, 4.5],
            ['onWarning/warning', c.onWarning, c.warning, 4.5],
            ['onSurface/surface', c.onSurface, c.surface, 4.5],
            ['onSurfaceAlt/surfaceAlt', c.onSurfaceAlt, c.surfaceAlt, 4.5],
            ['onBubbleIn/bubbleIn', c.onBubbleIn, c.bubbleIn, 4.5],
            ['onBubbleOut/bubbleOut', c.onBubbleOut, c.bubbleOut, 4.5],
            ['onHeader/header', c.onHeader, c.header, 4.5],
            ['onTabBar/tabBar', c.onTabBar, c.tabBar, 4.5],
            ['primary/surface', c.primary, c.surface, 4.5],
          ];
          for (const [label, fg, bg, min] of pairs) {
            expect(contrast(fg, bg), `${def.id}/${mode}/${accent} ${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(min);
          }
        }
      }
    }
  });

  it('picks the higher-contrast endpoint in readable() and onColor()', () => {
    expect(contrast(onColor('#FF9800'), '#FF9800')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(readable('#888888', '#767676'), '#767676')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(readable('#999999', '#666666'), '#666666')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(readable('#E0E0E0', '#FFFFFF'), '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('cat theme: light text on green', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

  it('is the default and never puts black text anywhere', () => {
    expect(DEFAULT_THEME).toBe('cat');
    for (const accent of getTheme('cat').accents) {
      const c = buildColors(getTheme('cat'), 'dark', accent);
      for (const [fg, bg] of [[c.text, c.bg], [c.textMuted, c.surface], [c.onHeader, c.header], [c.onTabBar, c.tabBar], [c.primary, c.surface], [c.onPrimary, c.primary], [c.onAccent, c.accent], [c.danger, c.surface], [c.success, c.surface], [c.onBubbleOut, c.bubbleOut]] as const) {
        expect(ratio(fg, bg), `${accent} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const fg of [c.text, c.onHeader, c.onTabBar, c.onAccent, c.onBubbleOut]) expect(lum(fg)).toBeGreaterThan(0.6);
    }
  });
});

describe('every theme reads well', () => {
  it('has white text on coloured fills and readable text on page and cards', () => {
    for (const def of listThemes()) for (const mode of ['light', 'dark'] as const) for (const accent of def.accents) {
      const c = buildColors(def, mode, accent);
      expect([c.onAccent, c.onBubbleOut]).toEqual(['#FFFFFF', '#FFFFFF']);
      const pairs = [[c.onAccent, c.accent], [c.onBubbleOut, c.bubbleOut], [c.primary, c.surface], [c.primary, c.bg], [c.onPrimary, c.primary], [c.success, c.bg], [c.danger, c.bg], [c.textMuted, c.surface]] as const;
      for (const [fg, bg] of pairs) expect(contrast(fg, bg), `${def.id} ${mode} ${accent} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
