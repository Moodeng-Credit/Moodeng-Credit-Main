// deno test --no-lock supabase/functions/_shared/paperFindings.test.ts
// One person's saved papers held against each other, and the AI stamp on the files of a link. All made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { historySeen, loadPersonPapers, papersSeen, personFlags, type SavedPaper, stampChecks } from './paperFindings.ts';

const bytes = (words: string) => new TextEncoder().encode(`\u0089PNG ${words}`);
const NOTE = 'Created by Google Generative AI.';
const GOOGLE = bytes(`digitalsourcetype/trainedAlgorithmicMedia kdescriptionx${String.fromCharCode(NOTE.length)}${NOTE}`);
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const statement = (o: Record<string, unknown>, more: Partial<SavedPaper> = {}): SavedPaper & Record<string, unknown> => ({
   id: crypto.randomUUID(), user_id: 'u1', pre_screening_id: null, created_at: day(1), origin: 'statement', slot: null, doc_type: 'bank_statement', readable: true, doc_checks: null, file_hashes: [crypto.randomUUID()],
   extracted: { doc_type: 'bank_statement', institution: 'SunnyBank', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30', transactions: [], ...o },
   ...more
});
const t = (date: string, amount: number, balance: number, description = 'x') => ({ date: `2026-11-${date}`, amount, balance, description });
const POOR = { opening_balance: 60.5, closing_balance: 7.25, holder_name: 'Lina Villar', transactions: [t('03', -50, 10.5), t('05', -1.25, 9.25), t('05', -2, 7.25)] };
const RICH = { closing_balance: 120000, transactions: [t('10', -8000, 40000), t('12', 20000, 60000), t('20', -5000, 55000), t('28', 65000, 120000)] };

Deno.test('a saved read becomes a history: a wallet without a name printed, days from its rows, guessed days left out', () => {
   const h = historySeen('gcash_history', { transactions: [t('04', 5, 5), { ...t('09', 9, 14), date_unsure: true }, t('20', 5, 19)], fields: [{ key: 'account_last4', value: '1234' }] });
   assertEquals([h?.bank, h?.from, h?.to, h?.rows.length, h?.account], ['GCash', '2026-11-04', '2026-11-20', 2, '1234']);
   assertEquals([historySeen('payslip', {}), historySeen('bank_statement', { readable: false })], [null, null]);
});

Deno.test('papers from sign-up and from a link are held against each other; the strongest line comes first', () => {
   const payslip = { doc_type: 'payslip', extracted: { currency: 'USD', payslip: { employer: 'Blue Lagoon Media LLC', net_pay: 900, pay_date: '2026-11-28' } } };
   const transfer = { doc_type: 'remittance', extracted: { currency: 'USD', fields: [{ key: 'sender', value: 'Blue Lagoon Media' }], transactions: [{ date: '2026-11-28', amount: 1900, description: 'You received' }] } };
   const flags = personFlags(papersSeen([statement(POOR), statement({}, payslip), statement({}, transfer), statement(RICH, { origin: 'proof_request' })]));
   assertEquals(flags.length, 2);
   assertStringIncludes(flags[0], 'can\'t both be true for one account');
   assertStringIncludes(flags[1], 'payslip USD 900');
   // What the team reads never looks like the rule that turns down by itself (a maker named in the file).
   for (const f of flags) assertEquals(/carries an? .+ tag/i.test(f), false);
});

Deno.test('the stamp is known also from a paper our reader could not use', () => {
   const unread = statement({}, { readable: false, doc_type: 'other', extracted: { readable: false }, doc_checks: { hold: [], made_with: 'labelled as AI-made (Content Credentials)' } });
   assertEquals([papersSeen([unread]).stamped, papersSeen([statement(POOR)]).stamped], [true, false]);
   assertEquals(papersSeen([statement(POOR, { doc_checks: { hold: ['edited'], made_with: 'saved by Photoshop' } })]).stamped, false);
});

Deno.test('loaded from the account and from the sign-up before it; a paper the team declined is left out', async () => {
   const [poor, rich] = [statement(POOR, { user_id: null, pre_screening_id: 'p1' } as never), statement(RICH, { origin: 'income_doc', slot: 'd1' })];
   const load = async (decision: string | null) =>
      personFlags(await loadPersonPapers(fakeSvc({ document_scans: [poor, rich], income_documents: [{ id: 'd1', user_id: 'u1', decision }] }) as never, { userId: 'u1', preScreeningId: 'p1' }));
   assertEquals((await load(null)).length, 1);
   assertEquals(await load('declined'), []);
});

Deno.test('papers that could not be loaded are never "nothing found"', async () => {
   const q: unknown = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: (v: unknown) => unknown) => ok({ data: null, error: { message: 'down' } }) : () => q) });
   let failed = false;
   await loadPersonPapers({ from: () => q } as never, { userId: 'u1' }).catch(() => (failed = true));
   assert(failed);
});

Deno.test('a stamped file on a link: red, with its own words, once for each thing asked, and what to do', () => {
   const lines = stampChecks([{ label: 'Transfer from your employer', bytes: GOOGLE }, { label: 'Transfer from your employer', bytes: GOOGLE }, { label: 'Payslip', bytes: bytes('a phone photo') }]);
   assertEquals(lines.length, 1);
   assertEquals([lines[0].tone, lines[0].red, lines[0].ask], ['warn', true, undefined]);
   assertStringIncludes(lines[0].text, 'Google Generative AI');
   assertStringIncludes(lines[0].text, 'ask for the original photo');
   assertStringIncludes(lines[0].text, 'Remini');
   assertEquals(/carries an? .+ tag/i.test(lines[0].text), false);
});

Deno.test('a date or address that can not be real, on any saved paper: a red line at sign-up, once', () => {
   const line = 'The address on it is an example, like in a template: “123 Main Street”. Check that the company on it is real.';
   const found = (o: Partial<SavedPaper>) => statement({}, { readable: false, doc_type: 'other', extracted: { readable: false }, ...o });
   assertEquals(personFlags(papersSeen([found({ doc_checks: { hold: ['made_up'], made_up: [line] } }), found({ doc_checks: { hold: [], made_up: [line] } })])), [line]);
   // A copy from before this check: its own rows are looked at against the day it was saved.
   const late = { transactions: [{ date: '2026-12-20', amount: 5, source_text: '20 Dec 2026 Cash in' }] };
   assertEquals(personFlags(papersSeen([statement(late, { created_at: '2026-11-27T04:00:00Z' })])).length, 1);
   assertEquals(personFlags(papersSeen([statement(late, { created_at: '2026-12-21T04:00:00Z' })])), []);
});

Deno.test('a test name on a paper saved before this check is found at the next look, once for two copies', () => {
   const slip = { doc_type: 'payslip', extracted: { readable: true, holder_name: 'TESTING 3 TESTING 3 SAMPLE 3', payslip: { employer: 'Tiny Shop' } }, doc_checks: { hold: ['old'] }, created_at: '2026-11-27T04:00:00Z' } as Partial<SavedPaper>;
   const lines = personFlags(papersSeen([statement({}, slip), statement({}, { ...slip, doc_checks: null })]));
   assertEquals([lines.length, lines[0]?.includes('test name')], [1, true]);
});
