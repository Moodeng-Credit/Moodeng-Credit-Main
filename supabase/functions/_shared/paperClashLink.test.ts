// deno test --no-check --no-lock --node-modules-dir=none -A supabase/functions/_shared/paperClashLink.test.ts
// One proof link read from start to end with a made-up AI: papers that can't all be true come first, in red, the green
// "the numbers add up" is gone, and nothing of it is told to the borrower or to the AI that writes to them. All made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_BOT_TOKEN: 'made-up' })) Deno.env.set(k, v);
const { readCallFollowupAnswers } = await import('./callFollowups.ts');
const { papersSeen } = await import('./paperFindings.ts');
const { checkLine, checksForAi, NOT_COMPARED, redFirst, toCopiedPapers } = await import('./proofChecks.ts');
const { writeProofQuestions } = await import('./proofQuestions.ts');
const { wordsInput } = await import('./lastCheck.ts');

// deno-lint-ignore no-explicit-any
type Any = any;
const NOTE = 'Created by Google Generative AI.';
const STAMPED = new TextEncoder().encode(`PNG trainedAlgorithmicMedia kdescriptionx${String.fromCharCode(NOTE.length)}${NOTE}`);
const PLAIN = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SENT = '2026-11-27T04:00:00Z';
const SLIP = { employer: 'Blue Lagoon Media LLC', currency: 'USD', period_start: '2026-11-01', period_end: '2026-11-30', pay_date: '2026-11-30', gross_pay: 950, total_deductions: 50, net_pay: 900, earnings: [950], deductions: [50] };
const t = (date: string, amount: number, balance: number, description = 'x') => ({ date: `2026-11-${date}`, amount, balance, description });
const scan = (extracted: Any) => ({ doc_type: 'bank_statement', readable: true, extracted: { doc_type: 'bank_statement', institution: 'SunnyBank', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30', ...extracted } });
const POOR = scan({ opening_balance: 60.5, closing_balance: 7.25, transactions: [t('03', -50, 10.5), t('05', -1.25, 9.25), t('05', -2, 7.25)] });
const RICH = scan({ closing_balance: 120000, transactions: [t('10', -8000, 40000), t('12', 20000, 60000), t('20', -5000, 55000), t('28', 65000, 120000, 'Salary Credit')] });

const read = async (copied: Any, o: { bytes?: Uint8Array; onFile?: () => Promise<Any>; sent?: string; idName?: string | null; typedName?: string } = {}) => {
   const sent: string[] = [];
   const svc: Any = fakeSvc({ users: [{ id: 'u1' }], pre_screenings: [] }, { gemini_api_key: 'g' });
   svc.storage = { from: () => ({ download: (p: string) => Promise.resolve({ data: new Blob([(p === 'b' && o.bytes ? o.bytes : PLAIN) as Any]) }) }) };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: Any, init: Any) => {
      const body = String(init?.body ?? '');
      if (!String(url).includes('generativelanguage')) return Promise.resolve(new Response('{}'));
      sent.push(body);
      const out = body.includes('You copy numbers from documents')
         ? { payslips: [], histories: [], transfers: [], bills: [], ...copied }
         : { lines: ['A payslip and a transfer'], worry: 'none', why: [], papers: [{ n: 1, mark: 'ok' }, { n: 2, mark: 'ok' }] };
      return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
   }) as typeof fetch;
   try {
      const r = await readCallFollowupAnswers(
         svc,
         {
            user_id: 'u1',
            items: [{ id: 'slip', kind: 'proof', label: 'Your payslips' }, { id: 'lands', kind: 'proof', label: 'Your transfer' }] as Any,
            answers: {},
            files: [{ item: 'slip', path: 'a', name: 'a.png', mime: 'image/png', size: 8 }, { item: 'lands', path: 'b', name: 'b.png', mime: 'image/png', size: 8 }]
         },
         { histories: () => Promise.resolve([]), onFile: o.onFile ?? (() => Promise.resolve(papersSeen([]))), sentAt: () => Promise.resolve(o.sent ?? SENT), theirName: () => Promise.resolve(o.idName ?? o.typedName ?? null), idName: () => Promise.resolve(o.idName ?? null), forMs: 60_000 }
      );
      return { r: r!, toAi: sent.filter((b) => b.includes('WHAT THEY TOLD US')) };
   } finally {
      globalThis.fetch = real;
   }
};
const T = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

T('the whole made-up set: four red lines first, the strongest on top, and no green line about that payslip', async () => {
   const { r, toAi } = await read(
      { payslips: [{ ...SLIP, paid: 'PAID' }], transfers: [{ from: 'Blue Lagoon Media LLC', to: 'Lina Villar', amount: 1900, currency: 'USD', date: null }] },
      { bytes: STAMPED, onFile: () => Promise.resolve(papersSeen([POOR, RICH])) }
   );
   const red = r.checks!.filter((c) => c.red).map((c) => c.text);
   assertEquals(r.checks!.slice(0, red.length).every((c) => c.red && c.tone === 'warn' && !c.ask), true);
   assertEquals(red.length, 4);
   assertStringIncludes(red[0], 'can\'t both be true for one account');
   assertStringIncludes(red[1], 'already paid (“PAID”) on 30 Nov');
   assertStringIncludes(red[2], 'payslip USD 900');
   assertStringIncludes(red[2], 'transfer USD 1,900');
   assertStringIncludes(red[2], 'bank history ₱65,000');
   assertStringIncludes(red[3], 'Google Generative AI');
   assertEquals(r.checks!.some((c) => c.tone === 'good'), false);
   assertEquals(r.checks!.some((c) => /still to come/i.test(c.text)), false);
   assertEquals(r.worry, 'serious');
   // The stamped paper is not "filled out correctly"; the other one keeps its mark.
   assertEquals(r.marks?.map((m) => m.mark), ['ok', 'problem']);
   assert(checkLine(r.checks![0]).startsWith('🔴 '));
   // Nothing of it goes to the AI whose words the team and the borrower get.
   assertEquals(toAi.some((b) => /both be true|already paid|different amount|Generative AI/.test(b)), false);
});

T('a payslip that adds up and a payday to come, with no PAID on it: as before', async () => {
   // The payday check looks at the real clock.
   const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
   const { r } = await read({ payslips: [{ ...SLIP, period_start: day(-26), period_end: day(3), pay_date: day(3) }] }, { sent: new Date().toISOString() });
   assertEquals(r.checks!.map((c) => c.tone), ['good', 'note']);
   assertEquals([r.worry, r.marks?.map((m) => m.mark)], ['none', ['ok', 'ok']]);
});

T('a stamp alone is red and a worry, never "serious": a photo enhancer leaves it too', async () => {
   const { r } = await read({}, { bytes: STAMPED });
   assertEquals([r.worry, r.checks!.filter((c) => c.red).length], ['some', 1]);
});

T('a payslip our main reader calls unreadable, with an example address and no company: red, serious, and the paper is not "ok"', async () => {
   const { r, toAi } = await read({ addresses: [{ address: '123 Business Avenue, New York, NY', paper: 'payslip', company: null, file: 1 }, { address: '123 Business Avenue, New York, NY', paper: 'payslip', company: null, file: 1 }] });
   const red = r.checks!.filter((c) => c.red);
   assertEquals(red.length, 1);
   assertStringIncludes(red[0].text, '“123 Business Avenue, New York, NY”, and no company name is printed. Check that this employer is real.');
   assertEquals([r.worry, r.marks?.map((m) => m.mark), red[0].ask], ['serious', ['problem', 'ok'], undefined]);
   assertEquals(toAi.some((b) => b.includes('Business Avenue')), false);
   // A small employer or a client abroad with a short address, a bill at home, no address at all.
   const fine = await read({ addresses: [{ address: '45 Main Street, Dublin', paper: 'invoice', company: 'Tiny Shop Ltd', file: 1 }, { address: '123 Main St, Brgy. San Roque', paper: 'electric bill', company: 'Sunny Power', file: 2 }] });
   assertEquals([fine.r.checks, fine.r.worry], [undefined, 'none']);
});

T('a payslip on a link made out to a test name: red, serious, the paper is not "ok", and no question is made from it', async () => {
   const { r, toAi } = await read({ names: [{ name: 'TESTING 3 TESTING 3 SAMPLE 3', employee_no: 'TEST-03', file: 2 }] });
   const red = r.checks!.filter((c) => c.red);
   assertEquals([red.length, r.worry, r.marks?.map((m) => m.mark), red[0].ask], [1, 'serious', ['ok', 'problem'], undefined]);
   assertStringIncludes(red[0].text, '“TESTING 3 TESTING 3 SAMPLE 3”');
   assertEquals(toAi.some((b) => b.includes('TESTING 3')), false);
   const fine = await read({ names: [{ name: 'Lina Villar', employee_no: '20-0113', file: 1 }], bills: [{ kind: 'electric bill', name: 'Juan Dela Cruz', file: 2 }] });
   assertEquals(fine.r.checks?.some((c) => c.red) ?? false, false);
});

T('a name from examples on a link: red only against the name of the ID check, and a test name on a bill is never asked about', async () => {
   const names = [{ name: 'Juan Dela Cruz', employee_no: null, file: 1 }];
   const reds = async (o: Any) => (await read({ names }, o)).r.checks?.filter((c) => c.red).length ?? 0;
   assertEquals([await reds({ idName: 'Lina Villar' }), await reds({ idName: 'Juan Dela Cruz' }), await reds({ typedName: 'Jay Cruz' })], [1, 0, 0]);
   const bill = (name: string) => read({ bills: [{ kind: 'electric bill', name, file: 1 }] }, { idName: 'Lina Villar' });
   const [test, father] = [(await bill('TESTING 3 SAMPLE 3')).r.checks!, (await bill('Pedro Villar')).r.checks!];
   assertEquals([test.filter((c) => c.red).length, test.some((c) => c.ask), father.some((c) => c.ask)], [1, false, true]);
});

T('a receipt for a payment on a day still to come', async () => {
   const pay = (date: string, date_printed: string) => read({ transfers: [{ from: 'Rosa Lim', to: 'Lina Villar', amount: 50, currency: 'USD', date, date_printed }] });
   assertStringIncludes((await pay('2026-12-15', 'Sent on December 15, 2026')).r.checks![0].text, 'A payment on it is dated 15 Dec 2026, but they sent it on 27 Nov');
   assertEquals((await pay('2026-12-15', 'Should arrive by December 15, 2026')).r.checks, undefined);
   assertEquals((await pay('2026-12-15', 'Dec 15')).r.checks, undefined);
});

T('our own papers could not be loaded: said, and the link stays with a person', async () => {
   const { r } = await read({}, { onFile: () => Promise.reject(new Error('down')) });
   assertEquals([r.checks!.includes(NOT_COMPARED), r.worry], [true, 'some']);
});

T('no red line reaches the AI that writes our questions to the borrower', async () => {
   const real = globalThis.fetch;
   let sent = '';
   globalThis.fetch = ((_u: string, init: RequestInit) => {
      sent = String(init.body);
      return Promise.resolve(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"questions": []}' } }] })));
   }) as typeof fetch;
   try {
      const checks = [{ tone: 'warn', red: true, text: 'RED LINE' }, NOT_COMPARED, { tone: 'warn', text: 'AMBER LINE' }] as Any;
      const qs = await writeProofQuestions('k', { items: [{ id: 'slip', kind: 'proof', label: 'Your payslips' }], answers: {}, read: { lines: ['x'], worry: 'some', checks, marks: [{ item: 'slip', mark: 'problem', why: 'MARK WORDS' }] } as Any, market: null });
      assertEquals(qs, []);
      assert(sent.includes('AMBER LINE'));
      assertEquals([sent.includes('RED LINE'), sent.includes(NOT_COMPARED.text), sent.includes('MARK WORDS')], [false, false, false]);
      // The last check after a request can turn what it finds open into a question: it does not get them either.
      const look = JSON.stringify(wordsInput({ id: 'l', items: [{ id: 'slip', kind: 'proof', label: 'Your payslips' }], answers: {}, files: [], ai_read: { lines: ['x'], worry: 'some', checks }, ai_ask: null } as Any, {}).content);
      assertEquals([look.includes('AMBER LINE'), look.includes('RED LINE'), look.includes(NOT_COMPARED.text)], [true, false, false]);
      assertEquals([checksForAi(checks).includes('RED LINE'), redFirst([...checks].reverse())[0].text], [false, 'RED LINE']);
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('what is copied off a link: the PAID mark, transfers, and what is printed about the account', () => {
   const c = toCopiedPapers({
      payslips: [{ ...SLIP, paid: ' PAID ' }, { ...SLIP, period_end: '2026-10-31', net_pay: 800, paid: null }],
      histories: [{ institution: 'SunnyBank', currency: 'PHP', account_name: 'Lina Villar', account_last4: 1234, opening_balance: 5, closing_balance: null, money_in: [{ date: '2026-11-03', amount: 50, from: 'Rosa Lim' }] }],
      transfers: [{ from: 'Blue Lagoon Media', amount: '1,900', currency: 'usd', date: 'soon' }, { from: null, amount: 5 }]
   });
   assertEquals([c.payslips[0].paid, 'paid' in c.payslips[1]], ['PAID', false]);
   assertEquals(c.histories[0].account, { name: 'Lina Villar', last4: '1234', open: 5, close: null });
   assertEquals(c.histories[0].money_in, [{ date: '2026-11-03', amount: 50 }]);
   assertEquals(c.transfers?.map((x) => [x.from, x.amount, x.date]), [['Blue Lagoon Media', 1900, null]]);
   // Nothing new on it: exactly the shape it always had.
   assertEquals(Object.keys(toCopiedPapers({ payslips: [], histories: [{ institution: 'GCash', money_in: [] }] }).histories[0]), ['institution', 'currency', 'period_start', 'period_end', 'money_in']);
});
