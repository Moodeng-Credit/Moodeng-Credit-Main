// deno test --no-check --no-lock --node-modules-dir=none -A supabase/functions/_shared/saidPayPlaces.test.ts
// Every text that shows somebody's pay as "what they told us" holds the pay they gave, never the band we placed them in
// (saidPay.ts). Made-up people, jobs and amounts only; nothing here reaches a network.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_BOT_TOKEN: 'made-up', DEEPSEEK_API_KEY: 'made-up' })) Deno.env.set(k, v);
const { profileFromUser } = await import('./bookingBot.ts');
const { reviewBorrower, withSaidPayInput } = await import('./borrowerAiReview.ts');
const { makeCallBrief } = await import('./callBrief.ts');
const { summarizeCallTranscript } = await import('./callRiskSummary.ts');
const { notifyAdminsOfRequest } = await import('./loanAccess.ts');
const { placedPayLine, postRepayNextLoanRead } = await import('./repayNextLoanRead.ts');

// deno-lint-ignore no-explicit-any
type Any = any;

/** The fake client, with the few calls these readers make that it does not know. */
const svcOf = (rows: Any, rpcs: Any = {}): Any => {
   const svc: Any = fakeSvc(rows, rpcs);
   const from = svc.from;
   svc.from = (table: string) => {
      const b = from(table);
      b.or = () => b;
      b.single = () => Promise.resolve({ data: { created_at: '2026-10-03T00:00:00Z' }, error: null });
      return b;
   };
   return svc;
};

/** Runs it with a made-up network: the AI answers `answer`, everything else answers "ok". Gives back every body sent. */
const sentBy = async (answer: unknown, run: () => Promise<unknown>): Promise<{ ai: string; telegram: string; out: unknown }> => {
   const sent: Array<{ url: string; body: string }> = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((input: Any, init: Any) => {
      const url = String(input?.url ?? input);
      sent.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
      if (url.includes('telegram_bot_settings')) return Promise.resolve(Response.json([{ value: 'gemini' }]));
      if (url.includes('gemini_api_key')) return Promise.resolve(Response.json('made-up'));
      if (url.includes('generativelanguage'))
         return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
   }) as typeof fetch;
   try {
      const out = await run();
      const of = (part: string) => sent.filter((s) => s.url.includes(part)).map((s) => s.body).join('\n');
      return { ai: of('generativelanguage'), telegram: of('api.telegram.org'), out };
   } finally {
      globalThis.fetch = real;
   }
};

const PLACED = { id: 'u1', username: 'sample.person', display_name: 'Sample Person', profession: 'Cook', income_type: 'full-time', monthly_income: 'under_10k', created_at: '2026-10-01T00:00:00Z' };
const TAPPED = { ...PLACED, monthly_income: '400_700' };
const answers = (band: string | null) => [{ id: 's1', user_id: 'u1', created_at: '2026-10-02T00:00:00Z', intake: band ? { band } : null }];
/** Our band, as its code or in words. */
const OURS = /under_10k|under ₱10k/;
const quiet = { sanitizeOps: false, sanitizeResources: false };

const brief = (user: Any, band: string | null) =>
   sentBy({ headline: 'Cook — wants help with bills', say_back: ['You are a cook, right?'], ask: [], watch: [] }, () => makeCallBrief(svcOf({ users: [user], pre_screenings: answers(band) }), 'u1'));

Deno.test({
   name: 'call brief: the host says back the pay they gave',
   ...quiet,
   fn: async () => {
      const { ai } = await brief(PLACED, 'b20');
      assertStringIncludes(ai, '₱20k–25k a month');
      assert(!OURS.test(ai), ai);
      assert(!ai.includes('pay (how much they earn)'));
      // What they tapped comes in the pesos they saw, not as a code in dollars.
      const tapped = (await brief(TAPPED, null)).ai;
      assertStringIncludes(tapped, '₱23k–41k a month');
      assert(!tapped.includes('400_700'));
      // Only our own band: the pay is one of the things to ask.
      const none = (await brief(PLACED, null)).ai;
      assert(!OURS.test(none), none);
      assertStringIncludes(none, 'pay (how much they earn)');
   }
});

Deno.test({
   name: 'call summary: the bio their story is compared with holds the pay they gave',
   ...quiet,
   fn: async () => {
      const summary = async (user: Any, band: string | null) => {
         const svc = svcOf({ users: [user], pre_screenings: answers(band), call_transcripts: [{ id: 't1', user_id: 'u1', transcript: 'Hello from a made-up call.' }] });
         const { ai, out } = await sentBy({ summary: 'S', risk_level: 'low' }, () => summarizeCallTranscript(svc, 't1'));
         assertEquals(out, true);
         return ai;
      };
      const said = await summary(PLACED, 'b20');
      assertStringIncludes(said, '₱20k–25k a month');
      assert(!OURS.test(said), said);
      assert(!OURS.test(await summary(PLACED, null)));
   }
});

