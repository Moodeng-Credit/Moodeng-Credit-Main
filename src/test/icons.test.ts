import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// We ship only the icons we use (scripts/build-icons.mjs). A new one that isn't in the file would show as nothing.
const FAMILIES = ['fa-solid', 'fa-regular', 'fa-brands'];

describe('icons', () => {
   it('every icon in the app is in our icon file', () => {
      const css = readFileSync('src/styles/icons/icons.css', 'utf8');
      const used = globSync('src/**/*.{ts,tsx}')
         .filter((file) => !/\.test\.|\/test\//.test(file))
         .flatMap((file) => readFileSync(file, 'utf8').match(/\bfa-[a-z0-9-]+/g) ?? []);
      expect(used.length).toBeGreaterThan(20);
      const missing = [...new Set(used)].filter((name) => !FAMILIES.includes(name) && !css.includes(`.${name}{`));
      expect(missing, 'run: node scripts/build-icons.mjs').toEqual([]);
   });
});
