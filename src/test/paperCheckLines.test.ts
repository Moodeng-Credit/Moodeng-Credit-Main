import { describe, expect, it } from 'vitest';

import {
   APPROVE_ANYWAY,
   approveWarnings,
   checkLines,
   type NotChecked,
   type PaperCheck,
   withPaperChecks
} from '@/app/admin/paperCheckLines';

import { bettingView, type MarkedFile } from '../../supabase/functions/_shared/photoGambling';

// Everyone here is made up. The files are the same ones supabase/tests/approve_card_not_checked.test.sql saves, so the
// numbers SQL counts (app_private.paper_not_checked) and the ones photoGambling.bettingView counts are checked against
// the same lines: 5/5, 3/3 with a late find, nothing, 1/1.
const photo = (n: number, extra: Partial<MarkedFile> = {}): MarkedFile => ({ path: `u/statement-${n}.jpg`, mime: 'image/jpeg', ...extra });
const FILES: Record<string, MarkedFile[]> = {
   // Ana Reyes: seven Maya screenshots from before the line-by-line read. No mark on any.
   unread7: [1, 2, 3, 4, 5, 6, 7].map((n) => photo(n)),
   // Bea Cruz: a late read went through two of three and left a name on one.
   lateFind: [
      photo(1, { gambling: { ok: true } }),
      photo(2, { gambling: { ok: true, names: ['Lucky Spin'], ai: ['Perya Go'] } }),
      photo(3)
   ],
   // Cris Dela Paz: every photo read, nothing on them.
   allChecked: [photo(1, { gambling: { ok: true } }), photo(2, { gambling: { ok: true } })],
   // Dan Uy: a selfie sent by mistake and a file that never arrived are not part of the history; one real photo is open.
   notCounted: [photo(1, { problem: 'wrong_doc' }), photo(2, { problem: 'upload_failed' }), photo(3, { problem: 'unreadable' }), photo(4)]
};
/** What SQL sends for a statement: bettingView's numbers under statement_facts' names; no row when nothing is open. */
const statement = (files: MarkedFile[], o: Partial<NotChecked> = {}): NotChecked[] => {
   const v = bettingView({ files, bet_names: [] });
   if (!v.unchecked && !v.maybe.length) return [];
   return [
      {
         paper: 'statement',
         app: 'maya',
         sent_at: '2026-01-09T03:00:00Z',
         ...(v.photos ? { gambling_photos: v.photos } : {}),
         ...(v.unchecked ? { gambling_unchecked: v.unchecked, auto: true } : {}),
         ...(v.maybe.length ? { gambling_ai: v.maybe } : {}),
         ...o
      }
   ];
};
const payslipLoans: PaperCheck = {
   type: 'payslip',
   sent_at: '2026-01-15T04:00:00Z',
   doc: 'd-1',
   settled: false,
   checks: { v: 1, hold: [], name: { on: 'ANA REYES', id: 'Ana Reyes', level: 'same' }, loans: { taken: 1200, not_taken: 0, lines: [] } }
};

