// deno test --no-lock --allow-env supabase/functions/_shared/messengerScreenHelp.test.ts
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { asksForHelp, chatHasLoan, isHelpScreen, loanInPlay, photoLabels } from './messengerScreenHelp.ts';

const NOW = Date.parse('2026-12-23T07:06:00Z');
const loan = (over = {}) => ({ loan_status: 'Lent', repayment_status: 'Unpaid', repaid_at: null, refunded_at: null, ...over });
const url = (n: number, sig = 'a') => `https://scontent.xx.fbcdn.net/v/${n}.jpg?oh=${sig}`;

Deno.test('a GCash or GCrypto screen, a receipt: a question from someone with a loan, a wrong paper from an applicant', () => {
   for (const label of ['wallet_screen', 'payment_proof']) {
      assertEquals(asksForHelp([label], 'opted_in', true), true);
      assertEquals(asksForHelp([label], 'prescreen_open', false), false);
   }
});

Deno.test('an error or an app page is a question whoever sends it, but not when we asked for that screenshot', () => {
   assertEquals(asksForHelp(['screenshot'], 'prescreen_open', false), true);
   assertEquals(asksForHelp(['screenshot'], 'payslip_screenshot', true), false);
   assertEquals(asksForHelp(['wallet_screen'], 'payslip_screenshot', true), true);
});

Deno.test('a sticker or a greeting card is never a paper, whatever we wait for, loan or not (2026-12-24)', () => {
   for (const reason of ['loan_requested', 'prescreen_open', 'prescreen_skipped', 'prescreen_recent', 'opted_in', 'docs', 'payslip_screenshot'] as const) {
      for (const hasLoan of [true, false]) assertEquals(asksForHelp(['meme_or_sticker'], reason, hasLoan), true);
   }
   // Next to a real paper, a photo the AI has no word for, or the screenshot we asked for: the usual reply.
   assertEquals(asksForHelp(['meme_or_sticker', 'payslip'], 'loan_requested', true), false);
   assertEquals(asksForHelp(['meme_or_sticker', null], 'loan_requested', true), false);
   assertEquals(asksForHelp(['meme_or_sticker', 'screenshot'], 'payslip_screenshot', true), false);
});

Deno.test('a thank-you picture while a loan request waits: no papers reply; a payslip sent with it still counts', async () => {
   const o = { contactId: 'psid', userId: 'no-loan', reason: 'loan_requested' as const };
   const alone = photoLabels([url(1)]);
   setTimeout(() => alone.add(url(1), 'meme_or_sticker'), 5);
   assertEquals(await isHelpScreen(svc({}), { ...o, labels: alone }), true);
   // The sticker is named first: the wait goes on until the payslip is named too.
   const both = photoLabels([url(1), url(2)]);
   both.add(url(1), 'meme_or_sticker');
   setTimeout(() => both.add(url(2), 'payslip'), 5);
   assertEquals(await isHelpScreen(svc({}), { ...o, labels: both }), false);
});

Deno.test('one real paper among the photos keeps the usual reply', () => {
   for (const paper of ['money_history', 'payslip', 'job_paper', 'remittance', 'bill', 'document', 'id', 'work_or_business']) {
      assertEquals(asksForHelp([paper], 'opted_in', true), false);
      assertEquals(asksForHelp(['wallet_screen', paper], 'opted_in', true), false);
   }
});

Deno.test('no word from the AI for a photo: the usual reply', () => {
   assertEquals(asksForHelp([null], 'opted_in', true), false);
   assertEquals(asksForHelp(['wallet_screen', null], 'opted_in', true), false);
   assertEquals(asksForHelp([], 'opted_in', true), false);
});

