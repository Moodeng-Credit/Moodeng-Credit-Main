import { describe, expect, it } from 'vitest';

import {
   affiliateMilestones,
   type AffiliateReferral,
   affiliateTotals,
   friendChecks,
   newPayments,
   nextAffiliatePayday,
   parseAffiliateDashboard,
   referralStage,
   referralStep,
   repaidFriends,
   splitCodes
} from '@/lib/affiliateDashboard';

const base: AffiliateReferral = {
   first_name: 'Ana',
   code: 'BELLE',
   joined_at: '2026-10-01T00:00:00Z',
   borrowed: false,
   repaid: false,
   payout_amount: 10,
   payout_status: null,
   paid_at: null
};

describe('affiliate dashboard', () => {
   it('walks a referral through signed up → borrowed → owed → paid', () => {
      expect(referralStage(base)).toBe('signed_up');
      expect(referralStage({ ...base, borrowed: true })).toBe('borrowed');
      expect(referralStage({ ...base, borrowed: true, repaid: true, payout_status: 'unpaid' })).toBe('owed');
      expect(referralStage({ ...base, borrowed: true, repaid: true, payout_status: 'paid' })).toBe('paid');
   });

   it('owes only repaid-but-unpaid friends, at each payout row’s own rate', () => {
      const totals = affiliateTotals([
         base,
         { ...base, borrowed: true },
         { ...base, borrowed: true, repaid: true, payout_status: 'unpaid', payout_amount: 5 },
         { ...base, borrowed: true, repaid: true, payout_status: 'paid' }
      ]);
      expect(totals).toEqual({ signedUp: 4, borrowed: 3, repaid: 2, earned: 15, paid: 10, owed: 5, pending: 10 });
   });

   it('tracks claimed friends without ever owing money for them', () => {
      const claimed = { ...base, claimed: true, payout_amount: 0 };
      expect(referralStage({ ...claimed, borrowed: true, repaid: true })).toBe('repaid');
      expect(referralStage({ ...claimed, borrowed: true })).toBe('borrowed');
      const totals = affiliateTotals([
         { ...claimed, borrowed: true, repaid: true },
         { ...claimed, borrowed: true }
      ]);
      expect(totals).toEqual({ signedUp: 2, borrowed: 2, repaid: 1, earned: 0, paid: 0, owed: 0, pending: 0 });
   });

   it('shows the most-used code big and tucks the rest away', () => {
      const codes = [
         { code: 'UNUSED', boost_amount: 0, payout_amount: 10, is_active: true },
         { code: 'USED', boost_amount: 0, payout_amount: 10, is_active: true }
      ];
      const { main, others } = splitCodes(codes, [
         { ...base, code: 'USED' },
         { ...base, code: 'UNUSED', claimed: true }
      ]);
      expect(main?.code).toBe('USED');
      expect(others.map((c) => c.code)).toEqual(['UNUSED']);
      expect(splitCodes([], []).main).toBeNull();
   });

   it('puts each friend on step 1–4: signed up → approved/rejected → has a loan → repaid', () => {
      expect(referralStep(base)).toBe(1);
      expect(referralStep({ ...base, access: 'pending' })).toBe(1);
      expect(referralStep({ ...base, access: 'approved' })).toBe(2);
      expect(referralStep({ ...base, access: 'rejected' })).toBe(2);
      expect(referralStep({ ...base, access: 'approved', borrowed: true })).toBe(3);
      expect(referralStep({ ...base, borrowed: true, repaid: true })).toBe(4);
   });

   it('shows the team’s call before the first loan', () => {
      expect(referralStage({ ...base, access: 'none' })).toBe('signed_up');
      expect(referralStage({ ...base, access: 'pending' })).toBe('checking');
      expect(referralStage({ ...base, access: 'approved' })).toBe('approved');
      expect(referralStage({ ...base, access: 'rejected' })).toBe('rejected');
      // A loan already taken outranks a later status change.
      expect(referralStage({ ...base, access: 'rejected', borrowed: true })).toBe('borrowed');
   });

   it('counts milestones from code friends who repaid, never claimed ones', () => {
      const m = affiliateMilestones(
         repaidFriends([
            { ...base, repaid: true },
            { ...base, repaid: true, claimed: true }
         ])
      );
      expect(m[0]).toMatchObject({ goal: 1, progress: 1, done: true });
      expect(m[1]).toMatchObject({ goal: 3, progress: 1, done: false });
   });

   it('pops up only money sent after the last one seen (14 days on a first visit)', () => {
      const now = Date.parse('2026-11-14T00:00:00Z');
      const list = ['2026-11-13T00:00:00Z', '2026-11-12T00:00:00Z', '2026-10-01T00:00:00Z'].map((sent_at) => ({
         amount: 10,
         tx_hash: null,
         sent_at
      }));
      expect(newPayments(list, null, now)).toEqual({ amount: 20, latest: '2026-11-13T00:00:00Z' });
      expect(newPayments(list, '2026-11-13T00:00:00Z', now)).toEqual({ amount: 0, latest: null });
   });

   it('shows documents then call status for friends not approved yet', () => {
      const now = new Date('2026-11-19T12:00:00Z');
      const labels = (r: AffiliateReferral) => friendChecks(r, now).checks.map((c) => c.label);
      expect(labels({ ...base, screening: 'not_started' })).toEqual(['Pre-screening not done']);
      expect(friendChecks({ ...base, screening: 'need_more' }, now).todo).toBe('Ask them to answer our questions on Messenger');
      expect(labels({ ...base, screening: 'under_review' })).toEqual(['Documents under review']);
      expect(labels({ ...base, screening: 'validated' })).toEqual(['Documents validated', 'Call to be booked']);
      const booked = friendChecks({ ...base, screening: 'validated', access: 'pending', call_at: '2026-11-20T05:00:00Z' }, now);
      expect(booked.checks[1]).toMatchObject({ label: 'Call booked', at: '2026-11-20T05:00:00Z' });
      expect(labels({ ...base, screening: 'validated', access: 'pending', call_at: '2026-11-18T05:00:00Z' })).toEqual([
         'Documents validated',
         'Call done'
      ]);
      expect(labels({ ...base, call_missed: true })).toEqual(['Missed the call']);
      expect(friendChecks({ ...base, access: 'approved', screening: 'validated' }, now).checks).toEqual([]);
      expect(friendChecks({ ...base, borrowed: true }, now).checks).toEqual([]);
   });
});

