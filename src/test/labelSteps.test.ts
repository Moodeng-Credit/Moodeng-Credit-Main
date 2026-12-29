// "Show labels" in the paper window: the order of the labels, where they stop, which one a press hits, and what the line under
// the paper says. Made-up papers.
import { describe, expect, it } from 'vitest';

import type { SentFile } from '@/app/admin/user/files/filesModel';
import { labelSays } from '@/app/admin/user/files/LabelLine';
import { labelAt, labelSteps } from '@/app/admin/user/files/labelSteps';

import type { PaperMark } from '../../supabase/functions/_shared/paperMarkKinds';

const mark = (kind: PaperMark['kind'], y: number, over: Partial<PaperMark> = {}): PaperMark => ({
   kind,
   text: `${kind} ${y}`,
   page: 1,
   x: 20,
   y,
   w: 940,
   h: 12,
   ...over
});
const words = (s: ReturnType<typeof labelSteps>) => s.map((x) => x.mark?.text ?? 'stop');

describe('the order of the labels', () => {
   it('down the page, page by page, file by file, and only what the row is about', () => {
      const a = { path: 'a', full: false, marks: [mark('betting', 5, { page: 2 }), mark('betting', 90), mark('name', 10), mark('betting', 30)] };
      const b = { path: 'b', full: false, marks: [mark('betting', 1)] };
      expect(words(labelSteps([a, b], ['betting']))).toEqual(['betting 30', 'betting 90', 'betting 5', 'betting 1']);
   });
   it('a full paper stops after its last line; one with no such lines has no place to show', () => {
      const lines = { path: 'a', full: true, marks: [mark('betting', 30), mark('betting', 90)] };
      const steps = labelSteps([lines], ['betting']);
      expect(words(steps)).toEqual(['betting 30', 'betting 90', 'stop']);
      expect(steps[2].box.y).toBe(102);
      expect(words(labelSteps([{ ...lines, marks: [mark('name', 10)] }], ['name']))).toEqual(['name 10']);
   });
});

describe('a press', () => {
   const steps = labelSteps(
      [{ path: 'a', full: true, marks: [mark('betting', 100), mark('betting', 114), mark('net_pay', 500, { x: 700, w: 100 })] }],
      ['betting', 'net_pay']
   );
   it('hits the line under it at any width, a small spot only near it, never the place where they stop', () => {
      expect(labelAt(steps, 0.99, 0.106)?.mark?.text).toBe('betting 100');
      expect(labelAt(steps, 0.5, 0.115)?.mark?.text).toBe('betting 114');
      expect(labelAt(steps, 0.75, 0.505)?.mark?.text).toBe('net_pay 500');
      expect(labelAt(steps, 0.2, 0.505)).toBeUndefined();
      expect(labelAt(steps, 0.5, 0.14)).toBeUndefined();
   });
});

describe('the line under the paper', () => {
   const file = { path: 'a', kind: 'photo', origin: 'income_doc', url: null, name: null } as SentFile;
   const base = { at: { path: 'a', page: 1 }, file, marks: [] as PaperMark[], steps: [], picked: null, none: 'No betting marked on this page.' };
   it('never says that a paper is clean, only that nothing is marked', () => {
      expect(labelSays(base)).toEqual({
         head: [{ text: 'No betting marked on this page.' }],
         more: 'Marked by our AI. It can miss a line, so look at the page too.',
         button: null
      });
   });
   it('while they are made, when that fails, and for a file that can have none', () => {
      expect(labelSays({ ...base, marks: 'looking' }).head[0].text).toContain('Making the labels');
      expect(labelSays({ ...base, marks: 'failed' }).button).toBe('again');
      expect(labelSays({ ...base, file: { ...file, kind: 'video' } }).head[0].text).toBe('This file can have no labels.');
   });
   it('after the place where they stop it says so on every later page of that file', () => {
      const steps = labelSteps([{ path: 'a', full: true, marks: [mark('betting', 30, { page: 2 })] }], ['betting']);
      const at = (page: number) => labelSays({ ...base, steps, at: { path: 'a', page } }).head.map((h) => h.text);
      expect(at(1)).toEqual(['No betting marked on this page.']);
      expect(at(2)).toEqual(['Betting: 1 label', 'then they stop']);
      expect(at(3)).toEqual(['No labels from here on']);
   });
});
