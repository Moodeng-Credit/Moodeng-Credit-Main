import { describe, expect, it } from 'vitest';

import { countsFromAt, EARLY_RULE_ALL_FROM, evaluateCreditProgression, isTooEarlyRepay, onSecondHalfRule } from '@/lib/creditLeveling';
import { EARLY_PLAY_BANNED_WORDS, EARLY_PLAY_COPY, earlyPlayView, earlySpinKind } from '@/lib/earlyRepayPlay';
import { getNextDayStartAt } from '@/lib/loanDeadline';
import { parsePaceBump } from '@/lib/pace';
import { getPayWindow } from '@/views/dashboard-v2/components/NextLoanCard';

import * as server from '../../supabase/functions/_shared/creditAndPoints.ts';
import { applyCreditProgression } from '../../supabase/functions/_shared/creditProgression.ts';
import {
   earlyPlayLang,
   earlyRepayPlayText,
   monthUsedText,
   shouldSendEarlyPlay
} from '../../supabase/functions/_shared/earlyRepayPlayText.ts';
import { limitEarnedMessengerText, limitEarnedWhatsAppLine } from '../../supabase/functions/_shared/limitUpMessage.ts';
import { cleanTemplateParam } from '../../supabase/functions/_shared/metaMessenger.ts';

// Early repay = play to grow, for every loan repaid from the cutover (owner, 2026-12-01; migration
// 20261202080000_early_rule_all.sql). The incident: a 14-day loan funded 2026-11-25 (before the 2nd-half rule of
// 2026-11-27), repaid on day 6, got +$X "waiting, tap to claim". From the cutover the repayment time decides.

const FUNDED = '2026-11-25T09:05:00Z'; // 17:05 Manila
const DUE = '2026-12-09T00:00:00Z'; // 14 days; 2nd half from 2026-12-02 00:00 Manila; day 7 = 2026-12-02 17:05 Manila
const ZONE = 'Asia/Manila';
const DAY6_AFTER = '2026-12-01T06:00:00Z'; // 14:00 Manila, after the cutover (12:00 Bangkok = 13:00 Manila)
const DAY6_BEFORE = '2026-12-01T03:19:00Z'; // 11:19 Manila, before the cutover (the incident)
const DAY8 = '2026-12-03T02:00:00Z';