describe('what nobody checked, in "What our checks found"', () => {
   it('seven history photos nobody read for betting: one amber line that says what to do', () => {
      expect(checkLines({ not_checked: statement(FILES.unread7) })).toEqual([
         {
            label: 'Maya history, Jan 9',
            words: '7 of 7 photos not checked for betting yet. Open the photos and look, or wait: our reader tries them again by itself, which can take up to a day.',
            tone: 'wait',
            open: '7 of 7 photos not checked for betting yet'
         }
      ]);
   });

   it('the half-hourly read gave up (4 tries, a scanned PDF): never "wait", a person opens them', () => {
      const [line] = checkLines({ not_checked: statement(FILES.unread7, { auto: false }) });
      expect(line.words).toBe('7 of 7 photos not checked for betting. Our reader will not read them by itself. Open the photos and look.');
      expect(line.open).toBe('7 of 7 photos not checked for betting');
   });

   it('a history they have not sent yet: read once they send it, so never "will not"', () => {
      const [line] = checkLines({ not_checked: statement(FILES.unread7, { auto: false, unsent: true }) });
      expect(line.words).toBe(
         '7 of 7 photos not checked for betting yet. They have not sent this history yet: our reader tries the photos after they do. Open the photos and look.'
      );
      expect(line.open).toBe('7 of 7 photos not checked for betting yet');
   });

   it('papers of one day with the same words: one line that says how many', () => {
      const paper = { paper: 'income' as const, sent_at: '2026-01-20T03:00:00Z', unread: true, auto: false };
      const lines = checkLines({ not_checked: [paper, paper, paper, { ...paper, sent_at: '2026-01-19T03:00:00Z' }] });
      expect(lines.map((l) => l.label)).toEqual(['Proof of income, Jan 20 (3 papers)', 'Proof of income, Jan 19']);
      expect(approveWarnings(lines)[0]).toBe('Proof of income, Jan 20 (3 papers): our AI could not read it');
   });

   it('a history on a proof link: never read, read in part, or a name to look at', () => {
      const link = { paper: 'link' as const, asked: 'GCash or Maya history', sent_at: '2026-01-03T03:00:00Z' };
      const lines = (o: Partial<NotChecked>) => checkLines({ not_checked: [{ ...link, ...o }] }).map((l) => [l.label, l.words, l.open]);
      const label = 'GCash or Maya history (proof link), Jan 3';
      expect(lines({ history_files: 4 })).toEqual([
         [label, '4 files not checked for betting. Open the files on the proof link and look.', '4 files not checked for betting']
      ]);
      expect(lines({ part: 'a file is too big', gambling_ai: ['Lucky Spin'] })).toEqual([
         [
            label,
            'Not everything was checked for betting: a file is too big. Open the files on the proof link and look.',
            'not everything was checked for betting'
         ],
         [label, 'May be betting, please look: Lucky Spin', 'may be betting, please look: Lucky Spin']
      ]);
      // No name is left out without saying so.
      expect(lines({ gambling_ai: ['A', 'B', 'C', 'D'] })[0][1]).toBe('May be betting, please look: A, B, C, D');
      expect(lines({ gambling_ai: [...'ABCDEFGHIJ'] })[0][1]).toBe('May be betting, please look: A, B, C, D, E, F, G, H and 2 more');
      expect(lines({ asked: null, history_files: 1 })[0][0]).toBe('Money history (proof link), Jan 3');
   });

   it('a late read found a name: "may be betting, please look", amber, never red', () => {
      const lines = checkLines({ not_checked: statement(FILES.lateFind, { app: 'gcash', sent_at: '2026-01-20T03:00:00Z' }) });
      expect(lines.map((l) => `${l.label}: ${l.words}`)).toEqual([
         'GCash history, Jan 20: 1 of 3 photos not checked for betting yet. Open the photos and look, or wait: our reader tries them again by itself, which can take up to a day.',
         'GCash history, Jan 20: May be betting, please look: Perya Go, Lucky Spin'
      ]);
      expect(lines.every((l) => l.tone === 'wait')).toBe(true);
   });

   it('every photo read and nothing on them: no line', () => {
      expect(statement(FILES.allChecked)).toEqual([]);
      expect(checkLines({ not_checked: statement(FILES.allChecked) })).toEqual([]);
      // Also when a row with nothing open arrives anyway.
      expect(
         checkLines({ not_checked: [{ paper: 'statement', app: 'maya', sent_at: '2026-01-09T03:00:00Z', gambling_photos: 2 }] })
      ).toEqual([]);
   });

   it('a wrong file, one that never arrived and one too blurred to read are not photos of the history', () => {
      const [line, ...rest] = checkLines({ not_checked: statement(FILES.notCounted) });
      expect(rest).toEqual([]);
      expect(line.open).toBe('1 photo not checked for betting yet');
   });

   it('a proof of income: the read’s own words, photos not read before a name that may be betting', () => {
      const lines = checkLines({
         not_checked: [
            {
               paper: 'income',
               type: 'gcash_history',
               sent_at: '2026-01-21T03:00:00Z',
               doc: 'd-2',
               notes: [
                  { code: 'gambling_maybe', detail: '🎰 May be betting, not on our list: Perya Go. Please look at the photos.' },
                  {
                     code: 'gambling_not_checked',
                     detail:
                        'The photos couldn’t be checked for gambling (our check failed, nothing the borrower did). Please look at them yourself.'
                  }
               ]
            }
         ]
      });
      expect(lines.map((l) => [l.label, l.words, l.open])).toEqual([
         [
            'GCash history, Jan 21',
            'The photos couldn’t be checked for gambling (our check failed, nothing the borrower did). Please look at them yourself.',
            'not checked for betting'
         ],
         ['GCash history, Jan 21', 'May be betting, not on our list: Perya Go. Please look at the photos.', 'may be betting, please look']
      ]);
   });

   it('a paper our AI could not read at all is never left out as if it were fine', () => {
      const unread: NotChecked = { paper: 'income', sent_at: '2026-01-19T03:00:00Z', doc: 'd-3', unread: true, auto: false };
      expect(checkLines({ not_checked: [unread] })).toEqual([
         {
            label: 'Proof of income, Jan 19',
            words: 'Our AI could not read it. Open it and look.',
            tone: 'wait',
            open: 'our AI could not read it'
         }
      ]);
      expect(checkLines({ not_checked: [{ ...unread, type: 'payslip', auto: true }] })[0]).toMatchObject({
         label: 'Payslip, Jan 19',
         words: 'Not read yet: our AI will try again by itself. Open it and look, or wait.'
      });
   });

   it('a paper still being read, one that stopped, and one that stopped for good', () => {
      const income = (o: Partial<NotChecked>) =>
         checkLines({ not_checked: [{ paper: 'income', sent_at: '2026-01-09T03:00:00Z', unread: true, ...o }] })[0];
      expect(income({ state: 'reading', auto: true })).toMatchObject({
         label: 'Proof of income, Jan 9',
         open: 'not read yet',
         tone: 'wait'
      });
      expect(income({ state: 'reading' }).words).toContain('reading it now');
      expect(income({ state: 'stopped', auto: true }).words).toBe(
         'Not read yet: our AI will try again by itself. Open it and look, or wait.'
      );
      expect(income({ state: 'stopped', auto: false }).words).toBe(
         'Nobody has read it yet, and our AI will not try again by itself. Open it and look.'
      );
   });

   it('pages of a PDF nobody read, and photos from the sign-up interview', () => {
      const sent_at = '2026-01-09T03:00:00Z';
      expect(approveWarnings(checkLines({ not_checked: [{ paper: 'statement', app: 'maya', sent_at, pages_unread: true }] }))).toEqual([
         'Maya history, Jan 9: some pages of the PDF were not checked for betting'
      ]);
      const interview = (o: Partial<NotChecked>) => checkLines({ not_checked: [{ paper: 'interview', sent_at, ...o }] })[0];
      expect(interview({ photos: 2 }).words).toBe('2 photos not checked for betting. Open the photos and look.');
      // The first read did compare the rows with our list: not "nobody read it".
      expect(interview({ photos: 1, rows_checked: true })).toMatchObject({
         label: 'Money history from the sign-up interview, Jan 9',
         words: '1 photo not checked line by line for betting. Our first read only looked for the names on our list. Open the photos and look.'
      });
   });

   it('they come first, above the papers that are fine', () => {
      const lines = checkLines({ checks: [payslipLoans], not_checked: statement(FILES.unread7) });
      expect(lines.map((l) => l.label)).toEqual(['Maya history, Jan 9', 'Payslip, Jan 15']);
      expect(lines[1]).toEqual({ label: 'Payslip, Jan 15', words: 'Loans on this payslip: ₱1,200 taken from the pay', tone: 'info' });
   });

   it('without the new facts the list is what it was', () => {
      expect(checkLines({ checks: [payslipLoans] })).toEqual([
         { label: 'Payslip, Jan 15', words: 'Loans on this payslip: ₱1,200 taken from the pay', tone: 'info' }
      ]);
      expect(checkLines(null)).toEqual([]);
      expect(checkLines({})).toEqual([]);
   });
});

