// "Show labels" in the paper window: the order of the labels, where they stop, which one a press hits, and what the line under
// the paper says. Made-up papers.
import { describe, expect, it } from 'vitest';

import type { SentFile } from '@/app/admin/user/files/filesModel';
import { labelSays } from '@/app/admin/user/files/LabelLine';
import { labelAt, labelGroups, labelSteps, quotedStep, valueOf } from '@/app/admin/user/files/labelSteps';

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
      const a = {
         path: 'a',
         full: false,
         marks: [mark('betting', 5, { page: 2 }), mark('betting', 90), mark('name', 10), mark('betting', 30)]
      };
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

describe('the buttons under the paper', () => {
   const slip = (over: Partial<PaperMark>[] = []) => [
      mark('employer', 50, { text: 'Company: Sample Trading Inc.' }),
      mark('gross_pay', 300, { text: 'Gross pay 12,000.00' }),
      mark('net_pay', 400, { text: 'Net pay: PHP 11,000.00' }),
      ...over.map((o) => mark('loan', 350, o))
   ];
   const KINDS: PaperMark['kind'][] = ['net_pay', 'gross_pay', 'loan', 'employer'];
   it('one for each kind in the order of the row, with its value, or how many labels when there are more', () => {
      const marks = slip([{ text: 'SSS loan 500.00' }, { text: 'Cash advance 300.00', y: 360 }]);
      const steps = labelSteps([{ path: 'a', full: false, marks }], KINDS);
      expect(labelGroups(steps, KINDS, null).map((g) => [g.name, g.value ?? g.ids.length])).toEqual([
         ['Pay received', '11,000.00'],
         ['Pay before deductions', '12,000.00'],
         ['Loan', 2],
         ['Employer', 'Sample Trading Inc.']
      ]);
   });
   it('the number of the row is first, and is not said twice', () => {
      const steps = labelSteps(
         [
            { path: 'a', full: false, marks: slip() },
            { path: 'b', full: false, marks: slip() }
         ],
         KINDS
      );
      const id = quotedStep(steps, 11000, { path: 'b', page: 1 });
      expect(steps.find((s) => s.id === id)?.path).toBe('b');
      expect(labelGroups(steps, KINDS, id)[0]).toMatchObject({ name: 'In the row', value: '11,000.00', quoted: true, ids: [id] });
      const one = steps.filter((s) => s.path === 'b');
      expect(labelGroups(one, KINDS, id).map((g) => g.name)).toEqual(['In the row', 'Pay before deductions', 'Employer']);
      expect(quotedStep(steps, 999, { path: 'b', page: 1 })).toBeNull();
      expect(quotedStep(steps, 11000, null)).toBeNull();
   });
   it('on a bill the company is not called an employer', () => {
      const steps = labelSteps([{ path: 'a', full: false, group: 'bill', marks: slip() }], KINDS);
      expect(labelGroups(steps, KINDS, null).at(-1)?.name).toBe('Company');
   });
   it('a value is the last amount in the text, never a date or a phone number; words are cut when long', () => {
      expect(valueOf(mark('loan', 1, { text: 'Dec 27, 2026 Loan app 0917 000 0000 - 1,500.00' }))).toBe('1,500.00');
      expect(valueOf(mark('loan', 1, { text: 'Loan 12,500' }))).toBe('12,500');
      expect(valueOf(mark('period', 1, { text: 'Pay period: Dec 1 to 15, 2026' }))).toBe('Dec 1 to 15, 2026');
      expect(valueOf(mark('late', 1, { text: 'NOTICE OF DISCONNECTION: 2 bills' }))).toBe('NOTICE OF DISCONNECTI…');
   });
});

describe('the line under the paper', () => {
   const file = { path: 'a', kind: 'photo', origin: 'income_doc', url: null, name: null } as SentFile;
   const base = {
      at: { path: 'a', page: 1 },
      file,
      marks: [] as PaperMark[],
      steps: [],
      picked: null,
      quoted: null,
      none: 'No betting marked on this page.'
   };
   const steps = labelSteps(
      [{ path: 'a', full: true, marks: [mark('betting', 30, { page: 2 }), mark('betting', 60, { page: 2 })] }],
      ['betting']
   );
   it('never says that a paper is clean, only that nothing is marked', () => {
      expect(labelSays(base)).toEqual({
         text: 'No betting marked on this page. Marked by our AI. It can miss a line, so look at the page too.',
         button: null
      });
   });
   it('while they are made, when that fails, and for a file that can have none', () => {
      expect(labelSays({ ...base, marks: 'looking' }).text).toContain('Making the labels');
      expect(labelSays({ ...base, marks: 'failed' }).button).toBe('again');
      expect(labelSays({ ...base, file: { ...file, kind: 'video' } }).text).toBe('This file can have no labels.');
   });
   it('after the place where they stop it says so on every later page of that file', () => {
      const at = (page: number) => labelSays({ ...base, steps, at: { path: 'a', page } }).text;
      expect(at(1)).toContain('No betting marked on this page.');
      expect(at(2)).toContain('The labels stop at the dashed line.');
      expect(at(3)).toContain('No labels from here on');
   });
   it('a picked one says which it is and what the AI read there', () => {
      expect(labelSays({ ...base, steps, picked: steps[1].id })).toEqual({
         text: 'Betting, label 2 of 2 · AI read:',
         read: 'betting 60',
         button: 'next'
      });
      expect(labelSays({ ...base, steps, picked: steps[0].id, quoted: steps[0].id }).text).toMatch(/^In the row · Betting/);
      expect(labelSays({ ...base, steps, picked: steps[2].id }).text).toBe(
         'The labels stop here. Only the first 2 of this file got one, so read the rest yourself.'
      );
   });
});
