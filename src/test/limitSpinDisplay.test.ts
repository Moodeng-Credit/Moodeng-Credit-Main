import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EARLY_MIN_DAYS, getCreditTrack, INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import { getNextLoanCopyMode, getPayWindow, isPayAnytimeLoan } from '@/views/dashboard-v2/components/NextLoanCard';
import {
   afterSpinSave,
   capOldRuleNext,
   capSpinOffer,
   getLostSpinView,
   getSpinOffer,
   getSpinPromptState,
   getSpinResultView,
   getSpinView,
   getSpinWaitState,
   getTierOffer,
   isSpinWindowOpen,
   LIMIT_CLAIM_COPY,
   MAX_SPIN_POLLS,
   nextBadge,
   oldRuleRaiseCap,
   parseClaimResult,
   parseLimitClaims,
   parseServerTime,
   pickLandingSlices,
   previewLadder,
   repaySpinUnlockDate,
   ruleForLoan,
   shouldPollSpin,
   showRepaySpinNote,
   spinBadge,
   spinNextLabel,
   spinNextLoanLine,
   spinOpensAt,
   spinRaiseWaits,
   spinRangeLabel,
   spinRowKind,
   spinUnlockLabel,
   tierAdviceLine,
   tierEarnsFrom,
   tierNextLimit,
   tierNextLoanLine,
   type TierPhase,
   tierPhaseAt,
   tierWheelSlices
} from '@/views/dashboard-v2/limitSpinDisplay';
import { getTimingRule, TIMING_COPY } from '@/views/support/creditLevelsTiming';
import { EARLY_RULE_ALL_FROM, earlyRuleCutover } from '@/lib/creditLeveling';