describe('the cutover: the repayment time decides, not the funding date (app and server mirrors agree)', () => {
   it('is 2026-12-01 12:00 Bangkok in both mirrors', () => {
      expect(EARLY_RULE_ALL_FROM).toBe(Date.parse('2026-12-01T12:00:00+07:00'));
      expect(server.EARLY_RULE_ALL_FROM).toBe(EARLY_RULE_ALL_FROM);
   });

   it.each([
      ['day 6, repaid BEFORE the cutover: the old 48-hour rule (keeps what it got)', DAY6_BEFORE, false],
      ['day 6, repaid AFTER the cutover: too early (no raise)', DAY6_AFTER, true],
      ['day 8, its 2nd half, after the cutover: counts', DAY8, false]
   ])('a loan funded 2026-11-25 (step rule), %s', (_label, paidAt, tooEarly) => {
      expect(isTooEarlyRepay(FUNDED, paidAt, DUE, ZONE)).toBe(tooEarly);
      expect(server.isTooEarlyRepay(FUNDED, paidAt, DUE, ZONE)).toBe(tooEarly);
   });

   it('counts from the LATER of its 2nd half and day 7 when paid after the cutover', () => {
      const at = Date.parse(DAY6_AFTER);
      // 14-day loan: day 7 (17:05 Manila on Dec 2) is later than the 2nd half (00:00 Manila on Dec 2).
      expect(countsFromAt(FUNDED, DUE, ZONE, { at })?.toISOString()).toBe('2026-12-02T09:05:00.000Z');
      expect(server.countsFromAt(FUNDED, DUE, ZONE, { at })?.toISOString()).toBe('2026-12-02T09:05:00.000Z');
      // Paid before the cutover: 48 hours, as before.
      expect(countsFromAt(FUNDED, DUE, ZONE, { at: Date.parse(DAY6_BEFORE) })?.toISOString()).toBe('2026-11-27T09:05:00.000Z');
   });

   it('a 12-day loan: its 2nd half starts before day 7, so day 7 is the floor', () => {
      const due12 = '2026-12-07T00:00:00Z';
      expect(isTooEarlyRepay(FUNDED, '2026-12-02T04:00:00Z', due12, ZONE)).toBe(true); // in its 2nd half, day 6.8
      expect(isTooEarlyRepay(FUNDED, '2026-12-02T10:00:00Z', due12, ZONE)).toBe(false); // just after day 7
      expect(server.isTooEarlyRepay(FUNDED, '2026-12-02T04:00:00Z', due12, ZONE)).toBe(true);
   });

   it('the first spin ladder (pay any time): from the cutover its spin counts from day 7', () => {
      const funded = '2026-11-29T02:00:00Z';
      const due = '2026-12-29T00:00:00Z';
      expect(isTooEarlyRepay(funded, '2026-12-02T02:00:00Z', due, ZONE, { lowIncome: true })).toBe(true); // day 3
      expect(isTooEarlyRepay(funded, '2026-12-06T03:00:00Z', due, ZONE, { lowIncome: true })).toBe(false); // day 7
      expect(isTooEarlyRepay(funded, '2026-11-30T02:00:00Z', due, ZONE, { lowIncome: true })).toBe(false); // before the cutover: any time
      expect(server.isTooEarlyRepay(funded, '2026-12-02T02:00:00Z', due, ZONE, { lowIncome: true })).toBe(true);
   });

   it('no step for the day-6 repayment after the cutover (evaluateCreditProgression, app and server)', () => {
      const input = {
         currentLimit: 15,
         isVerified: true,
         repaidAmount: 16.5,
         totalRepaymentAmount: 16.5,
         loanAmount: 15,
         dueDate: DUE,
         dueTimezone: ZONE,
         fundedAt: FUNDED,
         joinedAt: '2026-11-10T00:00:00Z'
      };
      expect(evaluateCreditProgression({ ...input, paidAt: DAY6_AFTER }).shouldLevelUp).toBe(false);
      expect(server.evaluateCreditProgression({ ...input, paidAt: DAY6_AFTER }).shouldLevelUp).toBe(false);
      expect(evaluateCreditProgression({ ...input, paidAt: DAY8 }).shouldLevelUp).toBe(true);
      expect(server.evaluateCreditProgression({ ...input, paidAt: DAY6_BEFORE }).shouldLevelUp).toBe(true);
   });

   it('screens that print a date alone start the best days on the day AFTER the day-7 moment', () => {
      // day 7 = 17:05 Manila on Dec 2 -> "from Dec 3"; a midnight stays itself
      expect(new Date(getNextDayStartAt(Date.parse('2026-12-02T09:05:00Z'), ZONE)).toISOString()).toBe('2026-12-02T16:00:00.000Z');
      expect(getNextDayStartAt(Date.parse('2026-12-02T16:00:00Z'), ZONE)).toBe(Date.parse('2026-12-02T16:00:00Z'));
      const due = { deadline: '2026-12-09T16:00:00Z', fundedAt: FUNDED, rewardFrom: '2026-12-01T16:00:00Z', zone: ZONE };
      expect(new Date(getPayWindow(due, Date.parse(DAY6_AFTER))!.start).toISOString()).toBe('2026-12-02T16:00:00.000Z');
      expect(getPayWindow(due, Date.parse(DAY6_AFTER))!.status).toBe('early');
      // the first spin ladder (pay any time, spin from day 3 before): from the cutover its green days start after day 7
      const spinDue = {
         deadline: '2026-12-29T16:00:00Z',
         fundedAt: '2026-11-29T02:00:00Z',
         rewardFrom: '2026-12-13T16:00:00Z',
         zone: ZONE
      };
      expect(new Date(getPayWindow(spinDue, Date.parse('2026-12-02T02:00:00Z'), { lowIncome: true })!.start).toISOString()).toBe(
         '2026-12-06T16:00:00.000Z'
      );
      // before the cutover: the 2nd half (Dec 2 00:00 Manila), as it was
      expect(new Date(getPayWindow(due, Date.parse(DAY6_BEFORE))!.start).toISOString()).toBe('2026-12-01T16:00:00.000Z');
   });

   it('the 2nd-half wording applies to every loan paid from the cutover', () => {
      expect(onSecondHalfRule(FUNDED, Date.parse(DAY6_BEFORE))).toBe(false);
      expect(onSecondHalfRule(FUNDED, Date.parse(DAY6_AFTER))).toBe(true);
      expect(onSecondHalfRule('2026-11-28T00:00:00Z', Date.parse(DAY6_BEFORE))).toBe(true);
      expect(onSecondHalfRule(null)).toBe(false);
   });
});

