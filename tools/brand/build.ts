/**
 * Renders every icon and splash PNG from the logo geometry in src/ui/brand/logo.ts.
 *
 *   npm --prefix tools/brand install     # sharp, kept out of the app's dependencies
 *   npx tsx tools/brand/build.ts
 *
 * Writes tools/brand/*.svg (sources) and assets/*.png. tools/brand/node_modules can be deleted afterwards.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRequire } from 'node:module';

import {
  BRAND,
  BUBBLE_PATH,
  DOT,
  markSvg,
  OPTICAL_OFFSET_UNITS,
  RUPEE_BARS,
  RUPEE_BOWL,
  RUPEE_STROKE,
  SPLASH_CANVAS_PX,
  SPLASH_MARK_PX,
} from '../../src/ui/brand/logo';

/** The slice of sharp's API used here. Loaded at run time from tools/brand/node_modules, so the app's
 * typecheck does not need sharp installed. */
interface Img {
  resize(w: number, h: number): Img;
  composite(layers: Array<{ input: Buffer; left?: number; top?: number; blend?: string }>): Img;
  png(opts?: { compressionLevel?: number }): Img;
  toFile(path: string): Promise<unknown>;
  toBuffer(): Promise<Buffer>;
}
type Sharp = (input?: Buffer | { create: { width: number; height: number; channels: 4; background: string } }, opts?: { density?: number }) => Img;
const sharp = createRequire(import.meta.url)('sharp') as Sharp;

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const assets = join(root, 'assets');

/** Optical centre: the tail makes the mark look high, so it sits 1.5 units lower than the box centre. */
function centred(canvas: number, markPx: number): { x: number; y: number; size: number } {
  return { x: (canvas - markPx) / 2, y: (canvas - markPx) / 2 + (markPx / 100) * OPTICAL_OFFSET_UNITS, size: markPx };
}

function svg(canvas: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">${body}</svg>`;
}

/** Single-colour silhouette: bubble with the rupee cut out, and the dot separated by a transparent gap. */
function silhouette(canvas: number, markPx: number, color: string): string {
  const { x, y, size } = centred(canvas, markPx);
  const s = size / 100;
  const cut = `stroke="black" stroke-width="${RUPEE_STROKE}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  return svg(
    canvas,
    `<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${canvas}" height="${canvas}">` +
      `<rect width="${canvas}" height="${canvas}" fill="white"/>` +
      `<g transform="translate(${x} ${y}) scale(${s})">` +
      RUPEE_BARS.map((d) => `<path d="${d}" ${cut}/>`).join('') +
      `<path d="${RUPEE_BOWL}" ${cut}/>` +
      `<circle cx="${DOT.cx}" cy="${DOT.cy}" r="${DOT.r + DOT.ring}" fill="black"/>` +
      `</g></mask></defs>` +
      `<g mask="url(#m)"><g transform="translate(${x} ${y}) scale(${s})"><path d="${BUBBLE_PATH}" fill="${color}"/></g></g>` +
      `<g transform="translate(${x} ${y}) scale(${s})"><circle cx="${DOT.cx}" cy="${DOT.cy}" r="${DOT.r}" fill="${color}"/></g>`,
  );
}

const colors = { bubble: BRAND.paper, glyph: BRAND.ink, dot: BRAND.marigold, ring: BRAND.ink };

const files: Record<string, string> = {
  // full icon: forest square, the mark large in the middle (launchers and stores mask the corners)
  'icon.svg': svg(1024, `<rect width="1024" height="1024" fill="${BRAND.ink}"/>${markSvg(colors, centred(1024, 760))}`),
  // rounded version for previews and docs
  'logo.svg': svg(1024, `<rect width="1024" height="1024" rx="230" fill="${BRAND.ink}"/>${markSvg(colors, centred(1024, 760))}`),
  // adaptive icon foreground: everything inside the 66% safe circle (radius 338 px of 1024)
  'adaptive-foreground.svg': svg(1024, markSvg(colors, centred(1024, 560))),
  'adaptive-background.svg': svg(1024, `<rect width="1024" height="1024" fill="${BRAND.ink}"/>`),
  'adaptive-monochrome.svg': silhouette(1024, 560, '#FFFFFF'),
  // splash: the bubble without its dot, on transparent (background colour from app.json); the JS splash
  // continues from this frame and pops the marigold dot in, like a message arriving
  'splash-icon.svg': svg(SPLASH_CANVAS_PX, markSvg(colors, { ...centred(SPLASH_CANVAS_PX, SPLASH_MARK_PX), dot: false })),
  'favicon.svg': svg(192, `<rect width="192" height="192" rx="44" fill="${BRAND.ink}"/>${markSvg(colors, centred(192, 172))}`),
  // status-bar notification icon: white silhouette, Android tints it
  'notification-icon.svg': silhouette(96, 88, '#FFFFFF'),
};

const outputs: Array<{ src: string; out: string; size: number }> = [
  { src: 'icon.svg', out: 'icon.png', size: 1024 },
  { src: 'adaptive-foreground.svg', out: 'android-icon-foreground.png', size: 1024 },
  { src: 'adaptive-background.svg', out: 'android-icon-background.png', size: 1024 },
  { src: 'adaptive-monochrome.svg', out: 'android-icon-monochrome.png', size: 1024 },
  { src: 'splash-icon.svg', out: 'splash-icon.png', size: SPLASH_CANVAS_PX },
  { src: 'favicon.svg', out: 'favicon.png', size: 48 },
  { src: 'notification-icon.svg', out: 'notification-icon.png', size: 96 },
];

async function main(): Promise<void> {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(here, name), text);
  mkdirSync(assets, { recursive: true });
  for (const o of outputs) {
    await sharp(Buffer.from(files[o.src]), { density: 300 }).resize(o.size, o.size).png({ compressionLevel: 9 }).toFile(join(assets, o.out));
    console.log(`assets/${o.out}  ${o.size}px`);
  }

  // preview sheet: the icon at launcher sizes (192, 96, 48) and the adaptive icon under a circle mask
  const prev = join(here, 'preview');
  mkdirSync(prev, { recursive: true });
  const icon = (px: number) => sharp(Buffer.from(files['logo.svg']), { density: 300 }).resize(px, px).png().toBuffer();
  const circle = Buffer.from(svg(192, `<circle cx="96" cy="96" r="96" fill="white"/>`));
  // sharp keeps only the last composite() of a pipeline, so layer and mask in separate passes
  const layered = await sharp(Buffer.from(files['adaptive-background.svg']))
    .composite([{ input: await sharp(Buffer.from(files['adaptive-foreground.svg'])).png().toBuffer() }])
    .png()
    .toBuffer();
  const small = await sharp(layered).resize(192, 192).png().toBuffer();
  const adaptive = await sharp(small).composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer();
  const mono = await sharp(Buffer.from(files['adaptive-monochrome.svg'])).resize(96, 96).png().toBuffer();
  await sharp({ create: { width: 720, height: 240, channels: 4, background: '#EDEBE6' } })
    .composite([
      { input: await icon(192), left: 24, top: 24 },
      { input: await icon(96), left: 240, top: 72 },
      { input: await icon(48), left: 360, top: 96 },
      { input: adaptive, left: 432, top: 24 },
      { input: await sharp({ create: { width: 96, height: 96, channels: 4, background: '#333333' } }).composite([{ input: mono }]).png().toBuffer(), left: 640 - 16, top: 72 },
    ])
    .png()
    .toFile(join(prev, 'logo-preview.png'));
  console.log('tools/brand/preview/logo-preview.png');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