// These tests pin the pay window from BEFORE the early-rule-for-all cutover (migration 20261202080000,
// EARLY_RULE_ALL_FROM): their clocks run after it, so it is switched off for this file, as clearing the server's
// setting would. src/test/earlyRepayPlay.test.ts tests the window with the cutover on.
beforeAll(() => {
   earlyRuleCutover.at = Infinity;
});
afterAll(() => {
   earlyRuleCutover.at = EARLY_RULE_ALL_FROM;
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// The wheel's slices (LimitSpinWheel SLICES), by value.
const WHEEL: ReadonlyArray<number | 'again'> = [3, 'again', 2, 3, 4, 3, 'again', 2, 3, 5];
// Joined after the track cutoff (Track B) and before it (Track A).
const TRACK_B = '2026-11-20T00:00:00+08:00';
const TRACK_A = '2026-09-10T00:00:00+08:00';
const manila = (clock: string) => Date.parse(`2026-12-04T${clock}:00+08:00`);
// What the server says about a borrower from the days of the first spin ladder (public.my_limit_ceiling):
// prior 'spin' when the rules before the five groups had them on it (old ceiling $35, joined from October).
// The tests below pass that answer in; nothing in the app works it out from a ceiling number any more.
const firstLadder = (ceiling: number | null, joined: string) =>
   ceiling === null
      ? null
      : ({
           mode: 'step',
           prior: ceiling <= 35 && getCreditTrack(joined) === 'B' ? 'spin' : 'step',
           budget: null,
           budgetLeft: null
        } as const);
// A day inside the first spin ladder (for "no loan out": the rule a loan taken that day would get).
const FIRST_LADDER_DAY = INCOME_LADDER_FROM + 3 * DAY;

describe('the saved spin → what the wheel shows (fix 1)', () => {
   it.each([
      ['a plain +$3', { from_limit: 15, to_limit: 18 }, { show: true, amount: 3, bonus: 0 }],
      ['raise 1 (just under the ceiling)', { from_limit: 34, to_limit: 35 }, { show: true, amount: 1, bonus: 0 }],
      ['raise 2 with bonus 1', { from_limit: 33, to_limit: 35, bonus: 1 }, { show: true, amount: 1, bonus: 1 }],
      [
         'raise 1 with bonus 1: all of it is the Shark bonus',
         { from_limit: 34, to_limit: 35, bonus: 1 },
         { show: true, amount: 0, bonus: 1 }
      ],
      ['raise 6 = $5 + bonus 1', { from_limit: 15, to_limit: 21, bonus: 1 }, { show: true, amount: 5, bonus: 1 }],
      [
         'a bonus bigger than the raise is capped at the raise',
         { from_limit: 34, to_limit: 35, bonus: 3 },
         { show: true, amount: 0, bonus: 1 }
      ],
      ['no raise', { from_limit: 35, to_limit: 35 }, { show: false }],
      ['a lower limit', { from_limit: 35, to_limit: 33 }, { show: false }],
      ['missing fields', {}, { show: false }],
      ['null fields', { from_limit: null, to_limit: null }, { show: false }],
      ['not a number', { from_limit: 'x', to_limit: 18 }, { show: false }],
      ['no row', null, { show: false }]
   ])('%s', (_name, row, expected) => {
      expect(getSpinView(row)).toMatchObject(expected);
   });

   it('never shows NaN', () => {
      const view = getSpinView({ from_limit: undefined, to_limit: 18 });
      expect([view.amount, view.bonus, view.fromLimit, view.toLimit].every(Number.isFinite)).toBe(true);
   });
});

describe('where the wheel stops (fix 1)', () => {
   it.each([2, 3, 4, 5])('+$%i stops on a slice that says so, no relabel', (amount) => {
      const landing = pickLandingSlices(WHEEL, amount);
      expect(landing.relabel).toBeNull();
      expect(landing.indexes.length).toBeGreaterThan(0);
      expect(landing.indexes.every((index) => WHEEL[index] === amount)).toBe(true);
   });

   it('+$1 has no slice: it stops on a +$2 slice that is relabelled +$1', () => {
      const landing = pickLandingSlices(WHEEL, 1);
      expect(landing.relabel).toBe(1);
      expect(landing.indexes.every((index) => WHEEL[index] === 2)).toBe(true);
   });

   it('never stops on "try again" for a real result', () => {
      for (const amount of [1, 2, 3, 4, 5, 6]) {
         expect(pickLandingSlices(WHEEL, amount).indexes.some((index) => WHEEL[index] === 'again')).toBe(false);
      }
   });
});

describe('what a spin can add under the ceiling (fix 4)', () => {
   it.each([
      // [case, limit, ceiling, canSpin, range, next label, repay line]
      ['limit 15 / ceiling 35', 15, 35, true, '+$2 to +$5', '$17+', 'Next loan: $17 or more'],
      ['limit 30 / ceiling 35 (room 5)', 30, 35, true, '+$2 to +$5', '$32+', 'Next loan: $32 or more'],
      ['limit 31 / ceiling 35 (room 4)', 31, 35, true, '+$2 to +$4', '$33+', 'Next loan: $33 or more'],
      ['limit 32 / ceiling 35 (room 3)', 32, 35, true, '+$2 to +$3', '$34+', 'Next loan: $34 or more'],
      ['limit 33 / ceiling 35 (room 2)', 33, 35, true, '+$2', '$35', 'Next loan: $35'],
      ['limit 34 / ceiling 35 (room 1)', 34, 35, true, '+$1', '$35', 'Next loan: $35'],
      ['team ceiling 25, limit 15', 15, 25, true, '+$2 to +$5', '$17+', 'Next loan: $17 or more'],
      ['team ceiling 25, limit 23', 23, 25, true, '+$2', '$25', 'Next loan: $25'],
      ['team ceiling 30, limit 27', 27, 30, true, '+$2 to +$3', '$29+', 'Next loan: $29 or more'],
      ['ceiling unknown', 15, null, true, '+$2 to +$5', '$17+', 'Next loan: $17 or more']
   ])('%s', (_name, limit, ceiling, canSpin, range, label, line) => {
      const offer = getSpinOffer(limit, ceiling);
      expect(offer.canSpin).toBe(canSpin);
      expect(spinRangeLabel(offer, 'en')).toBe(range);
      expect(spinNextLabel(offer)).toBe(label);
      expect(spinNextLoanLine(offer, 'en')).toBe(line);
   });

   it.each([
      ['35 / 35: at the ceiling', 35, 35],
      ['45 / 35: limit above the ceiling', 45, 35],
      ['30 / 30: at a team ceiling', 30, 30]
   ])('%s: no spin to offer', (_name, limit, ceiling) => {
      expect(getSpinOffer(limit, ceiling)).toMatchObject({ canSpin: false, nextLimit: limit, more: false });
   });

   it('Filipino wording', () => {
      expect(spinRangeLabel(getSpinOffer(15, 35), 'fil')).toBe('+$2 hanggang +$5');
      expect(spinNextLoanLine(getSpinOffer(15, 35), 'fil')).toBe('Susunod na loan: $17 o higit pa');
      expect(spinNextLoanLine(getSpinOffer(33, 35), 'fil')).toBe('Susunod na loan: $35');
   });
});

describe('badges: the top is their own ceiling (fix 2)', () => {
   it('ceiling 35: clubs on the way, the top at 35', () => {
      expect(spinBadge(18, 21, 35).en).toBe('$20 club');
      expect(spinBadge(33, 35, 35).en).toBe('Top of the ladder');
      expect(spinBadge(15, 18, 35).en).toBe('On-time payer');
      expect(nextBadge(18, 35)?.at).toBe(20);
      expect(nextBadge(35, 35)).toBeNull();
   });

   it('team ceiling 25: the top is 25, never a bar to $35', () => {
      expect(spinBadge(23, 25, 25).en).toBe('Top of the ladder');
      expect(nextBadge(22, 25)?.at).toBe(25);
      expect(nextBadge(25, 25)).toBeNull();
      expect(nextBadge(18, 25)?.at).toBe(20);
   });

   it('team ceiling 30: the top is 30', () => {
      expect(spinBadge(28, 30, 30).en).toBe('Top of the ladder');
      expect(nextBadge(27, 30)?.at).toBe(30);
      expect(nextBadge(30, 30)).toBeNull();
   });

   it('ceiling unknown: falls back to 35', () => {
      expect(nextBadge(31, null)?.at).toBe(35);
      expect(nextBadge(35)).toBeNull();
   });

   it('limit above the ceiling: nothing left to win', () => {
      expect(nextBadge(45, 35)).toBeNull();
   });

   it('progress stays between 0 and 1', () => {
      for (const to of [15, 16, 19, 20, 24, 29, 34]) {
         const next = nextBadge(to, 35);
         expect(next && next.progress > 0 && next.progress <= 1).toBe(true);
      }
   });
});

describe('a waiting spin: countdown, "opens at 8 AM", "almost ready" (fix 5)', () => {
   const due = manila('00:00') - DAY; // already due yesterday

   it.each([
      ['07:59', 'opens8', false],
      ['08:00', 'almost', true],
      ['20:59', 'almost', true],
      ['21:00', 'almost', true],
      ['21:01', 'opens8', false]
   ])('Manila %s → %s', (clock, state, open) => {
      expect(isSpinWindowOpen(manila(clock))).toBe(open);
      expect(getSpinWaitState(due, manila(clock))).toBe(state);
   });

   it('before its day: a countdown, whatever the hour', () => {
      expect(getSpinWaitState(manila('12:00') + DAY, manila('12:00'))).toBe('countdown');
      expect(getSpinWaitState(manila('03:00') + HOUR, manila('03:00'))).toBe('countdown');
   });

   it('a bad date never says "ready"', () => {
      expect(getSpinWaitState(Number.NaN, manila('12:00'))).toBe('countdown');
   });

   it('checks the server again only once the spin is due within 10 minutes', () => {
      const now = manila('12:00');
      const poll = (unlocksAt: number) => shouldPollSpin({ unlocksAt, now, visible: true, wheelShown: false, polls: 0 });
      expect(poll(now + 2 * HOUR)).toBe(false);
      expect(poll(now + 11 * 60_000)).toBe(false);
      expect(poll(now + 10 * 60_000)).toBe(true);
      expect(poll(now - HOUR)).toBe(true);
      expect(poll(Number.NaN)).toBe(false);
   });

   it('the unlock date is on Manila’s calendar', () => {
      // 17:30 UTC on Dec 3 is already Dec 4 in Manila.
      expect(spinUnlockLabel('2026-12-03T17:30:00Z')).toBe('Fri, Dec 4');
      expect(spinUnlockLabel('not a date')).toBe('');
   });
});

describe('repay page: "It unlocks …" only from the server’s spaced date (my_spin_opens_if_paid)', () => {
   const now = manila('12:00');
   it('unknown (loading, null, empty): no date', () => {
      expect(repaySpinUnlockDate(undefined, false, now)).toBeNull();
      expect(repaySpinUnlockDate(null, false, now)).toBeNull();
      expect(repaySpinUnlockDate('', false, now)).toBeNull();
      expect(repaySpinUnlockDate('not a date', false, now)).toBeNull();
   });

   it('a time still ahead: that date, on Manila’s calendar', () => {
      const at = repaySpinUnlockDate('2026-12-06T02:00:00+00:00', false, now);
      expect(at?.toISOString()).toBe('2026-12-06T02:00:00.000Z');
      expect(spinUnlockLabel(at as Date)).toBe('Sun, Dec 6');
   });

   it('a time already past: no date (it opens right away)', () => {
      expect(repaySpinUnlockDate('2026-12-01T02:00:00+00:00', false, now)).toBeNull();
      expect(repaySpinUnlockDate(new Date(now).toISOString(), false, now)).toBeNull();
   });

   it('a failed read (e.g. the function is not deployed yet): no date, even with a stale value', () => {
      expect(repaySpinUnlockDate(undefined, true, now)).toBeNull();
      expect(repaySpinUnlockDate('2026-12-06T02:00:00+00:00', true, now)).toBeNull();
   });
});

describe('"Your next loan": which words the card may use (fixes 3, 7)', () => {
   const fundedAfter = new Date(INCOME_LADDER_FROM + HOUR).toISOString();
   const fundedBefore = new Date(INCOME_LADDER_FROM - 2 * DAY).toISOString();

   // [case, ceiling, joined, due, principal, limit, rulesKnown] → mode
   it.each([
      ['Track B, ceiling 35, loan funded after the cutoff', 35, TRACK_B, { fundedAt: fundedAfter }, 15, 15, true, 'spin'],
      ['Track B, ceiling 35, no loan out', 35, TRACK_B, null, null, 15, true, 'spin'],
      ['33 / 35 (room 2)', 35, TRACK_B, { fundedAt: fundedAfter }, 33, 33, true, 'spin'],
      ['34 / 35 (room 1)', 35, TRACK_B, { fundedAt: fundedAfter }, 34, 34, true, 'spin'],
      ['35 / 35: at the ceiling, nothing to earn', 35, TRACK_B, { fundedAt: fundedAfter }, 35, 35, true, 'neutral'],
      ['limit above the ceiling', 35, TRACK_B, { fundedAt: fundedAfter }, 45, 45, true, 'neutral'],
      ['loan smaller than the limit', 35, TRACK_B, { fundedAt: fundedAfter }, 10, 15, true, 'neutral'],
      ['team ceiling 25', 25, TRACK_B, { fundedAt: fundedAfter }, 15, 15, true, 'spin'],
      ['team ceiling 30, at it', 30, TRACK_B, { fundedAt: fundedAfter }, 30, 30, true, 'neutral'],
      ['ceiling 35 but the loan was funded before the cutoff', 35, TRACK_B, { fundedAt: fundedBefore }, 15, 15, true, 'plain'],
      ['ceiling 60', 60, TRACK_B, { fundedAt: fundedAfter }, 15, 15, true, 'plain'],
      ['ceiling 60, no loan out', 60, TRACK_B, null, null, 15, true, 'plain'],
      ['ceiling 140', 140, TRACK_B, { fundedAt: fundedAfter }, 40, 40, true, 'plain'],
      ['Track A with ceiling 35', 35, TRACK_A, { fundedAt: fundedAfter }, 15, 15, true, 'plain'],
      ['Track A with ceiling 35, no loan out', 35, TRACK_A, null, null, 15, true, 'plain'],
      ['ceiling not loaded yet', null, TRACK_B, { fundedAt: fundedAfter }, 15, 15, false, 'neutral'],
      ['ceiling not loaded yet, no loan out', null, TRACK_B, null, null, 15, false, 'neutral']
   ])('%s → %s', (_name, ceiling, joined, due, principal, limit, rulesKnown, expected) => {
      const ladder = firstLadder(ceiling, joined);
      const spinLoan = ruleForLoan(ladder, due?.fundedAt ?? null, FIRST_LADDER_DAY) === 'old_spin';
      // The older helper agrees for a borrower who was on that ladder.
      if (ladder?.prior === 'spin') expect(isPayAnytimeLoan(true, due)).toBe(spinLoan);
      const offer = getSpinOffer(limit, ceiling);
      const nextLimit = ladder?.prior === 'spin' ? offer.nextLimit : Math.min(limit + 10, ceiling ?? limit + 10);
      const mode = getNextLoanCopyMode({
         rulesKnown,
         spinLoan,
         isFullLimit: principal === null ? true : principal >= limit - 0.01,
         canGrow: nextLimit > limit,
         canSpin: offer.canSpin
      });
      expect(mode).toBe(expected);
   });

   it('a loan with no funding date is never treated as pay-anytime', () => {
      expect(isPayAnytimeLoan(true, { fundedAt: null })).toBe(false);
      expect(isPayAnytimeLoan(true, { fundedAt: 'nope' })).toBe(false);
   });
});

describe('getPayWindow for a pay-anytime loan', () => {
   const funded = INCOME_LADDER_FROM + 6 * HOUR;
   const deadline = funded + 30 * DAY;
   const due = {
      deadline: new Date(deadline).toISOString(),
      fundedAt: new Date(funded).toISOString(),
      rewardFrom: new Date(funded + 15 * DAY).toISOString()
   };

   it('the strip turns green on day 3, when the spin opens (not the halfway day)', () => {
      expect(getPayWindow(due, funded, { lowIncome: true })?.start).toBe(funded + 3 * DAY);
      expect(getPayWindow(due, funded + DAY, { lowIncome: true })?.status).toBe('early');
      expect(getPayWindow(due, funded + 4 * DAY, { lowIncome: true })?.status).toBe('best');
      expect(getPayWindow(due, deadline + HOUR, { lowIncome: true })?.status).toBe('late');
   });

   it('the same loan without the flag keeps the 2nd half', () => {
      expect(getPayWindow(due, funded)?.start).toBe(funded + 15 * DAY);
   });

   it('a loan funded before the cutoff keeps the 2nd half, even on the pay-anytime ladder', () => {
      const oldFunded = INCOME_LADDER_FROM - 2 * DAY;
      const old = {
         deadline: new Date(oldFunded + 30 * DAY).toISOString(),
         fundedAt: new Date(oldFunded).toISOString(),
         rewardFrom: new Date(oldFunded + 15 * DAY).toISOString()
      };
      const window = getPayWindow(old, oldFunded + DAY, { lowIncome: true });
      expect(window?.start).toBe(oldFunded + 15 * DAY);
      expect(window?.status).toBe('early'); // first half
      expect(getPayWindow(old, oldFunded + 16 * DAY, { lowIncome: true })?.status).toBe('best'); // second half
   });

   it('a two-payment loan runs to its final due day', () => {
      const split = { ...due, deadline: new Date(funded + 15 * DAY).toISOString(), finalDeadline: new Date(deadline).toISOString() };
      expect(getPayWindow(split, funded, { lowIncome: true })?.deadline).toBe(deadline);
   });
});

describe('the help page states only the reader’s own rule (fix 10)', () => {
   it.each([
      ['signed out', { signedIn: false, ceilingKnown: true, ceiling: 35, joinedAt: TRACK_B }, 'neutral'],
      ['signed in, ceiling not loaded', { signedIn: true, ceilingKnown: false, ceiling: null, joinedAt: TRACK_B }, 'neutral'],
      // No loans out (loaded): their rule. With loans not loaded yet, or an old loan out: see creditLevelsTiming.test.
      ['Track B, ceiling 35', { signedIn: true, ceilingKnown: true, ceiling: 35, joinedAt: TRACK_B, loans: [] }, 'anytime'],
      ['Track B, team ceiling 30', { signedIn: true, ceilingKnown: true, ceiling: 30, joinedAt: TRACK_B, loans: [] }, 'anytime'],
      ['Track B, ceiling 60', { signedIn: true, ceilingKnown: true, ceiling: 60, joinedAt: TRACK_B }, 'second_half'],
      ['Track B, ceiling 140', { signedIn: true, ceilingKnown: true, ceiling: 140, joinedAt: TRACK_B }, 'second_half'],
      ['Track A, ceiling 35', { signedIn: true, ceilingKnown: true, ceiling: 35, joinedAt: TRACK_A }, 'second_half'],
      ['no ceiling', { signedIn: true, ceilingKnown: true, ceiling: null, joinedAt: TRACK_B }, 'second_half']
   ] as const)('%s → %s (during the first spin ladder)', (_name, input, expected) => {
      const { ceiling, joinedAt, ...rest } = input;
      expect(getTimingRule({ ...rest, ladder: firstLadder(ceiling, joinedAt), now: FIRST_LADDER_DAY })).toBe(expected);
   });

   it('no version mentions another rule', () => {
      const text = (rule: keyof typeof TIMING_COPY) => {
         const copy = TIMING_COPY[rule];
         return [copy.tip, copy.faqAnswer, copy.quiz.q, copy.quiz.correctLine, copy.quiz.wrongLine, ...copy.quiz.options].join(' ');
      };
      expect(text('anytime')).not.toMatch(/2nd half|first half/i);
      // No spin and no amount is promised on the help page (the Dashboard shows what a repayment adds).
      expect(text('anytime')).not.toMatch(/spin|\$\d|\+\d|each month/i);
      expect(text('neutral')).not.toMatch(/2nd half|first half|spin|any time/i);
      expect(text('second_half')).not.toMatch(/spin/i);
      for (const rule of ['anytime', 'neutral', 'second_half'] as const) {
         const { quiz } = TIMING_COPY[rule];
         expect(quiz.options[quiz.answer]).toBeTruthy();
      }
   });
});

describe('review 2026-11-29: server times parse on old WebKit (fix 12)', () => {
   it('trims Postgres microseconds and reads the short forms', () => {
      expect(parseServerTime('2026-12-01T03:04:05.123456+00:00')).toBe(Date.parse('2026-12-01T03:04:05.123Z'));
      expect(parseServerTime('2026-12-01 03:04:05.5+00')).toBe(Date.parse('2026-12-01T03:04:05.500Z'));
      expect(parseServerTime('2026-12-01T03:04:05Z')).toBe(Date.parse('2026-12-01T03:04:05Z'));
      expect(parseServerTime(Date.parse('2026-12-01T03:04:05Z'))).toBe(Date.parse('2026-12-01T03:04:05Z'));
   });

   it('a date-only string is not mistaken for a short offset', () => {
      expect(parseServerTime('2026-12-01')).toBe(Date.parse('2026-12-01'));
      expect(parseServerTime('2026-12-01T03:04:05-08')).toBe(Date.parse('2026-12-01T11:04:05Z'));
   });

   it('anything unreadable is NaN, never a throw', () => {
      for (const value of [null, undefined, '', 'not a date', Number.NaN, Number.POSITIVE_INFINITY]) {
         expect(Number.isNaN(parseServerTime(value))).toBe(true);
      }
   });

   it('the countdown label: a date for a microsecond timestamp, "" (text without a date) when unreadable', () => {
      expect(spinUnlockLabel('2026-12-04T02:00:00.123456+00:00')).toBe('Fri, Dec 4');
      expect(spinUnlockLabel('garbage')).toBe('');
      expect(repaySpinUnlockDate('2026-12-06T02:00:00.654321+00:00', false, manila('12:00'))?.toISOString()).toBe(
         '2026-12-06T02:00:00.654Z'
      );
   });
});

describe('review 2026-11-29: the day a spin really opens (fix 9)', () => {
   const at = (iso: string) => Date.parse(iso);
   it.each([
      ['20:59 → same time', '2026-12-04T20:59:00+08:00', '2026-12-04T20:59:00+08:00'],
      ['21:00:30 → same time (the 21:00 run)', '2026-12-04T21:00:30+08:00', '2026-12-04T21:00:30+08:00'],
      ['21:01 → next day 08:00', '2026-12-04T21:01:00+08:00', '2026-12-05T08:00:00+08:00'],
      ['23:30 → next day 08:00', '2026-12-04T23:30:00+08:00', '2026-12-05T08:00:00+08:00'],
      ['03:00 → same day 08:00', '2026-12-04T03:00:00+08:00', '2026-12-04T08:00:00+08:00'],
      ['00:00 → same day 08:00', '2026-12-04T00:00:00+08:00', '2026-12-04T08:00:00+08:00'],
      ['08:00 → unchanged', '2026-12-04T08:00:00+08:00', '2026-12-04T08:00:00+08:00'],
      ['07:59:59 → 08:00', '2026-12-04T07:59:59+08:00', '2026-12-04T08:00:00+08:00'],
      ['month end: Nov 30 22:00 → Dec 1 08:00', '2026-11-30T22:00:00+08:00', '2026-12-01T08:00:00+08:00'],
      ['year end: Dec 31 23:30 → Jan 1 08:00', '2026-12-31T15:30:00Z', '2027-01-01T00:00:00Z'],
      ['UTC date is the day before Manila: Dec 3 23:30Z (Dec 4 07:30 Manila) → Dec 4 08:00', '2026-12-03T23:30:00Z', '2026-12-04T00:00:00Z']
   ])('%s', (_name, unlock, opens) => {
      expect(spinOpensAt(at(unlock))).toBe(at(opens));
   });

   it('NaN stays NaN', () => {
      expect(Number.isNaN(spinOpensAt(Number.NaN))).toBe(true);
   });

   it('the opening time is always inside the server window, and never before the unlock time', () => {
      const start = Date.parse('2026-12-04T00:00:00Z');
      for (let minutes = 0; minutes < 2 * 24 * 60; minutes += 7) {
         const unlock = start + minutes * 60_000 + 13_000;
         const opens = spinOpensAt(unlock);
         expect(isSpinWindowOpen(opens)).toBe(true);
         expect(opens).toBeGreaterThanOrEqual(unlock);
         expect(opens - unlock).toBeLessThan(11 * HOUR + 60_000);
      }
   });

   it('labels show the opening day: 23:30 Dec 4 reads "Sat, Dec 5"', () => {
      expect(spinUnlockLabel('2026-12-04T15:30:00+00:00')).toBe('Sat, Dec 5');
   });

   it('repay note: a late-night unlock that just passed still shows tomorrow (it is not open yet)', () => {
      const now = Date.parse('2026-12-04T23:45:00+08:00');
      const opens = repaySpinUnlockDate('2026-12-04T15:30:00+00:00', false, now); // 23:30 Manila, 15 min ago
      expect(opens?.getTime()).toBe(Date.parse('2026-12-05T08:00:00+08:00'));
   });
});

describe('review 2026-11-29: spin checks never run all night or forever (fix 6)', () => {
   const base = { visible: true, wheelShown: false, polls: 0 };
   const dueAt = manila('00:00') - DAY;

   it('in the day, due, visible: checks', () => {
      expect(shouldPollSpin({ ...base, unlocksAt: dueAt, now: manila('12:00') })).toBe(true);
   });

   it.each(['21:01', '23:30', '03:00', '07:59'])('at night (%s Manila): no checks', (clock) => {
      expect(shouldPollSpin({ ...base, unlocksAt: dueAt, now: manila(clock) })).toBe(false);
   });

   it('hidden tab: no checks', () => {
      expect(shouldPollSpin({ ...base, unlocksAt: dueAt, now: manila('12:00'), visible: false })).toBe(false);
   });

   it('the wheel is already showing: no checks', () => {
      expect(shouldPollSpin({ ...base, unlocksAt: dueAt, now: manila('12:00'), wheelShown: true })).toBe(false);
   });

   it('a spin the server never opens (paused): stops after MAX_SPIN_POLLS checks', () => {
      let polls = 0;
      // A whole open day, one tick a minute.
      for (let minute = 0; minute <= 13 * 60; minute += 1) {
         if (shouldPollSpin({ ...base, unlocksAt: dueAt, now: manila('08:00') + minute * 60_000, polls })) polls += 1;
      }
      expect(polls).toBe(MAX_SPIN_POLLS);
      expect(MAX_SPIN_POLLS).toBe(30);
   });
});

describe('review 2026-11-29: what the spin card renders (fix 8)', () => {
   it.each([
      ['spin still loading', { spin: undefined, spinFailed: false, spinShows: false, next: undefined, nextFailed: false }, 'loading'],
      ['spin read failed', { spin: undefined, spinFailed: true, spinShows: false, next: undefined, nextFailed: false }, 'fallback'],
      ['a spin to watch', { spin: { id: 'a' }, spinFailed: false, spinShows: true, next: undefined, nextFailed: false }, 'wheel'],
      [
         'a cached spin whose refetch failed: still the wheel',
         { spin: { id: 'a' }, spinFailed: true, spinShows: true, next: undefined, nextFailed: false },
         'wheel'
      ],
      ['no spin, next still loading', { spin: null, spinFailed: false, spinShows: false, next: undefined, nextFailed: false }, 'loading'],
      ['no spin, next read failed', { spin: null, spinFailed: false, spinShows: false, next: undefined, nextFailed: true }, 'fallback'],
      ['no spin, none waiting', { spin: null, spinFailed: false, spinShows: false, next: null, nextFailed: false }, 'fallback'],
      [
         'no spin, one waiting',
         { spin: null, spinFailed: false, spinShows: false, next: { unlocks_at: 'x' }, nextFailed: false },
         'countdown'
      ],
      [
         'a spin hidden for this session, none waiting',
         { spin: { id: 'a' }, spinFailed: false, spinShows: false, next: null, nextFailed: false },
         'fallback'
      ]
   ] as const)('%s → %s', (_name, input, expected) => {
      expect(getSpinPromptState(input)).toBe(expected);
   });

   it('a "nothing" cached by the dashboard: no fallback flash before the fresh read (the new spin may be on its way)', () => {
      const stale = { spin: null, spinFailed: false, spinShows: false, next: null, nextFailed: false };
      expect(getSpinPromptState({ ...stale, spinFresh: false, nextFresh: false })).toBe('loading');
      expect(getSpinPromptState({ ...stale, spinFresh: true, nextFresh: false })).toBe('loading');
      expect(getSpinPromptState({ ...stale, spinFresh: true, nextFresh: true })).toBe('fallback');
   });

   it('a fresh read that failed still ends in the fallback', () => {
      expect(
         getSpinPromptState({ spin: undefined, spinFailed: true, spinFresh: true, spinShows: false, next: undefined, nextFailed: false })
      ).toBe('fallback');
      expect(
         getSpinPromptState({
            spin: null,
            spinFailed: false,
            spinFresh: true,
            spinShows: false,
            next: undefined,
            nextFailed: true,
            nextFresh: true
         })
      ).toBe('fallback');
   });

   it('a cached waiting spin or spin to watch still shows at once (no blank)', () => {
      expect(
         getSpinPromptState({
            spin: null,
            spinFailed: false,
            spinFresh: false,
            spinShows: false,
            next: { unlocks_at: 'x' },
            nextFailed: false,
            nextFresh: false
         })
      ).toBe('countdown');
      expect(
         getSpinPromptState({ spin: { id: 'a' }, spinFailed: false, spinFresh: false, spinShows: true, next: undefined, nextFailed: false })
      ).toBe('wheel');
   });
});

describe('review 2026-11-29: a spin whose "seen" won\'t save (fix 7)', () => {
   it('saved: carry on', () => {
      expect(afterSpinSave(true, 0)).toEqual({ failures: 0, proceed: true, showError: false, hide: false });
      expect(afterSpinSave(true, 1)).toEqual({ failures: 0, proceed: true, showError: false, hide: false });
   });

   it('first failure: show the line, stay (buttons work again)', () => {
      expect(afterSpinSave(false, 0)).toEqual({ failures: 1, proceed: false, showError: true, hide: false });
   });

   it('second failure in a row: hide for this session and carry on', () => {
      expect(afterSpinSave(false, 1)).toEqual({ failures: 2, proceed: true, showError: false, hide: true });
   });
});

describe('review 2026-11-29: the result before the ceiling is known (fix 10)', () => {
   it('unknown ceiling, $28 → $30: no "win +$1", no bar, no "top", no trophy', () => {
      const view = getSpinResultView({ fromLimit: 28, toLimit: 30, ceiling: null, ceilingKnown: false });
      expect(view.offerPlay).toBe(false);
      expect(view.upNext).toBeNull();
      expect(view.showTop).toBe(false);
      expect(view.badge.en).toBe('$30 club');
   });

   it('unknown ceiling, $33 → $35: never "Top of the ladder"', () => {
      expect(getSpinResultView({ fromLimit: 33, toLimit: 35, ceiling: null, ceilingKnown: false }).badge.en).toBe('On-time payer');
   });

   it('known ceiling 30 at $30: the top, no "win +$1"', () => {
      const view = getSpinResultView({ fromLimit: 28, toLimit: 30, ceiling: 30, ceilingKnown: true });
      expect(view).toMatchObject({ offerPlay: false, upNext: null, showTop: true });
      expect(view.badge.en).toBe('Top of the ladder');
   });

   it('known ceiling 35 at $18: the bar and the "win +$1"', () => {
      const view = getSpinResultView({ fromLimit: 15, toLimit: 18, ceiling: 35, ceilingKnown: true });
      expect(view.offerPlay).toBe(true);
      expect(view.upNext?.at).toBe(20);
      expect(view.showTop).toBe(false);
   });
});

describe('review 2026-11-29: "Paying earns a spin" only with room under the ceiling (fix 2)', () => {
   const base = { ceilingKnown: true, clearsLoan: true, shouldLevelUp: true, earnsSpin: true, funded: true, limit: 15, ceiling: 35 };
   it('room left: shown', () => {
      expect(showRepaySpinNote(base)).toBe(true);
      expect(showRepaySpinNote({ ...base, limit: 34 })).toBe(true);
   });
   it('at the ceiling (35 / 35) or above: hidden', () => {
      expect(showRepaySpinNote({ ...base, limit: 35 })).toBe(false);
      expect(showRepaySpinNote({ ...base, limit: 40 })).toBe(false);
   });
   it('ceiling not known yet: hidden', () => {
      expect(showRepaySpinNote({ ...base, ceilingKnown: false })).toBe(false);
   });
   it('not a spin payment: hidden', () => {
      expect(showRepaySpinNote({ ...base, earnsSpin: false })).toBe(false);
      expect(showRepaySpinNote({ ...base, shouldLevelUp: false })).toBe(false);
      expect(showRepaySpinNote({ ...base, clearsLoan: false })).toBe(false);
      expect(showRepaySpinNote({ ...base, funded: false })).toBe(false);
   });
});

describe('review 2026-11-29: a pay-anytime loan with a microsecond funding time (fix 12)', () => {
   it('is still recognised (never falls back to the 2nd-half rule)', () => {
      const funded = new Date(INCOME_LADDER_FROM + HOUR).toISOString().replace('Z', '123+00:00');
      expect(funded).toMatch(/\.\d{6}\+00:00$/);
      expect(isPayAnytimeLoan(true, { fundedAt: funded })).toBe(true);
   });
});

// ════ Their rule since the switch (my_limit_ceiling mode 'budget') ═══════════════════════════════════════
// A full-limit loan held into its 2nd half and paid on time grows the limit by their step; paid earlier, but
// `earlyDays` or more after funding, it gets ONE spin that usually adds nothing; sooner, nothing. Never more
// than their month allows. (This replaced "pay any time, the whole month's budget in the 2nd half".)

describe("the rule for one loan comes from the server's answer and the funding date, never from a ceiling number", () => {
   const before = new Date(LADDER5_FROM - HOUR).toISOString();
   const after = new Date(LADDER5_FROM).toISOString();
   const budget5 = { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5 } as const;
   const step = { mode: 'step', prior: 'step', budget: null, budgetLeft: null } as const;
   it('their rule of today from the switch; the first spin ladder before it (when the server says they were on it)', () => {
      expect(ruleForLoan(budget5, after)).toBe('budget');
      expect(ruleForLoan(budget5, before)).toBe('old_spin');
      expect(ruleForLoan({ ...budget5, prior: 'step' }, before)).toBe('step');
      expect(ruleForLoan(step, after)).toBe('step');
      expect(ruleForLoan({ ...step, prior: 'spin' }, after)).toBe('step');
      expect(ruleForLoan({ ...step, prior: 'spin' }, before)).toBe('old_spin');
   });
   it('no loan out: the rule a loan taken now would get', () => {
      expect(ruleForLoan(budget5, null, LADDER5_FROM + DAY)).toBe('budget');
      expect(ruleForLoan(budget5, null, LADDER5_FROM - DAY)).toBe('old_spin');
      expect(ruleForLoan(budget5, 'nope', LADDER5_FROM + DAY)).toBe('budget');
   });
   it('nothing known: the plain rule (screens also hold back rule words until the ceiling has loaded)', () => {
      expect(ruleForLoan(null, after)).toBe('step');
      expect(ruleForLoan(undefined, null)).toBe('step');
   });
   it('a microsecond funding time is read correctly on both sides of the switch', () => {
      expect(ruleForLoan(budget5, after.replace('Z', '123+00:00'))).toBe('budget');
      expect(ruleForLoan(budget5, before.replace('Z', '123+00:00'))).toBe('old_spin');
   });
   it('the same ceiling number, two rules: only the mode decides', () => {
      expect(ruleForLoan({ mode: 'budget', prior: 'step', budget: 5, budgetLeft: 5 }, after)).toBe('budget');
      expect(ruleForLoan({ mode: 'step', prior: 'step' }, after)).toBe('step');
   });
});

describe('their rule since the switch: where paying now falls', () => {
   const funded = LADDER5_FROM + 6 * HOUR;
   const earnsFrom = tierEarnsFrom(new Date(funded).toISOString(), 7);
   const growsFrom = funded + 15 * DAY;
   const deadline = funded + 30 * DAY;
   const at = (now: number) => tierPhaseAt({ now, earnsFrom, growsFrom, deadline });
   it('the first 7 days: nothing is earned', () => {
      expect(earnsFrom).toBe(funded + EARLY_MIN_DAYS * DAY);
      expect(at(funded)).toBe('too_early');
      expect(at(funded + 3 * DAY)).toBe('too_early');
      expect(at(earnsFrom - 1)).toBe('too_early');
   });
   it('from day 7 to the 2nd half: one spin', () => {
      expect(at(earnsFrom)).toBe('early');
      expect(at(growsFrom - 1)).toBe('early');
   });
   it('the 2nd half, by the due day: the limit grows', () => {
      expect(at(growsFrom)).toBe('full');
      expect(at(deadline - 1)).toBe('full');
   });
   it('past the due day: nothing (a late repayment adds nothing on this rule)', () => {
      expect(at(deadline)).toBe('late');
      expect(at(deadline + DAY)).toBe('late');
   });
   it('the 7-day floor comes first: a short loan in its 2nd half but under 7 days is still too early', () => {
      const shortGrows = funded + 5 * DAY;
      expect(tierPhaseAt({ now: funded + 6 * DAY, earnsFrom, growsFrom: shortGrows, deadline })).toBe('too_early');
      expect(tierPhaseAt({ now: funded + 7 * DAY, earnsFrom, growsFrom: shortGrows, deadline })).toBe('full');
   });
   it('never fewer days than the rule itself (7), whatever the answer says; more is taken', () => {
      const iso = new Date(funded).toISOString();
      expect(tierEarnsFrom(iso, 3)).toBe(funded + 7 * DAY);
      expect(tierEarnsFrom(iso, null)).toBe(funded + 7 * DAY);
      expect(tierEarnsFrom(iso, Number.NaN)).toBe(funded + 7 * DAY);
      expect(tierEarnsFrom(iso, 10)).toBe(funded + 10 * DAY);
   });
   it('a date that cannot be read promises nothing', () => {
      expect(Number.isNaN(tierEarnsFrom(null, 7))).toBe(true);
      expect(tierPhaseAt({ now: funded + 20 * DAY, earnsFrom: Number.NaN, growsFrom, deadline })).toBe('late');
      expect(tierPhaseAt({ now: funded + 20 * DAY, earnsFrom, growsFrom: Number.NaN, deadline })).toBe('late');
      expect(tierPhaseAt({ now: funded + 20 * DAY, earnsFrom, growsFrom, deadline: Number.NaN })).toBe('late');
   });
});

describe('their rule since the switch: what the card may promise', () => {
   const offer = (
      limit: number,
      ceiling: number | null,
      budget: number | null,
      left: number | null,
      step: number | null,
      phase: TierPhase = 'full'
   ) => getTierOffer({ limit, ceiling, budget, budgetLeft: left, step, phase });
   // [case, limit, ceiling, month cap, left, step] → what a held, on-time repayment adds
   it.each([
      ['step $1, cap $3, nothing used', 10, 25, 3, 3, 1, 1],
      ['step $1, $1 left', 12, 25, 3, 1, 1, 1],
      ['step $5, cap $5, nothing used', 15, 35, 5, 5, 5, 5],
      ['step $5, $3 left this month', 17, 35, 5, 3, 5, 3],
      ['step $5, $2 of room under the top', 33, 35, 5, 5, 5, 2],
      ['step $10, cap $10', 15, 60, 10, 10, 10, 10],
      ['step $10, $4 left', 21, 60, 10, 4, 10, 4],
      ['step $10, $6 of room under the top', 74, 80, 10, 10, 10, 6],
      ['a non-whole ceiling counts in whole dollars', 34, 35.9, 5, 5, 5, 1],
      ['a non-whole rest of the month counts in whole dollars', 15, 35, 5, 2.5, 5, 2]
   ] as const)('%s → +$%i', (_name, limit, ceiling, budget, left, step, adds) => {
      for (const phase of ['too_early', 'early', 'full'] as const) {
         const o = offer(limit, ceiling, budget, left, step, phase);
         expect(o).toMatchObject({ canGrow: true, why: 'ok', known: true, full: adds, phase });
         expect(tierNextLimit(limit, o)).toBe(limit + adds);
         // Never more than their step, what is left of their month, or the room under their top.
         expect(o.full).toBeLessThanOrEqual(Math.min(step, left, Math.floor(ceiling) - limit));
      }
   });
   it('their step or what is left of the month is not known: no number anywhere', () => {
      for (const o of [
         offer(15, 35, 5, null, 5),
         offer(15, 35, 5, 5, null),
         offer(15, 35, null, null, null),
         offer(15, 35, 5, Number.NaN, 5)
      ]) {
         expect(o).toMatchObject({ canGrow: true, known: false, full: 0 });
         expect(tierNextLimit(15, o)).toBeNull();
         expect(tierNextLoanLine(15, o, 'en')).toBeNull();
      }
   });
   it('the month is used up, or they are at their top: nothing is promised', () => {
      expect(offer(20, 35, 5, 0, 5)).toMatchObject({ canGrow: false, why: 'used' });
      expect(offer(20, 35, 5, 0.9, 5)).toMatchObject({ canGrow: false, why: 'used' });
      expect(offer(35, 35, 5, 5, 5)).toMatchObject({ canGrow: false, why: 'top' });
      expect(offer(40, 35, 5, 5, 5)).toMatchObject({ canGrow: false, why: 'top' });
      expect(offer(25, 25, 3, 3, 1)).toMatchObject({ canGrow: false, why: 'top' });
      expect(tierNextLimit(20, offer(20, 35, 5, 0, 5))).toBeNull();
      expect(tierNextLoanLine(20, offer(20, 35, 5, 0, 5), 'en')).toBeNull();
   });
   it('the line under the dates: hold it into the 2nd half; earlier, one spin with no sure raise; in the first days, nothing', () => {
      const dates = { growsFrom: 'Dec 25', earnsFrom: 'Dec 17' };
      expect(tierAdviceLine('too_early', dates, 'en')).toBe('Pay from Dec 25 to grow your limit. Before Dec 17, paying adds nothing.');
      expect(tierAdviceLine('early', dates, 'en')).toBe('Pay from Dec 25 to grow your limit. Pay now: one spin, no sure raise.');
      expect(tierAdviceLine('full', dates, 'en')).toBe('Pay now: these are your best days.');
      expect(tierAdviceLine('late', dates, 'en')).toBeNull();
      expect(tierAdviceLine('too_early', dates, 'fil')).toBe(
         'Magbayad mula Dec 25 para tumaas ang limit mo. Bago ang Dec 17, walang dagdag.'
      );
      expect(tierAdviceLine('early', dates, 'fil')).toBe(
         'Magbayad mula Dec 25 para tumaas ang limit mo. Kung ngayon: isang spin, walang siguradong dagdag.'
      );
      expect(tierAdviceLine('full', dates, 'fil')).toBe('Magbayad na: ito ang pinakamagandang araw mo.');
      expect(tierAdviceLine('late', dates, 'fil')).toBeNull();
   });
   it('the repay page chip: a next limit only when paying NOW grows it', () => {
      expect(tierNextLoanLine(15, offer(15, 35, 5, 5, 5, 'full'), 'en')).toBe('Next loan: $20');
      expect(tierNextLoanLine(15, offer(15, 35, 5, 5, 5, 'full'), 'fil')).toBe('Susunod na loan: $20');
      expect(tierNextLoanLine(10, offer(10, 25, 3, 3, 1, 'full'), 'en')).toBe('Next loan: $11');
      // Before the 2nd half a repayment gets a spin at most: no number, no "or more".
      for (const phase of ['too_early', 'early', 'late'] as const) {
         expect(tierNextLoanLine(15, offer(15, 35, 5, 5, 5, phase), 'en')).toBeNull();
         expect(tierNextLoanLine(15, offer(15, 35, 5, 5, 5, phase), 'fil')).toBeNull();
      }
   });
   it('no wording says "any time", names a prize, a wallet, an income, or anything about other borrowers', () => {
      const dates = { growsFrom: 'Dec 25', earnsFrom: 'Dec 17' };
      const lines = (['too_early', 'early', 'full'] as const).flatMap((phase) => [
         tierAdviceLine(phase, dates, 'en') ?? '',
         tierAdviceLine(phase, dates, 'fil') ?? '',
         tierNextLoanLine(15, offer(15, 35, 5, 5, 5, phase), 'en') ?? '',
         tierNextLoanLine(15, offer(15, 35, 5, 5, 5, phase), 'fil') ?? ''
      ]);
      const all = lines.join(' ');
      expect(all).not.toMatch(/any ?time|anumang oras|wallet|income|kita|group|tier|others|iba|\+\$\d|this month|ngayong buwan/i);
      // Spec 0 addendum: none of the banned words.
      expect(all).not.toMatch(/bet|gambl|jackpot|cashback|win money|sugal|taya/i);
   });
});

describe('their rule since the switch: which words "Your next loan" may use', () => {
   const mode = (o: Partial<Parameters<typeof getNextLoanCopyMode>[0]>) =>
      getNextLoanCopyMode({
         rulesKnown: true,
         spinLoan: false,
         isFullLimit: true,
         canGrow: true,
         canSpin: true,
         budgetLoan: true,
         budgetCanGrow: true,
         ...o
      });
   it('its own words only for a full-limit loan that can still add to the month', () => {
      expect(mode({})).toBe('budget');
      expect(mode({ budgetCanGrow: false })).toBe('neutral');
      expect(mode({ isFullLimit: false })).toBe('neutral');
      expect(mode({ rulesKnown: false })).toBe('neutral');
   });
   it("such a loan never gets the +$10 wording or the first spin ladder's", () => {
      expect(mode({ spinLoan: true })).toBe('budget');
      expect(mode({ budgetCanGrow: false, spinLoan: true })).toBe('neutral');
      expect(mode({ budgetLoan: false })).toBe('plain');
   });
   it('the strip turns green at the 2nd half (when the limit grows), not on day 3 and not on day 7', () => {
      const funded = LADDER5_FROM + 6 * HOUR;
      const deadline = funded + 30 * DAY;
      const due = {
         deadline: new Date(deadline).toISOString(),
         fundedAt: new Date(funded).toISOString(),
         rewardFrom: new Date(funded + 15 * DAY).toISOString()
      };
      const notBefore = tierEarnsFrom(due.fundedAt, 7);
      expect(getPayWindow(due, funded + DAY, { notBefore })?.start).toBe(funded + 15 * DAY);
      expect(getPayWindow(due, funded + 4 * DAY, { notBefore })?.status).toBe('early');
      expect(getPayWindow(due, funded + 8 * DAY, { notBefore })?.status).toBe('early');
      expect(getPayWindow(due, funded + 16 * DAY, { notBefore })?.status).toBe('best');
   });
   it('a very short loan: the green days never start before day 7', () => {
      const funded = LADDER5_FROM + 6 * HOUR;
      const due = {
         deadline: new Date(funded + 10 * DAY).toISOString(),
         fundedAt: new Date(funded).toISOString(),
         rewardFrom: new Date(funded + 5 * DAY).toISOString()
      };
      expect(getPayWindow(due, funded + DAY)?.start).toBe(funded + 5 * DAY);
      expect(getPayWindow(due, funded + DAY, { notBefore: tierEarnsFrom(due.fundedAt, 7) })?.start).toBe(funded + 7 * DAY);
   });
});

describe('their rule since the switch: the wheel is only a picture of what the server decided', () => {
   it('the slices are the borrower\'s own list from the server, and every other slice is "try again"', () => {
      expect(tierWheelSlices([1])).toEqual([1, 'again', 1, 'again', 1, 'again', 1, 'again']);
      expect(tierWheelSlices([1, 2])).toEqual([1, 'again', 2, 'again', 1, 'again', 1, 'again']);
      expect(tierWheelSlices([3, 5])).toEqual([3, 'again', 5, 'again', 3, 'again', 3, 'again']);
      // Unsorted, repeated or broken entries never add a slice of their own.
      expect(tierWheelSlices([5, 3, 3, Number.NaN, 0, -1])).toEqual([3, 'again', 5, 'again', 3, 'again', 3, 'again']);
   });
   it('no list: a won spin shows its own amount and nothing else; a lost one has no wheel', () => {
      expect(tierWheelSlices(null, 2)).toEqual([2, 'again', 2, 'again', 2, 'again', 2, 'again']);
      expect(tierWheelSlices([], 1)).toEqual([1, 'again', 1, 'again', 1, 'again', 1, 'again']);
      expect(tierWheelSlices(null)).toBeNull();
      expect(tierWheelSlices([], 0)).toBeNull();
      expect(tierWheelSlices(undefined, 0)).toBeNull();
   });
   it("never anyone else's numbers: only what is in the list (or the amount they won)", () => {
      for (const prizes of [[1], [1, 2], [3, 5]]) {
         const numbers = (tierWheelSlices(prizes) ?? []).filter((value) => value !== 'again');
         expect(numbers.every((value) => prizes.includes(value as number))).toBe(true);
         // Always enough slices that the wheel never falls back to the first spin ladder's (+$2 to +$5).
         expect(tierWheelSlices(prizes)?.length).toBe(8);
      }
   });
   it('a won spin lands on a slice with its amount; never on "try again"', () => {
      for (const [prizes, amount] of [
         [[1], 1],
         [[1, 2], 1],
         [[1, 2], 2],
         [[3, 5], 3],
         [[3, 5], 5]
      ] as const) {
         const wheel = tierWheelSlices(prizes) as Array<number | 'again'>;
         const landing = pickLandingSlices(wheel, amount);
         expect(landing.relabel).toBeNull();
         expect(landing.indexes.length).toBeGreaterThan(0);
         for (const index of landing.indexes) expect(wheel[index]).toBe(amount);
      }
   });
   it('a lost spin lands on "try again", never on a number', () => {
      for (const prizes of [[1], [1, 2], [3, 5]]) {
         const wheel = tierWheelSlices(prizes) as Array<number | 'again'>;
         const landing = pickLandingSlices(wheel, 0);
         expect(landing).toEqual({ indexes: [1, 3, 5, 7], relabel: null });
         for (const index of landing.indexes) expect(wheel[index]).toBe('again');
      }
      // The first spin ladder's wheel has "try again" slices too; a zero lands there as well.
      expect(pickLandingSlices(WHEEL, 0)).toEqual({ indexes: [1, 6], relabel: null });
   });
   it('a prize cut to what was left (an amount no slice shows) is relabelled on a number slice', () => {
      const wheel = tierWheelSlices([3, 5]) as Array<number | 'again'>;
      const landing = pickLandingSlices(wheel, 2);
      expect(landing.relabel).toBe(2);
      for (const index of landing.indexes) expect(wheel[index]).not.toBe('again');
      // The first spin ladder's wheel is unchanged.
      expect(pickLandingSlices(WHEEL, 3).relabel).toBeNull();
      expect(pickLandingSlices(WHEEL, 1).relabel).toBe(1);
   });
   it('the saved row says which kind of spin it is', () => {
      expect(spinRowKind({ kind: 'early' })).toBe('early');
      expect(spinRowKind({ kind: 'full' })).toBe('full');
      expect(spinRowKind({ kind: 'spin' })).toBe('spin');
      expect(spinRowKind({ kind: null })).toBe('spin');
      expect(spinRowKind({})).toBe('spin');
      expect(spinRowKind(null)).toBe('spin');
   });
   it('a won spin: the wheel shows the raise', () => {
      expect(getSpinView({ from_limit: 15, to_limit: 16, drawn: 1, bonus: 0, kind: 'early' })).toEqual({
         show: true,
         fromLimit: 15,
         toLimit: 16,
         amount: 1,
         bonus: 0,
         lost: false
      });
      expect(getSpinView({ from_limit: 10, to_limit: 11, kind: 'early' })).toMatchObject({ show: true, amount: 1, lost: false });
   });
   it('no "win +$1 for your next spin" on this rule', () => {
      const base = { fromLimit: 15, toLimit: 16, ceiling: 35, ceilingKnown: true };
      expect(getSpinResultView(base).offerPlay).toBe(true);
      expect(getSpinResultView({ ...base, sharkOffer: false }).offerPlay).toBe(false);
   });
   it('the badge bar works from a $10 limit', () => {
      expect(nextBadge(11, 25)).toMatchObject({ at: 20 });
      expect(nextBadge(11, 25)?.progress).toBeGreaterThan(0);
      expect(nextBadge(11, 25)?.progress).toBeLessThanOrEqual(1);
      expect(nextBadge(10, 25)?.progress).toBeGreaterThan(0);
   });
});

describe('a lost spin: "Try again next time", kindly, with the bar to a sure +$1', () => {
   it('the row the server writes for a lost spin (drawn 0, nothing added) is shown, not swallowed', () => {
      expect(getSpinView({ from_limit: 15, to_limit: 15, drawn: 0, bonus: 0, kind: 'early' })).toEqual({
         show: true,
         fromLimit: 15,
         toLimit: 15,
         amount: 0,
         bonus: 0,
         lost: true
      });
      // Postgres numerics may arrive as text.
      expect(getSpinView({ from_limit: '15', to_limit: '15', drawn: '0', kind: 'early' })).toMatchObject({ show: true, lost: true });
   });
   it('anything else with no raise is still nothing to show (as before)', () => {
      // A first-spin-ladder spin the unlock job closed with no raise.
      expect(getSpinView({ from_limit: 35, to_limit: 35, drawn: 3, kind: 'spin' })).toMatchObject({ show: false, lost: false });
      expect(getSpinView({ from_limit: 35, to_limit: 35, drawn: 0, kind: 'spin' })).toMatchObject({ show: false });
      expect(getSpinView({ from_limit: 35, to_limit: 35, drawn: 0 })).toMatchObject({ show: false });
      // A spin that drew something and was cut to nothing when it opened.
      expect(getSpinView({ from_limit: 35, to_limit: 35, drawn: 1, kind: 'early' })).toMatchObject({ show: false });
      // No drawn value at all: we can't tell it was a lost spin.
      expect(getSpinView({ from_limit: 35, to_limit: 35, kind: 'early' })).toMatchObject({ show: false });
      expect(getSpinView({ from_limit: 35, to_limit: 35, drawn: null, kind: 'early' })).toMatchObject({ show: false });
      expect(getSpinView({ from_limit: 35, to_limit: 35, drawn: '', kind: 'early' })).toMatchObject({ show: false });
      // A lower limit is never "lost".
      expect(getSpinView({ from_limit: 35, to_limit: 33, drawn: 0, kind: 'early' })).toMatchObject({ show: false });
   });
   it('says it kindly, in both languages, and never as a loss of money', () => {
      const en = getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: false, locale: 'en' });
      expect(en.title).toBe('Try again next time');
      expect(en.body).toBe('No raise this time. Thank you for paying.');
      const fil = getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: false, locale: 'fil' });
      expect(fil.title).toBe('Subukan ulit sa susunod');
      expect(fil.body).toBe('Walang dagdag ngayon. Salamat sa pagbabayad.');
      expect(`${en.title} ${en.body} ${fil.title} ${fil.body}`).not.toMatch(/lost|lose|talo|bet|gambl|jackpot|cashback|sugal/i);
   });
   it.each([
      [1, 5, 4],
      [2, 5, 3],
      [4, 5, 1],
      [1, 3, 2]
   ])('%i of %i: "%i more and you get +$1 for sure"', (notches, notchesFor, more) => {
      const en = getLostSpinView({ notches, notchesFor, sureWaiting: false, locale: 'en' });
      expect(en.bar).toEqual({ have: notches, need: notchesFor, line: `${more} more and you get +$1 for sure` });
      expect(en.sure).toBeNull();
      const fil = getLostSpinView({ notches, notchesFor, sureWaiting: false, locale: 'fil' });
      expect(fil.bar).toEqual({ have: notches, need: notchesFor, line: `${more} pa at sigurado na ang +$1 mo` });
   });
   it('this spin filled the bar and the +$1 is waiting to be claimed: the +$1 is theirs, the bar shows full', () => {
      const en = getLostSpinView({ notches: 0, notchesFor: 5, sureWaiting: true, locale: 'en' });
      expect(en.sure).toBe('You filled the bar: +$1 is yours.');
      expect(en.bar).toEqual({ have: 5, need: 5, line: 'You filled the bar: +$1 is yours.' });
      expect(getLostSpinView({ notches: 0, notchesFor: 5, sureWaiting: true, locale: 'fil' }).sure).toBe(
         'Napuno mo ang bar: sa iyo na ang +$1.'
      );
   });
   it('the bar reads empty and no +$1 is waiting: we cannot tell why, so nothing is said about it', () => {
      expect(getLostSpinView({ notches: 0, notchesFor: 5, sureWaiting: false, locale: 'en' })).toMatchObject({ bar: null, sure: null });
   });
   it('the bar is full but needs a repayment first (sure_needs_repay): it stays full and says what unlocks it', () => {
      const en = getLostSpinView({ notches: 5, notchesFor: 5, sureWaiting: false, sureNeedsRepay: true, locale: 'en' });
      expect(en.bar).toEqual({ have: 5, need: 5, line: 'Your +$1 is ready. Repay a loan on time to unlock it.' });
      // Nothing was given: never "it is yours".
      expect(en.sure).toBeNull();
      const fil = getLostSpinView({ notches: 5, notchesFor: 5, sureWaiting: false, sureNeedsRepay: true, locale: 'fil' });
      expect(fil.bar).toEqual({ have: 5, need: 5, line: 'Handa na ang +$1 mo. Magbayad ng loan on time para ma-unlock ito.' });
      // Full without that fact (an older server, or it is about to pay out): nothing is said, as before.
      expect(getLostSpinView({ notches: 5, notchesFor: 5, sureWaiting: false, locale: 'en' })).toMatchObject({ bar: null, sure: null });
      // The fact alone never fills a bar that is not full, and never changes "it is yours".
      expect(getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: false, sureNeedsRepay: true, locale: 'en' }).bar).toEqual({
         have: 2,
         need: 5,
         line: '3 more and you get +$1 for sure'
      });
      expect(getLostSpinView({ notches: 0, notchesFor: 5, sureWaiting: true, sureNeedsRepay: true, locale: 'en' }).sure).toBe(
         'You filled the bar: +$1 is yours.'
      );
      expect(`${en.bar?.line} ${fil.bar?.line}`).not.toMatch(/\btier\b|STARTER|CORE|GROWTH|PRIME|NO LOAN|₱/i);
   });
   it('a +$1 waiting from before never turns "2 of 5" into "it is yours"', () => {
      const view = getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: true, locale: 'en' });
      expect(view.sure).toBeNull();
      expect(view.bar?.line).toBe('3 more and you get +$1 for sure');
   });
   it('the numbers are not known (not loaded, not fresh, or nonsense): the kind words only, no bar', () => {
      for (const [notches, notchesFor] of [
         [null, null],
         [2, null],
         [null, 5],
         [undefined, undefined],
         [Number.NaN, 5],
         [2, 0],
         [-1, 5],
         [5, 5],
         [7, 5]
      ] as const) {
         const view = getLostSpinView({ notches, notchesFor, sureWaiting: true, locale: 'en' });
         expect(view.title).toBe('Try again next time');
         expect(view.bar).toBeNull();
         expect(view.sure).toBeNull();
      }
   });
});