describe('the Approve step says it again', () => {
   it('one short line per paper nobody checked, and the question; nothing when all is checked', () => {
      const lines = checkLines({
         checks: [payslipLoans],
         not_checked: [...statement(FILES.unread7), ...statement(FILES.lateFind, { app: 'gcash', sent_at: '2026-01-20T03:00:00Z' })]
      });
      expect(approveWarnings(lines)).toEqual([
         'Maya history, Jan 9: 7 of 7 photos not checked for betting yet',
         'GCash history, Jan 20: 1 of 3 photos not checked for betting yet',
         'GCash history, Jan 20: may be betting, please look: Perya Go, Lucky Spin'
      ]);
      expect(APPROVE_ANYWAY).toBe('Approve anyway?');
      expect(approveWarnings(checkLines({ checks: [payslipLoans] }))).toEqual([]);
   });
});

describe('one read of admin_paper_checks, put on each person', () => {
   const load = { people: { 'u-ana': [payslipLoans] }, not_checked: { 'u-bea': statement(FILES.unread7) } };
   it('each person gets their own part, and nothing they do not have', () => {
      expect(withPaperChecks({ id: 1 }, 'u-ana', load)).toEqual({ id: 1, checks: [payslipLoans] });
      expect(withPaperChecks({ id: 2 }, 'u-bea', load)).toEqual({ id: 2, not_checked: load.not_checked['u-bea'] });
      expect(withPaperChecks({ id: 3 }, 'u-cris', load)).toEqual({ id: 3 });
   });
   it('a read that failed is said on the card and at the yes: an empty list is not an all-clear', () => {
      const facts = withPaperChecks({}, 'u-ana', { people: {}, not_checked: {}, failed: true });
      const lines = checkLines(facts);
      expect(lines).toEqual([
         {
            label: 'Our checks',
            words: 'Could not be loaded just now. Load the page again before you approve.',
            tone: 'wait',
            open: 'could not be loaded'
         }
      ]);
      expect(approveWarnings(lines)).toEqual(['Our checks: could not be loaded']);
   });

   it('a paper that may not be real comes first, in red, and is said again at Approve', () => {
      const name = { on: null, ok: null };
      const paper = (checks: object) =>
         ({
            type: 'payslip',
            sent_at: '2026-11-27T03:00:00Z',
            doc: 'd',
            settled: false,
            checks: { v: 1, name, ...checks }
         }) as unknown as PaperCheck;
      const address = 'The address on it is an example, like in a template: “123 Main Street”. Check that the company on it is real.';
      const facts = {
         not_checked: statement(FILES.unread7),
         checks: [paper({ hold: ['no_name'] }), paper({ hold: ['made_up'], made_up: [address] })]
      };
      const lines = checkLines(facts);
      expect(lines.map((l) => l.red ?? false)).toEqual([true, false, false]);
      expect(lines[0].words).toContain('123 Main Street');
      expect(approveWarnings(lines)[0]).toContain('🔴 Payslip, Nov 27: the address on it is an example');
      expect(approveWarnings(lines)).toHaveLength(2);
      // The team looked at it already: gone. Saved by an editing app only: a person looks, but not red.
      expect(checkLines({ checks: [{ ...facts.checks[1], settled: true }] })).toEqual([]);
      expect(checkLines({ checks: [paper({ hold: ['edited'], made_with: 'saved by Photoshop' })] })[0].red).toBeUndefined();
      expect(checkLines({ checks: [paper({ hold: ['edited'], made_with: 'labelled as AI-made' })] })[0].red).toBe(true);
   });
});
