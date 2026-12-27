import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchAffiliateInvite, parsePayPerFriend } from '@/lib/affiliateInvite';
import { decideCreatorApplication } from '@/lib/creatorApplication';

type Row = { id: string; code: string; label: string | null; owner_user_id: string | null; payout_amount: number };

// A tiny made-up database: referral codes, applications, and the order things happened in.
const db = vi.hoisted(() => ({
   codes: [] as Row[],
   apps: [] as { id: string; status: string; referral_code: string | null }[],
   invite: null as Record<string, unknown> | null,
   log: [] as string[],
   saveError: null as Error | null
}));

vi.mock('@/lib/supabase/client', () => {
   const from = () => {
      let hit: Row | undefined;
      let write: (() => void) | null = null;
      const q = {
         select: () => q,
         eq: (col: 'id' | 'code', v: string) => {
            hit = db.codes.find((c) => c[col] === v);
            return q;
         },
         insert: (row: Omit<Row, 'id' | 'owner_user_id'>) => {
            write = () => {
               hit = { id: `c-${row.code}`, owner_user_id: null, ...row };
               db.codes.push(hit);
               db.log.push(`code ${row.code} $${row.payout_amount}`);
            };
            return q;
         },
         update: (patch: Partial<Row>) => {
            write = () => {
               Object.assign(hit!, patch);
               db.log.push(`pay ${hit!.code} $${patch.payout_amount}`);
            };
            return q;
         },
         maybeSingle: async () => ({ data: hit ?? null, error: null }),
         single: async () => {
            if (db.saveError) return { data: null, error: db.saveError };
            write?.();
            return { data: hit, error: null };
         }
      };
      return q;
   };
   const rpc = async (name: string, args: { p_decision?: string; p_code?: string | null }) => {
      if (name === 'admin_creator_applications') return { data: db.apps, error: null };
      if (name === 'affiliate_invite_info') return { data: db.invite, error: null };
      db.log.push(`${args.p_decision} ${args.p_code}`);
      return { data: { partner_link: 'https://moodeng.app/partner/t' }, error: null };
   };
   return { getSupabaseBrowserClient: () => ({ from, rpc }) };
});

const maya = (payout: number) => ({ code: 'MAYA', payout, label: 'Maya Example' });
const code = (over: Partial<Row>): Row => ({ id: 'c-MAYA', code: 'MAYA', label: null, owner_user_id: null, payout_amount: 5, ...over });

// George, 2026-12-27: a new partner's pay is agreed with them, nobody gets $5 by itself.
describe('pay per friend is chosen, never a silent $5', () => {
   beforeEach(() => {
      Object.assign(db, {
         codes: [],
         apps: [{ id: 'a1', status: 'pending', referral_code: null }],
         invite: null,
         log: [],
         saveError: null
      });
   });

   it('reads what the team types', () => {
      expect(parsePayPerFriend('7')).toBe(7);
      expect(parsePayPerFriend(' $7.50 ')).toBe(7.5);
      for (const bad of ['', ' ', '0', '-5', '7.555', '1e2', '101', 'five', '5 usd']) expect(parsePayPerFriend(bad)).toBeNull();
      expect(parsePayPerFriend('0', { allowZero: true })).toBe(0);
      expect(parsePayPerFriend('', { allowZero: true })).toBeNull();
   });

   it('saves the agreed pay on the code first, then approves', async () => {
      await decideCreatorApplication('a1', 'approved', maya(7.5));
      expect(db.log).toEqual(['code MAYA $7.5', 'approved MAYA']);
      expect(db.codes[0]).toMatchObject({ label: 'Maya Example', payout_amount: 7.5 });
   });

   it('does not approve without an amount, or when the pay could not be saved', async () => {
      await expect(decideCreatorApplication('a1', 'approved')).rejects.toThrow('Type the pay per friend first');
      db.saveError = new Error('offline');
      await expect(decideCreatorApplication('a1', 'approved', maya(7))).rejects.toThrow('offline');
      expect(db.log).toEqual([]);
   });

   it('never changes the pay on a code that is someone else’s', async () => {
      for (const taken of [code({ owner_user_id: 'u1', label: 'Maya Example' }), code({ label: 'Another Maya' }), code({ label: null })]) {
         db.codes = [taken];
         await expect(decideCreatorApplication('a1', 'approved', maya(9))).rejects.toThrow('already used');
      }
      // Same name, already given to them in another application (link not opened yet).
      db.codes = [code({ label: 'Maya Example', payout_amount: 7 })];
      db.apps.push({ id: 'a2', status: 'approved', referral_code: 'MAYA' });
      await expect(decideCreatorApplication('a1', 'approved', maya(9))).rejects.toThrow('already used');
      expect(db.codes[0]!.payout_amount).toBe(7);
      expect(db.log).toEqual([]);
   });

   it('a second try for the same person can correct the amount', async () => {
      db.codes = [code({ label: 'Maya Example', payout_amount: 6 })];
      await decideCreatorApplication('a1', 'approved', maya(8));
      expect(db.log).toEqual(['pay MAYA $8', 'approved MAYA']);
   });

   it('stops when a teammate already decided', async () => {
      db.apps[0]!.status = 'approved';
      await expect(decideCreatorApplication('a1', 'approved', maya(9))).rejects.toThrow('already decided');
      expect(db.log).toEqual([]);
   });

   it('rejecting needs no amount and makes no code', async () => {
      await decideCreatorApplication('a1', 'rejected');
      expect(db.log).toEqual(['rejected null']);
   });

   it('the sign-up link shows the agreed amount, and none when it is not known', async () => {
      const row = { code: 'MAYA', label: 'Maya', claimed: false, mine: false };
      db.invite = { ...row, payout: 7.5 };
      expect((await fetchAffiliateInvite('t'))?.payout).toBe(7.5);
      db.invite = { ...row, payout: 0 };
      expect((await fetchAffiliateInvite('t'))?.payout).toBeNull();
      db.invite = row;
      expect((await fetchAffiliateInvite('t'))?.payout).toBeNull();
   });
});
