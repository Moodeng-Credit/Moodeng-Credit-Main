// The note next to each paper: reading it back, and which row of the evidence card it shows on.
import { describe, expect, it } from 'vitest';

import { notesForRow, teamPaperNotes } from '@/app/admin/scorecard/paperNotes';
import { PAPER_IDS, PAPERS_COPY, paperTakesNote, parsePaperNotes } from '@/lib/papersStep';

describe('parsePaperNotes', () => {
   it('keeps known papers with words in them, and nothing else', () => {
      expect(parsePaperNotes({ papers_bill: ' Due Friday ', papers_history: '  ', other: 'x', papers_payslips: 5 })).toEqual({
         papers_bill: 'Due Friday'
      });
      for (const odd of [null, 'x', [], 3]) expect(parsePaperNotes(odd)).toEqual({});
      expect(parsePaperNotes({ papers_bill: 'a'.repeat(400) }).papers_bill).toHaveLength(300);
   });
});

describe('paperTakesNote', () => {
   it('only once something was sent: a note is never instead of the paper', () => {
      expect(paperTakesNote({ state: 'missing' })).toBe(false);
      for (const state of ['reading', 'not_enough', 'waiting_team', 'done'] as const) expect(paperTakesNote({ state })).toBe(true);
   });
   it('both languages have the words', () => {
      for (const k of ['addNote', 'editNote', 'saveNote', 'noteLabel', 'noteExample'] as const)
         expect(PAPERS_COPY.en[k] && PAPERS_COPY.fil[k]).toBeTruthy();
   });
});

describe('the team side', () => {
   it('the day is the day in Manila; odd rows are dropped', () => {
      expect(
         teamPaperNotes([
            { paper: 'papers_payslips', note: 'My pay was late', at: '2026-12-15T20:00:00+00:00' },
            { paper: 'other', note: 'x', at: '2026-12-15T20:00:00+00:00' },
            { paper: 'papers_bill', note: ' ', at: '2026-12-15T20:00:00+00:00' },
            { paper: 'papers_bill', note: 'x', at: 'soon' },
            null
         ])
      ).toEqual([{ paper: 'papers_payslips', note: 'My pay was late', at: '2026-12-16' }]);
      expect(teamPaperNotes(null)).toEqual([]);
   });
   it('every paper has a place: its own row, or under the rows', () => {
      const all = teamPaperNotes(PAPER_IDS.map((paper) => ({ paper, note: 'n', at: '2026-12-15T20:00:00Z' })));
      const shown = [...(['history', 'payslip', 'landing', 'bills', null] as const)].flatMap((k) => notesForRow(all, k));
      expect(shown.map((n) => n.paper).sort()).toEqual([...PAPER_IDS].sort());
      expect(notesForRow(undefined, 'bills')).toEqual([]);
   });
});
