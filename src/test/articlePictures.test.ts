import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { pagePicture, PNGS_WITH_A_SMALL_COPY } from '@/content/pagePicture';
import { GUIDE_ARTICLES, POST_ARTICLES } from '@/content/registry';
import { blogPosts } from '@/views/blogs/blogPosts';

const file = (path: string) => resolve(process.cwd(), 'public', path.replace(/^\//, ''));
const LIMIT = 250_000;

describe('article pictures are light to read and still work in link previews', () => {
   const images = [
      ...new Set(
         [...[...GUIDE_ARTICLES, ...POST_ARTICLES].map((a) => a.image), ...blogPosts.map((p) => p.image)].filter((i): i is string =>
            Boolean(i)
         )
      )
   ];

   it('finds the articles', () => {
      expect(images.length).toBeGreaterThan(5);
   });

   it.each(images)('%s: the page shows a file that exists and is under 250 KB', (image) => {
      expect(existsSync(file(pagePicture(image))), pagePicture(image)).toBe(true);
      expect(statSync(file(pagePicture(image))).size, pagePicture(image)).toBeLessThan(LIMIT);
   });

   it.each(images)('%s: the picture named for link previews exists', (image) => {
      expect(existsSync(file(image)), image).toBe(true);
   });

   it.each(PNGS_WITH_A_SMALL_COPY)('%s: the copy is smaller than the original', (png) => {
      expect(statSync(file(pagePicture(png))).size).toBeLessThan(statSync(file(png)).size);
   });

   it.each(['src/views/support/HowCreditLevelsWork.tsx', 'src/views/support/WhyUsdc.tsx'])('%s draws only light pictures', (path) => {
      const drawn = readFileSync(resolve(process.cwd(), path), 'utf8').match(/(?<=src=")\/[\w./-]+\.(?:png|webp|jpe?g)/g) ?? [];
      expect(drawn.length).toBeGreaterThan(0);
      for (const picture of drawn) expect(statSync(file(picture)).size, picture).toBeLessThan(LIMIT);
   });
});
