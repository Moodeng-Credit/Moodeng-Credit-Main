// deno test --no-check --no-lock --node-modules-dir=none -A supabase/functions/_shared/theirBank.test.ts
// The bank we name to someone is printed on their paper or named by them, and "you said" is what they said.
// Made-up people, employers and amounts only.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_BOT_TOKEN: 'made-up' })) Deno.env.set(k, v);
const { borrowerContext, mergeExtracted, normalizeExtracted } = await import('./incomeDocs.ts');
const { splitAccounts } = await import('./docAccounts.ts');
const { historiesOf } = await import('./payLanding.ts');
const { historyOf, paydayChecks, toCopiedPapers } = await import('./proofChecks.ts');
const { sentElsewhere } = await import('./proofOnFile.ts');
const { providerOfInstitution } = await import('./statementRead.ts');
const { readCallFollowupAnswers } = await import('./callFollowups.ts');
const { bankInAnswer, theirBankFrom } = await import('./theirBank.ts');
const { saidPay } = await import('./saidPay.ts');

// deno-lint-ignore no-explicit-any
type Any = any;
const row = (date: string, amount: number, page = 1) => ({ date, amount, description: 'Payroll credit', balance: null, page, source_text: 'Payroll credit' });
const page = (shown: string | undefined, over: Any = {}) =>
   normalizeExtracted({
      readable: true, doc_type: 'bank_statement', holder_name: null, institution: 'Security Bank', currency: 'PHP', period_start: '2026-09-04', period_end: '2026-09-14',
      transactions: [row('2026-09-14', 8000)], ...(shown ? { institution_shown: shown } : {}), ...over
   });
const slip = (o: Any = {}) =>
   toCopiedPapers({ payslips: [{ employer: 'Sample Shop', currency: 'PHP', period_start: '2026-09-01', period_end: '2026-09-15', pay_date: '2026-09-14', paid_to: null, gross_pay: 9000, total_deductions: 1000, net_pay: 8000, ...o }] }).payslips[0];
const NEWER = { period_start: '2026-09-16', period_end: '2026-09-30', pay_date: '2026-09-30', net_pay: 8500, gross_pay: 9500 };

/** For the reads that look at the real clock. */
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

Deno.test('a bank photo with no name on it: no bank is named, only what it looks like is kept', () => {
   const p = page('no');
   assertEquals([p.institution, p.institution_guess], [null, 'Security Bank']);
   // The name shows, or an older read without the mark: as always.
   for (const shown of ['yes', undefined]) assertEquals([page(shown).institution, 'institution_guess' in page(shown)], ['Security Bank', false]);
   // GCash and Maya are known by the kind of paper, and a payslip's name is its employer.
   for (const doc_type of ['gcash_history', 'payslip']) assertEquals(page('no', { doc_type, institution: 'GCash' }).institution, 'GCash');
   assertEquals(providerOfInstitution(p.institution), null);
   assertEquals(historyOf(p)?.institution, null);
   assertEquals(sentElsewhere([{ source: 'scan:registration', group: 'a|b', extracted: p, created_at: '2026-10-01T00:00:00Z' } as Any], 'x'), ['bank history 4 Sep to 14 Sep']);
});

Deno.test('one page that shows the name names the whole history', () => {
   const both = mergeExtracted([page('no'), page('yes', { institution: 'RCBC', transactions: [row('2026-09-06', 100)] })]);
   assertEquals([both.institution, 'institution_guess' in both], ['RCBC', false]);
   assertEquals([mergeExtracted([page('no'), page('no')]).institution, mergeExtracted([page('no'), page('no')]).institution_guess], [null, 'Security Bank']);
});