describe('funded-friend rewards (pay on funding, paid on the 15th and 30th)', () => {
   it('a funded friend is owed before they repay, then paid', () => {
      const funded = { ...base, borrowed: true, funded_reward: true, payout_status: 'unpaid' as const };
      expect(referralStage(funded)).toBe('owed');
      expect(referralStage({ ...funded, payout_status: 'paid' })).toBe('paid');
      const totals = affiliateTotals([funded]);
      expect(totals.owed).toBe(10);
      expect(totals.earned).toBe(10);
      expect(totals.repaid).toBe(0);
   });

   it('an old-rule friend with a loan still waits for repayment', () => {
      expect(referralStage({ ...base, borrowed: true })).toBe('borrowed');
   });

   it('picks the next payday in Bangkok time', () => {
      const day = (iso: string) => nextAffiliatePayday(new Date(iso)).toISOString().slice(0, 10);
      expect(day('2026-11-27T03:00:00Z')).toBe('2026-11-30');
      expect(day('2026-12-15T03:00:00Z')).toBe('2026-12-15');
      expect(day('2026-12-16T03:00:00Z')).toBe('2026-12-30');
      expect(day('2026-12-31T03:00:00Z')).toBe('2027-01-15');
      expect(day('2027-02-20T03:00:00Z')).toBe('2027-02-28');
      // 23:30 UTC on the 15th is already the 16th in Bangkok.
      expect(day('2026-12-15T23:30:00Z')).toBe('2026-12-30');
   });
});

describe('your own page: money and counts, never people (20261226040000)', () => {
   const summary = {
      as_of: '2026-12-15',
      next_update: '2026-12-30',
      next_payday: '2026-12-30',
      joined: 11,
      earned: '25.00',
      paid: 20,
      coming: 5,
      ahead_left: 0,
      pandesal: 0,
      friends: [
         { n: 5, tx: '3F9A2C15', amount: '5.00', unit: 'usd', status: 'coming', ref: 'fr-5' },
         { n: 4, amount: 5, unit: 'usd', status: 'paid' },
         { amount: 20, unit: 'usd', status: 'paid' },
         { n: 1, amount: 30, unit: 'pandesal', status: 'waiting', full_name: 'Secret Name' }
      ]
   };
   it('reads the totals and the numbered friends, and drops anything else about them', () => {
      const d = parseAffiliateDashboard({ codes: [], referrals: [], summary });
      expect(d.summary).toMatchObject({ asOf: '2026-12-15', nextUpdate: '2026-12-30', joined: 11, earned: 25, paid: 20, coming: 5 });
      expect(d.summary?.friends).toEqual([
         { n: 5, tx: '3F9A2C15', amount: 5, unit: 'usd', status: 'coming', ref: 'fr-5' },
         { n: 4, tx: null, amount: 5, unit: 'usd', status: 'paid', ref: null },
         { n: null, tx: null, amount: 20, unit: 'usd', status: 'paid', ref: null },
         { n: 1, tx: null, amount: 30, unit: 'pandesal', status: 'waiting', ref: null }
      ]);
      expect(JSON.stringify(d.summary)).not.toContain('Secret');
   });
   it('has no totals on the team’s view or an older server, and asks for the rules only when the server does', () => {
      expect(parseAffiliateDashboard({ codes: [] }).summary).toBeNull();
      expect(parseAffiliateDashboard({ codes: [], rules: { en: 'A\nB' } }).rules).toBeNull();
      expect(parseAffiliateDashboard({ codes: [], rules_needed: true, rules: { en: 'A\nB', fil: 'C\nD' } }).rules).toEqual({
         en: 'A\nB',
         fil: 'C\nD'
      });
   });
   it('puts the most used code first from the server’s own count', () => {
      const code = { boost_amount: 0, payout_amount: 5, is_active: true };
      const codes = [
         { ...code, code: 'NEW', uses: 0 },
         { ...code, code: 'OLD', uses: 8 }
      ];
      expect(splitCodes(codes, []).main?.code).toBe('OLD');
   });
});

