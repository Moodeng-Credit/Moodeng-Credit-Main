// The "Your pay" card's answer: the shape the phone sends and the server checks again. Made-up numbers.
import { describe, expect, it } from 'vitest';

import { payAnswersFrom, validPayAnswers } from '@/lib/payAnswers';

const none = { gross: 12000, net: 11000, loans: [], loan_month: 0, months_left: null, advance: 1000, paluwagan: 0, remit: 0 };
const withLoans = { ...none, loans: ['sss', 'coop'], loan_month: 2500, months_left: '4to12' };

describe('validPayAnswers', () => {
   it('takes an answer with and without loans', () => {
      expect(validPayAnswers(none as never)).toBe(true);
      expect(validPayAnswers(withLoans as never)).toBe(true);
   });
   it.each([
      ['more lands than the pay', { net: 12001 }],
      ['no pay', { gross: 0, net: 0 }],
      ['not whole pesos', { remit: 10.5 }],
      ['below zero', { advance: -1 }],
      ['too big', { gross: 2_000_001 }],
      ['no loan but an amount', { loan_month: 500 }],
      ['no loan but a time left', { months_left: 'lt4' }],
      ['a loan we do not ask about', { ...withLoans, loans: ['bank'] }],
      ['the same loan twice', { ...withLoans, loans: ['sss', 'sss'] }],
      ['a loan with no amount', { ...withLoans, loan_month: 0 }],
      ['a loan bigger than the pay', { ...withLoans, loan_month: 12001 }],
      ['a loan with no time left', { ...withLoans, months_left: null }],
      ['a time left we do not offer', { ...withLoans, months_left: 'soon' }]
   ])('refuses %s', (_name, over) => {
      expect(validPayAnswers({ ...none, ...over } as never)).toBe(false);
   });
   it('refuses nothing at all', () => {
      expect(validPayAnswers(null)).toBe(false);
      expect(validPayAnswers({})).toBe(false);
   });
});

describe('payAnswersFrom', () => {
   it('reads a saved answer and nothing else', () => {
      expect(payAnswersFrom(withLoans)).toEqual(withLoans);
      expect(payAnswersFrom('x')).toBeNull();
      expect(payAnswersFrom([withLoans])).toBeNull();
      expect(payAnswersFrom({ gross: 1 })).toBeNull();
   });
});
