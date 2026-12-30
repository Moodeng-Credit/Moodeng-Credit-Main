// Gives clay pictures the purple of our public pages.
//
// The clay sheets come with a plum purple. Our public pages use #8336f0, so plum pictures look foreign there (George
// 2026-12-29). This changes the plum to the page's purple, with the same light and shade, and leaves pink, yellow, cream and
// mint alone. Files are changed in place; a second run changes nothing. Admin pictures (public/icons/bento) stay plum.
//
//   node scripts/page-purple.mjs public/icons/rows/new.webp public/icons/clay/other.webp
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const PAGE_HUE = 265;

const toHsl = (red, green, blue) => {
   const [r, g, b] = [red / 255, green / 255, blue / 255];
   const high = Math.max(r, g, b);
   const low = Math.min(r, g, b);
   const light = (high + low) / 2;
   const span = high - low;
   if (!span) return [0, 0, light];
   const hue = high === r ? ((g - b) / span) % 6 : high === g ? (b - r) / span + 2 : (r - g) / span + 4;
   return [(hue * 60 + 360) % 360, span / (1 - Math.abs(2 * light - 1)), light];
};

const pagePurple = (saturation, light) => {
   const c = (1 - Math.abs(2 * light - 1)) * saturation;
   const x = c * (1 - Math.abs(((PAGE_HUE / 60) % 2) - 1));
   const base = light - c / 2;
   return [x, 0, c].map((part) => Math.round((part + base) * 255));
};

const files = process.argv.slice(2);
if (!files.length) throw new Error('Use: node scripts/page-purple.mjs file.webp ...');

for (const file of files) {
   const { data, info } = await sharp(await readFile(file))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
   const purples = [];
   for (let i = 0; i < data.length; i += 4) {
      const [hue, saturation] = toHsl(data[i], data[i + 1], data[i + 2]);
      if (data[i + 3] > 200 && saturation > 0.2 && hue > 245 && hue < 315) purples.push(hue);
   }
   // No purple in it, or done already.
   if (purples.length < 100 || purples.sort((x, y) => x - y)[purples.length >> 1] < 273) continue;

   for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const [hue, saturation, light] = toHsl(data[i], data[i + 1], data[i + 2]);
      // From blue-purple to red-purple, fading out before the pink begins.
      const plum = hue < 250 || hue > 325 ? 0 : hue <= 305 ? 1 : (325 - hue) / 20;
      if (!plum || saturation < 0.08) continue;
      const purple = pagePurple(Math.min(1, saturation * 1.75), Math.min(1, light * 1.1 + 0.015));
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] * (1 - plum) + purple[c] * plum);
   }
   const { width, height } = info;
   await writeFile(
      file,
      await sharp(data, { raw: { width, height, channels: 4 } })
         .webp({ quality: 88 })
         .toBuffer()
   );
   console.log(`${file}: page purple`);
}
