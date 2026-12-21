import { describe, expect, it } from 'vitest';

import {
   arrivalMessengerText,
   arrivalNextStep,
   arrivalTeamLine,
   arrivalTemplateParams,
   arrivalWhatsAppLine,
   BASELINE_STALE_MS,
   decideArrival,
   FUNDING_GRACE_MS,
   usdcText
} from '../../supabase/functions/_shared/walletArrival';

const NOW = Date.parse('2026-12-01T02:25:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const prev = (balance: number, msAgo = 5 * 60_000) => ({ balance, seenAt: ago(msAgo) });

describe('decideArrival', () => {
   it('first look and stale readings only set the baseline', () => {
      expect(decideArrival({ previous: null, balance: 16.96, now: NOW, lastFundedAt: null })).toEqual({
         kind: 'baseline',
         reason: 'first_look'
      });
      expect(decideArrival({ previous: prev(0, BASELINE_STALE_MS + 1), balance: 16.96, now: NOW, lastFundedAt: null })).toEqual({
         kind: 'baseline',
         reason: 'stale'
      });
   });

   it('a top-up of $1 or more is an arrival', () => {
      expect(decideArrival({ previous: prev(0), balance: 16.9603, now: NOW, lastFundedAt: ago(6 * 86_400_000) })).toEqual({
         kind: 'arrived',
         amount: 16.9603
      });
   });

   it('cash-outs, repayments, dust and the loan payout are not arrivals', () => {
      expect(decideArrival({ previous: prev(16.96), balance: 0, now: NOW, lastFundedAt: null }).kind).toBe('baseline');
      expect(decideArrival({ previous: prev(0.2), balance: 0.9, now: NOW, lastFundedAt: null })).toEqual({
         kind: 'baseline',
         reason: 'dust'
      });
      expect(decideArrival({ previous: prev(0), balance: 15, now: NOW, lastFundedAt: ago(FUNDING_GRACE_MS - 60_000) })).toEqual({
         kind: 'baseline',
         reason: 'loan_payout'
      });
      expect(decideArrival({ previous: prev(5), balance: 5, now: NOW, lastFundedAt: null })).toEqual({ kind: 'baseline', reason: 'same' });
   });
});

describe('wording', () => {
   const enough = { name: 'Ana', amount: 16.9603, balance: 16.9603, payNow: 16.5, bestDay: null };

   it('enough: tap Repay, never more than is there', () => {
      expect(usdcText(16.9603)).toBe('16.96 USDC');
      expect(usdcText(15)).toBe('15 USDC');
      const text = arrivalMessengerText(enough, 'en');
      expect(text).toContain('Your 16.96 USDC arrived in your Moodeng wallet');
      expect(text).toContain('tap Repay to pay your 16.50 USDC');
      expect(text).not.toContain('Tip');
   });

   it('not enough: how much more', () => {
      expect(arrivalNextStep({ ...enough, amount: 10, balance: 10 }, 'en')).toContain('You need 6.50 USDC more');
      expect(arrivalNextStep({ ...enough, amount: 10, balance: 10 }, 'fil')).toContain('Kulang pa ng 6.50 USDC');
   });

   it('early: the best day to pay', () => {
      expect(arrivalNextStep({ ...enough, bestDay: 'Dec 2' }, 'en')).toContain('pay from Dec 2 so it helps your limit grow');
      expect(arrivalNextStep({ ...enough, bestDay: 'Dis 2' }, 'fil')).toContain('magbayad simula Dis 2');
   });

   it('WhatsApp and template lines carry no "$" and a way to Repay', () => {
      const wa = arrivalWhatsAppLine(enough, 'en');
      expect(wa).not.toContain('$');
      expect(wa).toContain('moodeng.app/repay');
      expect(arrivalTemplateParams(enough)).toEqual(['Ana', '16.96 USDC', '16.50 USDC']);
   });

   it('team line', () => {
      const line = arrivalTeamLine({ who: 'Ana · @ana', amount: 16.96, balance: 16.96, payNow: 16.5, bestDay: 'Dec 2', told: 'Messenger' });
      expect(line).toContain('+16.96 USDC');
      expect(line).toContain('early (best from Dec 2)');
      expect(line).not.toContain('not enough');
   });
});
