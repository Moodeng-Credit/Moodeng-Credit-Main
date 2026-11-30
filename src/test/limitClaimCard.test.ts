import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import LimitClaimCard, {
   afterClaimAnswer,
   getLimitClaimCardView,
   usableClaimedLimit
} from '@/views/dashboard-v2/components/LimitClaimCard';

// "You earned +$X" with ONE purple button "Claim +$X" (spec 6p, 2026-11-30): an earned raise waits until the
// borrower taps it. Shown on the dashboard and on the "paid" screen. Nothing waiting (or claims switched off
// on the server, or a failed read): nothing is rendered. Made-up numbers.

const state = {
   locale: 'en',
   claims: { total: 0, sureWaiting: false },
   known: true,
   pending: false,
   failed: false,
   enabledSeen: [] as boolean[]
};
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: state.locale }) }));
// The usable limit is not asked for until a claim answered (public.my_pace writes when it is read).
const paceAsked: boolean[] = [];
vi.mock('@/hooks/usePace', () => ({
   usePace: (enabled: boolean) => {
      paceAsked.push(enabled);
      return { pace: null, known: !enabled, refresh: async () => null };
   }
}));
vi.mock('@/hooks/useLimitClaims', () => ({
   useLimitClaims: (enabled: boolean) => {
      state.enabledSeen.push(enabled);
      return { claims: state.claims, known: state.known };
   },
   useClaimLimitIncrease: () => ({ isPending: state.pending, isError: state.failed, mutate: () => undefined })
}));

const html = (props: { enabled?: boolean; className?: string } = {}) => renderToStaticMarkup(createElement(LimitClaimCard, props));
const words = (markup: string) =>
   markup
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

beforeEach(() => {
   Object.assign(state, {
      locale: 'en',
      claims: { total: 0, sureWaiting: false },
      known: true,
      pending: false,
      failed: false,
      enabledSeen: []
   });
});

describe('the claim card: shows only when something is waiting', () => {
   it('nothing waiting: renders nothing at all', () => {
      expect(html()).toBe('');
   });
   it('claims switched off on the server = nothing is ever waiting = nothing (the old screens are untouched)', () => {
      state.claims = { total: 0, sureWaiting: false };
      state.known = true;
      expect(html()).toBe('');
      // A failed read (the function is not deployed yet) reads the same way.
      state.known = false;
      expect(html()).toBe('');
   });
   it('+$1 waiting: one sentence and ONE button with the amount', () => {
      state.claims = { total: 1, sureWaiting: false };
      const markup = html();
      expect(words(markup)).toBe('You earned +$1 Claim +$1');
      expect((markup.match(/<button/g) ?? []).length).toBe(1);
      expect(markup).toContain('data-testid="limit-claim-button"');
   });
   it("the amount is the server's total of everything waiting", () => {
      state.claims = { total: 3, sureWaiting: true };
      expect(words(html())).toBe('You earned +$3 Claim +$3');
   });
   it('in Filipino', () => {
      state.locale = 'fil';
      state.claims = { total: 2, sureWaiting: false };
      expect(words(html())).toBe('Nakuha mo ang +$2 Kunin ang +$2');
   });
   it('while the tap is on its way the button waits (no second tap)', () => {
      state.claims = { total: 1, sureWaiting: false };
      state.pending = true;
      const markup = html();
      expect(markup).toMatch(/<button[^>]*disabled/);
      expect(words(markup)).toBe('You earned +$1 One moment…');
   });
   it('a failed tap says so and keeps the button', () => {
      state.claims = { total: 1, sureWaiting: false };
      state.failed = true;
      const markup = html();
      expect(words(markup)).toBe('You earned +$1 Claim +$1 That did not work. Tap again.');
      expect((markup.match(/<button/g) ?? []).length).toBe(1);
   });
   it('not enabled (previews): the read is not made', () => {
      html({ enabled: false });
      expect(state.enabledSeen).toEqual([false]);
   });
   it('never a word about a tier, other borrowers, or the banned words', () => {
      const all: string[] = [];
      for (const locale of ['en', 'fil']) {
         state.locale = locale;
         state.claims = { total: 2, sureWaiting: true };
         all.push(words(html()));
      }
      expect(all.join(' ')).not.toMatch(/\btier\b|STARTER|CORE|GROWTH|PRIME|NO LOAN|others|wallet|bet\b|gambl|jackpot|cashback|win money/i);
   });
});

