import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { buildHouseholdBudget } from '@/app/admin/scorecard/householdBudget';
import { payRouteViewOf } from '@/app/admin/scorecard/payRouteView';
import { isPayAnswerUrl } from '@/lib/analytics/replayMasking';
import { cardTurn } from '@/lib/cardTurn';
import { paperText } from '@/lib/papersStep';
import {
   accountName,
   amountFromMonth,
   isAccountName,
   isPayerName,
   PAY_BANKS,
   payRouteFrom,
   payRouteMonth,
   payRouteSaid,
   tapPayday,
   validPayRoute
} from '@/lib/payRoute';

import { BANK_ALIASES } from '../../supabase/functions/_shared/bankNames';

// "How do you get paid?" (switch pay_route_card). Made-up people and companies only.
const names = JSON.parse(readFileSync('supabase/functions/_shared/payRouteNames.json', 'utf8')) as { ok: string[]; bad: string[] };
const route = { where: 'gcash', account: null, when: 'once', days: [30], amount: 18000, who: 'employer', from: 'Sample Trading' } as const;
const with_ = (p: Record<string, unknown>) => ({ ...route, ...p }) as never;

describe('the payer’s name', () => {
   it.each(names.ok)('takes %s', (n) => expect(isPayerName(n)).toBe(true));
   it.each(names.bad)('refuses "%s" (the same list as the database)', (n) => expect(isPayerName(n)).toBe(false));
});

describe('the whole answer', () => {
   it('is fine', () => {
      expect(validPayRoute(with_({}))).toBe(true);
      expect(validPayRoute(with_({ where: 'bank', account: 'BPI', when: 'twice', days: [15, 31] }))).toBe(true);
      expect(validPayRoute(with_({ who: 'customers', from: null, when: 'changes', days: [] }))).toBe(true);
      expect(validPayRoute(with_({ where: 'cash', when: 'weekly', days: [] }))).toBe(true);
   });
   it.each([
      { where: 'paypal' },
      { amount: 0 },
      { amount: 1.5 },
      { amount: 3_000_000 },
      { days: [] },
      { days: [15, 30] },
      { days: [32] },
      { when: 'twice', days: [15, 15] },
      { when: 'changes' },
      { where: 'bank' },
      { where: 'bank', account: 'ok' },
      { account: 'BPI' },
      { from: 'okay' },
      { from: null },
      { who: 'customers' }
   ])('is refused: %j', (p) => expect(validPayRoute(with_(p))).toBe(false));
   it('reads a saved one back, nothing else', () => {
      expect(payRouteFrom(route)).toEqual(route);
      expect(payRouteFrom({ ...route, from: 'ok' })).toBeNull();
      expect(payRouteFrom('x')).toBeNull();
   });
});

describe('small rules', () => {
   it('fills in the month’s pay only when it is the same number', () => {
      expect(amountFromMonth(18000, 'once')).toBe('18000');
      expect(amountFromMonth(18000, 'changes')).toBe('18000');
      expect(amountFromMonth(18000, 'twice')).toBe('');
      expect(amountFromMonth(null, 'once')).toBe('');
   });
   it('names the account', () => {
      expect(accountName({ where: 'gcash', account: null })).toBe('GCash');
      expect(accountName({ where: 'bank', account: 'BPI' })).toBe('BPI');
      expect(accountName({ where: 'cash', account: null })).toBeNull();
      for (const b of PAY_BANKS) expect(isAccountName(b)).toBe(true);
   });
   it('every bank on the card is one the server knows by name', () => {
      for (const b of PAY_BANKS) expect(Object.keys(BANK_ALIASES)).toContain(b);
   });
   it('says the paper row in Filipino too', () => {
      expect(paperText('The history of your BPI, from 30 Nov to today', 'fil')).toBe('History ng BPI mo, mula 30 Nov hanggang ngayon');
      expect(paperText('The history of the account your pay goes into, from 30 Nov to today', 'fil')).toContain('account kung saan');
      expect(paperText('The history of your BPI, from 30 Nov to today', 'en')).toBe('The history of your BPI, from 30 Nov to today');
   });
});

describe('one card at a time over the form', () => {
   it('goes in order', () => {
      expect(cardTurn(null, ['pay', 'route'])).toBe('pay');
      expect(cardTurn(null, [])).toBeNull();
   });
   it('a card whose state arrives late never replaces the one being filled in', () => {
      expect(cardTurn('money', ['route', 'money'])).toBe('money');
      expect(cardTurn('route', ['pay', 'route', 'money'])).toBe('route');
   });
   it('when it is done the next one comes', () => expect(cardTurn('money', ['route'])).toBe('route'));
});

describe('recordings', () => {
   const base = 'https://example.supabase.co/rest/v1/rpc/';
   it('the calls that carry the answer never keep their body', () => {
      for (const fn of ['save_pay_route', 'pay_route_state', 'my_papers', 'admin_user_dossier']) expect(isPayAnswerUrl(base + fn)).toBe(true);
      expect(isPayAnswerUrl(base + 'my_tier')).toBe(false);
      for (const fn of ['admin_people_paths', 'admin_people_standing', 'admin_stuck_now', 'admin_stuck_page', 'admin_stuck_people', 'admin_stuck_person', 'admin_stuck_saved']) expect(isPayAnswerUrl(base + fn)).toBe(true);
      expect(isPayAnswerUrl('https://x.supabase.co/functions/v1/person-update')).toBe(true);
      expect(isPayAnswerUrl('https://x.supabase.co/functions/v1/close-people')).toBe(true);
   });
});

