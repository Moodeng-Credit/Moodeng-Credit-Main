// After new drawings went into public/hippos/about-you/people/: node scripts/about-you-people.mjs
// Checks every picture (is it there, small enough, cut to the figure) and writes the width/height ratios and the list
// of stand-ins into src/components/aboutYou/familyPeople.ts. Changes nothing when a picture is not right.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = resolve(root, 'public/hippos/about-you/people');
const table = resolve(root, 'src/components/aboutYou/familyPeople.ts');

let code = readFileSync(table, 'utf8');
const people = [...code.matchAll(/people\/([\w-]+)\.webp', height/g)].map((match) => match[1]);
const busts = ['you-woman-bust', 'you-man-bust'];
const limitKiB = (key) => (busts.includes(key) ? 8 : key.startsWith('kid') ? 5 : 9);

const problems = [];
const standIns = [];
for (const key of [...people, ...busts]) {
   const path = resolve(folder, `${key}.webp`);
   if (!existsSync(path)) {
      problems.push(`${key}: the file is missing`);
      continue;
   }
   const bytes = readFileSync(path);
   const { width, height, hasAlpha } = await sharp(bytes).metadata();
   console.log(`${key}: ${width} x ${height}, ${(bytes.length / 1024).toFixed(1)} KiB`);
   if (bytes.length > limitKiB(key) * 1024) problems.push(`${key}: over ${limitKiB(key)} KiB`);
   if (!hasAlpha) problems.push(`${key}: the background is not transparent`);
   // The stand-ins carry this word in the file (EXIF); a real drawing does not.
   if (bytes.includes('ABOUT-YOU-PLACEHOLDER')) standIns.push(key);
   if (busts.includes(key)) continue;
   const { data } = await sharp(bytes).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
   const drawn = (x, y) => data[y * width + x] > 24;
   const rowEmpty = (y) => !Array.from({ length: width }, (_, x) => x).some((x) => drawn(x, y));
   const columnEmpty = (x) => !Array.from({ length: height }, (_, y) => y).some((y) => drawn(x, y));
   // Up to 2 px of soft edge is fine; more would let the person float or stand off centre.
   if (rowEmpty(2) || rowEmpty(height - 3) || columnEmpty(2) || columnEmpty(width - 3))
      problems.push(`${key}: empty space around the figure`);
   code = code.replace(new RegExp(`(people/${key}\\.webp', height: \\d+, ratio: )[\\d.]+`), `$1${Number((width / height).toFixed(3))}`);
}

if (problems.length) {
   console.error(`\nNothing written:\n- ${problems.join('\n- ')}`);
   process.exit(1);
}
const list = standIns.length ? `[\n${standIns.map((key) => `   '${key}'`).join(',\n')}\n]` : '[]';
code = code.replace(/(PLACEHOLDER: readonly string\[\] = )\[[^\]]*\]/, (_, before) => before + list);
writeFileSync(table, code);
console.log(
   standIns.length
      ? `\nStill stand-ins: ${standIns.join(', ')}`
      : '\nAll real drawings. In src/test/familyStage.test.ts change `it.fails(` to `it(`.'
);
