import { describe, expect, it } from 'vitest';

import { getCreditTrack, INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import { getNextLoanCopyMode, getPayWindow, isPayAnytimeLoan } from '@/views/dashboard-v2/components/NextLoanCard';
import {
   afterSpinSave,
   budgetAdviceLine,
   budgetChipLabel,
   budgetNextLabel,
   budgetNextLoanLine,
   budgetWheelSlices,
   getBudgetOffer,
   getSpinOffer,
   getSpinPromptState,
   getSpinResultView,
   getSpinView,
   getSpinWaitState,
   isSpinWindowOpen,
   MAX_SPIN_POLLS,
   nextBadge,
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
   spinRangeLabel,
   spinRowKind,
   spinUnlockLabel
} from '@/views/dashboard-v2/limitSpinDisplay';
import { getTimingRule, TIMING_COPY } from '@/views/support/creditLevelsTiming';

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
      // On a monthly budget a repayment may add nothing (the month is used up): no spin and no amount is promised.
      expect(text('anytime')).not.toMatch(/spin|\$\d|\+\d/i);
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

// ════ The monthly budget (the two groups that pay any time) ═════════════════════════════════════════════

describe("the rule for one loan comes from the server's answer and the funding date, never from a ceiling number", () => {
   const before = new Date(LADDER5_FROM - HOUR).toISOString();
   const after = new Date(LADDER5_FROM).toISOString();
   const budget5 = { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5 } as const;
   const step = { mode: 'step', prior: 'step', budget: null, budgetLeft: null } as const;
   it('monthly budget from the switch; the first spin ladder before it (when the server says they were on it)', () => {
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
      // Both have a $35 ceiling in real life; one is on a monthly budget, the other on +$10 steps.
      expect(ruleForLoan({ mode: 'budget', prior: 'step', budget: 5, budgetLeft: 5 }, after)).toBe('budget');
      expect(ruleForLoan({ mode: 'step', prior: 'step' }, after)).toBe('step');
   });
});

describe('monthly budget: what the card may promise', () => {
   const offer = (limit: number, ceiling: number | null, budget: number | null, left: number | null, secondHalf: boolean) =>
      getBudgetOffer({ limit, ceiling, budget, budgetLeft: left, secondHalf });
   // [case, limit, ceiling, budget, left, 2nd half] → chip (en), chip (fil), big number
   it.each([
      ['$5 budget, nothing used, early', 15, 35, 5, 5, false, 'Spin: +$1 or +$2', 'Spin: +$1 o +$2', '$16+'],
      ['$5 budget, nothing used, 2nd half', 15, 35, 5, 5, true, 'Pay now: +$5 this month', 'Magbayad na: +$5 ngayong buwan', '$20'],
      ['$5 budget, $3 left, 2nd half', 17, 35, 5, 3, true, 'Pay now: +$3 this month', 'Magbayad na: +$3 ngayong buwan', '$20'],
      ['$5 budget, $1 left, early', 19, 35, 5, 1, false, 'Spin: +$1', 'Spin: +$1', '$20'],
      ['$5 budget, $1 of room under the top, early', 34, 35, 5, 5, false, 'Spin: +$1', 'Spin: +$1', '$35'],
      [
         '$5 budget, $2 of room under the top, 2nd half',
         33,
         35,
         5,
         5,
         true,
         'Pay now: +$2 this month',
         'Magbayad na: +$2 ngayong buwan',
         '$35'
      ],
      ['$2 budget, nothing used, early', 10, 25, 2, 2, false, 'Spin: +$1', 'Spin: +$1', '$11'],
      ['$2 budget, nothing used, 2nd half', 10, 25, 2, 2, true, 'Pay now: +$2 this month', 'Magbayad na: +$2 ngayong buwan', '$12'],
      ['$2 budget, $1 left, 2nd half', 11, 25, 2, 1, true, 'Pay now: +$1 this month', 'Magbayad na: +$1 ngayong buwan', '$12'],
      [
         'a non-whole ceiling counts in whole dollars',
         34,
         35.9,
         5,
         5,
         true,
         'Pay now: +$1 this month',
         'Magbayad na: +$1 ngayong buwan',
         '$35'
      ]
   ] as const)('%s', (_name, limit, ceiling, budget, left, secondHalf, en, fil, big) => {
      const o = offer(limit, ceiling, budget, left, secondHalf);
      expect(o.canGrow).toBe(true);
      expect(o.known).toBe(true);
      expect(budgetChipLabel(o, 'en')).toBe(en);
      expect(budgetChipLabel(o, 'fil')).toBe(fil);
      expect(budgetNextLabel(limit, o)).toBe(big);
      // Never more than their budget, what is left of it, or the room under their top.
      expect(o.max).toBeLessThanOrEqual(Math.min(budget, left, Math.floor(ceiling) - limit));
      expect(o.full).toBe(Math.min(left, Math.floor(ceiling) - limit));
   });
   it('what is left of the month is not known: no number anywhere', () => {
      for (const secondHalf of [false, true]) {
         const o = offer(15, 35, 5, null, secondHalf);
         expect(o).toMatchObject({ canGrow: true, known: false, min: 0, max: 0, full: 0 });
         expect(budgetChipLabel(o, 'en')).toBe('Spin to grow your limit');
         expect(budgetChipLabel(o, 'fil')).toBe('Mag-spin para tumaas ang limit');
         expect(budgetNextLabel(15, o)).toBeNull();
         expect(budgetNextLoanLine(15, o, 'en')).toBeNull();
         expect(budgetAdviceLine(o, 'Dec 25', 'en')).not.toMatch(/\$|\+\d/);
         expect(budgetAdviceLine(o, 'Dec 25', 'fil')).not.toMatch(/\$|\+\d/);
      }
      // A budget we don't recognise is "not known" too (never a made-up number).
      expect(offer(15, 35, 7, 7, false).known).toBe(false);
      expect(offer(15, 35, null, null, true).known).toBe(false);
   });
   it('the month is used up, or they are at their top: nothing is promised', () => {
      expect(offer(20, 35, 5, 0, false)).toMatchObject({ canGrow: false, why: 'used' });
      expect(offer(20, 35, 5, 0, true)).toMatchObject({ canGrow: false, why: 'used' });
      expect(offer(35, 35, 5, 5, true)).toMatchObject({ canGrow: false, why: 'top' });
      expect(offer(40, 35, 5, 5, true)).toMatchObject({ canGrow: false, why: 'top' });
      expect(offer(25, 25, 2, 2, false)).toMatchObject({ canGrow: false, why: 'top' });
      expect(budgetNextLabel(20, offer(20, 35, 5, 0, true))).toBeNull();
      expect(budgetNextLoanLine(20, offer(20, 35, 5, 0, true), 'en')).toBeNull();
   });
   it('the line under the dates: "Pay any time. Pay from {date} for the full +$N." only when the 2nd half really gives more', () => {
      expect(budgetAdviceLine(offer(15, 35, 5, 5, false), 'Dec 25', 'en')).toBe('Pay any time. Pay from Dec 25 for the full +$5.');
      expect(budgetAdviceLine(offer(15, 35, 5, 5, false), 'Dec 25', 'fil')).toBe(
         'Puwede kang magbayad anumang oras. Magbayad mula Dec 25 para sa buong +$5.'
      );
      expect(budgetAdviceLine(offer(10, 25, 2, 2, false), 'Dec 25', 'en')).toBe('Pay any time. Pay from Dec 25 for the full +$2.');
      expect(budgetAdviceLine(offer(17, 35, 5, 3, false), 'Dec 25', 'en')).toBe('Pay any time. Pay from Dec 25 for the full +$3.');
      // $1 left: paying now already gets all of it, so no "for the full" promise.
      expect(budgetAdviceLine(offer(19, 35, 5, 1, false), 'Dec 25', 'en')).toBe('Pay any time. Best from Dec 25.');
      expect(budgetAdviceLine(offer(19, 35, 5, 1, false), 'Dec 25', 'fil')).toBe(
         'Puwede kang magbayad anumang oras. Pinakamaganda mula Dec 25.'
      );
      expect(budgetAdviceLine(offer(15, 35, 5, 5, true), 'Dec 25', 'en')).toBe('Pay now for +$5 this month.');
      expect(budgetAdviceLine(offer(15, 35, 5, 5, true), 'Dec 25', 'fil')).toBe('Magbayad na para sa +$5 ngayong buwan.');
   });
   it('the repay page chip', () => {
      expect(budgetNextLoanLine(15, offer(15, 35, 5, 5, false), 'en')).toBe('Next loan: $16 or more');
      expect(budgetNextLoanLine(15, offer(15, 35, 5, 5, false), 'fil')).toBe('Susunod na loan: $16 o higit pa');
      expect(budgetNextLoanLine(15, offer(15, 35, 5, 5, true), 'en')).toBe('Next loan: $20');
      expect(budgetNextLoanLine(10, offer(10, 25, 2, 2, false), 'en')).toBe('Next loan: $11');
      expect(budgetNextLoanLine(10, offer(10, 25, 2, 2, true), 'en')).toBe('Next loan: $12');
   });
   it('no wording names a wallet, another amount than their own, or another rule', () => {
      const lines: string[] = [];
      for (const [limit, ceiling, budget] of [
         [15, 35, 5],
         [10, 25, 2]
      ] as const) {
         for (const left of [null, 0, 1, budget]) {
            for (const secondHalf of [false, true]) {
               const o = offer(limit, ceiling, budget, left, secondHalf);
               for (const locale of ['en', 'fil']) {
                  lines.push(budgetChipLabel(o, locale), budgetAdviceLine(o, 'Dec 25', locale), budgetNextLoanLine(limit, o, locale) ?? '');
               }
               // Every dollar amount on screen is within their own budget.
               for (const amount of lines.join(' ').matchAll(/\+\$(\d+)/g)) expect(Number(amount[1])).toBeLessThanOrEqual(budget);
               lines.length = 0;
            }
         }
      }
      const all = [
         budgetChipLabel(offer(15, 35, 5, 5, false)),
         budgetAdviceLine(offer(15, 35, 5, 5, false), 'Dec 25'),
         budgetAdviceLine(offer(15, 35, 5, 5, true), 'Dec 25', 'fil')
      ].join(' ');
      expect(all).not.toMatch(/wallet|2nd half|income|group|\+\$10/i);
   });
});

describe('monthly budget: which words "Your next loan" may use', () => {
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
   it('budget words only for a full-limit loan that can still add to the month', () => {
      expect(mode({})).toBe('budget');
      expect(mode({ budgetCanGrow: false })).toBe('neutral');
      expect(mode({ isFullLimit: false })).toBe('neutral');
      expect(mode({ rulesKnown: false })).toBe('neutral');
   });
   it("a monthly-budget loan never gets the 2nd-half wording or the first spin ladder's", () => {
      expect(mode({ spinLoan: true })).toBe('budget');
      expect(mode({ budgetCanGrow: false, spinLoan: true })).toBe('neutral');
      expect(mode({ budgetLoan: false })).toBe('plain');
   });
   it('the strip of a monthly-budget loan turns green at its 2nd half (when the full raise starts), not on day 3', () => {
      const funded = LADDER5_FROM + 6 * HOUR;
      const deadline = funded + 30 * DAY;
      const due = {
         deadline: new Date(deadline).toISOString(),
         fundedAt: new Date(funded).toISOString(),
         rewardFrom: new Date(funded + 15 * DAY).toISOString()
      };
      expect(getPayWindow(due, funded + DAY)?.start).toBe(funded + 15 * DAY);
      expect(getPayWindow(due, funded + 4 * DAY)?.status).toBe('early');
      expect(getPayWindow(due, funded + 16 * DAY)?.status).toBe('best');
   });
});

describe('monthly budget: the wheel is only a picture of what the server decided', () => {
   it("the slices are the owner's lists", () => {
      expect(budgetWheelSlices(5)).toEqual([1, 1, 2, 1, 'again', 1, 2, 5]);
      expect(budgetWheelSlices(2)).toEqual([1, 1, 2, 1, 'again', 1, 1, 2]);
      expect(budgetWheelSlices(null)).toBeNull();
      expect(budgetWheelSlices(7)).toBeNull();
   });
   it('an early spin lands on a slice with its amount; never on "try again"', () => {
      for (const budget of [5, 2]) {
         const wheel = budgetWheelSlices(budget) as Array<number | 'again'>;
         for (const amount of [1, 2]) {
            const landing = pickLandingSlices(wheel, amount);
            expect(landing.relabel).toBeNull();
            expect(landing.indexes.length).toBeGreaterThan(0);
            for (const index of landing.indexes) expect(wheel[index]).toBe(amount);
         }
      }
   });
   it('a 2nd-half repayment (the whole month) lands on the top slice; relabelled when less was left', () => {
      const five = budgetWheelSlices(5) as Array<number | 'again'>;
      expect(pickLandingSlices(five, 5, { top: true })).toEqual({ indexes: [7], relabel: null });
      expect(pickLandingSlices(five, 3, { top: true })).toEqual({ indexes: [7], relabel: 3 });
      expect(pickLandingSlices(five, 1, { top: true })).toEqual({ indexes: [7], relabel: 1 });
      const two = budgetWheelSlices(2) as Array<number | 'again'>;
      expect(pickLandingSlices(two, 2, { top: true })).toEqual({ indexes: [7], relabel: null });
      expect(pickLandingSlices(two, 1, { top: true })).toEqual({ indexes: [7], relabel: 1 });
   });
   it('an amount no slice shows is relabelled on a number slice (never the "try again" one)', () => {
      const five = budgetWheelSlices(5) as Array<number | 'again'>;
      const landing = pickLandingSlices(five, 4);
      expect(landing.relabel).toBe(4);
      for (const index of landing.indexes) expect(five[index]).not.toBe('again');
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
   it('a monthly-budget result with the Shark bonus inside: the wheel shows the draw, the bonus on top, and the total is the raise', () => {
      expect(getSpinView({ from_limit: 15, to_limit: 17, bonus: 1, kind: 'early' })).toEqual({
         show: true,
         fromLimit: 15,
         toLimit: 17,
         amount: 1,
         bonus: 1
      });
      expect(getSpinView({ from_limit: 15, to_limit: 20, bonus: 0, kind: 'full' })).toMatchObject({ show: true, amount: 5, bonus: 0 });
      expect(getSpinView({ from_limit: 10, to_limit: 11, kind: 'early' })).toMatchObject({ show: true, amount: 1 });
   });
   it('no "win +$1 for your next spin" on a monthly budget (the bonus counts inside the month)', () => {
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

describe("the preview page's made-up rule (never used with a real borrower)", () => {
   const params = (query: string) => new URLSearchParams(query);
   it('reads ?mode=budget&budget=&left= and ?prior=spin; anything else is the plain rule', () => {
      expect(previewLadder(params('mode=budget&budget=5&left=3'))).toEqual({ mode: 'budget', prior: 'step', budget: 5, budgetLeft: 3 });
      expect(previewLadder(params('mode=budget&budget=2'))).toEqual({ mode: 'budget', prior: 'step', budget: 2, budgetLeft: 2 });
      expect(previewLadder(params('mode=budget&budget=99&left=50'))).toEqual({ mode: 'budget', prior: 'step', budget: 5, budgetLeft: 5 });
      expect(previewLadder(params('prior=spin'))).toEqual({ mode: 'step', prior: 'spin', budget: null, budgetLeft: null });
      expect(previewLadder(params('ceiling=35'))).toBeNull();
      expect(previewLadder(params(''))).toBeNull();
   });
});