Deno.test({
   name: 'next-loan read: the sign-up form holds their answer, our lower band stands apart as ours',
   ...quiet,
   fn: async () => {
      const read = async (user: Any, band: string | null) => {
         const loan = { id: 'l1', borrower_user_id: 'u1', loan_amount: 15, repaid_amount: 16.5, funded_at: '2026-11-01T00:00:00Z', due_date: '2026-12-01T00:00:00Z', repaid_at: '2026-11-29T00:00:00Z' };
         const { ai, out } = await sentBy({ verdict: 'ready', timing: 'on_time', afford: 'yes', reasons: [] }, () =>
            postRepayNextLoanRead(svcOf({ users: [user], pre_screenings: answers(band) }), loan, '1')
         );
         assertEquals(out, true);
         return ai;
      };
      const form = (ai: string) => ai.match(/SIGN-UP FORM: .*?HOST CALL SHEET/)![0].split('PAY BAND WE PLACED THEM IN');
      const [said, ours] = form(await read(PLACED, 'b20'));
      assertStringIncludes(said, '₱20k–25k a month');
      assert(!OURS.test(said), said);
      assertStringIncludes(ours, 'under ₱10k a month');
      // A band they tapped is theirs: no line of ours.
      const tapped = form(await read(TAPPED, null));
      assertEquals(tapped.length, 1);
      assertStringIncludes(tapped[0], '₱23k–41k a month');
      for (const none of ['400_700', null, undefined, 'x']) assertEquals(placedPayLine(none), []);
   }
});

Deno.test({
   name: 'borrower review: "what they said" is their answer in pesos, or nothing',
   ...quiet,
   fn: async () => {
      const input = { job: 'Cook', signup_income_band_usd: 'under_10k', tier: { group: 'g2' } };
      const { ai, out } = await sentBy({ tier_suggested: 'g2', repay_chance: 70, verdict: 'careful', summary: 'S', reasons: [], flags: [] }, () =>
         reviewBorrower(svcOf({ pre_screenings: answers('b20') }, { borrower_review_input_for: input, gemini_api_key: 'made-up' }), 'u1', { madeBy: 'batch', lessons: [], baseRate: null, definitions: false })
      );
      const told = ai.slice(ai.indexOf('BORROWER DATA'));
      assertStringIncludes(told, '₱20k–25k a month', JSON.stringify(out));
      assert(!OURS.test(told) && !told.includes('signup_income_band_usd'), told);
      assertStringIncludes(told, 'g2');
      assertEquals(withSaidPayInput(input, null), { job: 'Cook', tier: { group: 'g2' } });
      assertEquals(withSaidPayInput({ signup_income_band_usd: '200_400' }, null), { said_pay_at_sign_up: '₱12k–23k a month' });
      assertEquals(withSaidPayInput(null, null), {});
   }
});

Deno.test({
   name: 'the card for a new request: their pay in words, our band only said as ours',
   ...quiet,
   fn: async () => {
      const card = async (user: Any, band: string | null) => {
         const svc = svcOf({ users: [user], pre_screenings: answers(band), telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '1' }] });
         const request = { id: 'r1', user_id: 'u1', kind: 'chat', display_name: null, reason: 'Bills', referral_code: null, channel: 'messenger', status: 'pending', created_at: '2026-10-03T00:00:00Z' };
         return (await sentBy({}, () => notifyAdminsOfRequest(svc, request, user))).telegram;
      };
      const said = await card(PLACED, 'b20');
      assertStringIncludes(said, 'income ₱20k–25k a month');
      assert(!OURS.test(said), said);
      assertStringIncludes(await card(PLACED, null), 'income under ₱10k a month (the band we placed them in)');
      assertStringIncludes(await card(TAPPED, null), 'income ₱23k–41k a month');
      assert(!(await card({ ...PLACED, monthly_income: null }, null)).includes('income '));
   }
});

Deno.test('the booking bot only takes over a pay they tapped, never our band', () => {
   assertStringIncludes(profileFromUser({ monthly_income: '400_700' }).known.income, 'from app');
   for (const ours of ['under_10k', '10_14k', '14_20k', '20_25k', '25k_plus']) assertEquals(profileFromUser({ monthly_income: ours }).known.income, undefined);
});
