// Two accounts, one person (lib/otherAccount, migration 20261201110000): the words in both languages, the
// card's one purple button and nothing red, and the defensive reading of the server's answer.
import { createElement as h } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import OtherAccountCard from '@/components/OtherAccountCard';

import {
   formatOtherAmount,
   howItSignsIn,
   NO_OTHER_ACCOUNT,
   OTHER_ACCOUNT_FIL_STATUS,
   OTHER_ACCOUNT_STRINGS,
   type OtherAccount,
   otherAccountText,
   otherSignInPath,
   parseOtherAccount
} from '@/lib/otherAccount';

const PHONE: OtherAccount = { hasOther: true, method: 'phone', phoneLast4: '1234', amountUsdc: 15 };
const FACEBOOK: OtherAccount = { hasOther: true, method: 'facebook', phoneLast4: null, amountUsdc: 12.5 };

const card = (variant: 'signup' | 'cashout', info: OtherAccount, lang: 'en' | 'fil') =>
   renderToStaticMarkup(h(OtherAccountCard, { variant, info, lang, onSignIn: () => undefined, onNotMe: () => undefined }));
const text = (html: string) =>
   html
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

describe('reading the server', () => {
   it('only has_other true counts', () => {
      expect(parseOtherAccount(null)).toEqual(NO_OTHER_ACCOUNT);
      expect(parseOtherAccount({ has_other: false, method: 'phone', phone_last4: '1234', amount_usdc: 15 })).toEqual(NO_OTHER_ACCOUNT);
      expect(parseOtherAccount({ has_other: 'true' })).toEqual(NO_OTHER_ACCOUNT);
      expect(parseOtherAccount({ has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 15 })).toEqual(PHONE);
   });
   it('keeps only 4 digits, only for phone; odd methods read as email; no negative money', () => {
      expect(parseOtherAccount({ has_other: true, method: 'phone', phone_last4: '639171234', amount_usdc: 0 }).phoneLast4).toBeNull();
      expect(parseOtherAccount({ has_other: true, method: 'facebook', phone_last4: '1234', amount_usdc: 0 }).phoneLast4).toBeNull();
      expect(parseOtherAccount({ has_other: true, method: 'carrier-pigeon', amount_usdc: -3 })).toEqual({
         hasOther: true,
         method: 'email',
         phoneLast4: null,
         amountUsdc: 0
      });
   });
   it('sign-in path per method', () => {
      expect(otherSignInPath('phone')).toBe('/sign-in?with=phone');
      expect(otherSignInPath('facebook')).toBe('/sign-in?with=facebook');
      expect(otherSignInPath('google')).toBe('/sign-in');
      expect(otherSignInPath(null)).toBe('/sign-in');
   });
   it('money reads $15 / $12.50', () => {
      expect(formatOtherAmount(15)).toBe('$15');
      expect(formatOtherAmount(12.5)).toBe('$12.50');
   });
});

describe('the words', () => {
   it('English and Filipino for every line; Filipino flagged for a native check', () => {
      expect(OTHER_ACCOUNT_FIL_STATUS).toBe('needs native check');
      for (const [key, w] of Object.entries(OTHER_ACCOUNT_STRINGS)) {
         expect(w.en, key).toBeTruthy();
         expect(w.fil, key).toBeTruthy();
      }
   });
   it('never: wallet, tier, score, rejected', () => {
      const all =
         JSON.stringify(OTHER_ACCOUNT_STRINGS) +
         ['phone', 'facebook', 'email'].map((m) => howItSignsIn({ method: m as 'phone', phoneLast4: '1234' }, 'en')).join();
      expect(all).not.toMatch(/wallet|tier|score|reject/i);
   });
   it('says which sign-in in plain words', () => {
      expect(otherAccountText('signupWhich', 'en', PHONE)).toBe('It’s the one with your phone number ••••1234.');
      expect(otherAccountText('signupWhich', 'en', FACEBOOK)).toBe('It’s the one with Facebook.');
      expect(otherAccountText('cashoutTitle', 'en', PHONE)).toBe('Your $15 is on your other account');
      expect(otherAccountText('cashoutHow', 'en', PHONE)).toBe('Sign in with your phone number ••••1234 to cash out.');
      expect(otherAccountText('signupWhich', 'fil', PHONE)).toBe('Ito yung gamit ang phone number mo ••••1234.');
      expect(otherAccountText('cashoutTitle', 'fil', FACEBOOK)).toBe('Nasa isa mong account ang $12.50 mo');
   });
});

describe('the card', () => {
   for (const lang of ['en', 'fil'] as const) {
      it(`sign-up card (${lang}): title, which account, one purple button, quiet "not me"`, () => {
         const html = card('signup', PHONE, lang);
         const t = text(html);
         expect(t).toContain(otherAccountText('signupTitle', lang, PHONE));
         expect(t).toContain(otherAccountText('signupWhich', lang, PHONE));
         expect(t).toContain(otherAccountText('signIn', lang));
         expect(t).toContain(otherAccountText('notMe', lang));
         expect(html.match(/#6010D2/g)).toHaveLength(1);
         expect(html).not.toMatch(/(text|bg|border)-red|#B91C1C|#DC2626|#EF4444|#F87171/i);
         expect(t).not.toMatch(/wallet|tier|score|reject/i);
      });
      it(`cash-out card (${lang}): the amount, how to sign in, one purple button, no "not me"`, () => {
         const html = card('cashout', PHONE, lang);
         const t = text(html);
         expect(t).toContain(otherAccountText('cashoutTitle', lang, PHONE));
         expect(t).toContain('$15');
         expect(t).toContain(otherAccountText('cashoutHow', lang, PHONE));
         expect(t).not.toContain(otherAccountText('notMe', lang));
         expect(html.match(/#6010D2/g)).toHaveLength(1);
         expect(html).not.toMatch(/(text|bg|border)-red|#B91C1C|#DC2626|#EF4444|#F87171/i);
      });
   }
   it('Facebook account: no digits anywhere', () => {
      expect(text(card('signup', FACEBOOK, 'en'))).not.toMatch(/••••\d/);
   });
});
