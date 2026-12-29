import { describe, expect, it } from 'vitest';

import { historyAsk, type NeededPaper } from '@/app/admin/proof/stillNeeded';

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
