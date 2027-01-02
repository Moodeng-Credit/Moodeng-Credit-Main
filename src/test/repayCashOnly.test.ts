import { describe, expect, it } from 'vitest';

import { type CardLook, cashTakesOver, mayUseUsdc } from '@/lib/payAbroadCard';

const look = (state: CardLook['state'], cashOnly = true): CardLook => ({ state, cashOnly });

describe('cash only on Repay', () => {
   it('the apps step aside only when they are off and the cash card is really there', () => {
      expect(cashTakesOver(look('offer'))).toBe(true);
      expect(cashTakesOver(look('pay'))).toBe(true);
      expect(cashTakesOver(look('offer', false))).toBe(false);
      // No seller for them today, or a country without one: never left with no way to pay.
      expect(cashTakesOver(look('none'))).toBe(false);
      expect(cashTakesOver(look('done'))).toBe(false);
      expect(cashTakesOver(null)).toBe(false);
   });

   it('no second way while their payment is running, or they could pay twice', () => {
      for (const state of ['getting_ready', 'pay', 'checking', 'problem'] as const) expect(mayUseUsdc(state), state).toBe(false);
      for (const state of ['none', 'offer', 'asked', 'ready_check', 'time_up', 'done'] as const) expect(mayUseUsdc(state), state).toBe(true);
   });
});
