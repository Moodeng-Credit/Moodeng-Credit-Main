import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { answerFor, asksLoanLength, comesToRepay, handleLoanTimingMessage, isBareApology, type TimingDeps, type TimingIntent } from './messengerLoanTiming.ts';

// 2026-12-29: somebody with no open loan (one repaid, one we closed for them after a scam) wrote these four lines and was
// told "We're not an illegal OLA 🙂 ... The best time to pay is the 2nd half of your loan, by your due date".
const HELLO = 'hello sir george';
const SOLVED = 'my gmail was solved';
const REPAY = 'let’s proceed to repay my loan'; // as it came in, with the phone's curly apostrophe
const REPAY_PLAIN = "let's proceed to repay my loan";
const SORRY = 'sorry for the delay';
const SAID = [HELLO, SOLVED, REPAY, REPAY_PLAIN, SORRY];
// What the AI may call any of them (the real one said "how" once and "early" once for the same line).
const INTENTS: TimingIntent[] = ['term', 'early', 'how', 'again', 'other'];

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const loan = (o: Record<string, unknown>) => ({
   borrower_user_id: 'u1', refunded_at: null, due_timezone: 'Asia/Manila', total_repayment_amount: 23, repaid_amount: 0, repayment_status: 'Unpaid', loan_status: 'Lent', repaid_at: null, ...o
});
const paid = loan({ id: 'paid', created_at: at(-90), funded_at: at(-90), due_date: at(-60), repayment_status: 'Paid', repaid_amount: 23, repaid_at: at(-61) });
const closed = loan({ id: 'closed', created_at: at(-60), funded_at: at(-60), due_date: at(-30), repayment_status: 'Paid', refunded_at: at(-5), offplatform_settled_at: at(-5) });
const first = loan({ id: 'open', created_at: at(-3), funded_at: at(-3), due_date: at(27) }); // first half: paying now is early
const second = loan({ id: 'open', created_at: at(-28), funded_at: at(-28), due_date: at(3) });
const late = loan({ id: 'open', created_at: at(-34), funded_at: at(-34), due_date: at(-4) });
const PLAN = [{ id: 'p1', user_id: 'u1', status: 'active', owed: 13.2 }];

type Sent = { text: string; card?: { button: { url: string } } };
const write = async (text: string, intent: TimingIntent, loans: Array<Record<string, unknown>>, plans: Array<Record<string, unknown>> = [], team = false) => {
   const svc = fakeSvc(
      {
         users: [{ id: 'u1', username: 'ana', display_name: 'Ana', preferred_locale: 'en', loan_access_status: 'approved' }],
         messenger_contacts: [], telegram_bot_settings: [], loan_timing_flags: [], old_loan_plan_loans: [],
         loans: loans.map((l) => ({ ...l })),
         old_loan_plans: plans
      },
      { limit_ceiling_for: { ceiling: 35, group: 'g2', old_rule: 'step' }, messenger_say_once: true }
   );
   const rpc = svc.rpc;
   const asked: string[] = [];
   svc.rpc = (fn, args) => (asked.push(fn), rpc(fn, args));
   const sent: Sent[] = [];
   const flags: string[] = [];
   const deps = {
      classify: () => Promise.resolve(intent),
      teamStepIn: () => Promise.resolve(team),
      send: (_: string, m: Sent) => (sent.push(m), Promise.resolve({ ok: true })),
      link: () => Promise.resolve(null),
      adminChat: () => Promise.resolve('team'),
      telegram: (_: string, t: string) => (flags.push(t), Promise.resolve({ ok: true }))
   } as unknown as TimingDeps;
   // False = it still becomes a ticket for the team, whatever was answered.
   assertEquals(await handleLoanTimingMessage(svc, 'u1', 'c1', text, deps), false);
   return { sent, flags, saidOnce: asked.includes('messenger_say_once') };
};

const isSteps = (m: Sent) => {
   assert(m.text.startsWith('You can pay right in the app.') && m.text.includes('1. Tap Repay below'), m.text);
   assert(!m.text.includes('illegal OLA'), m.text);
   assertEquals(m.card?.button.url, 'https://moodeng.app/repay');
};
const NO_DATES = /due|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d|\$\d|2nd half/i;

Deno.test('no open loan: the exact sentences get no answer here, whatever the AI calls them, and nothing is used up', async () => {
   for (const [loans, plans] of [[[paid, closed], PLAN], [[paid], []], [[], []]] as const) {
      for (const text of SAID) {
         for (const intent of INTENTS) {
            const r = await write(text, intent, [...loans], [...plans]);
            assertEquals([r.sent, r.flags, r.saidOnce], [[], [], false], `${text} / ${intent}`);
         }
      }
   }
});

Deno.test('open loan: "let’s proceed to repay" gets the repay steps, never "illegal OLA"', async () => {
   for (const text of [REPAY, REPAY_PLAIN]) {
      for (const intent of ['term', 'early', 'how'] as const) {
         for (const open of [first, second, late]) {
            const { sent } = await write(text, intent, [open, paid]);
            assertEquals(sent.length, 1);
            isSteps(sent[0]);
            assert(sent[0].text.includes('You owe $23.00, due '), sent[0].text);
         }
      }
   }
   for (const text of [HELLO, SOLVED]) assertEquals((await write(text, 'term', [second])).sent, []);
});

