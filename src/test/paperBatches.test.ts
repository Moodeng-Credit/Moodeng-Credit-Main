// A history in batches: 20 files at most, 10 a send.
import { describe, expect, it } from 'vitest';

import { addToTray, HISTORY_MAX_FILES, paperBatches } from '@/lib/paperBatches';

const file = (name: string, lastModified = 1) => new File(['x'], name, { type: 'image/png', lastModified });
const many = (n: number, prefix = 'p') => Array.from({ length: n }, (_, i) => file(`${prefix}${i}.png`));

describe('paperBatches', () => {
   it('10 a send, in order; ten or fewer stay one send', () => {
      expect(paperBatches(many(23)).map((b) => b.length)).toEqual([10, 10, 3]);
      expect(paperBatches(many(10))).toHaveLength(1);
      expect(paperBatches([])).toEqual([]);
   });
   it('big files: no send over 60 MB', () => {
      const big = Array.from({ length: 8 }, () => ({ size: 9 * 1024 * 1024 }));
      expect(paperBatches(big).map((b) => b.length)).toEqual([6, 2]);
   });
});

describe('addToTray', () => {
   it('10, then 10 more', () => {
      const first = addToTray([], many(10, 'a')).files;
      expect(addToTray(first, many(10, 'b'))).toMatchObject({ files: { length: 20 }, full: false });
   });
   it('the same photo twice counts once', () => {
      expect(addToTray(many(3), many(4)).files).toHaveLength(4);
   });
   it('over 20: said, not dropped quietly', () => {
      const out = addToTray(many(15, 'a'), many(10, 'b'));
      expect(out.files).toHaveLength(HISTORY_MAX_FILES);
      expect(out.full).toBe(true);
   });
});
