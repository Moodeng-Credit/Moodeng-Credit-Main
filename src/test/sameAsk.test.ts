import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
   alreadyAsked,
   askKey,
   blockingLinks,
   heldRows,
   linkAskedOften,
   linkAsksLine,
   manyQuestions,
   reasonLine,
   reasonRows,
   refusedForReason,
   whyEnough
} from '@/app/admin/proof/sameAsk';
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
   it('needs a reason: held, came in, or asked 3 times; the first that applies', () => {
      const received = { at: '2026-04-08T03:00:00Z', door: 'messenger', files: 1, unsure: true };
      const why = (over: Record<string, unknown>, item = row('cf_bank')) => reasonRows([item], needed({ ...history, ...over }))[item.id]?.why;
      expect(why({})).toBeUndefined();
      expect(why({ asked: 2, state: 'missing' })).toBeUndefined();
      expect(why({ done: true, asked: 3 })).toBe('have');
      expect([{ state: 'reading' }, { state: 'waiting_team', asked: 5 }, { state: 'missing', received }].map((o) => why(o))).toEqual(
         Array(3).fill('came')
      );
      expect(why({ asked: 3 })).toBe('often');
      // Its own ask, a question, and a row that is no paper of the list.
      expect([also, row('papers_history', 'x', 'question'), row('work')].map((i) => why({ done: true }, i))).toEqual(Array(3).fill(undefined));
   });
   it('the line over the box: each kind with its own rows, in the order the database looks', () => {
      const why: Record<string, 'have' | 'came' | 'often'> = { a: 'often', b: 'have', c: 'came', d: 'have' };
      expect(reasonLine(['a', 'b', 'c', 'd', 'e'].map((id) => row(id, id.toUpperCase())), (i) => (why[i.id] ? { why: why[i.id] } : undefined))).toBe(
         'We already have: B, D. Already with us and not looked at yet, or a file that may be it is not read yet: C. Asked for 3 times in the last 24 hours: A.'
      );
   });
   it('what came in is said row by row, in the words under the row', () => {
      const received = { at: '2026-04-08T13:32:00Z', door: 'messenger', files: 1 };
      const papers = needed(
         { ...history, state: 'waiting_team', received },
         { ...history, id: 'papers_payslips', state: 'missing', received: { ...received, unsure: true } },
         { ...history, id: 'papers_gscore', state: 'waiting_team' }
      );
      const rows = [row('cf_bank', 'History'), row('cf_payslips', 'Payslips'), row('cf_gscore', 'GScore')];
      const reasons = reasonRows(rows, papers);
      expect(reasonLine(rows, (i) => reasons[i.id], new Date('2026-04-08T14:00:00Z'))).toBe(
         'History: Came in by Messenger at 21:32 and is being read. ' +
            'Payslips: A file came in by Messenger at 21:32 and is not read yet. It may be this paper. ' +
            'GScore: Sent or answered already. It waits for a look.'
      );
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

describe('the links to send again', () => {
   it('those that ask for a row, each once, newest first', () => {
      const links = [link('new', [row('address')]), link('mid', [row('cf_bank')]), link('old', [row('cf_gscore'), row('address')])];
      const onLink = alreadyAsked([row('cf_gscore'), row('papers_history'), row('wallet', 'GCash or Maya history')], links);
      expect(blockingLinks(onLink, links).map((l) => l.id)).toEqual(['mid', 'old']);
      expect(blockingLinks({}, links)).toEqual([]);
   });
});

describe('the database refused: it wants a reason', () => {
   const refusal = (names: string) => `We already have: ${names}. Say why it is needed again (10 letters or more).`;
   const pay = row('papers_history', 'The account your pay goes into');
   const bill = row('papers_bill', 'A bill, with your name');
   const ids = (rows: ProofItem[] | undefined) => rows?.map((r) => r.id);
   it('the rows it named, also with a comma in the name', () => {
      expect(ids(refusedForReason(refusal('A bill, with your name'), [pay, bill])?.rows)).toEqual(['papers_bill']);
      expect(ids(refusedForReason(refusal(`${bill.label}, ${pay.label}`), [pay, bill, row('q_1', 'Who is Ben?', 'question')])?.rows)).toEqual([
         'papers_history',
         'papers_bill'
      ]);
   });
   it('a name that is only a part of another one is not that row', () => {
      expect(ids(refusedForReason(refusal('Your payslip in full'), [row('a', 'Your payslip'), row('b', 'Your payslip in full')])?.rows)).toEqual([
         'b'
      ]);
   });
   it('no row found by name: every paper on the link. Another refusal: null', () => {
      expect(ids(refusedForReason(refusal('Something else'), [pay, row('q_1', 'Who is Ben?', 'question')])?.rows)).toEqual(['papers_history']);
      expect(refusedForReason('admins only', [pay])).toBeNull();
   });
   it('the sentence is the one the database says', () => {
      const sql = readFileSync('supabase/migrations/20261230090000_team_link_knows_waiting.sql', 'utf8');
      for (const [why, words] of [
         ['have', refusal('%')],
         ['came', 'Already with us and not looked at yet, or a file that may be it is not read yet: %. Say why it is asked for again (10 letters or more).'],
         ['often', 'Asked for 3 times in the last 24 hours: %. Say why it is asked for again (10 letters or more).']
      ]) {
         expect(sql).toContain(`'${words}'`);
         expect(refusedForReason(words.replace('%', pay.label), [bill, pay])).toEqual({ why, rows: [pay] });
      }
   });
});
