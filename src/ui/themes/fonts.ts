/** Bundled OFL fonts (assets/fonts). Family names match the file names, as Android's embedded fonts do. */
export const FONTS = {
  grotesk: 'SpaceGrotesk-Bold',
  mono: 'SpaceMono-Bold',
} as const;

export const FONT_FILES = {
  [FONTS.grotesk]: require('../../../assets/fonts/SpaceGrotesk-Bold.ttf'),
  [FONTS.mono]: require('../../../assets/fonts/SpaceMono-Bold.ttf'),
};