describe('earned raises are claimed: what the server says is waiting', () => {
   it('reads the total and whether a sure +$1 is among it', () => {
      expect(
         parseLimitClaims({
            total: 2,
            items: [
               { id: 'a', amount: 1, what: 'repaid' },
               { id: 'b', amount: 1, what: 'spin' }
            ]
         })
      ).toEqual({
         total: 2,
         sureWaiting: false
      });
      expect(parseLimitClaims({ total: 1, items: [{ id: 'a', amount: 1, what: 'bonus' }] })).toEqual({ total: 1, sureWaiting: true });
      expect(parseLimitClaims({ total: '3', items: [] })).toEqual({ total: 3, sureWaiting: false });
   });
   it('anything unreadable, empty or zero is "nothing waiting" (the card stays hidden)', () => {
      for (const raw of [
         null,
         undefined,
         'x',
         7,
         {},
         { total: 0, items: [] },
         { total: -1 },
         { total: null },
         { total: true },
         { total: 'abc' },
         { total: '', items: [{ what: 'bonus' }] },
         { items: [{ amount: 1, what: 'bonus' }] }
      ]) {
         expect(parseLimitClaims(raw)).toEqual({ total: 0, sureWaiting: false });
      }
   });
   it("the amount is the server's total, never added up here from the items", () => {
      expect(
         parseLimitClaims({
            total: 1,
            items: [
               { amount: 5, what: 'spin' },
               { amount: 5, what: 'spin' }
            ]
         }).total
      ).toBe(1);
   });
   it('the claim answer: the new limit only when something was really claimed', () => {
      expect(parseClaimResult({ claimed: 2, new_limit: 17, remaining: 0 })).toEqual({ claimed: 2, newLimit: 17, remaining: 0, waiting: null });
      expect(parseClaimResult({ claimed: '1', new_limit: '16', remaining: 0 })).toEqual({ claimed: 1, newLimit: 16, remaining: 0, waiting: null });
      // Tapped twice, or claimed in another tab: nothing to celebrate, nothing waiting.
      expect(parseClaimResult({ claimed: 0, new_limit: 17, remaining: 0 })).toEqual({ claimed: 0, newLimit: null, remaining: 0, waiting: null });
      // A claim with no limit to show is not celebrated.
      expect(parseClaimResult({ claimed: 1, new_limit: null, remaining: 0 })).toEqual({ claimed: 0, newLimit: null, remaining: 0, waiting: null });
      expect(parseClaimResult(null)).toBeNull();
      expect(parseClaimResult('ok')).toBeNull();
      expect(parseClaimResult({})).toBeNull();
      expect(parseClaimResult({ claimed: true, remaining: '' })).toBeNull();
   });
   it('the claim answer: "not now" is an answer, with what still waits and why', () => {
      // Refused for now: nothing claimed, everything still waits.
      expect(parseClaimResult({ claimed: 0, new_limit: 15, remaining: 2, waiting: true, reason: 'overdue' })).toEqual({
         claimed: 0,
         newLimit: null,
         remaining: 2,
         waiting: 'overdue'
      });
      expect(parseClaimResult({ claimed: 0, new_limit: 15, remaining: 2, waiting: true, reason: 'hold' })).toMatchObject({ waiting: 'hold', remaining: 2 });
      // Only part fits today: that part is on the limit, the rest waits.
      expect(parseClaimResult({ claimed: 5, new_limit: 25, remaining: 5, waiting: true, reason: 'ceiling' })).toEqual({
         claimed: 5,
         newLimit: 25,
         remaining: 5,
         waiting: 'ceiling'
      });
      expect(parseClaimResult({ claimed: 0, new_limit: 25, remaining: 3, waiting: true, reason: 'ceiling' })).toMatchObject({ claimed: 0, waiting: 'ceiling' });
      // A reason this app does not know (or none) reads as a hold: neutral words, never an invented explanation.
      for (const reason of [undefined, null, '', 'tier1', 'paused', 42]) {
         expect(parseClaimResult({ claimed: 0, new_limit: 15, remaining: 1, waiting: true, reason })?.waiting).toBe('hold');
      }
      // "waiting" only when the server says exactly true.
      for (const waiting of [undefined, false, 'true', 1]) {
         expect(parseClaimResult({ claimed: 0, new_limit: 15, remaining: 1, waiting, reason: 'overdue' })?.waiting).toBeNull();
      }
      // Still waiting, even when the new limit is missing.
      expect(parseClaimResult({ claimed: 0, new_limit: null, remaining: 2, waiting: true, reason: 'hold' })).toMatchObject({ remaining: 2, waiting: 'hold' });
   });
   it('the words: one sentence and one button, in both languages, with the amount', () => {
      expect(LIMIT_CLAIM_COPY.en.earned(2)).toBe('You earned +$2');
      expect(LIMIT_CLAIM_COPY.en.claim(2)).toBe('Claim +$2');
      expect(LIMIT_CLAIM_COPY.en.newLimit(17)).toBe('New limit: $17');
      expect(LIMIT_CLAIM_COPY.fil.earned(1)).toBe('Nakuha mo ang +$1');
      expect(LIMIT_CLAIM_COPY.fil.claim(1)).toBe('Kunin ang +$1');
      expect(LIMIT_CLAIM_COPY.fil.newLimit(16)).toBe('Bagong limit: $16');
   });
});

