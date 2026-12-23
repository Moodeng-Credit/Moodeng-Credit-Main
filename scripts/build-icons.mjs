// Makes src/styles/icons/ from Font Awesome Free: only the icons the app uses, not all 2,000 (74 KB of styles on every
// page, and up to 214 KB of fonts, for about 45 icons). Run it after using a new icon, then commit what it wrote:
//   node scripts/build-icons.mjs
// Needs pyftsubset (brew install fonttools). src/test/icons.test.ts fails when an icon is used but not in the file.
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';

const FA = 'node_modules/@fortawesome/fontawesome-free';
const OUT = 'src/styles/icons';
const STYLES = ['fa-solid', 'fa-regular', 'fa-brands']; // families, not icons

const used = new Set(
   globSync('src/**/*.{ts,tsx}', { exclude: (f) => /\.test\.|\/test\//.test(typeof f === 'string' ? f : f.name) }).flatMap(
      (file) => readFileSync(file, 'utf8').match(/\bfa-[a-z0-9-]+/g) ?? []
   )
);
STYLES.forEach((name) => used.delete(name));

const codesIn = (file) => {
   const codes = new Map();
   for (const [, names, code] of readFileSync(`${FA}/css/${file}`, 'utf8').matchAll(/((?:\.fa-[a-z0-9-]+,?)+)\{--fa:"\\?([^"]+)"\}/g))
      // Most are a code (\f067); a few are the character itself (\+).
      for (const name of names.split(',')) codes.set(name.slice(1), code.length > 1 ? code : code.codePointAt(0).toString(16));
   return codes;
};
const brands = codesIn('brands.min.css');
const solid = codesIn('fontawesome.min.css');

const icons = [...used].sort().map((name) => {
   const brand = brands.has(name);
   const code = (brand ? brands : solid).get(name);
   if (!code) throw new Error(`${name} is not a Font Awesome Free icon`);
   return { name, code, brand };
});

for (const [file, brand] of [
   ['solid-900', false],
   ['brands-400', true]
]) {
   execFileSync('pyftsubset', [
      `${FA}/webfonts/fa-${file}.woff2`,
      `--unicodes=${icons.filter((icon) => icon.brand === brand).map((icon) => `U+${icon.code}`)}`,
      '--flavor=woff2',
      '--layout-features=',
      '--name-IDs=0,13,14', // keep the copyright and licence, drop the reserved name
      `--output-file=${OUT}/icons-${file}.woff2`
   ]);
}

writeFileSync(
   `${OUT}/icons.css`,
   `/* Made by scripts/build-icons.mjs, don't edit by hand. Icons from Font Awesome Free (https://fontawesome.com),
   Copyright (c) Fonticons, Inc., cut down to the ones used here. Fonts: SIL OFL 1.1 (https://scripts.sil.org/OFL). */
@font-face{font-family:"Moodeng Icons";font-style:normal;font-weight:900;font-display:block;src:url(./icons-solid-900.woff2) format("woff2")}
@font-face{font-family:"Moodeng Icon Brands";font-style:normal;font-weight:400;font-display:block;src:url(./icons-brands-400.woff2) format("woff2")}
.fa,.fa-brands,.fa-regular,.fa-solid,.fab,.far,.fas{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;display:inline-block;font-family:"Moodeng Icons";font-feature-settings:normal;font-style:normal;font-synthesis:none;font-variant:normal;font-weight:900;line-height:1;text-align:center;text-rendering:auto;width:1.25em}
.fa-brands,.fab{font-family:"Moodeng Icon Brands";font-weight:400}
.fa-regular,.far{font-weight:400}
:is(.fas,.far,.fab,.fa-solid,.fa-regular,.fa-brands,.fa):before{content:var(--fa)/""}
@supports not (content:""/""){:is(.fas,.far,.fab,.fa-solid,.fa-regular,.fa-brands,.fa):before{content:var(--fa)}}
${icons.map(({ name, code }) => `.${name}{--fa:"\\${code}"}`).join('\n')}
`
);
console.log(`${icons.length} icons`);
