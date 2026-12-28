import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { ROW_PICTURES } from '@/views/account/RowPicture';

// The pictures before the rows of Account and Account settings. George 2026-12-29: clear at a glance, and in the colours of
// the page they stand on (purple #8336f0), not in the plum of the admin pictures.
const folder = resolve(process.cwd(), 'public/icons/rows');

describe('row pictures', () => {
   it.each(ROW_PICTURES)('%s is there, small, and in the purple of the page', async (name) => {
      const file = resolve(folder, `${name}.webp`);
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeLessThan(15_000);

      const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([160, 160]);
      let plum = 0;
      let solid = 0;
      for (let i = 0; i < data.length; i += 4) {
         const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
         if (a < 200) continue;
         solid++;
         // Plum: green is lowest, and red nearly as strong as blue. The page's purple has far more blue than red.
         if (b > g + 60 && r > g + 60 && r > b * 0.78 && b > r) plum++;
      }
      expect(solid).toBeGreaterThan(4_000);
      expect(plum / solid).toBeLessThan(0.03);
   });

   it('has no picture that no row uses', () => {
      expect(readdirSync(folder).sort()).toEqual(ROW_PICTURES.map((name) => `${name}.webp`).sort());
      const pages = ['Account', 'AccountSettings', 'TwoFactorSettings'].map((page) =>
         readFileSync(resolve(process.cwd(), `src/views/account/${page}.tsx`), 'utf8')
      );
      for (const name of ROW_PICTURES)
         expect(
            pages.some((page) => page.includes(`"${name}"`) || page.includes(`'${name}'`)),
            name
         ).toBe(true);
   });
});
