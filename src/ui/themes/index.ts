/**
 * Registers the bundled themes. To add an animal theme: copy cat.ts, draw its Mascot / TitleAccent /
 * Ornament in art.tsx (or its own file), and add one registerTheme() line here.
 */
import { cat } from './cat';
import { classic } from './classic';
import { dune } from './dune';
import { ink } from './ink';
import { midnight } from './midnight';
import { ocean } from './ocean';
import { registerTheme } from './registry';

registerTheme(classic);
registerTheme(cat);
registerTheme(ocean);
registerTheme(ink);
registerTheme(dune);
registerTheme(midnight);

export { buildColors, DEFAULT_THEME, getTheme, listThemes, registerTheme } from './registry';
export { FONT_FILES, FONTS } from './fonts';
export * from './types';
export { alpha, contrast, contrastText, mix, onColor, readable } from './color';