describe('a wheel never says "New limit" for a raise that still waits to be claimed', () => {
   const waits = (over: Partial<Parameters<typeof spinRaiseWaits>[0]>) =>
      spinRaiseWaits({ lost: false, fresh: true, claimsKnown: true, claimsTotal: 0, onOwnRule: false, ...over });
   it('a fresh answer decides: something is waiting = it waits, whatever kind of spin it is', () => {
      expect(waits({ claimsTotal: 1, onOwnRule: true })).toBe(true);
      // A first-spin-ladder spin (kind 'spin') of a borrower on the rule since the switch is claimed too.
      expect(waits({ claimsTotal: 3, onOwnRule: true })).toBe(true);
      expect(waits({ claimsTotal: 3, onOwnRule: false })).toBe(true);
   });
   it('a fresh answer with nothing waiting (claims are off, or it went straight onto the limit): "New limit" may show', () => {
      expect(waits({ claimsTotal: 0, onOwnRule: true })).toBe(false);
      expect(waits({ claimsTotal: 0, onOwnRule: false })).toBe(false);
   });
   it('no fresh answer (not read yet, or the read failed): assume it waits for a borrower on the rule since the switch', () => {
      expect(waits({ fresh: false, onOwnRule: true })).toBe(true);
      expect(waits({ claimsKnown: false, onOwnRule: true })).toBe(true);
      // A stale "something is waiting" is not used either way.
      expect(waits({ fresh: false, claimsTotal: 2, onOwnRule: true })).toBe(true);
   });
   it('no fresh answer, a borrower the claims never apply to (legacy, Indonesia, the +$10 steps): as before', () => {
      expect(waits({ fresh: false, onOwnRule: false })).toBe(false);
      expect(waits({ claimsKnown: false, onOwnRule: false })).toBe(false);
   });
   it('a lost spin has no raise: nothing waits', () => {
      expect(waits({ lost: true, claimsTotal: 2, onOwnRule: true })).toBe(false);
      expect(waits({ lost: true, fresh: false, onOwnRule: true })).toBe(false);
   });
});

