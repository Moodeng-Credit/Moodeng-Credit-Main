import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchAffiliateInvite, parsePayPerFriend } from '@/lib/affiliateInvite';
import { decideCreatorApplication } from '@/lib/creatorApplication';

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

// George, 2026-12-27: a new partner's pay is agreed with them, nobody gets $5 by itself.
describe('pay per friend is chosen, never a silent $5', () => {
   beforeEach(() => rpc.mockReset());

   it('reads what the team types', () => {
      expect(parsePayPerFriend('7')).toBe(7);
      expect(parsePayPerFriend(' $7.50 ')).toBe(7.5);
      for (const bad of ['', ' ', '0', '-5', '7.555', '1e2', '101', 'five', '5 usd']) expect(parsePayPerFriend(bad)).toBeNull();
      expect(parsePayPerFriend('0', { allowZero: true })).toBe(0);
      expect(parsePayPerFriend('', { allowZero: true })).toBeNull();
   });

   it('approving sends the chosen amount with the code', async () => {
      rpc.mockResolvedValue({ data: { partner_link: 'x' }, error: null });
      await decideCreatorApplication('id-1', 'approved', { code: 'MAYA', payout: 7.5 });
      expect(rpc).toHaveBeenCalledWith('admin_decide_creator_application', {
         p_id: 'id-1',
         p_decision: 'approved',
         p_code: 'MAYA',
         p_payout: 7.5
      });
   });

   it('the sign-up link shows the agreed amount, and none when it is not known', async () => {
      const row = { code: 'MAYA', label: 'Maya', claimed: false, mine: false };
      rpc.mockResolvedValueOnce({ data: { ...row, payout: 7.5 }, error: null });
      expect((await fetchAffiliateInvite('t'))?.payout).toBe(7.5);
      rpc.mockResolvedValueOnce({ data: { ...row, payout: 0 }, error: null });
      expect((await fetchAffiliateInvite('t'))?.payout).toBeNull();
      rpc.mockResolvedValueOnce({ data: row, error: null });
      expect((await fetchAffiliateInvite('t'))?.payout).toBeNull();
   });

   it('the database has no fixed amount for a new partner either', () => {
      const sql = readFileSync('supabase/migrations/20261227230000_partner_pay_chosen.sql', 'utf8');
      expect(sql).toContain("'person', p_payout)");
      expect(sql).not.toContain("'person', 5)");
   });
});
