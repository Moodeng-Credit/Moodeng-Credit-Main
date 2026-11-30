import { describe, expect, it, vi } from 'vitest';

import { claimsAfterClaim } from '@/hooks/useLimitClaims';

// What the card shows as waiting right after the server answered a "Claim" tap. A raise the server refused
// for now (or only partly put on the limit) must never vanish from the screen. Made-up numbers.
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }));

describe('what is waiting after a Claim tap', () => {
   const before = { total: 2, sureWaiting: true };
   it('everything claimed: nothing waits', () => {
      expect(claimsAfterClaim(before, { claimed: 2, newLimit: 17, remaining: 0, waiting: null })).toEqual({ total: 0, sureWaiting: false });
   });
   it('refused for now (overdue or a hold): the whole raise still waits', () => {
      for (const waiting of ['overdue', 'hold'] as const) {
         expect(claimsAfterClaim(before, { claimed: 0, newLimit: null, remaining: 2, waiting })).toEqual({ total: 2, sureWaiting: true });
      }
   });
   it('only part fitted: the rest still waits', () => {
      expect(claimsAfterClaim({ total: 10, sureWaiting: false }, { claimed: 5, newLimit: 25, remaining: 5, waiting: 'ceiling' })).toEqual({
         total: 5,
         sureWaiting: false
      });
   });
   it('an answer that cannot be read changes nothing (the fresh read decides)', () => {
      expect(claimsAfterClaim(before, null)).toBe(before);
      expect(claimsAfterClaim(undefined, null)).toBeUndefined();
   });
   it('no earlier answer in the cache: what the server says waits is shown', () => {
      expect(claimsAfterClaim(undefined, { claimed: 0, newLimit: null, remaining: 3, waiting: 'hold' })).toEqual({
         total: 3,
         sureWaiting: false
      });
   });
});
