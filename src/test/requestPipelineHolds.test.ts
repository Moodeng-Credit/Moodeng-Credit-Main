// A held request is never "On the board", whatever the hold is called (made-up people only).
import { describe, expect, it } from 'vitest';

import { pipelineRow } from '@/app/admin/requestPipeline';
import { FIXTURE_NOW, PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';

const SINCE = '2026-12-16T02:00:00Z';
// u-dan: approved, a request with no hold, on the board (sent before the papers rule: his papers are missing).
const row = (hold: string | null, hold_since: string | null = SINCE) => {
   const dan = PIPELINE_FIXTURES.find((x) => x.user_id === 'u-dan');
   if (!dan?.request) throw new Error('u-dan');
   return pipelineRow({ ...dan, request: { ...dan.request, amount: 20, hold, hold_since } }, FIXTURE_NOW);
};

describe('a held request', () => {
   it.each([
      ['awaiting_proof', 'papers', 'borrower'],
      ['awaiting_call', 'call', 'borrower'],
      ['no_show', 'call', 'borrower'],
      ['not_sent', 'our_check', 'us'],
      ['team_check', 'our_check', 'us'],
      ['over_cap', 'our_check', 'us'],
      ['rebooked', 'our_check', 'us'],
      ['id_payout_in_progress', 'our_check', 'us'],
      ['paid_scammer', 'our_check', 'us'],
      ['team_hidden', 'our_check', 'us'],
      ['risk_stop', 'our_check', 'us'],
      ['brand_new_hold', 'our_check', 'us'],
      [null, 'our_check', 'us']
   ])('%s: %s, %s', (hold, stage, whose) => {
      const r = row(hold);
      expect([r.stage, r.whose, r.since]).toEqual([stage, whose, SINCE]);
      expect(r.headline).not.toMatch(/^On the board/);
      expect(r.steps.find((s) => s.key === 'check')?.state).toBe('now');
      expect(r.steps.find((s) => s.key === 'board')?.state).toBe('todo');
   });

   it('says why, and offers no Approve where Approve would not lift the hold', () => {
      expect(row('team_hidden').headline).toBe(
         'Sent $20, off the board: our team hid it and they are not told, a person must remove it or put it back.'
      );
      expect(row('risk_stop').headline).toBe('Sent $20, off the board: our risk check says stop, a person must decide.');
      expect(row('brand_new_hold').headline).toBe('Sent $20, off the board: held (brand_new_hold), a person must look.');
      expect(row(null).headline).toBe('Sent $20, off the board: held (no reason saved), a person must look.');
      for (const h of ['rebooked', 'paid_scammer', 'team_hidden', 'risk_stop', 'brand_new_hold']) expect(row(h).approve).toBeNull();
   });
});

describe('marks the database writes without hiding the request (on_hold_since empty)', () => {
   it('booked a new call after missing one: lenders do see it, so it stays On the board', () => {
      expect(row('rebooked', null).stage).toBe('board');
      expect(row(null, null).stage).toBe('board');
   });
   it('being paid out by us: not waiting for a lender, and not called off the board', () => {
      const r = row('id_payout_in_progress', null);
      expect([r.stage, r.whose]).toEqual(['our_check', 'us']);
      expect(r.headline).toBe('Sent $20: a payout was started (Indonesia), check that it went out.');
      // The panel keeps "Pay this loan" for it, and for nothing else that is held.
      expect(r.paying).toBe(true);
      expect(row('team_hidden').paying).toBe(false);
   });
});