describe('the claim card, as data: before and after the tap', () => {
   const view = (over: Partial<Parameters<typeof getLimitClaimCardView>[0]> = {}) =>
      getLimitClaimCardView({ total: 0, claimedLimit: null, busy: false, failed: false, locale: 'en', ...over });
   it('nothing waiting and nothing just claimed: none', () => {
      expect(view()).toEqual({ kind: 'none' });
      expect(view({ total: Number.NaN })).toEqual({ kind: 'none' });
      expect(view({ total: -1 })).toEqual({ kind: 'none' });
   });
   it('waiting: the sentence and the button', () => {
      expect(view({ total: 2 })).toEqual({ kind: 'claim', title: 'You earned +$2', button: 'Claim +$2', busy: false, error: null });
      expect(view({ total: 2, busy: true })).toMatchObject({ kind: 'claim', button: 'One moment…', busy: true });
      expect(view({ total: 2, failed: true })).toMatchObject({ kind: 'claim', error: 'That did not work. Tap again.' });
   });
   it('after the tap: the new limit the server answered', () => {
      expect(view({ claimedLimit: 17 })).toEqual({ kind: 'claimed', line: 'New limit: $17', rest: null });
      expect(view({ claimedLimit: 17, locale: 'fil' })).toEqual({ kind: 'claimed', line: 'Bagong limit: $17', rest: null });
   });
   it('something new was earned after a claim: the button is back for it', () => {
      expect(view({ total: 1, claimedLimit: 17 })).toMatchObject({ kind: 'claim', button: 'Claim +$1' });
   });
   it('a claim that claimed nothing (already claimed elsewhere) celebrates nothing', () => {
      expect(view({ claimedLimit: null })).toEqual({ kind: 'none' });
      expect(view({ claimedLimit: 0 })).toEqual({ kind: 'none' });
      expect(view({ claimedLimit: Number.NaN })).toEqual({ kind: 'none' });
   });
});

// The server may answer a tap with "not now" (public.claim_limit_increase "waiting": true). That is not an
// error and nothing is lost: the raise stays on the card with one calm line. Made-up numbers.
describe('the claim card when the server says "not now"', () => {
   const view = (over: Partial<Parameters<typeof getLimitClaimCardView>[0]> = {}) =>
      getLimitClaimCardView({ total: 2, claimedLimit: null, busy: false, failed: false, locale: 'en', ...over });
   const said = (answer: Parameters<typeof afterClaimAnswer>[1]) => afterClaimAnswer({ claimedLimit: null, wait: null }, answer);

   it('a loan is overdue: the raise stays, with one line that it waits until the loan is repaid', () => {
      const memory = said({ claimed: 0, newLimit: null, remaining: 2, waiting: 'overdue' });
      expect(memory).toEqual({ claimedLimit: null, wait: { reason: 'overdue', remaining: 2 } });
      expect(view(memory)).toEqual({ kind: 'waiting', title: 'You earned +$2', line: 'Your raise waits until your loan is repaid.' });
      expect(view({ ...memory, locale: 'fil' })).toEqual({
         kind: 'waiting',
         title: 'Nakuha mo ang +$2',
         line: 'Maghihintay ang dagdag mo hanggang mabayaran ang loan mo.'
      });
   });
   it('a hold: a neutral line and NO reason', () => {
      const memory = said({ claimed: 0, newLimit: null, remaining: 2, waiting: 'hold' });
      const en = view(memory);
      expect(en).toEqual({ kind: 'waiting', title: 'You earned +$2', line: 'It is waiting for you.' });
      expect(view({ ...memory, locale: 'fil' })).toMatchObject({ line: 'Naghihintay ito para sa iyo.' });
      expect(JSON.stringify(en)).not.toMatch(/paus|approv|block|review|because|hold|not allowed|tier|income/i);
   });
   it('only part fits today: what was claimed, and that the rest waits', () => {
      const memory = said({ claimed: 5, newLimit: 25, remaining: 5, waiting: 'ceiling' });
      expect(memory).toEqual({ claimedLimit: 25, wait: { reason: 'ceiling', remaining: 5 } });
      expect(view({ ...memory, total: 5 })).toEqual({
         kind: 'claimed',
         line: 'New limit: $25',
         rest: 'The rest (+$5) is waiting for you.'
      });
      expect(view({ ...memory, total: 5, locale: 'fil' })).toEqual({
         kind: 'claimed',
         line: 'Bagong limit: $25',
         rest: 'Naghihintay pa para sa iyo ang natitira (+$5).'
      });
      // Nothing fitted at all: neutral, like a hold (no word about a top or a cap).
      const none = said({ claimed: 0, newLimit: null, remaining: 3, waiting: 'ceiling' });
      expect(view({ ...none, total: 3 })).toEqual({ kind: 'waiting', title: 'You earned +$3', line: 'It is waiting for you.' });
   });
   it('never an error line and never an empty card while something waits', () => {
      for (const reason of ['overdue', 'hold', 'ceiling'] as const) {
         const shown = view({ wait: { reason, remaining: 2 }, failed: false });
         expect(shown.kind).toBe('waiting');
         expect(JSON.stringify(shown)).not.toMatch(/did not work|error|failed/i);
      }
   });
   it('the "not now" stands only for exactly what it left: something new earned brings the button back', () => {
      const memory = said({ claimed: 0, newLimit: null, remaining: 2, waiting: 'overdue' });
      expect(view({ ...memory, total: 3 })).toMatchObject({ kind: 'claim', button: 'Claim +$3' });
      // Everything was claimed elsewhere in the meantime: nothing left to show.
      expect(view({ ...memory, total: 0 })).toEqual({ kind: 'none' });
   });
   it('a normal claim clears an older "not now"; an unreadable answer changes nothing', () => {
      const before = { claimedLimit: null, wait: { reason: 'overdue' as const, remaining: 2 } };
      expect(afterClaimAnswer(before, { claimed: 2, newLimit: 17, remaining: 0, waiting: null })).toEqual({ claimedLimit: 17, wait: null });
      expect(afterClaimAnswer(before, null)).toBe(before);
      // Claimed elsewhere first: nothing to celebrate, nothing waiting.
      expect(afterClaimAnswer(before, { claimed: 0, newLimit: null, remaining: 0, waiting: null })).toEqual({
         claimedLimit: null,
         wait: null
      });
   });
   it('the words say nothing about a tier, a cap or other borrowers', () => {
      const all = (['overdue', 'hold', 'ceiling'] as const).flatMap((reason) =>
         ['en', 'fil'].map((locale) =>
            JSON.stringify(view({ wait: { reason, remaining: 2 }, claimedLimit: reason === 'ceiling' ? 25 : null, locale }))
         )
      );
      expect(all.join(' ')).not.toMatch(/\btier\b|STARTER|CORE|GROWTH|PRIME|NO LOAN|ceiling|cap\b|maximum|others|₱/i);
   });
});