describe('overdue friends', () => {
   it('parses rows and fills safe defaults', async () => {
      const { parseAffiliateOverdue } = await import('@/lib/affiliateDashboard');
      expect(parseAffiliateOverdue(null)).toEqual([]);
      const rows = parseAffiliateOverdue([
         {
            first_name: 'Maria',
            code: 'ZZ',
            due_date: '2026-11-28',
            days_late: 3,
            owed: '22.00',
            loans: 1,
            facebook_url: 'https://www.facebook.com/x'
         },
         { first_name: '', days_late: 0, owed: -1 },
         'junk'
      ]);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ first_name: 'Maria', owed: 22, days_late: 3, facebook_url: 'https://www.facebook.com/x' });
      expect(rows[1]).toMatchObject({ first_name: 'Friend', owed: 0, days_late: 1, loans: 1, full_name: null });
      // Never a phone number, whatever the server sends.
      expect(Object.keys(parseAffiliateOverdue([{ phone: '+639', whatsapp: '+639' }])[0])).not.toContain('phone');
   });

   it('says how many need a reminder', async () => {
      const { overdueBadgeText } = await import('@/lib/affiliateDashboard');
      expect(overdueBadgeText(1)).toBe('1 friend needs a reminder');
      expect(overdueBadgeText(2)).toBe('2 friends need a reminder');
   });
});

describe('due-soon friends', () => {
   it('reads the list, keeps people with no WhatsApp, and cleans the number', async () => {
      const { parseAffiliateDueSoon } = await import('@/lib/affiliateDashboard');
      const rows = parseAffiliateDueSoon([
         {
            first_name: 'Maria',
            full_name: 'Maria Santos',
            whatsapp: '+63 917 000 0001',
            code: 'BELLE',
            due_date: '2026-12-12',
            days_left: 1,
            owed: '22',
            loans: 1
         },
         { first_name: '', full_name: null, whatsapp: null, code: 'BELLE', due_date: '2026-12-18', days_left: 7, owed: 16.5, loans: 1 },
         { first_name: 'Short', whatsapp: '12345', days_left: -2, owed: -1 },
         null
      ]);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({ whatsapp: '639170000001', owed: 22, days_left: 1 });
      expect(rows[1]).toMatchObject({ first_name: 'Friend', whatsapp: null });
      expect(rows[2]).toMatchObject({ whatsapp: null, days_left: 0, owed: 0, loans: 1 });
      expect(parseAffiliateDueSoon(null)).toEqual([]);
      expect(parseAffiliateDueSoon({})).toEqual([]);
   });

   it('says when it is due and shows the number readably', async () => {
      const { dueSoonText, whatsappDisplay } = await import('@/lib/affiliateDashboard');
      expect(dueSoonText(0)).toBe('Due today');
      expect(dueSoonText(1)).toBe('Due tomorrow');
      expect(dueSoonText(4)).toBe('Due in 4 days');
      expect(whatsappDisplay('639170000001')).toBe('+63 917 000 0001');
      expect(whatsappDisplay('34600000001')).toBe('+34600000001');
   });
});

describe('overdue friends: WhatsApp', () => {
   it('keeps the number only when the server sends one', async () => {
      const { parseAffiliateOverdue } = await import('@/lib/affiliateDashboard');
      const rows = parseAffiliateOverdue([
         { first_name: 'Jun', whatsapp: '+63 917 000 0002', due_date: '2026-11-24', days_late: 7, owed: 27.5, loans: 1 },
         { first_name: 'Ana', whatsapp: null, due_date: '2026-11-29', days_late: 2, owed: 16.5, loans: 1 },
         { first_name: 'Bo', due_date: '2026-11-29', days_late: 2, owed: 16.5, loans: 1 }
      ]);
      expect(rows.map((r) => r.whatsapp)).toEqual(['639170000002', null, null]);
   });
});
