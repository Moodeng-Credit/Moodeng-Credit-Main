import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { historyAsk, missingLine, type NeededPaper, parseStillNeeded } from '@/app/admin/proof/stillNeeded';
import { EARN_TYPES } from '@/app/documents/incomeDocKinds';

// The sentence that asks for the missing days of a history is written in two places: the team's link form
// (src/app/admin/proof/stillNeeded.ts) and the app's own "Ask again" (supabase/functions/_shared/stillNeeded.ts).
// A borrower must read the same words from both, so the two are compared here. Same idea as docMeaningSync.test.ts.
const r = (from: string, to = from) => ({ from, to });
const paper = (over: Partial<NeededPaper>): NeededPaper => ({
   id: 'papers_history',
   label: 'Two months of GCash or bank history',
   done: false,
   account: 'bank',
   have: [],
   missing: [],
   asked: 0,
   waits: false,
   ...over
});
const FOUR = [r('2026-03-02', '2026-03-05'), r('2026-03-09'), r('2026-03-14', '2026-03-20'), r('2026-04-01', '2026-04-03')];
const CASES: Array<[string, Partial<NeededPaper>]> = [
   [
      'two stretches held, two missing',
      { have: [r('2026-03-10', '2026-03-28'), r('2026-04-10')], missing: [r('2026-02-10', '2026-03-09'), r('2026-03-29', '2026-04-09')] }
   ],
   ['a wallet, one day missing', { account: 'gcash', have: [r('2026-03-01', '2026-03-30')], missing: [r('2026-03-31')] }],
   [
      'three and three',
      {
         account: 'maya',
         have: FOUR.slice(0, 3),
         missing: [r('2026-02-01', '2026-02-27'), r('2026-03-06', '2026-03-08'), r('2026-03-10', '2026-03-13')]
      }
   ],
   ['the account is not known', { account: null, have: [r('2026-03-10', '2026-03-28')], missing: [r('2026-02-10', '2026-03-09')] }],
   ['nothing held yet', { account: null, missing: [r('2026-02-10', '2026-04-09')] }],
   ['four stretches missing', { have: [r('2026-02-10', '2026-03-01')], missing: FOUR }],
   ['four stretches held', { account: 'gcash', have: FOUR, missing: [r('2026-02-10', '2026-03-01')] }],
   [
      'four and four',
      { have: FOUR, missing: FOUR.map((x) => ({ from: x.from.replace('2026', '2025'), to: x.to.replace('2026', '2025') })) }
   ],
   ['a stretch over the new year', { have: [r('2025-12-20', '2026-01-04')], missing: [r('2025-11-06', '2025-12-19')] }]
];

describe('the sentence for the missing days of a history: team form and server agree', () => {
   it.each(CASES)('%s', async (_name, over) => {
      const server = await import('../../supabase/functions/_shared/stillNeeded.ts');
      const p = paper(over);
      const said = historyAsk(p);
      expect(said.length).toBeGreaterThan(20);
      expect(server.historyAsk({ papers: [p], asks: [] } as never)?.en).toBe(said);
   });
});

describe('whose turn it is, the one thing to fix and the unread file: both readers take them the same way', () => {
   const RECEIVED = { at: '2026-04-08T13:32:00Z', door: 'documents', files: 2, ref: 'r1', unsure: true };
   const row = { id: 'papers_history', label: 'One month', done: false, state: 'waiting_team', have: [], missing: [], asked: 0 };
   const both = async (over: Record<string, unknown>) => {
      const server = await import('../../supabase/functions/_shared/stillNeeded.ts');
      const raw = { papers: [{ ...row, ...over }], asks: [] };
      return [parseStillNeeded(raw)?.papers[0], server.parseStillNeeded(raw)?.papers[0]];
   };
   it('sent by the database', async () => {
      for (const p of await both({ wait: 'claude', code: 'cut_off', received: RECEIVED }))
         expect(p).toMatchObject({ wait: 'claude', code: 'cut_off', received: RECEIVED });
   });
   it('the team reads that a file came in which may be it', () => {
      const line = (over: Partial<NeededPaper>, now = '2026-04-08T15:59:00Z') =>
         missingLine(paper({ id: 'papers_payslips', label: 'Payslips', ...over }), new Date(now));
      expect(line({})).toBe('Payslips');
      expect(line({ received: RECEIVED })).toBe(
         'Payslips. A file came in by the Documents page at 21:32 and is not read yet. It may be this paper.'
      );
      expect(line({ received: { ...RECEIVED, door: 'messenger_file' } })).toContain('by Messenger at');
      // Midnight in Manila, not on the server or on the laptop.
      expect(line({ received: RECEIVED }, '2026-04-08T16:01:00Z')).toContain('by the Documents page yesterday at 21:32 and');
      expect(line({ received: RECEIVED }, '2026-04-09T16:01:00Z')).toContain('by the Documents page on 8 Apr at 21:32 and');
      expect(line({ received: { ...RECEIVED, door: 'new door' } })).toBe('Payslips');
   });
   it('an older database, or a shape we do not know: the row still counts, without them', async () => {
      for (const over of [{}, { wait: null, code: 7, received: { door: 'form' } }])
         for (const p of await both(over)) {
            expect(p?.id).toBe('papers_history');
            for (const key of ['wait', 'code', 'received']) expect(p).not.toHaveProperty(key);
         }
   });
});

// app_private.papers_received reads what they picked on the Documents page out of the note, by its title. A title that
// is renamed or new must be sorted there too, or that file counts as "can be any paper".
it('the database knows every kind the Documents page offers', () => {
   const dir = 'supabase/migrations';
   const sql = readdirSync(dir)
      .sort()
      .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
      .filter((s) => s.includes('create or replace function app_private.papers_received('))
      .pop();
   // Can be a statement or their earnings: any paper, on purpose.
   const either = ['PayPal, Wise or Payoneer'];
   const titles = [...new Set(EARN_TYPES.flatMap((e) => e.kinds.map((k) => k.title)))].filter((t) => !either.includes(t));
   expect(titles.length).toBeGreaterThan(5);
   for (const t of titles) expect(sql).toContain(`'${t}'`);
});