Deno.test('photos that look like two banks stay two accounts, with no name on either', () => {
   const other = page('no', { institution: 'BPI', transactions: [row('2026-09-07', 300)] });
   const doc = splitAccounts([{ doc: page('no'), file: null }, { doc: other, file: null }], mergeExtracted, () => null);
   assertEquals([doc.institution, doc.accounts?.length, doc.accounts?.[0].institution], [null, 1, null]);
   const read = (extracted: Any) => ({ source: 'scan:registration', group: 'g', extracted, created_at: '2026-10-01T00:00:00Z' }) as Any;
   assertEquals(historiesOf([read(page('no')), read(other)]).length, 2);
   assertEquals(historiesOf([read(page('no')), read(page('no', { transactions: [row('2026-09-10', 50)] }))]).length, 1);
});

Deno.test('the pay landed in a history with no name: they are asked for "your bank", not for a bank we guessed', () => {
   const checks = paydayChecks([slip(), slip(NEWER)], [historyOf(page('no'))!], '2026-10-20');
   assertEquals(checks.filter((c) => /Security Bank/.test(`${c.text} ${c.ask ?? ''}`)), []);
   assertStringIncludes(checks.find((c) => c.ask)!.ask!, 'the account your pay goes into (GCash, Maya or your bank)');
});

Deno.test('they named their bank: that one is asked for, and the history with no name is taken as it', () => {
   const theirs = { answered: 'RCBC', card: null };
   const ask = paydayChecks([slip(), slip(NEWER)], [historyOf(page('no'))!], '2026-10-20', [], theirs).find((c) => c.ask)!;
   assertStringIncludes(ask.ask!, 'Please send your RCBC history');
   assertStringIncludes(ask.text, 'Our RCBC statement stops on 14 Sep.');
   const printed = historyOf(page('yes', { institution: 'Rizal Commercial Banking Corporation' }))!;
   assertStringIncludes(paydayChecks([slip(), slip(NEWER)], [printed], '2026-10-20', [], theirs).find((c) => c.ask)!.text, 'Our RCBC statement stops on 14 Sep.');
   // An older read that still says Security Bank: their answer goes before it.
   assertStringIncludes(paydayChecks([slip(), slip(NEWER)], [historyOf(page(undefined))!], '2026-10-20', [], theirs).find((c) => c.ask)!.ask!, 'your RCBC history');
   // The card only counts when nothing else names a bank; what the payslip prints goes first.
   assertStringIncludes(paydayChecks([slip(), slip(NEWER)], [historyOf(page('yes'))!], '2026-10-20', [], { answered: null, card: 'GCash' }).find((c) => c.ask)!.ask!, 'your Security Bank history');
   assertStringIncludes(paydayChecks([slip(NEWER)], [], '2026-10-20', [], { answered: null, card: 'GCash' }).find((c) => c.ask)!.ask!, 'your GCash history');
   assertStringIncludes(paydayChecks([slip({ ...NEWER, paid_to: 'BPI' })], [], '2026-10-20', [], theirs).find((c) => c.ask)!.ask!, 'your BPI history');
});

Deno.test('which answers name their bank', () => {
   for (const [said, bank] of [
      ['My salary account is RCBC', 'RCBC'],
      ['rcbc', 'RCBC'],
      ['Sa BPI po pumapasok ang sahod ko', 'BPI'],
      ['My salary goes to Landbank of the Philippines', 'Landbank'],
      ['BPI for salary, then I move it to GCash account', null],
      ['I do not have a Security Bank account', null],
      ['Wala po akong Security Bank account', null],
      ['Which Security Bank account?', null],
      ['My brother Maya sent it', null],
      ['Cash po', null],
      ['', null]
   ] as const)
      assertEquals(bankInAnswer(said), bank, said);
   const card = { where: 'bank', account: 'RCBC', when: 'twice', days: [15, 31], amount: 8000, who: 'employer', from: 'Sample Shop' };
   assertEquals(theirBankFrom(['BPI', undefined, 'RCBC', 'thank you'], card), { answered: 'RCBC', card: 'RCBC' });
   assertEquals(theirBankFrom([], { ...card, where: 'gcash', account: null }), { answered: null, card: 'GCash' });
   for (const none of [null, { ...card, account: null }, { ...card, where: 'cash', account: null }]) assertEquals(theirBankFrom([], none).card, null);
});