Deno.test('open loan: a sorry about paying gets the steps; the bare "sorry for the delay" only once the loan is late', async () => {
   for (const intent of ['term', 'early'] as const) {
      const { sent } = await write('Sorry for the delay sir, I will pay my loan today', intent, [late]);
      assertEquals(sent.length, 1);
      isSteps(sent[0]);
   }
   // The AI is not asked about the bare one: on its own it says "other".
   for (const intent of INTENTS) {
      const { sent } = await write(SORRY, intent, [late]);
      assertEquals(sent.length, 1);
      isSteps(sent[0]);
      // Not late yet: sorry for a late reply or a paper, more likely. A person reads it.
      for (const open of [first, second]) assertEquals((await write(SORRY, intent, [open])).sent, []);
   }
   // Cannot pay, more time: "other", still never answered here.
   assertEquals((await write('sorry for the delay, I cannot pay this week', 'other', [late])).sent, []);
});

Deno.test('the team is in the chat: quiet for these too', async () => {
   for (const text of [REPAY, SORRY]) assertEquals((await write(text, 'how', [late], [], true)).sent, []);
});

Deno.test('an old loan we closed for them: never a due date, with or without a new loan', async () => {
   const texts = ['kailan ko babayaran?', 'how long is a loan?', 'I want to repay now', 'can I borrow again?', 'how do I repay?', REPAY];
   for (const loans of [[paid, closed], [first, closed], [second, closed], [late, closed]]) {
      for (const text of texts) {
         for (const intent of INTENTS) {
            const { sent } = await write(text, intent, loans, PLAN);
            for (const m of sent) {
               isSteps(m);
               assert(!NO_DATES.test(m.text), m.text);
            }
            if (loans[0] === paid) assertEquals(sent, []);
         }
      }
   }
   // A new loan open: they do get the steps when they come to repay.
   assertEquals((await write('how do I repay?', 'how', [second, closed], PLAN)).sent.length, 1);
   // All of the old loan paid back: like everybody else again.
   assert((await write('kailan ko babayaran?', 'term', [second], [{ ...PLAN[0], owed: 0 }])).sent[0].text.includes('Your due date is'));
});

Deno.test('the team flag does not depend on the answer', async () => {
   // Wants to repay on day 3: flagged as before, also when the answer is the steps or nothing.
   for (const [text, plans] of [['I want to repay now', []], [REPAY, []], ['I want to repay now', PLAN]] as const) {
      const r = await write(text, 'early', [first], [...plans]);
      assertEquals([r.flags.length, r.sent.length], [1, plans.length ? 0 : 1], text);
   }
   const recent = { ...paid, repaid_at: at(-2) };
   assertEquals((await write('can I borrow again?', 'again', [recent, closed], PLAN)).flags.length, 1);
});

Deno.test('as before: general questions without a loan, and timing questions about an open one', async () => {
   const general = (await write('how long is a loan?', 'term', [])).sent;
   assert(general.length === 1 && general[0].text.includes("We're not an illegal OLA 🙂 Every Moodeng loan has a set term"), general[0]?.text);
   assertEquals((await write('can I borrow again?', 'again', [paid])).sent.length, 1);
   // Talking about paying one back with none open: a person answers.
   for (const text of ['when do I pay back my loan?', 'how long do I have to repay my loan?', 'kailan ko babayaran?', 'I want to repay now']) {
      for (const intent of ['term', 'early', 'how'] as const) assertEquals((await write(text, intent, [paid])).sent, [], text);
   }
   assert((await write('kailan ko babayaran?', 'term', [second])).sent[0].text.includes('illegal OLA'));
   const early = (await write('I want to repay now', 'early', [first])).sent[0].text;
   assert(early.includes("doesn't help your limit"), early);
});

Deno.test('the word checks', () => {
   for (const t of [REPAY, REPAY_PLAIN, 'lets proceed with the payment', "I'm ready to pay", 'handa na po akong magbayad', SORRY, 'Pasensya na po']) assert(comesToRepay(t), t);
   for (const t of ['I want to repay now', 'pwede ba magbayad ngayon', 'How much can I borrow after I pay my loan?', HELLO, SOLVED]) assert(!comesToRepay(t), t);
   for (const t of [SORRY, 'Sorry po for the delay 🙏', "I'm so sorry for the delay.", 'pasensya na po sa delay']) assert(isBareApology(t), t);
   for (const t of ['sorry for the late reply', 'sorry for the delay, my son is in the hospital', 'sorry', REPAY]) assert(!isBareApology(t), t);
   for (const t of ['how long is a loan?', 'ilang araw po ang loan?', 'How many months to pay?', 'how long will my next loan be?']) assert(asksLoanLength(t), t);
   for (const t of [REPAY, SORRY, 'how long before I pay my loan', 'kailan ko babayaran?']) assert(!asksLoanLength(t), t);
   assertEquals(answerFor('again', 'can I borrow again?', { open: true, oldLoan: false }), 'again');
});