// Review 2026-11-30, S10: "New limit" is the USABLE limit, the number the rest of the dashboard shows when
// the pace engine holds it lower than the stored limit. Made-up numbers.
describe('the claim card shows the usable (paced) limit', () => {
   const view = (over: Partial<Parameters<typeof getLimitClaimCardView>[0]> = {}) =>
      getLimitClaimCardView({ total: 0, claimedLimit: null, busy: false, failed: false, locale: 'en', ...over });

   it('the pace engine holds the usable limit lower: that number, never the stored one', () => {
      expect(usableClaimedLimit(17, 15)).toBe(15);
      expect(view({ claimedLimit: usableClaimedLimit(17, 15) })).toEqual({ kind: 'claimed', line: 'New limit: $15', rest: null });
   });
   it('no pace answer (not held, a failed read, an old database): the limit the claim answered', () => {
      for (const pace of [null, undefined, Number.NaN, 0, -3]) expect(usableClaimedLimit(17, pace)).toBe(17);
   });
   it('the usable limit never reads higher than the limit they have', () => {
      expect(usableClaimedLimit(17, 40)).toBe(17);
   });
   it('nothing claimed: nothing to show', () => {
      expect(usableClaimedLimit(null, 15)).toBeNull();
   });
   it('until the usable limit is known no number is shown (no "$17" that turns into "$15")', () => {
      expect(view({ claimedLimit: 17, limitKnown: false })).toEqual({ kind: 'claimed', line: 'One moment…', rest: null });
      expect(view({ claimedLimit: 17, limitKnown: true })).toEqual({ kind: 'claimed', line: 'New limit: $17', rest: null });
      expect(view({ total: 5, claimedLimit: 25, wait: { reason: 'ceiling', remaining: 5 }, limitKnown: false })).toEqual({
         kind: 'claimed',
         line: 'One moment…',
         rest: 'The rest (+$5) is waiting for you.'
      });
   });
   it('the usable limit is not asked for while there is only a button to show', () => {
      paceAsked.length = 0;
      state.claims = { total: 2, sureWaiting: false };
      html();
      html({ enabled: false });
      expect(paceAsked).toEqual([false, false]);
   });
});