Deno.test('a loan counts while it is open and for three days after, unless they are applying for the next one', () => {
   const yesterday = [loan({ repayment_status: 'Paid', repaid_at: '2026-12-22T07:00:00Z' })];
   assertEquals(loanInPlay([loan()], 'opted_in', NOW), true);
   assertEquals(loanInPlay([loan()], 'prescreen_skipped', NOW), true); // a first loan being cashed out
   assertEquals(loanInPlay(yesterday, 'opted_in', NOW), true);
   assertEquals(loanInPlay(yesterday, 'loan_requested', NOW), false);
   assertEquals(loanInPlay([loan({ repayment_status: 'Paid', repaid_at: '2026-12-01T07:00:00Z' })], 'opted_in', NOW), false);
   assertEquals(loanInPlay([loan({ loan_status: 'Requested' }), loan({ refunded_at: '2026-12-20T00:00:00Z' })], 'opted_in', NOW), false);
});

/** Two accounts on one chat; only the other one has the loan. */
const svc = (loans: Record<string, unknown[]>) => ({
   from: (table: string) => ({
      select: () => ({
         eq: (column: string, value: string) => Promise.resolve({ data: table === 'users' && column === 'messenger_psid' && value === 'psid' ? [{ id: 'with-loan' }, { id: 'no-loan' }] : [] }),
         in: (_c: string, ids: string[]) => Promise.resolve({ data: ids.flatMap((i) => loans[i] ?? []) })
      })
   })
});

Deno.test('the loan is found on the other account of the same chat', async () => {
   assertEquals(await chatHasLoan(svc({ 'with-loan': [loan()] }), 'psid', 'no-loan', 'opted_in', NOW), true);
   assertEquals(await chatHasLoan(svc({}), 'psid', 'no-loan', 'opted_in', NOW), false);
});

Deno.test('the case of 2026-12-23: GCrypto home, proof wanted since the morning, loan on the other account', async () => {
   const labels = photoLabels([url(1)]);
   setTimeout(() => labels.add(url(1, 'other-signature'), 'wallet_screen'), 5);
   assertEquals(await isHelpScreen(svc({ 'with-loan': [loan()] }), { contactId: 'psid', userId: 'no-loan', reason: 'opted_in', labels }), true);
});

Deno.test('the wait ends at the first paper, when all are named, when the archive is done, or at the limit', async () => {
   const paper = photoLabels([url(1), url(2)]);
   paper.add(url(2), 'money_history');
   assertEquals(await paper.wait(60_000), [null, 'money_history']);
   const all = photoLabels([url(1), url(2)]);
   all.add(url(1), 'wallet_screen');
   all.add(url(2), 'unchecked');
   assertEquals(await all.wait(60_000), ['wallet_screen', null]);
   const off = photoLabels([url(1)]);
   off.done();
   assertEquals(await off.wait(60_000), [null]);
   assertEquals(await photoLabels([url(1)]).wait(5), [null]);
});

Deno.test('a PDF in the same message does not end the wait for the photo', async () => {
   const labels = photoLabels([url(1)]);
   labels.add('https://cdn.fbsbx.com/v/statement.pdf', 'file');
   setTimeout(() => labels.add(url(1), 'wallet_screen'), 5);
   assertEquals(await labels.wait(60_000), ['wallet_screen']);
});

Deno.test('the loans cannot be read: the usual reply', async () => {
   const labels = photoLabels([url(1)]);
   labels.add(url(1), 'wallet_screen');
   const down = { from: () => { throw new Error('down'); } };
   assertEquals(await isHelpScreen(down, { contactId: 'psid', userId: 'u', reason: 'opted_in', labels }), false);
});

Deno.test('each() waits for the word on every photo, not only the first paper', async () => {
   const labels = photoLabels([url(1), url(2)]);
   labels.add(url(1), 'payslip');
   setTimeout(() => labels.add(url(2), 'money_history'), 5);
   assertEquals(await labels.wait(), ['payslip', null]);
   const of = await labels.each();
   assertEquals([of(url(1)), of(url(2)), of(url(3))], ['payslip', 'money_history', null]);
   // The archive stopped, or it takes too long: no word.
   const down = photoLabels([url(1)]);
   setTimeout(() => down.done(), 5);
   assertEquals((await down.each())(url(1)), null);
   assertEquals((await photoLabels([url(1)]).each(5))(url(1)), null);
});