// A minimal service client for applyCreditProgression: the reads it makes, and every rpc it calls recorded.
const fakeAdmin = (dbAnswer: Record<string, unknown> | null) => {
   const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
   const borrower = { id: 'u1', cs: 15, is_world_id: null, is_didit: 'ACTIVE', created_at: '2026-11-10T00:00:00Z', market: null };
   const chain = (data: unknown) => {
      const q: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'order', 'limit', 'in', 'is', 'gte']) q[k] = () => q;
      q.single = async () => ({ data, error: null });
      q.maybeSingle = async () => ({ data, error: null });
      q.then = (resolve: (v: unknown) => void) => resolve({ data: Array.isArray(data) ? data : [], error: null });
      return q;
   };
   return {
      calls,
      admin: {
         from: (table: string) => chain(table === 'users' ? borrower : table === 'loans' ? { limit_when_requested: 15 } : []),
         rpc: async (name: string, args: Record<string, unknown>) => {
            calls.push({ name, args });
            if (name === 'loan_progression_done') return { data: { status: 'none' }, error: null };
            if (name === 'loan_growth_gate') return { data: { reason: null }, error: null };
            if (name === 'limit_ceiling_for') return { data: { ceiling: 60, group: 'g3', old_rule: 'step' }, error: null };
            if (name === 'apply_loan_progression') return { data: dbAnswer, error: null };
            return { data: null, error: null };
         }
      }
   };
};

const repaidLoan = (repaidAt: string) => ({
   id: 'loan-1',
   tracking_id: 'LOAN-test',
   borrower_user_id: 'u1',
   loan_amount: 15,
   total_repayment_amount: 16.5,
   repaid_amount: 16.5,
   repayment_status: 'Paid',
   funded_at: FUNDED,
   due_date: DUE,
   due_timezone: ZONE,
   repaid_at: repaidAt,
   limit_when_requested: 15
});

describe('no "your +$X is waiting" for an early repayment: no raise is ever asked for', () => {
   it('day 6 after the cutover: the database decides (its own switch) and its too_early is no raise, no claim', async () => {
      // The growth step leaves the early rule for all to the database (early_rule_all_from: clearing it rolls
      // growth back with no deploy), so the step is asked for and the database answers too_early.
      const { admin, calls } = fakeAdmin({ status: 'none', reason: 'too_early', counts_from: '2026-12-02T09:05:00Z' });
      const r = await applyCreditProgression(admin, repaidLoan(DAY6_AFTER), { now: () => Date.parse(DAY6_AFTER) + 60_000 });
      expect(calls.filter((c) => c.name === 'apply_loan_progression')).toHaveLength(1);
      expect(r.outcome).toBe('not_eligible');
      expect(r.levelUp).toBeNull();
   });

   it('the setting cleared (rollback): the database steps again, and the growth step passes that on', async () => {
      const { admin } = fakeAdmin({ status: 'applied', spin: false, from_limit: 15, to_limit: 20, claim: true });
      const r = await applyCreditProgression(admin, repaidLoan(DAY6_AFTER), { now: () => Date.parse(DAY6_AFTER) + 60_000 });
      expect(r.outcome).toBe('applied');
      expect(r.levelUp).toEqual({ fromLimit: 15, toLimit: 20, spin: false, claim: true });
   });

   it('the screens still judge day 6 too early (the app mirror applies the cutover)', () => {
      expect(server.isTooEarlyRepay(FUNDED, DAY6_AFTER, DUE, ZONE)).toBe(true);
      expect(server.isTooEarlyRepay(FUNDED, DAY6_AFTER, DUE, ZONE, { earlyRuleForAll: false })).toBe(false);
   });

   it('the database refusing (too_early) is never turned into a raise either', async () => {
      const { admin, calls } = fakeAdmin({ status: 'none', reason: 'too_early', counts_from: '2026-12-02T09:05:00Z' });
      // Paid on day 8; the database's own clock still says no: never turned into a raise.
      const r = await applyCreditProgression(admin, repaidLoan(DAY8), { now: () => Date.parse(DAY8) + 60_000 });
      expect(calls.filter((c) => c.name === 'apply_loan_progression')).toHaveLength(1);
      expect(r.outcome).toBe('not_eligible');
      expect(r.levelUp).toBeNull();
   });

   it('held into its 2nd half: the step is still asked for, and a real raise comes back as one', async () => {
      const { admin, calls } = fakeAdmin({ status: 'applied', from_limit: 15, to_limit: 20, claim: true });
      const r = await applyCreditProgression(admin, repaidLoan(DAY8), { now: () => Date.parse(DAY8) + 60_000 });
      expect(calls.find((c) => c.name === 'apply_loan_progression')?.args.p_kind).toBe('step');
      expect(r.outcome).toBe('applied');
      expect(r.levelUp).toEqual({ fromLimit: 15, toLimit: 20, spin: false, claim: true });
   });
});

