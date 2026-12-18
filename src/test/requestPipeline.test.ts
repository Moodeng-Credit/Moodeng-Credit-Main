import { describe, expect, it } from 'vitest';

import { howLong, pipelineRow, sortRows, stageCounts } from '@/app/admin/requestPipeline';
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
      expect(r.since).toBe('2026-12-17T15:44:00Z');
      expect(r.steps.find((s) => s.state === 'now')?.key).toBe('check');
      expect(r.approve?.label).toBe('Approve: put it on the board');
      expect(r.requestId).toBe('L-bea');
      expect(r.canClose).toBe(false);
      expect(r.linkLines).toContain('Sent back Dec 17, 10:44 PM');
   });

   it('sent and parked, we asked and they have not answered: their move', () => {
      const r = row('u-cris');
      expect(r.stage).toBe('papers');
      expect(r.whose).toBe('borrower');
      expect(r.headline).toContain('Asked Dec 17, 10:04 PM, not opened');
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
      expect(rows.map((r) => r.userId)).toEqual(['u-ivy', 'u-bea', 'u-cris', 'u-ana', 'u-eli', 'u-gil', 'u-dan', 'u-fe', 'u-hana']);
      const c = stageCounts(rows);
      expect(c).toMatchObject({ our_check: 2, papers: 2, board: 1, blocked: 1, funded: 1, removed: 1, not_sent: 0, call: 1 });
   });
});
