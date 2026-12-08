import { describe, expect, it } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { decideOverdueWalletState, parseOverdueMock } from '@/lib/overdueWalletState';

describe('decideOverdueWalletState', () => {
   it('shows no number until the balance is known', () => {
      expect(decideOverdueWalletState(17, null)).toEqual({ kind: 'unknown' });
      expect(decideOverdueWalletState(17, undefined)).toEqual({ kind: 'unknown' });
      expect(decideOverdueWalletState(17, Number.NaN)).toEqual({ kind: 'unknown' });
   });

   it('counts under one cent as empty, like /repay', () => {
      expect(decideOverdueWalletState(17, 0)).toEqual({ kind: 'empty' });
      expect(decideOverdueWalletState(17, 0.009)).toEqual({ kind: 'empty' });
      expect(decideOverdueWalletState(17, 0.01).kind).toBe('partial');
   });

   it('splits a part-funded wallet into amounts that add up to what is owed', () => {
      expect(decideOverdueWalletState(17, 8)).toEqual({ kind: 'partial', have: 8, toGo: 9, progress: 8 / 17 });
      const odd = decideOverdueWalletState(16.5, 8.337);
      expect(odd).toMatchObject({ kind: 'partial', have: 8.34, toGo: 8.16 });
      // One cent short is still short, and the bar never looks full.
      const nearly = decideOverdueWalletState(17, 16.99);
      expect(nearly).toMatchObject({ kind: 'partial', toGo: 0.01 });
      expect(nearly.kind === 'partial' && nearly.progress).toBeLessThanOrEqual(0.99);
   });

   it('is enough when the shortfall rounds to zero, like /repay', () => {
      expect(decideOverdueWalletState(17, 16.996)).toEqual({ kind: 'enough', have: 16.99 });
      expect(decideOverdueWalletState(17, 17)).toEqual({ kind: 'enough', have: 17 });
      expect(decideOverdueWalletState(17, 20)).toEqual({ kind: 'enough', have: 20 });
      expect(decideOverdueWalletState(17, 19.999)).toEqual({ kind: 'enough', have: 19.99 });
   });
});

describe('parseOverdueMock', () => {
   it('is off outside preview hosts', () => {
      expect(parseOverdueMock('?mockOverdue=17&mockBalance=8', false)).toBeNull();
   });

   it('reads the amount and balance on preview hosts', () => {
      expect(parseOverdueMock('?mockOverdue=17&mockBalance=8', true)).toEqual({ overdueAmount: 17, usdcBalance: 8 });
      expect(parseOverdueMock('?mockOverdue=17&mockBalance=0', true)).toEqual({ overdueAmount: 17, usdcBalance: 0 });
      // No balance = the "not loaded" state.
      expect(parseOverdueMock('?mockOverdue=17', true)).toEqual({ overdueAmount: 17, usdcBalance: null });
      expect(parseOverdueMock('?mockOverdue=17&mockBalance=abc', true)).toEqual({ overdueAmount: 17, usdcBalance: null });
   });

   it('ignores a missing or bad amount', () => {
      expect(parseOverdueMock('', true)).toBeNull();
      expect(parseOverdueMock('?mockOverdue=0', true)).toBeNull();
      expect(parseOverdueMock('?mockOverdue=abc&mockBalance=8', true)).toBeNull();
   });
});

// The card's sentences carry live amounts; each locale's example sentence must work for any amount.
describe('overdue status card copy translates with any amount', () => {
   const sentences = [
      'Your loan is late',
      'Pay it to borrow again.',
      'Late loan',
      'You have',
      'No USDC yet',
      'Your Moodeng wallet is empty.',
      'Show me how',
      'Pay Now',
      'Message Support',
      '$3.25 in, $11.75 to go',
      '$7.50 in, $7.50 to go',
      'Add the rest to pay your late loan.',
      '$3.25 of $15.00',
      'Add $11.75 more',
      'Your $1234.50 is here',
      'Pay your late loan to borrow again.',
      'Pay $15.00 now'
   ];

   it.each(['fil', 'id', 'th', 'vi'] as const)(
      '%s',
      async (locale) => {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         sentences.forEach((sentence) => {
            const translated = getTranslation(map, sentence);
            expect(translated, sentence).toBeTruthy();
            (sentence.match(/\d+\.\d+/g) ?? []).forEach((amount) => expect(translated, sentence).toContain(amount));
         });
         expect(getTranslation(map, '$3.25 in, $11.75 to go')).toMatch(/3\.25.*11\.75/);
         // Loading a whole locale's coverage is slow on a busy machine.
      },
      30_000
   );
});
