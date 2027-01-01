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

const { buildColors, contrast, listThemes, onColor, readable } = await import('../src/ui/themes/index');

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
