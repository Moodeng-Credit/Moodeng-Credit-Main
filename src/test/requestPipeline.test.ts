import { describe, expect, it } from 'vitest';

import { currentStep, groupRows, howLong, pipelineRow, rowWords, sortRows, stageCounts } from '@/app/admin/requestPipeline';
import { FIXTURE_NOW, PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';

const row = (id: string) => {
   const f = PIPELINE_FIXTURES.find((x) => x.user_id === id);
   if (!f) throw new Error(id);
   return pipelineRow(f, FIXTURE_NOW);
};

describe('pipelineRow', () => {
   it('never sent, a paper missing: their move, stuck on Papers, Approve lets them send', () => {
      const r = row('u-ana');
      expect(r.stage).toBe('papers');
      expect(r.whose).toBe('borrower');
      expect(r.steps.find((s) => s.state === 'now')?.key).toBe('papers');
      expect(r.steps.find((s) => s.key === 'papers')?.words).toBe('Missing: Electric bill');
      expect(r.approve?.label).toBe('Approve: let them send without the rest');
      expect(r.canClose).toBe(true);
      expect(r.requestId).toBeNull();
   });

   it('sent and parked, they answered, our read failed: our move since they sent it back', () => {
      const r = row('u-bea');
      expect(r.stage).toBe('our_check');
      expect(r.whose).toBe('us');
      expect(r.since).toBe('2026-12-17T13:52:00Z');
      expect(r.steps.find((s) => s.state === 'now')?.key).toBe('check');
      expect(r.approve?.label).toBe('Approve: put it on the board');
      expect(r.requestId).toBe('L-bea');
      expect(r.canClose).toBe(false);
      expect(r.linkLines).toContain('Sent back Dec 17, 8:52 PM');
   });

   it('asked again and sent again: waiting for us, not "looked at"', () => {
      const bea = PIPELINE_FIXTURES.find((x) => x.user_id === 'u-bea');
      if (!bea?.link || !bea.request) throw new Error('u-bea');
      const looked = { ...bea.link, review: 'ask_again', reviewed_by: 'Team member', reviewed_at: '2026-01-14T02:00:00Z' };
      const of = (submitted_at: string, request = bea.request) =>
         pipelineRow({ ...bea, request, link: { ...looked, submitted_at } } as typeof bea, FIXTURE_NOW);
      const again = of('2026-01-15T03:00:00Z');
      expect([again.stage, again.whose, again.since]).toEqual(['our_check', 'us', '2026-01-15T03:00:00Z']);
      expect(again.headline).toContain('They sent it back Jan 15, 10:00 AM: nobody has looked');
      expect(again.linkLines.slice(-2)).toEqual(['Asked again: Team member Jan 14, 9:00 AM', 'Sent back Jan 15, 10:00 AM']);
      // The look came after their last send: looked at.
      expect(of('2026-01-13T03:00:00Z').headline).not.toContain('nobody has looked');
      // On the board the step does not say "Looked at" either.
      const board = of('2026-01-15T03:00:00Z', { ...bea.request, hold: null, hold_since: null });
      expect([board.stage, board.steps.find((x) => x.key === 'check')?.words]).toEqual(['board', 'Sent again Jan 15: nobody has looked']);
   });

   it('what the app did with the link by itself says so, and a person stays a person', () => {
      const bea = PIPELINE_FIXTURES.find((x) => x.user_id === 'u-bea');
      if (!bea?.link || !bea.request) throw new Error('u-bea');
      const linkBy = (reviewed_by: string, review = 'ok') =>
         pipelineRow(
            {
               ...bea,
               request: { ...bea.request, hold: null, hold_since: null },
               link: { ...bea.link, submitted_at: '2026-01-13T03:00:00Z', review, reviewed_by, reviewed_at: '2026-01-14T02:00:00Z' }
            } as typeof bea,
            FIXTURE_NOW
         );
      const last = (...args: Parameters<typeof linkBy>) => linkBy(...args).linkLines.at(-1);
      expect(last('Papers read clean')).toBe('Filled out correctly, closed by the app Jan 14, 9:00 AM');
      expect(last('Papers ask again', 'ask_again')).toBe('Something missing, the app asked again Jan 14, 9:00 AM');
      for (const by of ['Papers pass', 'Papers rule', 'Papers last check']) expect(last(by), by).toBe('Closed by the app Jan 14, 9:00 AM');
      expect(last('Team member')).toBe('Looked at, good: Team member Jan 14, 9:00 AM');
      const check = (by: string) => linkBy(by).steps.find((x) => x.key === 'check')?.words;
      expect(check('Papers read clean')).toBe('Filled out correctly, closed by the app Jan 14');
      expect(check('Papers rule')).toBe('Closed by the app Jan 14');
      expect(check('Team member')).toBe('Looked at Jan 14');
   });

   it('a little betting: off the board, our move, the row says how much, Approve puts it on the board', () => {
      const bea = PIPELINE_FIXTURES.find((x) => x.user_id === 'u-bea');
      if (!bea?.request) throw new Error('u-bea');
      const of = (check: object | null) =>
         pipelineRow({ ...bea, link: null, request: { ...bea.request!, hold: 'team_check', check } }, FIXTURE_NOW);
      const r = of({ bet_php: 100, bet_names: ['Test Bet'] });
      expect([r.stage, r.whose, r.canClose, r.requestId]).toEqual(['our_check', 'us', false, 'L-bea']);
      expect(r.headline).toContain('₱100 of betting (Test Bet): you decide');
      expect(r.approve?.label).toBe('Approve: put it on the board');
      expect([r.bet, rowWords(r)]).toEqual([true, 'A little betting, ₱100 in one paper: a person must decide']);
      expect(rowWords(of({ bet_php: 1200 }))).toBe('A lot of betting, ₱1,200 in one paper: a person must decide');
      expect(rowWords(of({ bet_open: 2 }))).toBe('Some betting: a person must decide');
      expect(of({ bet_open: 10 }).headline).toContain('betting, amount not read');
      expect(of({ bet_names: ['Test Bet'] }).headline).toContain('only money back from betting, no bets seen');
      expect(of(null).headline).toContain('you decide');
   });

   it('sent and parked, we asked and they have not answered: their move', () => {
      const r = row('u-cris');
      expect(r.stage).toBe('papers');
      expect(r.whose).toBe('borrower');
      expect(r.headline).toContain('Asked Dec 17, 7:33 PM, not opened');
      expect(r.steps.find((s) => s.key === 'papers')?.words).toBe('To fix or answer: Payslips');
   });

   it('stale rows stay: on the board since July, and a call since October', () => {
      expect(row('u-dan').stage).toBe('board');
      expect(row('u-dan').whose).toBe('lenders');
      expect(howLong(row('u-dan').since, FIXTURE_NOW)).toBe('5 months');
      expect(row('u-eli').stage).toBe('call');
      expect(row('u-eli').whose).toBe('borrower');
      expect(row('u-gil').whose).toBe('borrower');
      expect(row('u-bea').headline).toContain('Sent $14.90');
   });

   it('exits: funded, removed by the guard; a loan still out blocks a new one', () => {
      expect(row('u-fe').stage).toBe('funded');
      expect(row('u-hana').stage).toBe('removed');
      expect(row('u-hana').headline).toBe('Removed by the guard on Dec 16: Nothing sent in 24 hours.');
      expect(row('u-gil').stage).toBe('blocked');
      expect(row('u-gil').headline).toContain('Still owes $16.5');
      expect(row('u-gil').approve).toBeNull();
   });
});

describe('a paper held by a failed check', () => {
   const ivy = PIPELINE_FIXTURES.find((f) => f.user_id === 'u-ivy')!;
   it('says which check failed, and the loans on the payslip', () => {
      const r = pipelineRow(ivy, FIXTURE_NOW);
      expect([r.stage, r.whose]).toEqual(['our_check', 'us']);
      expect(r.headline).toContain(
         'A person must look: the name on it is CARLO M TORRES, not Ivy Santos Mercado; it is old: up to Nov 30, 2025'
      );
      expect(r.papers.find((p) => p.tone === 'wait')?.words).toContain('CARLO M TORRES');
      expect(r.checks.map((c) => c.words)).toEqual([
         'Loans on this payslip: ₱18,000 taken from the pay, ₱12,500 more due but not taken',
         'the name on it is CARLO M TORRES, not Ivy Santos Mercado; it is old: up to Nov 30, 2025'
      ]);
   });
   it('nothing is held: the failed check is still shown, the paper stays OK', () => {
      const r = pipelineRow({ ...ivy, papers: ivy.papers!.map((p) => ({ ...p, state: 'done' })) }, FIXTURE_NOW);
      expect(r.papers.every((p) => p.words === 'OK')).toBe(true);
      expect(r.checks).toHaveLength(2);
   });
   it('a paper the team already looked at is not listed as failed', () => {
      const r = pipelineRow({ ...ivy, checks: ivy.checks!.map((c) => ({ ...c, settled: true })) }, FIXTURE_NOW);
      expect(r.checks.map((c) => c.tone)).toEqual(['info']);
   });
});

describe('sortRows + stageCounts', () => {
   it('our move first, then theirs, oldest first; finished last', () => {
      const rows = sortRows(PIPELINE_FIXTURES.map((f) => pipelineRow(f, FIXTURE_NOW)));
      expect(rows.map((r) => r.userId)).toEqual([
         'u-gia',
         'u-ivy',
         'u-bea',
         'u-cris',
         'u-ana',
         'u-eli',
         'u-gil',
         'u-dan',
         'u-jun',
         'u-fe',
         'u-hana'
      ]);
      const c = stageCounts(rows);
      expect(c).toMatchObject({ our_check: 3, papers: 2, board: 1, blocked: 2, funded: 1, removed: 1, not_sent: 0, call: 1 });
   });
});

describe('groupRows + currentStep', () => {
   const rows = PIPELINE_FIXTURES.map((f) => pipelineRow(f, FIXTURE_NOW));
   it('ours first, then theirs, then the board; closed and finished ones folded at the end', () => {
      expect(groupRows(rows).map((g) => [g.key, g.folded, g.rows.map((r) => r.userId)])).toEqual([
         ['us', false, ['u-gia', 'u-ivy', 'u-bea']],
         ['borrower', false, ['u-cris', 'u-ana', 'u-eli']],
         ['board', false, ['u-dan']],
         ['blocked', true, ['u-gil', 'u-jun']],
         ['funded', true, ['u-fe']],
         ['removed', true, ['u-hana']]
      ]);
   });
   it('everyone is in exactly one list, and empty lists are left out', () => {
      expect(groupRows(rows).flatMap((g) => g.rows)).toHaveLength(rows.length);
      expect(groupRows([])).toEqual([]);
   });
   it('not approved yet is ours to decide, so it is never folded away', () => {
      const draft = PIPELINE_FIXTURES.find((f) => f.user_id === 'u-ana')!;
      expect(groupRows([pipelineRow({ ...draft, access: 'pending' }, FIXTURE_NOW)])[0]).toMatchObject({ key: 'us', folded: false });
   });
   it('a yes for a call is not "decide on their page": it waits for the call, and says so', () => {
      const ana = PIPELINE_FIXTURES.find((f) => f.user_id === 'u-ana')!;
      const line = 'Good fit since Dec 17, told to book a call, none booked.';
      const stuck = { stage: 'book_call', whose: 'them', blocker: 'call_not_booked', since: '2026-12-17T17:00:00Z', line };
      const r = pipelineRow({ ...ana, access: 'none', stuck }, FIXTURE_NOW);
      expect(r).toMatchObject({ stage: 'call', whose: 'borrower', since: stuck.since, headline: line, approve: null, canClose: false });
      expect(currentStep(r)).toMatchObject({ key: 'check', state: 'now', words: 'No call booked yet' });
      expect(rowWords(r)).toBe('No call booked yet');
      expect(groupRows([r])[0].key).toBe('borrower');
      // The call is over and nobody said yes or no: that one is ours.
      const done = pipelineRow(
         { ...ana, access: 'pending', stuck: { ...stuck, stage: 'call', whose: 'us', blocker: 'call_done_no_decision' } },
         FIXTURE_NOW
      );
      expect(done.whose).toBe('us');
      expect(rowWords(done)).toBe('Call done: yes or no?');
      // No yes yet, a rejected account, or the read failed: as before.
      const old = 'Not approved to borrow yet: decide on their page first.';
      expect(
         pipelineRow({ ...ana, access: 'none', stuck: { ...stuck, stage: 'decision', whose: 'us', blocker: 'team_decision' } }, FIXTURE_NOW)
            .headline
      ).toBe(old);
      expect(pipelineRow({ ...ana, access: 'none', stuck: null }, FIXTURE_NOW).headline).toBe(old);
      expect(pipelineRow({ ...ana, access: 'rejected', stuck }, FIXTURE_NOW).stage).toBe('blocked');
   });
   it('the step a row stands on: the stuck one, an exit first, none when funded', () => {
      expect(currentStep(row('u-ana'))?.words).toBe('Missing: Electric bill');
      expect(currentStep(row('u-hana'))?.state).toBe('bad');
      expect(currentStep(row('u-fe'))).toBeNull();
   });
   it('the line a row says: the stuck step, or the sentence when the step alone says too little', () => {
      expect(rowWords(row('u-ana'))).toBe('Missing: Electric bill');
      expect(rowWords(row('u-jun'))).toBe('Account rejected: they can’t borrow.');
      expect(rowWords(row('u-hana'))).toContain('Nothing sent in 24 hours');
      const ana = PIPELINE_FIXTURES.find((f) => f.user_id === 'u-ana')!;
      const allIn = { ...ana, papers: ana.papers!.map((p) => ({ ...p, state: 'done' })) };
      expect(rowWords(pipelineRow(allIn, FIXTURE_NOW))).toBe('Everything is in, but they didn’t tap Send.');
   });
});

describe('photos nobody checked for betting', () => {
   const ivy = PIPELINE_FIXTURES.find((f) => f.user_id === 'u-ivy')!;
   const open = [
      { paper: 'statement' as const, app: 'maya', sent_at: '2026-01-09T03:00:00Z', gambling_photos: 7, gambling_unchecked: 7, auto: false }
   ];
   it('come first in "What our checks found", and change nothing else about the row', () => {
      const [before, after] = [pipelineRow(ivy, FIXTURE_NOW), pipelineRow({ ...ivy, not_checked: open }, FIXTURE_NOW)];
      expect(after.checks[0]).toMatchObject({ label: 'Maya history, Jan 9', open: '7 of 7 photos not checked for betting' });
      expect(after.checks.slice(1)).toEqual(before.checks);
      expect({ ...after, checks: [] }).toEqual({ ...before, checks: [] });
   });
   it('a read of the checks that failed is said on the row', () => {
      expect(pipelineRow({ ...ivy, checks: undefined, checks_failed: true }, FIXTURE_NOW).checks.map((c) => c.open)).toEqual([
         'could not be loaded'
      ]);
   });
});