/** One read of a proof link with a made-up AI: what the AI was sent, and our own checks. */
const readLink = async (user: Any, intake: Any, answers: Any = {}, items: Any[] = []) => {
   const sent: string[] = [];
   const svc: Any = fakeSvc({ users: [{ id: 'u1', ...user }], pre_screenings: [{ user_id: 'u1', created_at: '2026-10-01T00:00:00Z', intake }] }, { gemini_api_key: 'g' });
   svc.storage = { from: () => ({ download: () => Promise.resolve({ data: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]) }) }) };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: Any, init: Any) => {
      const body = String(init?.body ?? '');
      if (!String(url).includes('generativelanguage')) return Promise.resolve(new Response('{}'));
      sent.push(body);
      const out = body.includes('You copy numbers from documents')
         ? { payslips: [{ employer: 'Sample Shop', currency: 'PHP', ...NEWER, period_start: daysAgo(35), period_end: daysAgo(20), pay_date: daysAgo(20), total_deductions: 1000 }], histories: [], bills: [] }
         : { lines: ['Payslip of a made-up shop'], worry: 'none', why: [] };
      return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
   }) as typeof fetch;
   try {
      const read = await readCallFollowupAnswers(
         svc,
         { user_id: 'u1', items: [{ id: 'p', kind: 'proof', label: 'Payslips' }, ...items], answers, files: [{ item: 'p', path: 'a', name: 'a.png', mime: 'image/png', size: 8 }] },
         { histories: () => Promise.resolve([]), forMs: 60_000 }
      );
      return { read, told: sent.find((b) => b.includes('WHAT THEY TOLD US'))!.match(/WHAT THEY TOLD US: .*?CALL NOTES/)![0] };
   } finally {
      globalThis.fetch = real;
   }
};

Deno.test({
   name: 'the AI is told the pay they picked, never the band we placed them in',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const placed = { profession: 'Cook', monthly_income: 'under_10k', income_description: null, pay_route: null };
      const { told } = await readLink(placed, { band: 'b20' });
      assertStringIncludes(told, `${saidPay('under_10k', { band: 'b20' })!.label} a month`);
      assert(!/under_10k|under ₱10k/i.test(told));
      // Only our own band: nothing is said about their pay.
      const ours = (await readLink(placed, null)).told;
      assert(!/monthly_income|under_10k|₱/.test(ours));
      assertStringIncludes(ours, 'Cook');
      assertStringIncludes((await readLink({ ...placed, monthly_income: '200_400' }, null)).told, '₱12k–23k a month');
   }
});

Deno.test({
   name: 'the bank from their answer to our question reaches the payday check',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const q = [{ id: 'ai_1_q1', kind: 'question', label: 'Please send your bank history' }];
      const { read } = await readLink({ monthly_income: null, pay_route: null }, null, { ai_1_q1: { text: 'My salary account is RCBC' } }, q);
      assertStringIncludes(read!.checks!.find((c) => c.ask)!.ask!, 'Please send your RCBC history');
   }
});

Deno.test('the papers AI gets the pay they said as their answer, or none', async () => {
   const about = async (monthly_income: string, intake: Any) => {
      const svc: Any = fakeSvc({ users: [{ id: 'u1', monthly_income }], pre_screenings: [{ user_id: 'u1', created_at: '2026-10-01T00:00:00Z', intake, grade: null }] });
      return (await borrowerContext(svc, 'u1')).their_answers?.monthly_income;
   };
   assertEquals(await about('under_10k', { band: 'b20' }), `${saidPay('under_10k', { band: 'b20' })!.label} a month`);
   assertEquals(await about('under_10k', {}), null);
   assertEquals(await about('400_700', null), '₱23k–41k a month');
});
