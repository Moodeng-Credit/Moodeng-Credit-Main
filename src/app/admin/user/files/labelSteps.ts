import { hasAmount } from '@/app/admin/scorecard/paperRef';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import { MARK_LOOK, markFileOf, markName, type MarkTone } from '@/app/admin/user/files/theatreModel';

import type { MarkBox, MarkKind, PaperMark } from '../../../../../supabase/functions/_shared/paperMarkKinds';

// "Show labels" in the paper window (Emma, 2026-12-29): the AI's marks of one evidence row, in the order they lie on the
// papers, so "Next label" can walk through them. Display only. Pure: no I/O, no clock.

/** One label, or (mark = null) the place in a paper where the labels stop. */
export type LabelStep = { id: string; path: string; page: number; box: MarkBox; mark: PaperMark | null; name: string };
export type LabelFile = { path: string; marks: PaperMark[]; full: boolean; group?: SentItem['group'] };

/** The AI writes these down line by line from the top, so in a full paper the ones left out come after the last. */
const BY_LINE: ReadonlySet<MarkKind> = new Set(['betting', 'pay_in', 'big_in', 'loan']);
/** As wide as this, in thousandths of the page, it is a whole line of a list. */
const WHOLE_LINE = 500;
export const isLine = (b: MarkBox): boolean => b.w >= WHOLE_LINE;

/** The labels of these files, from top to bottom, only the kinds the row is about. Pure. */
export const labelSteps = (files: LabelFile[], kinds: MarkKind[]): LabelStep[] =>
   files.flatMap(({ path, marks, full, group }) => {
      const steps: LabelStep[] = marks
         .filter((m) => kinds.includes(m.kind))
         .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)
         .map((m) => ({
            id: `${path}:${m.kind}:${m.page}:${m.x}:${m.y}`,
            path,
            page: m.page,
            box: m,
            mark: m,
            name: markName(m.kind, group)
         }));
      const last = full ? steps.filter((s) => s.mark && BY_LINE.has(s.mark.kind)).pop() : undefined;
      if (!last) return steps;
      const stop = {
         id: `${path}:stop`,
         path,
         page: last.page,
         box: { x: 0, y: last.box.y + last.box.h, w: 1000, h: 0 },
         mark: null,
         name: ''
      };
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

/** The label that holds the amount the row quotes; it is looked for on the page `quotedAmount` found. Pure. */
export const quotedStep = (steps: LabelStep[], amount: number | undefined, on: { path: string; page: number } | null): string | null =>
   (amount !== undefined &&
      on &&
      steps.find((s) => s.path === on.path && s.page === on.page && s.mark && hasAmount(s.mark.text, amount))?.id) ||
   null;

/** The value longer than this is cut on a button; the whole text is in the line under it. */
const VALUE_MAX = 22;
/** Kinds whose value is a word or a date, not an amount. */
const IN_WORDS: ReadonlySet<MarkKind> = new Set(['employer', 'name', 'period', 'due_date', 'score']);
/** What a button says of one label: the amount in it, else its words without "Pay period:" in front. Pure. */
export function valueOf(m: PaperMark): string {
   const amounts = m.text.match(/\d[\d,]*\.\d{2}(?!\d)/g) ?? m.text.match(/\d{1,3}(?:,\d{3})+/g);
   if (amounts && !IN_WORDS.has(m.kind)) return amounts[amounts.length - 1];
   const words = (IN_WORDS.has(m.kind) && m.text.replace(/^[A-Za-z][A-Za-z ./]{1,23}:\s*/, '')) || m.text;
   return words.length > VALUE_MAX ? `${words.slice(0, VALUE_MAX - 1).trimEnd()}…` : words;
}

/** One button under the paper: everything of one name, on all the papers of the row. */
export type LabelGroup = { key: string; name: string; tone: MarkTone; value?: string; ids: string[]; quoted?: true };
/** The number of the row first, then its kinds in the order the row lists them. Pure. */
export function labelGroups(steps: LabelStep[], kinds: MarkKind[], quoted: string | null): LabelGroup[] {
   const groups = new Map<string, { marks: PaperMark[]; ids: string[] }>();
   for (const kind of kinds)
      for (const s of steps) {
         if (s.mark?.kind !== kind) continue;
         const g = groups.get(s.name) ?? { marks: [], ids: [] };
         g.marks.push(s.mark);
         g.ids.push(s.id);
         groups.set(s.name, g);
      }
   const row = steps.find((s) => s.id === quoted)?.mark;
   return [
      ...(row && quoted
         ? [{ key: 'row', name: 'In the row', tone: MARK_LOOK[row.kind].tone, value: valueOf(row), ids: [quoted], quoted: true as const }]
         : []),
      ...[...groups]
         // Its only label is the first button already.
         .filter(([, g]) => g.ids.length > 1 || g.ids[0] !== quoted)
         .map(([name, { marks, ids }]) => ({
            key: name,
            name,
            tone: MARK_LOOK[marks[0].kind].tone,
            ids,
            ...(ids.length === 1 ? { value: valueOf(marks[0]) } : {})
         }))
   ];
}
