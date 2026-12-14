import { describe, expect, it, vi } from 'vitest';

import { claimsAfterClaim, withUsableLimit } from '@/hooks/useLimitClaims';

import { afterClaimAnswer, getLimitClaimCardView } from '@/views/dashboard-v2/components/LimitClaimCard';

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

// Review 2026-11-30, S10: "New limit" on the claim card is the USABLE limit, the number the rest of the
// dashboard shows when the pace engine holds it lower than the stored limit. The tap reads public.my_pace
// again AFTER the claim and answers with that number (useClaimLimitIncrease); these are its pure parts.
describe('the claim answers with the usable (paced) limit', () => {
   const claimed = { claimed: 2, newLimit: 17, remaining: 0, waiting: null };
   const shown = (result: Parameters<typeof afterClaimAnswer>[1]) => {
      const memory = afterClaimAnswer({ claimedLimit: null, wait: null }, result);
      return getLimitClaimCardView({
         total: result?.remaining ?? 0,
         claimedLimit: memory.claimedLimit,
         wait: memory.wait,
         busy: false,
         failed: false,
         locale: 'en'
      });
   };
   it('the pace engine holds the usable limit lower: the card says that number, never the stored one', () => {
      expect(withUsableLimit(claimed, 15)).toEqual({ ...claimed, newLimit: 15 });
      expect(shown(withUsableLimit(claimed, 15))).toEqual({ kind: 'claimed', line: 'New limit: $15', rest: null });
   });
   it('not held lower (the fresh answer is the new limit itself): the new limit', () => {
      expect(shown(withUsableLimit(claimed, 17))).toEqual({ kind: 'claimed', line: 'New limit: $17', rest: null });
   });
   it('no pace answer (a failed read, an old database, nonsense): the limit the claim answered', () => {
      for (const pace of [null, undefined, Number.NaN, 0, -3]) expect(withUsableLimit(claimed, pace).newLimit).toBe(17);
   });
   it('the usable limit never reads higher than the limit the claim answered', () => {
      expect(withUsableLimit(claimed, 40).newLimit).toBe(17);
   });
   it('part claimed, the rest waiting: the usable limit, and the rest line stays', () => {
      const part = { claimed: 5, newLimit: 25, remaining: 5, waiting: 'ceiling' as const };
      expect(shown(withUsableLimit(part, 22))).toEqual({
         kind: 'claimed',
         line: 'New limit: $22',
         rest: 'The rest (+$5) is waiting for you.'
      });
   });
   it('nothing claimed (refused for now, or claimed elsewhere): nothing changes and no limit is shown', () => {
      const refused = { claimed: 0, newLimit: null, remaining: 2, waiting: 'overdue' as const };
      expect(withUsableLimit(refused, 15)).toBe(refused);
      expect(shown(withUsableLimit(refused, 15))).toMatchObject({ kind: 'waiting' });
   });
   it('the tap reads the usable limit AFTER the claim, fresh, and never from a cached answer (source check)', async () => {
      const { readFileSync } = await import('node:fs');
      const hook = readFileSync('src/hooks/useLimitClaims.ts', 'utf8');
      const tap = hook.slice(
         hook.indexOf("rpc('claim_limit_increase')"),
         hook.indexOf('retry: false', hook.indexOf("rpc('claim_limit_increase')"))
      );
      expect(tap).toMatch(
         /parseClaimResult\(data\)[\s\S]*fetchQuery\(\{ \.\.\.paceQueryOptions\(true\), staleTime: 0 \}\)[\s\S]*withUsableLimit\(result, pace\?\.limit\)/
      );
      // The card itself no longer works the number out (it used to read a cached my_pace answer).
      expect(readFileSync('src/views/dashboard-v2/components/LimitClaimCard.tsx', 'utf8')).not.toMatch(/usePace|capUsableLimit/);
   });
});

// raise_needs_proof (migration 20261214130000): what the server says about their income proof stays on the card.
describe('income proof after a Claim tap', () => {
   it('refused for proof: the raise and the proof word stay', () => {
      expect(claimsAfterClaim({ total: 2, sureWaiting: false }, { claimed: 0, newLimit: null, remaining: 2, waiting: 'proof', proof: 'send' })).toEqual({
         total: 2,
         sureWaiting: false,
         proof: 'send'
      });
      expect(claimsAfterClaim({ total: 2, sureWaiting: false }, { claimed: 0, newLimit: null, remaining: 2, waiting: 'proof' })?.proof).toBe('send');
   });
   it('something landed: the proof word is gone (the server let it through)', () => {
      expect(
         claimsAfterClaim({ total: 2, sureWaiting: false, proof: 'send' }, { claimed: 1, newLimit: 16, remaining: 1, waiting: 'ceiling' })
      ).toEqual({ total: 1, sureWaiting: false });
   });
   it('another refusal: what was known about proof stays', () => {
      expect(
         claimsAfterClaim({ total: 2, sureWaiting: false, proof: 'checking' }, { claimed: 0, newLimit: null, remaining: 2, waiting: 'hold' })
      ).toEqual({ total: 2, sureWaiting: false, proof: 'checking' });
   });
});
