import { describe, expect, it } from 'vitest';

import { holdsFor, parseGrowthHolds, rerunBlockedBy } from '@/app/admin/user/GrowthHoldsPanel';

// Made-up ids only.
describe('admin held-growth list (public.admin_growth_holds)', () => {
   it('reads the holds in the order given and drops rows without ids', () => {
      const parsed = parseGrowthHolds({
         deployed_at: '2026-12-01T03:00:00Z',
         backfill_done_at: null,
         holds: [
            { loan_id: 'l1', user_id: 'u1', reason: 'not_deployed', detail: null, created_at: '2026-12-01T02:00:00Z' },
            { loan_id: 2, user_id: 'u2' },
            { loan_id: 'l3', user_id: 'u3', reason: 'paused', detail: 'x', created_at: '2026-12-01T02:30:00Z' }
         ]
      });
      expect(parsed?.holds.map((hold) => hold.loan_id)).toEqual(['l1', 'l3']);
      expect(parsed?.backfill_done_at).toBeNull();
      expect(parseGrowthHolds(null)).toBeNull();
   });
   it("a person's page lists and re-runs only that person's loans; without a person, everyone's", () => {
      const holds = [
         { loan_id: 'l1', user_id: 'u1' },
         { loan_id: 'l2', user_id: 'u2' },
         { loan_id: 'l3', user_id: 'u1' }
      ];
      expect(holdsFor(holds, 'u1').map((hold) => hold.loan_id)).toEqual(['l1', 'l3']);
      expect(holdsFor(holds, 'u9')).toEqual([]);
      expect(holdsFor(holds)).toHaveLength(3);
   });
   it('offers "Re-run all" only once the deploy order is complete: stamp, then backfill', () => {
      expect(rerunBlockedBy({ deployed_at: null, backfill_done_at: null })).toContain('not switched on yet');
      expect(rerunBlockedBy({ deployed_at: '2026-12-01T03:00:00Z', backfill_done_at: null })).toContain('backfill first');
      expect(rerunBlockedBy({ deployed_at: '2026-12-01T03:00:00Z', backfill_done_at: '2026-12-01T03:05:00Z' })).toBeNull();
   });
});