describe('the "Repaid early" Messenger text', () => {
   const loan = { repayment_status: 'Paid', funded_at: FUNDED, repaid_at: DAY6_AFTER, due_date: DUE, due_timezone: ZONE };

   it('goes out for a too-early repayment that earned nothing', () => {
      expect(shouldSendEarlyPlay({ loan, lowIncome: false, raised: false })).toBe(true);
   });
   it('never when a raise was recorded, the loan was held into its 2nd half, or it is a test / Indonesian loan', () => {
      expect(shouldSendEarlyPlay({ loan, lowIncome: false, raised: true })).toBe(false);
      expect(shouldSendEarlyPlay({ loan: { ...loan, repaid_at: DAY8 }, lowIncome: false, raised: false })).toBe(false);
      expect(shouldSendEarlyPlay({ loan: { ...loan, is_test: true }, lowIncome: false, raised: false })).toBe(false);
      expect(shouldSendEarlyPlay({ loan: { ...loan, market: 'ID' }, lowIncome: false, raised: false })).toBe(false);
      expect(shouldSendEarlyPlay({ loan: { ...loan, repayment_status: 'Partial' }, lowIncome: false, raised: false })).toBe(false);
   });
   it('says what the owner asked, links to the games, and never promises an amount or a claim', () => {
      const en = earlyRepayPlayText('en');
      expect(en).toBe(
         "Repaid early 🎉 Your limit doesn't jump yet, but you can grow it: play today's games and spins to earn Pandesal and small raises. Play now: https://moodeng.app/play"
      );
      for (const text of [en, earlyRepayPlayText('fil')]) {
         expect(text).not.toMatch(/\$\d|is waiting|claim|naghihintay/i);
         expect(text).toContain('https://moodeng.app/play');
      }
      expect(earlyRepayPlayText('fil')).toMatch(/^Maagang nabayaran 🎉/);
      expect(earlyPlayLang('fil-PH')).toBe('fil');
      expect(earlyPlayLang(null)).toBe('en');
      // (the claim text itself is unchanged: it only follows a real limit_claims row)
      expect(limitEarnedMessengerText('Ana', 'en')).toContain('is waiting');
   });
});