describe('tapping paydays', () => {
   it('once a month: the day moves', () => expect(tapPayday([30], 15, 1)).toEqual([15]));
   it('twice: a third tap moves the nearest day, a second tap takes it off', () => {
      expect(tapPayday([], 30, 2)).toEqual([30]);
      expect(tapPayday([30], 15, 2)).toEqual([15, 30]);
      expect(tapPayday([15, 30], 31, 2)).toEqual([15, 31]);
      expect(tapPayday([15, 30], 14, 2)).toEqual([14, 30]);
      expect(tapPayday([15, 30], 15, 2)).toEqual([30]);
   });
});

describe('the team’s words', () => {
   // The same three lines are checked on the server's own copy (payRoute.test.ts in _shared).
   it('says it in one line', () => {
      expect(payRouteSaid(with_({ when: 'twice', days: [15, 31], where: 'bank', account: 'BPI', from: 'Sample Trading Corp' }))).toBe(
         '₱18,000 on the 15th and the last day, from Sample Trading Corp, into BPI'
      );
      expect(payRouteSaid(with_({ who: 'customers', from: null, when: 'changes', days: [] }))).toBe(
         '₱18,000 a month, days change, from customers, into GCash'
      );
      expect(payRouteSaid(with_({ days: [1], who: 'family', from: 'Ana Cruz' }))).toBe(
         '₱18,000 on the 1st, from Ana Cruz (family), into GCash'
      );
   });
   it('makes a month of it', () => {
      expect(payRouteMonth(with_({}))).toBe(18000);
      expect(payRouteMonth(with_({ when: 'twice', days: [15, 30], amount: 9000 }))).toBe(18000);
      expect(payRouteMonth(with_({ when: 'weekly', days: [], amount: 3000 }))).toBe(13000);
   });
});

describe('the scorecard line', () => {
   const at = '2026-12-16T01:00:00+00:00';
   const user = (check: unknown) => ({ pay_route: route, pay_route_at: at, pay_route_check: check });
   const row = {
      status: 'matched',
      route_at: '2026-12-16T01:00:00Z',
      detail: '₱17,500 on 30 Nov in GCash, from SAMPLE TRADING.',
      monthly: 17500,
      seen_amount: 17500,
      sender_ok: true
   };
   it('says what was seen, and counts it as their pay', () => {
      expect(payRouteViewOf(user(row))).toEqual({
         said: '₱18,000 on the 30th, from Sample Trading, into GCash',
         saidMonth: 18000,
         seen: row.detail,
         tone: 'good',
         seenMonth: 17500
      });
   });
   it('a 13th month does not make a normal month bigger than they said', () =>
      expect(payRouteViewOf(user({ ...row, monthly: 54000, seen_amount: 27000 }))).toMatchObject({ seenMonth: 18000 }));
   it('everything that came in is not their pay: a shop’s sales, or family money added up', () => {
      const shop = { ...user({ ...row, monthly: 74143, seen_amount: null }), pay_route: { ...route, who: 'customers', from: null, when: 'changes', days: [] } };
      expect(payRouteViewOf(shop)).toMatchObject({ tone: 'good', seenMonth: null });
      expect(payRouteViewOf(user({ ...row, monthly: 74143, seen_amount: null }))).toMatchObject({ seenMonth: null });
   });
   it('never counts money from someone else, or a check of an older answer', () => {
      expect(payRouteViewOf(user({ ...row, status: 'mismatch', sender_ok: false }))).toMatchObject({ tone: 'ask', seenMonth: null });
      expect(payRouteViewOf(user({ ...row, status: 'mismatch', day_ok: false }))).toMatchObject({ tone: 'ask', seenMonth: 17500 });
      expect(payRouteViewOf(user({ ...row, route_at: '2026-12-01T01:00:00Z' }))).toMatchObject({ tone: 'plain', seenMonth: null });
      expect(payRouteViewOf(user(null))).toMatchObject({ seen: 'Not checked against a history yet.', seenMonth: null });
      expect(payRouteViewOf({})).toBeNull();
   });
   it('what is left each month: payslip first, then the pay seen arriving, then what they said', () => {
      const costs = {
         answers: { rent: { mode: 'pay', amount: 4000 }, bills: { none: false, amount: 1500 }, debts: { has: 'yes', monthly: 2000 } }
      };
      const left = (u: object) =>
         buildHouseholdBudget({ user: { about_kids: 0, about_others: 0, loan_checkin: costs, ...u }, income: null, goes: null });
      expect(left(user(row))).toMatchObject({ payFrom: 'seen', payMonth: 17500, leftAfterBills: 10000 });
      expect(left(user(null))).toMatchObject({ payFrom: 'said', payMonth: 18000, leftAfterBills: 10500 });
   });
});
