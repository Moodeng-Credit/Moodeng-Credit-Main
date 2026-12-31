// A history in batches: 10 a send.
import { describe, expect, it } from 'vitest';

import { paperBatches } from '@/lib/paperBatches';

const file = (name: string, lastModified = 1) => new File(['x'], name, { type: 'image/png', lastModified });
const many = (n: number, prefix = 'p') => Array.from({ length: n }, (_, i) => file(`${prefix}${i}.png`));

describe('paperBatches', () => {
   it('10 a send, in order; ten or fewer stay one send', () => {
      expect(paperBatches(many(23)).map((b) => b.length)).toEqual([10, 10, 3]);
      expect(paperBatches(many(10))).toHaveLength(1);
      expect(paperBatches(many(100))).toHaveLength(10);
      expect(paperBatches([])).toEqual([]);
   });
   it('big files: no send over 60 MB', () => {
      const big = Array.from({ length: 8 }, () => ({ size: 9 * 1024 * 1024 }));
      expect(paperBatches(big).map((b) => b.length)).toEqual([6, 2]);
   });
});