describe('the "Repaid early" card', () => {
   it('EN: the owner\'s words and ONE "Play now" to the games', () => {
      const v = earlyPlayView({ language: 'en', quest: null, bump: null, playTo: '/play' });
      expect(v.title).toBe('Repaid early 🎉');
      expect(v.body).toBe(
         "Your limit doesn't jump yet, but you can grow it: play today's games and spins to earn Pandesal and small raises."
      );
      expect(v.play).toEqual({ label: 'Play now', to: '/play' });
      expect(v.quest).toBeNull();
   });
   it('FIL, and Shark Chomp when the server names no games page', () => {
      const v = earlyPlayView({ language: 'fil', quest: null, bump: null, playTo: null });
      expect(v.title).toBe('Maagang nabayaran 🎉');
      expect(v.play).toEqual({ label: 'Maglaro na', to: '/game' });
   });
   it('paid screen: the one button is the spin while a spin is left, and names +$1 only as a chance', () => {
      const today = (spin: { left: number; full: boolean; limit: { open: boolean } | null }, extra = {}) => ({
         overdue: false,
         notNow: false,
         spin,
         ...extra
      });
      expect(earlySpinKind(today({ left: 1, full: false, limit: { open: true } }))).toBe('limit');
      expect(earlySpinKind(today({ left: 1, full: false, limit: { open: false } }))).toBe('plain'); // slice locked
      expect(earlySpinKind(today({ left: 1, full: false, limit: null }))).toBe('plain'); // limit spins off
      expect(earlySpinKind(today({ left: 0, full: false, limit: { open: true } }))).toBeNull(); // already spun
      expect(earlySpinKind(today({ left: 1, full: true, limit: { open: true } }))).toBeNull(); // today's Pandesal is full
      expect(earlySpinKind(today({ left: 1, full: false, limit: { open: true } }, { overdue: true }))).toBeNull();
      expect(earlySpinKind(today({ left: 1, full: false, limit: { open: true } }, { notNow: true }))).toBeNull();
      expect(earlySpinKind(null)).toBeNull(); // not read, or off for them: "Play now" stays

      const base = { language: 'en', quest: null, bump: null, playTo: '/play' };
      expect(earlyPlayView({ ...base, spin: 'limit' }).play).toEqual({ label: 'Spin for a chance at +$1', to: '/dashboard?spin=1' });
      expect(earlyPlayView({ ...base, spin: 'plain' }).play).toEqual({ label: 'Spin now', to: '/dashboard?spin=1' });
      expect(earlyPlayView({ ...base, spin: null }).play).toEqual({ label: 'Play now', to: '/play' });
      expect(earlyPlayView({ ...base, language: 'fil', spin: 'plain' }).play.label).toBe('I-spin na');
   });
   it('names the quest with its real bump only when it is open and adds at least $1', () => {
      const chomp = { id: 'chomp3', kind: 'chomp' as const, available: true, opensAt: null };
      expect(earlyPlayView({ language: 'en', quest: chomp, bump: 2 }).quest).toEqual({
         line: "Today's quest: win 3 rounds of Shark Chomp → +$2 to what you can borrow.",
         href: '/game?quest=1',
         cta: 'Start the quest'
      });
      expect(earlyPlayView({ language: 'en', quest: { ...chomp, kind: 'quiz', id: 'quiz' }, bump: 1 }).quest?.line).toBe(
         "Today's quest: answer 3 quick money questions → +$1 to what you can borrow."
      );
      expect(earlyPlayView({ language: 'en', quest: chomp, bump: 0 }).quest).toBeNull(); // at the stored limit: adds $0
      expect(earlyPlayView({ language: 'en', quest: chomp, bump: null }).quest).toBeNull(); // not known
      expect(
         earlyPlayView({ language: 'en', quest: { ...chomp, available: false, opensAt: '2026-12-02T00:00:00Z' }, bump: 2 }).quest
      ).toBeNull();
   });
   it('never says wallet, tier, score, voucher, bet or gamble (card and Messenger, EN and FIL)', () => {
      const texts = [
         ...Object.values(EARLY_PLAY_COPY).flatMap((c) => [
            c.title,
            c.body,
            c.startQuest,
            c.play,
            c.spin,
            c.spinLimit,
            c.questChomp(2),
            c.questQuiz(1)
         ]),
         earlyRepayPlayText('en'),
         earlyRepayPlayText('fil')
      ];
      for (const text of texts)
         for (const word of EARLY_PLAY_BANNED_WORDS) expect(text.toLowerCase()).not.toMatch(new RegExp(`\\b${word}`));
   });
   it('reads public.my_pace_bump safely', () => {
      expect(parsePaceBump({ bump: 2 })).toBe(2);
      expect(parsePaceBump({ bump: 0 })).toBe(0);
      expect(parsePaceBump(null)).toBeNull();
      expect(parsePaceBump({ bump: 'x' })).toBeNull();
      expect(parsePaceBump({ bump: -1 })).toBeNull();
   });
});

