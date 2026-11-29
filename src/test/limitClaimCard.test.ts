import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import LimitClaimCard, { getLimitClaimCardView } from '@/views/dashboard-v2/components/LimitClaimCard';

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
      expect(view({ claimedLimit: 17 })).toEqual({ kind: 'claimed', line: 'New limit: $17' });
      expect(view({ claimedLimit: 17, locale: 'fil' })).toEqual({ kind: 'claimed', line: 'Bagong limit: $17' });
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