describe('a loan from before the switch, its raise written after it: cut to their month and their step', () => {
   const AFTER = LADDER5_FROM + DAY;
   const BEFORE = LADDER5_FROM - DAY;
   const own = (over: Record<string, unknown> = {}) =>
      ({ mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5, step: 5, ...over }) as const;
   it('only for a borrower on the rule since the switch, and only once the switch has passed', () => {
      expect(oldRuleRaiseCap(own(), AFTER)).toBe(5);
      expect(oldRuleRaiseCap(own(), LADDER5_FROM)).toBe(5);
      expect(oldRuleRaiseCap(own(), BEFORE)).toBeNull();
      expect(oldRuleRaiseCap({ mode: 'step', prior: 'spin' }, AFTER)).toBeNull();
      expect(oldRuleRaiseCap(null, AFTER)).toBeNull();
      expect(oldRuleRaiseCap(undefined, AFTER)).toBeNull();
      expect(oldRuleRaiseCap(own(), Number.NaN)).toBeNull();
   });
   it('the lower of what is left of the month and their step, in whole dollars', () => {
      expect(oldRuleRaiseCap(own({ budget: 3, budgetLeft: 3, step: 1 }), AFTER)).toBe(1);
      expect(oldRuleRaiseCap(own({ budgetLeft: 2 }), AFTER)).toBe(2);
      expect(oldRuleRaiseCap(own({ budgetLeft: 2.9 }), AFTER)).toBe(2);
      expect(oldRuleRaiseCap(own({ budgetLeft: 0 }), AFTER)).toBe(0);
      expect(oldRuleRaiseCap(own({ budget: 10, budgetLeft: 10, step: 10 }), AFTER)).toBe(10);
   });
   it('their step or what is left is not known: 0, so no number is promised', () => {
      expect(oldRuleRaiseCap(own({ budgetLeft: null }), AFTER)).toBe(0);
      expect(oldRuleRaiseCap(own({ step: null }), AFTER)).toBe(0);
      expect(oldRuleRaiseCap(own({ step: Number.NaN }), AFTER)).toBe(0);
   });
   it('the +$10 step: $15 → $25 becomes $15 → $20 (step $5), → $16 (step $1), or stays', () => {
      expect(capOldRuleNext(15, 25, null)).toBe(25);
      expect(capOldRuleNext(15, 25, 5)).toBe(20);
      expect(capOldRuleNext(15, 25, 1)).toBe(16);
      expect(capOldRuleNext(15, 25, 0)).toBe(15);
      expect(capOldRuleNext(15, 25, 10)).toBe(25);
      // Never below the limit they have, never above what the old rule gave.
      expect(capOldRuleNext(15, 15, 5)).toBe(15);
      expect(capOldRuleNext(15, 17, 5)).toBe(17);
   });
   it('the first spin ladder: "+$2 to +$5" is cut the same way; nothing left = no spin to promise', () => {
      const offer = getSpinOffer(15, 35);
      expect(capSpinOffer(offer, 15, null)).toEqual(offer);
      expect(capSpinOffer(offer, 15, 5)).toEqual(offer);
      expect(capSpinOffer(offer, 15, 3)).toEqual({ canSpin: true, min: 2, max: 3, nextLimit: 17, more: true });
      expect(capSpinOffer(offer, 15, 1)).toEqual({ canSpin: true, min: 1, max: 1, nextLimit: 16, more: false });
      expect(capSpinOffer(offer, 15, 0)).toEqual({ canSpin: false, min: 0, max: 0, nextLimit: 15, more: false });
      // At the ceiling there was nothing to cut.
      expect(capSpinOffer(getSpinOffer(35, 35), 35, 5).canSpin).toBe(false);
   });
});