// The +$1 per on-time repayment (migration 20261206190000, spec §5): the Messenger words. Made-up names only.
describe('+$1 rule: Messenger texts', () => {
   it("a repayment that earned nothing because the month is used: the owner's words, EN and FIL", () => {
      expect(monthUsedText('en', { budget: 5, resets: 'Jan 5' })).toBe(
         'Paid ✅ Thank you! Your limit already grew $5 this month. It can grow again from Jan 5. Until then, play for Pandesal: https://moodeng.app/play'
      );
      expect(monthUsedText('fil', { budget: 5, resets: 'Jan 5' })).toBe(
         'Bayad na ✅ Salamat! Lumaki na ng $5 ang limit mo ngayong buwan. Puwede ulit itong lumaki mula Jan 5. Habang naghihintay, maglaro para sa Pandesal: https://moodeng.app/play'
      );
      for (const lang of ['en', 'fil'] as const) {
         expect(monthUsedText(lang, { budget: 3, resets: 'Dec 21' })).not.toMatch(
            /wallet|tier|score|bet|gambl|notch|budget|claim|naghihintay ang/i
         );
      }
   });
   it('a claim for the +$1 for repaying (source repay): thank you, no amount, EN and FIL', () => {
      expect(limitEarnedMessengerText('Ana', 'en', 'repay')).toBe(
         '🎁 Thank you for paying, Ana! A credit limit increase is waiting for you. Tap to claim: https://moodeng.app/dashboard'
      );
      expect(limitEarnedMessengerText('Ana', 'fil', 'repay')).toBe(
         '🎁 Salamat sa pagbabayad, Ana! May naghihintay kang dagdag sa credit limit. I-tap para i-claim: https://moodeng.app/dashboard'
      );
   });
   it('a claim for the every-3 extra (source streak), EN and FIL', () => {
      expect(limitEarnedMessengerText('Ana', 'en', 'streak')).toBe(
         '🎁 3 on time, Ana! An extra credit limit increase is waiting for you. Tap to claim: https://moodeng.app/dashboard'
      );
      expect(limitEarnedMessengerText('Ana', 'fil', 'streak')).toBe(
         '🎁 3 beses on time, Ana! May naghihintay kang extra na dagdag sa credit limit. I-tap para i-claim: https://moodeng.app/dashboard'
      );
   });
   it('any other source (or none) reads exactly as before', () => {
      for (const source of [undefined, null, 'step', 'spin', 'game', 'sure', 'bank', 'something_new']) {
         expect(limitEarnedMessengerText('Ana', 'en', source)).toBe(
            '🎁 Ana, a credit limit increase is waiting for you. Tap to claim: https://moodeng.app/dashboard'
         );
         expect(limitEarnedMessengerText('Ana', 'fil', source)).toBe(
            '🎁 Ana, may naghihintay kang dagdag sa credit limit. I-tap para i-claim: https://moodeng.app/dashboard'
         );
         expect(limitEarnedWhatsAppLine('en', source)).toBe(limitEarnedWhatsAppLine('en'));
         expect(limitEarnedWhatsAppLine('fil', source)).toBe(limitEarnedWhatsAppLine('fil'));
      }
      expect(limitEarnedWhatsAppLine('en')).toBe(
         'A credit limit increase is waiting for you. Open moodeng.app/dashboard and tap Claim'
      );
   });
   it('the WhatsApp twins: the same words, no "$" (Meta rejects it), no name (the template greets), the dashboard link', () => {
      expect(limitEarnedWhatsAppLine('en', 'repay')).toBe(
         'Thank you for paying! A credit limit increase is waiting for you. Open moodeng.app/dashboard and tap Claim'
      );
      expect(limitEarnedWhatsAppLine('fil', 'repay')).toBe(
         'Salamat sa pagbabayad! May naghihintay kang dagdag sa credit limit. Buksan ang moodeng.app/dashboard at i-tap ang Claim'
      );
      expect(limitEarnedWhatsAppLine('en', 'streak')).toBe(
         '3 on time! An extra credit limit increase is waiting for you. Open moodeng.app/dashboard and tap Claim'
      );
      expect(limitEarnedWhatsAppLine('fil', 'streak')).toBe(
         '3 beses on time! May naghihintay kang extra na dagdag sa credit limit. Buksan ang moodeng.app/dashboard at i-tap ang Claim'
      );
      for (const lang of ['en', 'fil'] as const) {
         for (const source of ['repay', 'streak']) {
            const line = limitEarnedWhatsAppLine(lang, source);
            expect(cleanTemplateParam(line)).toBe(line);
            expect(line).not.toContain('$');
            expect(line).toContain('moodeng.app/dashboard');
         }
      }
   });
});
