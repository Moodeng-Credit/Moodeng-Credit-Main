import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
   .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('test/'))
   .map((file) => readFileSync(`src/${file}`, 'utf8'))
   .join('\n');

describe('the clay icons of the account, wallet, profile and milestones', () => {
   const used = new Set([...sources.matchAll(/\/icons\/clay\/([a-z-]+\.webp)/g)].map((match) => match[1]));

   it('every picture used has its file, and no file is left over', () => {
      expect(readdirSync('public/icons/clay').sort()).toEqual([...used].sort());
   });

   // Drawn in one colour by a CSS mask: a small PNG is blurry on a phone.
   it('the bottom bar has sharp line icons', () => {
      const nav = readFileSync('src/components/BottomNav.tsx', 'utf8');
      const icons = [...nav.matchAll(/icon: '([^']+)'/g)].map((match) => match[1]);
      expect(icons.length).toBeGreaterThan(0);
      for (const icon of icons) {
         expect(icon).toMatch(/\.svg$/);
         expect(existsSync(`public/icons/${icon}`), icon).toBe(true);
      }
   });
});