describe("the preview page's made-up rule (never used with a real borrower)", () => {
   const params = (query: string) => new URLSearchParams(query);
   const budget = (over: Record<string, unknown>) => ({
      mode: 'budget',
      prior: 'step',
      budget: 5,
      budgetLeft: 5,
      step: 5,
      prizes: [1],
      earlyDays: 7,
      notches: 0,
      notchesFor: 5,
      ...over
   });
   it('reads ?mode=budget&budget=&left=&step=&prizes=&notches= and ?prior=spin; anything else is the plain rule', () => {
      expect(previewLadder(params('mode=budget&budget=5&left=3'))).toEqual(budget({ budgetLeft: 3 }));
      expect(previewLadder(params('mode=budget&budget=3&step=1&prizes=1'))).toEqual(budget({ budget: 3, budgetLeft: 3, step: 1 }));
      expect(previewLadder(params('mode=budget&budget=10&step=10&prizes=3,5&notches=2'))).toEqual(
         budget({ budget: 10, budgetLeft: 10, step: 10, prizes: [3, 5], notches: 2 })
      );
      // Nonsense falls back to the sample numbers; a step never passes the month.
      expect(previewLadder(params('mode=budget&budget=99&left=50'))).toEqual(budget({}));
      expect(previewLadder(params('mode=budget&budget=3&step=9'))).toEqual(budget({ budget: 3, budgetLeft: 3, step: 3 }));
      expect(previewLadder(params('prior=spin'))).toEqual({ mode: 'step', prior: 'spin', budget: null, budgetLeft: null });
      expect(previewLadder(params('ceiling=35'))).toBeNull();
      expect(previewLadder(params(''))).toBeNull();
   });
});
