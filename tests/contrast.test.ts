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
vi.mock('../src/ui/themes/dogs', () => ({
  GoldenMascot: () => null,
  HuskyMascot: () => null,
  ShepherdMascot: () => null,
  PugMascot: () => null,
  BeagleMascot: () => null,
  ShihTzuMascot: () => null,
  Bone: () => null,
  DogEarsPointy: () => null,
  DogEarsFloppy: () => null,
  ShihTzuBow: () => null,
}));

const { buildColors, contrast, DEFAULT_THEME, getTheme, listThemes, onColor, readable } = await import('../src/ui/themes/index');

describe('theme contrast invariants', () => {
  it('ensures every theme × mode × accent has readable on* foreground tokens', () => {
    const modes = ['light', 'dark'] as const;
    const themes = listThemes();
    expect(themes.length).toBe(12);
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

describe('cat theme: light cream default with green accent', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  it('defaults to Cat with cream light background, warm dark mode, no forced dark, and green default accent', () => {
    const cat = getTheme('cat');
    expect(DEFAULT_THEME).toBe('cat');
    expect(cat.alwaysDark).toBeFalsy();
    expect(cat.accents[0]).toBe('#0B7A5C');

    const light = buildColors(cat, 'light', cat.accents[0]);
    const dark = buildColors(cat, 'dark', cat.accents[0]);
    expect(light.bg).toBe('#FBF3E8');
    expect(lum(light.bg)).toBeGreaterThan(0.8);
    expect(dark.bg).toBe('#18120F');
    expect(lum(dark.bg)).toBeLessThan(0.05);
    expect(light.onAccent).toBe('#FFFFFF');
    expect(dark.onAccent).toBe('#FFFFFF');
    expect(light.onPrimary).toBe('#FFFFFF');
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
