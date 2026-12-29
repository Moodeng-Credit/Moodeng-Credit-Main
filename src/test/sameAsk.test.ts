import { describe, expect, it } from 'vitest';

import { alreadyAsked, askKey, heldRows, linkAskedOften, linkAsksLine, manyQuestions, whyEnough } from '@/app/admin/proof/sameAsk';
import { parseStillNeeded, presetHint } from '@/app/admin/proof/stillNeeded';
import { ALSO_WALLET_LABEL, alsoWalletHint, type OpenProofLink, payAccountHint, type ProofItem } from '@/lib/proofRequests';

// A link made by hand never asks twice for the same. Made-up links, papers and days.
const row = (id: string, label = id, kind: ProofItem['kind'] = 'proof'): ProofItem => ({ id, kind, label });
const also = row('wallet', ALSO_WALLET_LABEL);
const link = (id: string, items: ProofItem[]): OpenProofLink => ({
   id,
   token: `t-${id}`,
   created_at: '2026-04-07T03:00:00Z',
   expires_at: '2026-04-21T03:00:00Z',
   sent_at: null,
   sent_via: null,
   opened_at: null,
   items
});
const needed = (...papers: Array<Record<string, unknown>>) =>
   parseStillNeeded({ papers: papers.map((p) => ({ label: 'x', done: false, ...p })) });
const history = { id: 'papers_history', label: 'One month of GCash or bank history' };
const medical = { id: 'papers_bill', label: 'The prescription or hospital bill' };

describe('what a row asks for', () => {
   it('the paper, whatever the row is called', () => {
      expect([row('wallet', 'GCash or Maya history'), row('cf_bank'), row('papers_history')].map(askKey)).toEqual(
         Array(3).fill('papers_history')
      );
      expect(askKey(also)).toBe('wallet_also');
      expect(askKey(row('papers_bill', medical.label))).toBe('papers_bill_medical');
      expect([row('papers_bill', 'The bill'), row('cf_bills')].map(askKey)).toEqual(['papers_bill', 'papers_bill']);
   });
   it('betting rows are never compared', () => {
      expect([row('bet_business'), row('agent_page')].map(askKey)).toEqual([null, null]);
   });
   it('a typed row is its words, whatever the case and the spaces', () => {
      const [a, b, c] = ['Who sent the ₱500?', ' who  SENT the ₱500? ', 'Who sent the ₱900?'].map((l, i) =>
         askKey(row(`q_${i}`, l, 'question'))
      );
      expect(a).toBe(b);
      expect(a).not.toBe(c);
      expect(askKey(row('p_1', 'Who sent the ₱500?'))).not.toBe(a);
   });
});

describe('on a link already', () => {
   it('found under another id, a new row is not, and the newest link wins', () => {
      const links = [link('new', [row('cf_bank')]), link('old', [row('wallet', 'GCash or Maya history'), row('address')])];
      const found = alreadyAsked([row('papers_history'), row('address'), row('visa'), also, row('bet_business')], links);
      expect(Object.fromEntries(Object.entries(found).map(([id, l]) => [id, l.id]))).toEqual({ papers_history: 'new', address: 'old' });
      expect(alreadyAsked([row('bet_business')], [link('b', [row('bet_business')])])).toEqual({});
      expect(alreadyAsked([row('visa')], [{ ...link('n', []), items: undefined }])).toEqual({});
   });
   it('says what a link asks for in one line', () => {
      expect(
         linkAsksLine(
            link(
               'a',
               ['A', 'B', 'C', 'D', 'E'].map((l) => row(l))
            )
         )
      ).toBe('Asks for: A, B, C, D and 1 more');
      expect(linkAsksLine(link('a', [row('A'), row('bet_promise', 'Sign', 'promise')]))).toBe('Asks for: A');
      expect(linkAsksLine(link('a', [row('x', 'a'.repeat(61))]))).toBe(`Asks for: ${'a'.repeat(59)}…`);
      expect(linkAsksLine(link('a', []))).toBe('');
   });
   it('asked for 3 times today, still missing and not waiting for us', () => {
      const l = link('a', [row('cf_bank')]);
      const often = (over: Record<string, unknown>) => linkAskedOften(l, needed({ ...history, asked: 3, ...over }));
      expect(often({})).toBe(true);
      expect([often({ asked: 2 }), often({ done: true }), often({ state: 'waiting_team' })]).toEqual([false, false, false]);
      expect(linkAskedOften(link('b', [row('address')]), needed({ ...history, asked: 5 }))).toBe(false);
      expect(linkAskedOften(l, null)).toBe(false);
   });
});

describe('a paper we hold', () => {
   it('only what the list calls complete', () => {
      expect(heldRows([row('papers_history'), also, row('visa')], needed({ ...history, done: true })).map((i) => i.id)).toEqual([
         'papers_history'
      ]);
      expect(heldRows([row('papers_history')], needed(history))).toEqual([]);
      expect(heldRows([row('cf_bills')], needed({ ...medical, done: true }))).toEqual([]);
      expect(heldRows([row('papers_bill', medical.label)], needed({ ...medical, done: true }))).toHaveLength(1);
      expect(heldRows([row('papers_history')], null)).toEqual([]);
   });
   it('a reason has 10 letters, spaces around it do not count', () => {
      expect([whyEnough('123456789'), whyEnough('  123456789  '), whyEnough('1234567890')]).toEqual([false, false, true]);
   });
});

describe('the lines under the rows', () => {
   const today = new Date('2026-04-08T03:00:00Z');
   const thirty = 'GCash, Maya or your bank. Every day from Mar 9 to today, with the dates showing.';
   it('the pay account: the missing days when the list knows them, else 30 days', () => {
      expect(payAccountHint(today)).toBe(thirty);
      const hint = (n: ReturnType<typeof needed>) => presetHint({ id: 'papers_history' }, n, [], today);
      const missing = [{ from: '2026-03-29', to: '2026-04-07' }];
      expect(hint(needed({ ...history, account: 'gcash', have: [{ from: '2026-03-10', to: '2026-03-28' }], missing }))).toBe(
         'We have your GCash history for Mar 10–Mar 28. Please send Mar 29–Apr 7 too, from the same account.'
      );
      for (const n of [null, needed(history), needed({ ...history, done: true, missing })]) expect(hint(n)).toBe(thirty);
   });
   it('their GCash or Maya as well', () => {
      const long = 'We need this as well as your bank history. No GCash or Maya? Tap “I don’t have this” and tell us.';
      const short = 'No GCash or Maya? Tap “I don’t have this” and tell us.';
      expect([alsoWalletHint(true), alsoWalletHint(false)]).toEqual([long, short]);
      const hint = (n: ReturnType<typeof needed>, chosen: string[]) => presetHint({ id: 'wallet' }, n, chosen, today);
      expect(hint(null, ['wallet', 'papers_history'])).toBe(long);
      expect(hint(needed({ ...history, account: 'bank' }), ['wallet'])).toBe(long);
      expect(hint(needed({ ...history, account: 'gcash' }), ['wallet'])).toBe(short);
   });
   it('any other row keeps its own', () => {
      expect(presetHint({ id: 'visa', hint: 'Photo of your visa page' }, null, [])).toBe('Photo of your visa page');
      expect(presetHint({ id: 'visa' }, null, [])).toBeNull();
   });
   it('more than one question in a row', () => {
      expect([manyQuestions('A? B?'), manyQuestions('A?'), manyQuestions('A？B？'), manyQuestions('')]).toEqual([true, false, true, false]);
   });
});
