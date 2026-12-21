import { describe, expect, it } from 'vitest';

import '@/test/showRaiseAmounts';

import { parseLimitGrowth, parseRepayGrowth } from '@/lib/limitGrowth';
import { previewPaidGrowth } from '@/lib/limitGrowthPreview';
import { getPaidGrowthView, PAID_GROWTH_COPY } from '@/views/repay/PaidGrowthCard';

import * as server from '../../supabase/functions/_shared/creditAndPoints.ts';
import { applyRepayPlusOne } from '../../supabase/functions/_shared/repayPlusOne.ts';

// "The last four days" (migration 20261215100000_last_four_days_auto_raise.sql): the full step lands by itself.
// Sample numbers only, no real borrower.

const FUNDED = '2026-12-20T02:00:00Z'; // 10:00 Manila
const DUE = '2027-01-19T00:00:00Z'; // due day 2027-01-19 (30 days)
const ZONE = 'Asia/Manila';
const ON = Date.parse('2026-12-19T00:00:00Z');

describe('the last four days: the date', () => {
   it('is off until switched on', () => {
      expect(server.LAST_FOUR_DAYS_FROM).toBe(Number.POSITIVE_INFINITY);
      expect(server.FULL_LAST_DAYS).toBe(4);
   });

   it('off: the full raise counts from the 2nd half, as before', () => {
      expect(server.fullRaiseFromAt(FUNDED, DUE, ZONE)?.toISOString()).toBe(server.secondHalfStartAt(FUNDED, DUE, ZONE)?.toISOString());
   });

   it('on: from 00:00 (loan zone) four days before the due day', () => {
      // 2027-01-15 00:00 Manila = 2027-01-14 16:00 UTC
      expect(server.fullRaiseFromAt(FUNDED, DUE, ZONE, 'g4', ON)?.toISOString()).toBe('2027-01-14T16:00:00.000Z');
   });

   it('on: a loan funded before the switch keeps its 2nd half', () => {
      const before = '2026-12-18T02:00:00Z';
      expect(server.fullRaiseFromAt(before, DUE, ZONE, 'g4', ON)?.toISOString()).toBe(server.secondHalfStartAt(before, DUE, ZONE)?.toISOString());
   });

   it('on: a short loan is never sooner than its 2nd half', () => {
      const due6 = '2026-12-26T00:00:00Z';
      const half = server.secondHalfStartAt(FUNDED, due6, ZONE);
      expect(server.fullRaiseFromAt(FUNDED, due6, ZONE, 'g4', ON)?.getTime()).toBe(half?.getTime());
   });

   it('on: only tiers 4 and 5; tiers 2 and 3, an unknown tier and no tier keep the 2nd half', () => {
      const half = server.secondHalfStartAt(FUNDED, DUE, ZONE)?.toISOString();
      expect(server.FULL_LAST_GROUPS).toEqual(['g4', 'g5']);
      expect(server.fullRaiseFromAt(FUNDED, DUE, ZONE, 'g5', ON)?.toISOString()).toBe('2027-01-14T16:00:00.000Z');
      for (const group of ['g2', 'g3', 'g1', 'nope', null, undefined]) {
         expect(server.fullRaiseFromAt(FUNDED, DUE, ZONE, group, ON)?.toISOString(), String(group)).toBe(half);
      }
   });

   it('no dates = no answer', () => {
      expect(server.fullRaiseFromAt(null, DUE, ZONE, 'g4', ON)).toBeNull();
      expect(server.fullRaiseFromAt(FUNDED, null, ZONE, 'g4', ON)).toBeNull();
   });
});

describe('the last four days: what the server sends', () => {
   it('my_limit_growth: full_auto is read, and false when missing', () => {
      const open = (extra: Record<string, unknown>) =>
         parseLimitGrowth({ on: true, open_loan: { loan_id: 'x', phase: 'early', full_from: '2027-01-15T00:00:00+08:00', ...extra } }).openLoan;
      expect(open({ full_auto: true })?.fullAuto).toBe(true);
      expect(open({})?.fullAuto).toBeUndefined();
      expect(open({ full_auto: 'yes' })?.fullAuto).toBeUndefined();
   });

   it('confirm-loan-payment growth: landedTo only with auto and a real number', () => {
      expect(parseRepayGrowth({ amount: 10, none_reason: null, auto: true, to: 25 })?.landedTo).toBe(25);
      expect(parseRepayGrowth({ amount: 10, none_reason: null })?.landedTo).toBeUndefined();
      expect(parseRepayGrowth({ amount: 10, none_reason: null, to: 25 })?.landedTo).toBeUndefined();
      expect(parseRepayGrowth({ amount: 10, none_reason: null, auto: true })?.landedTo).toBeUndefined();
      expect(parseRepayGrowth({ amount: 0, none_reason: 'month_used', auto: true, to: 25 })?.landedTo).toBeUndefined();
   });

   const rpc = (answer: unknown) => ({ rpc: async () => ({ data: answer, error: null }) });

   it('the growth summary says the step landed, with the new limit', async () => {
      const out = await applyRepayPlusOne(rpc({ status: 'none', reason: 'already_raised', on: true }), 'loan', {
         levelUp: { fromLimit: 15, toLimit: 25, auto: true },
         outcome: 'applied'
      });
      expect(out.growth).toEqual({ amount: 10, none_reason: null, auto: true, to: 25 });
   });

   it('a claimed step is summarised exactly as before', async () => {
      const out = await applyRepayPlusOne(rpc({ status: 'none', reason: 'already_raised', on: true }), 'loan', {
         levelUp: { fromLimit: 15, toLimit: 25, claim: true },
         outcome: 'applied'
      });
      expect(out.growth).toEqual({ amount: 10, none_reason: null });
   });
});

describe('the last four days: the paid screen card', () => {
   const sample = previewPaidGrowth('auto');
   const view = (lang: string) => getPaidGrowthView({ growth: sample?.growth, paid: sample?.repayGrowth, flags: sample?.levelUp, locale: lang });

   it('says the new limit, with nothing to claim', () => {
      expect(view('en')).toEqual({
         kind: 'landed',
         headline: 'Your limit is now $17',
         gold: '$17',
         sub: '+$2 for paying on time. Nothing to claim.',
         bar: true
      });
      expect(sample?.claimTotal).toBe(0);
   });

   it('has Filipino words', () => {
      const fil = view('fil');
      expect(fil?.kind).toBe('landed');
      expect(fil && 'headline' in fil ? fil.headline : '').toBe(PAID_GROWTH_COPY.fil.landed(17));
   });

   it('a step that waits to be claimed is the claim card, as before', () => {
      const full = previewPaidGrowth('full');
      expect(getPaidGrowthView({ growth: full?.growth, paid: full?.repayGrowth, flags: full?.levelUp, locale: 'en' })?.kind).toBe('earned');
   });

   it('never names tiers or wallets', () => {
      for (const lang of ['en', 'fil'] as const) {
         const t = PAID_GROWTH_COPY[lang];
         expect(`${t.landed(17)} ${t.landedSub(2)}`.toLowerCase()).not.toMatch(/tier|wallet|score/);
      }
   });
});
