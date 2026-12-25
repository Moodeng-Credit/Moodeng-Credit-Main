// Move Facebook to the account that matters (lib/accountMerge, migration 20261202010000): reading the server
// defensively, the ticket rules, and the words in both languages.
import { describe, expect, it } from 'vitest';

import {
   ACCOUNT_MERGE_FIL_STATUS,
   ACCOUNT_MERGE_KEY,
   ACCOUNT_MERGE_STRINGS,
   ACCOUNT_MERGE_TTL_MS,
   moveLine,
   NO_MERGE_OFFER,
   offerLine,
   parseMergeOffer,
   parseMergeTicket
} from '@/lib/accountMerge';
import { clearClientAuthState } from '@/lib/authSessionCleanup';

const TICKET = 'a'.repeat(48);
const NOW = 1_800_000_000_000;

describe('reading the offer', () => {
   it('only offer true counts', () => {
      expect(parseMergeOffer(null)).toEqual(NO_MERGE_OFFER);
      expect(parseMergeOffer({ offer: 'true' })).toEqual(NO_MERGE_OFFER);
      expect(parseMergeOffer({ offer: false, method: 'phone' })).toEqual(NO_MERGE_OFFER);
      expect(parseMergeOffer({ offer: true, method: 'phone', phone_last4: '9496' })).toEqual({
         offer: true,
         method: 'phone',
         phoneLast4: '9496'
      });
   });
   it('last 4 digits only for phone and only 4 digits; unknown methods are unnamed', () => {
      expect(parseMergeOffer({ offer: true, method: 'google', phone_last4: '9496' }).phoneLast4).toBeNull();
      expect(parseMergeOffer({ offer: true, method: 'phone', phone_last4: '949' }).phoneLast4).toBeNull();
      expect(parseMergeOffer({ offer: true, method: 'carrier-pigeon' })).toEqual({ offer: true, method: null, phoneLast4: null });
   });
});

describe('the ticket', () => {
   const raw = (over: Record<string, unknown> = {}) => JSON.stringify({ ticket: TICKET, from: 'user-a', at: NOW, ...over });
   it('a fresh, well-formed ticket reads back', () => {
      expect(parseMergeTicket(raw(), NOW + 1000)).toEqual({ ticket: TICKET, from: 'user-a', at: NOW });
   });
   it('stale, malformed or missing tickets are ignored', () => {
      expect(parseMergeTicket(raw(), NOW + ACCOUNT_MERGE_TTL_MS + 1)).toBeNull();
      expect(parseMergeTicket(raw({ ticket: 'ZZ' }), NOW)).toBeNull();
      expect(parseMergeTicket(raw({ ticket: 'A'.repeat(48) }), NOW)).toBeNull();
      expect(parseMergeTicket(raw({ from: '' }), NOW)).toBeNull();
      expect(parseMergeTicket(raw({ at: NOW + 10 * 60_000 }), NOW)).toBeNull();
      expect(parseMergeTicket('{not json', NOW)).toBeNull();
      expect(parseMergeTicket(null, NOW)).toBeNull();
   });
   it('survives signing out (the next account needs it)', () => {
      window.localStorage.setItem(ACCOUNT_MERGE_KEY, raw());
      window.localStorage.setItem('persist:root', '{}');
      clearClientAuthState();
      expect(window.localStorage.getItem(ACCOUNT_MERGE_KEY)).toBe(raw());
      expect(window.localStorage.getItem('persist:root')).toBeNull();
      window.localStorage.removeItem(ACCOUNT_MERGE_KEY);
   });
});

describe('words', () => {
   it('names the phone (with last 4 only when given), else stays general', () => {
      expect(offerLine({ method: 'phone', phoneLast4: '9496' }, 'en')).toBe(
         'If you signed up before with your phone number ••••9496, sign in to it once. After that, Facebook opens that account.'
      );
      expect(offerLine({ method: 'phone', phoneLast4: null }, 'en')).toContain('with your phone number, sign in');
      expect(offerLine({ method: null, phoneLast4: null }, 'en')).toBe(
         'If you signed up before, sign in to that account once. After that, Facebook opens it.'
      );
      expect(offerLine({ method: 'phone', phoneLast4: null }, 'fil')).toContain('gamit ang phone number mo');
   });
   it('card 2 names the Facebook when known', () => {
      expect(moveLine('Ni Example', 'en')).toBe('From now on, Facebook (Ni Example) opens this account, not the empty one.');
      expect(moveLine(null, 'en')).toBe('From now on, Facebook opens this account, not the empty one.');
   });
   it('card 2 with a name is a whole sentence in every language', () => {
      expect(moveLine('Ni Example', 'fil')).toContain('Mula ngayon, ang Facebook (Ni Example)');
      expect(moveLine('Ni Example', 'id')).toBe('Mulai sekarang, Facebook (Ni Example) membuka akun ini, bukan yang kosong.');
      expect(moveLine('Ni Example', 'th')).toContain('Facebook (Ni Example) จะเปิดบัญชีนี้');
      expect(moveLine('Ni Example', 'vi')).toContain('Facebook (Ni Example) sẽ mở tài khoản này');
      // No name: the English, which the page translator swaps whole.
      expect(moveLine(null, 'th')).toBe('From now on, Facebook opens this account, not the empty one.');
   });
   it('every string has both languages, no blanks or placeholders left, never scary words', () => {
      for (const w of Object.values(ACCOUNT_MERGE_STRINGS)) {
         for (const s of [w.en, w.fil]) {
            expect(s.trim().length).toBeGreaterThan(0);
            expect(s).not.toMatch(/\[|TODO|rejected|wallet|merge/i);
         }
      }
      expect(ACCOUNT_MERGE_FIL_STATUS).toBe('needs native check');
   });
});
