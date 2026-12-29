import { markFileOf, markKey, type MarkTone } from '@/app/admin/user/files/theatreModel';
import type { SentFile } from '@/app/admin/user/files/filesModel';

import type { MarkBox, MarkKind, PaperMark } from '../../../../../supabase/functions/_shared/paperMarkKinds';

// "Show labels" in the paper window (Emma, 2026-12-29): the AI's marks of one evidence row, in the order they lie on the
// papers, so "Next label" can walk through them. Display only. Pure: no I/O, no clock.

/** One label, or (mark = null) the place in a paper where the labels stop. */
export type LabelStep = { id: string; path: string; page: number; box: MarkBox; mark: PaperMark | null };
export type LabelFile = { path: string; marks: PaperMark[]; full: boolean };

/** What the line under the paper calls each colour. */
export const TONE_WORD: Record<MarkTone, string> = {
   pay: 'Pay',
   owe: 'Loans and bills',
   bet: 'Betting',
   info: 'Names, dates, totals'
};

/** The AI writes these down line by line from the top, so in a full paper the ones left out come after the last. */
const BY_LINE: ReadonlySet<MarkKind> = new Set(['betting', 'pay_in', 'big_in', 'loan']);
/** As wide as this, in thousandths of the page, it is a whole line of a list. */
const WHOLE_LINE = 500;
export const isLine = (b: MarkBox): boolean => b.w >= WHOLE_LINE;

/** The labels of these files, from top to bottom, only the kinds the row is about. Pure. */
export const labelSteps = (files: LabelFile[], kinds: MarkKind[]): LabelStep[] =>
   files.flatMap(({ path, marks, full }) => {
      const steps: LabelStep[] = marks
         .filter((m) => kinds.includes(m.kind))
         .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)
         .map((m) => ({ id: `${path}:${m.kind}:${m.page}:${m.x}:${m.y}`, path, page: m.page, box: m, mark: m }));
      const last = full ? steps.filter((s) => s.mark && BY_LINE.has(s.mark.kind)).pop() : undefined;
      if (!last) return steps;
      const stop = { id: `${path}:stop`, path, page: last.page, box: { x: 0, y: last.box.y + last.box.h, w: 1000, h: 0 }, mark: null };
      const at = steps.indexOf(last) + 1;
      return [...steps.slice(0, at), stop, ...steps.slice(at)];
   });

/** The label at this spot of a page (0 to 1 from its top left corner); a whole line is hit at any width. Pure. */
export const labelAt = (steps: LabelStep[], fx: number, fy: number): LabelStep | undefined => {
   const [x, y] = [fx * 1000, fy * 1000];
   const near = (s: LabelStep, by: number) =>
      s.mark !== null &&
      y >= s.box.y - by &&
      y <= s.box.y + s.box.h + by &&
      (isLine(s.box) || (x >= s.box.x - by * 2 && x <= s.box.x + s.box.w + by * 2));
   // Lines lie close together: the one under the finger first, then one just beside it.
   return steps.find((s) => near(s, 0)) ?? steps.find((s) => near(s, 4));
};

/** Can this file have labels at all (not a video, not a picture that was never saved)? Pure. */
export const canLabel = (f: SentFile | undefined): boolean => f !== undefined && markFileOf(f) !== null;
export const labelKey = (f: SentFile): string => {
   const m = markFileOf(f);
   return m ? markKey(m) : f.path;
};
