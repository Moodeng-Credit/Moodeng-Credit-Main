import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { askState, draftApplicantAsk, linkRounds, sendApplicantAsk } from './applicantAsk.ts';
import {
   againMessage,
   ASK_ITEM,
   askedLine,
   askedWhen,
   askMessage,
   cleanAsk,
   isApplicantAsk,
   kindOf,
   readAsk
} from './applicantAskWords.ts';
import { fakeSvc } from './fakeSvc.test-helper.ts';
import { AI_CHECK_FAILED, heldDue } from './heldAsk.ts';
import { withAsks } from './newApplicants.ts';
import type { Applicant } from './newApplicantsList.ts';
import { autoDeclineDue } from './preScreeningAsk.ts';
import { ASKED_ON_PAGE, askedOnPage, loopOf } from './preScreenLoop.ts';

const PROOF_ASK =
   'You told us ₱20,000 but your proof shows ₱9,000. Please send screenshots of the other account or app where the rest arrives, for the whole last month.';
const NOW = Date.parse('2026-12-24T08:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const ahead = (hours: number) => ago(-hours);
// Made-up people.
const screen = (more = {}) => ({
   id: 's1',
   status: 'graded',
   user_id: 'u1',
   team_decision: null,
   score: 55,
   asks: null,
   followup_sent_at: null,
   ...more
});
const user = (more = {}) => ({
   id: 'u1',
   username: 'test.one',
   display_name: 'Test One',
   email: null,
   email_unsubscribed_at: null,
   loan_access_status: 'none',
   blocked_for_good_at: null,
   chat_id: 5,
   notif_account_activity: true,
   messenger_psid: null,
   ...more
});
const item = (label: string, kind = 'question') => ({ id: ASK_ITEM, kind, label });
const link = (more = {}) => ({
   id: 'p1',
   token: 'tok',
   user_id: 'u1',
   items: [item('What will you use the loan for?')],
   answers: null,
   files: null,
   status: 'open',
   created_by: 'Test Host',
   created_at: ago(200),
   sent_at: ago(200),
   submitted_at: null,
   expires_at: ahead(24),
   ai_read: null,
   ...more
});
const facts = (s = {}, p = {}, links: unknown[] = [], interview: unknown = null) =>
   ({ screen: screen(s), person: user(p), links, interview }) as never;
const svcWith = (links: Record<string, unknown>[] = [], p = {}, s = {}) =>
   fakeSvc({ pre_screenings: [screen(s)], users: [user(p)], proof_requests: links, intake_interviews: [] }, { prescreen_ask_sms: 'sent' });
const q = (en: string) => ({ team: '', en, local: null });

/** Runs `run` with the network caught: what would have gone out on Telegram or by email. */
const caught = async (run: () => Promise<void>) => {
   const real = globalThis.fetch;
   const had = Deno.env.get('TELEGRAM_BOT_TOKEN');
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
   const out: string[] = [];
   globalThis.fetch = ((url: string, init?: RequestInit) => {
      out.push(`${url} ${String(init?.body ?? '')}`);
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: {} })));
   }) as typeof fetch;
   try {
      await run();
   } finally {
      globalThis.fetch = real;
      if (had === undefined) Deno.env.delete('TELEGRAM_BOT_TOKEN');
      else Deno.env.set('TELEGRAM_BOT_TOKEN', had);
   }
   return out;
};

Deno.test('who can be asked: not someone decided, just asked, or being asked by the AI', () => {
   assertEquals(askState(facts(), NOW), null);
   const why = (f: never) => (askState(f, NOW) as { why?: string } | null)?.why ?? '';
   assert(why(facts({ status: 'open' })).includes('not finished'));
   assert(why(facts({ team_decision: 'good' })).includes('Already approved'));
   assert(why(facts({}, { loan_access_status: 'rejected' })).includes('Already turned down'));
   assert(why(facts({}, { blocked_for_good_at: ago(5) })).includes('Already turned down'));
   assert(why(facts({}, { loan_access_status: 'approved' })).includes('Already approved to borrow'));
   assert(why(facts({}, {}, [link({ sent_at: ago(3) })])).includes('Give them a day'));
   assert(why(facts({ followup_sent_at: ago(2), asks: { _loop: { round: 1 } } })).includes('Messenger'));
   assert(why(facts({}, {}, [], { messenger: { active: true }, updated_at: ago(2) })).includes('about their pay'));
   assertEquals(askState(facts({}, {}, [], { messenger: { active: true }, updated_at: ago(30) }), NOW), null);
   // Never answered for days: the same link goes out again. Expired or answered: a new question.
   assert('again' in askState(facts({}, {}, [link()]), NOW)!);
   assertEquals(askState(facts({}, {}, [link({ expires_at: ago(1) })]), NOW), null);
   assertEquals(askState(facts({}, {}, [link({ status: 'submitted', submitted_at: ago(1) })]), NOW), null);
});

Deno.test('the draft saves and sends nothing, tells the AI what was answered, and drops a question asked before', async () => {
   const svc = svcWith([link({ status: 'submitted', submitted_at: ago(1), answers: { [ASK_ITEM]: { text: 'For a phone' } } })]);
   let told: unknown = null;
   const got = await draftApplicantAsk(svc as never, 's1', NOW, (_svc, _id, rounds) => {
      told = rounds;
      return Promise.resolve([
         q('What will you use the loan for?'),
         q('Please send screenshots of your GCash history here on Messenger — the whole last month.'),
         q('Who pays you each month?')
      ]);
   });
   assertEquals(told, [
      { questions: ['What will you use the loan for?'], answers: ['“For a phone”'], read: null, score: null, at: ago(1) }
   ]);
   assertEquals(got, {
      ok: true,
      again: null,
      answered: '“For a phone”',
      options: [
         { en: 'Please send screenshots of your GCash history, the whole last month.', local: null, kind: 'proof' },
         { en: 'Who pays you each month?', local: null, kind: 'question' }
      ]
   });
   assertEquals(svc.writes, []);
});

Deno.test('Confirm saves one question and sends its link; nothing is decided', async () => {
   const svc = svcWith();
   const out = await caught(async () => {
      const got = await sendApplicantAsk(
         svc as never,
         's1',
         { en: 'Who pays you each month?', local: null, kind: 'question' },
         'Test Host',
         NOW
      );
      assertEquals(got, { ok: true, ways: ['Telegram'], text: 'Asked by Telegram' });
   });
   assertEquals(out.length, 1);
   assert(out[0].includes('One question about your application'), out[0]);
   assert(out[0].includes('waiting, not rejected'), out[0]);
   assert(!out[0].includes('call'), out[0]);
   const saved = svc.rows.proof_requests[0] as { items: unknown; created_by: string; sent_via: string[] };
   assertEquals(saved.items, [{ id: ASK_ITEM, kind: 'question', label: 'Who pays you each month?' }]);
   assertEquals([saved.created_by, saved.sent_via], ['Test Host', ['Telegram']]);
   // Nothing is decided; the automatic questions, yes and no stop for them (preScreenLoop.ts askedOnPage).
   const marked = svc.writes.filter((w) => w.table === 'pre_screenings').map((w) => w.values);
   assertEquals(marked, [{ asks: { _loop: { stopped: ASKED_ON_PAGE } } }]);
   assertEquals(new Set(svc.writes.map((w) => w.table)), new Set(['proof_requests', 'pre_screenings']));
});

Deno.test('once the team asked, only the team decides', () => {
   const asks = { _loop: { score: 61, failed: 1, stopped: ASKED_ON_PAGE } };
   const costs = { status: 'graded', user_id: 'u1', graded_at: ago(5), medical: { severity: 'high' } as never };
   assertEquals([autoDeclineDue(costs, NOW), autoDeclineDue({ ...costs, asks }, NOW)], [true, false]);
   const held = {
      status: 'graded',
      user_id: 'u1',
      team_decision: null,
      team_card: { chat: 1, msg: 1 },
      graded_at: ago(5),
      followup_sent_at: null,
      auto_check: { stage: 'grade', result: 'held', score: 90, bar: 80, flags: [AI_CHECK_FAILED], at: ago(3) } as never
   };
   assertEquals([heldDue(held, [], NOW), heldDue({ ...held, asks }, [], NOW)], [true, false]);
   assertEquals([askedOnPage(null), askedOnPage({ _loop: { stopped: 'red flag' } }), askedOnPage(asks)], [false, false, true]);
   // What the loop knew is kept: "Ask more" on the card starts it again from there.
   assertEquals(loopOf(asks, 40).score, 61);
});

Deno.test('someone decided in the same moment: no question goes out', async () => {
   const svc = svcWith();
   const from = svc.from;
   // The yes lands between our look and our write.
   svc.from = (table: string) => {
      if (table === 'intake_interviews') svc.rows.pre_screenings[0].team_decision = 'good';
      return from(table);
   };
   const before = { ...svc.rows.pre_screenings[0] };
   svc.rows.pre_screenings[0] = before;
   const out = await caught(async () => {
      const got = await sendApplicantAsk(
         svc as never,
         's1',
         { en: 'Who pays you each month?', local: null, kind: 'question' },
         'Test Host',
         NOW
      );
      assertEquals(got.ok, false);
   });
   assertEquals([out, svc.rows.proof_requests], [[], []]);
});

Deno.test('asked again from the proof page: the note goes out, and the first answer stays in view', async () => {
   const more = {
      submitted_at: ago(60),
      answers: { [ASK_ITEM]: { text: 'For a phone' } },
      review: 'ask_again',
      review_note: 'Which phone shop is it?',
      sent_at: ago(48)
   };
   const svc = svcWith([link(more)]);
   const draft = await draftApplicantAsk(svc as never, 's1', NOW, () => Promise.resolve([]));
   assertEquals(draft.ok && draft.again?.items, ['Which phone shop is it?']);
   const out = await caught(async () => {
      assert((await sendApplicantAsk(svc as never, 's1', null, 'Test Host', NOW)).ok);
   });
   assert(out[0].includes('We still need: Which phone shop is it? It takes'), out[0]);
   const person = {
      userId: 'u1',
      group: 'ask',
      standing: { tone: 'warn', text: 'Our check failed: look yourself' },
      asked: null
   } as unknown as Applicant;
   const [open] = withAsks([person], [link(more)] as never, NOW);
   assertEquals(open.standing.text, 'Asked again on Tue 22 Dec, no answer yet');
   assertEquals(open.page, { asked: 'What will you use the loan for?; then: Which phone shop is it?', answer: '“For a phone”' });
   const [late] = withAsks([person], [link({ ...more, expires_at: ago(1) })] as never, NOW);
   assertEquals([late.standing.text.includes('never answered'), late.page?.answer], [true, '“For a phone”']);
});

Deno.test('typed words go out as typed; only the AI is told not to say Messenger', () => {
   const typed = 'Do you sell your products on Messenger or Shopee?';
   assertEquals(readAsk({ en: typed })?.en, typed);
   assertEquals(readAsk({ en: 'Do you get your orders in chat or in person?' })?.en, 'Do you get your orders in chat or in person?');
   assertEquals(
      againMessage([item('What is your job?')]).body,
      'Your application is waiting, not rejected. We asked: What is your job? It takes about 1 minute, no sign-in needed.'
   );
   assert(againMessage([{ id: 'papers_bill', label: 'Your electric bill.' }]).body.includes('We still need: Your electric bill. It takes'));
});

Deno.test('asking on settles the old answer; a link of another kind nobody looked at stays', async () => {
   const papers = link({
      id: 'p2',
      items: [{ id: 'papers_history', kind: 'proof', label: 'GCash' }],
      status: 'submitted',
      submitted_at: ago(5),
      sent_at: ago(100)
   });
   const svc = svcWith([link({ status: 'submitted', submitted_at: ago(1) }), papers]);
   await caught(async () => {
      assert(
         (await sendApplicantAsk(svc as never, 's1', { en: 'Who pays you each month?', local: null, kind: 'question' }, 'Test Host', NOW))
            .ok
      );
   });
   const rows = svc.rows.proof_requests as Array<{ id: string; status: string; reviewed_by?: string; review?: string; next_to?: string }>;
   assertEquals(
      rows.map((r) => r.status),
      ['reviewed', 'submitted', 'open']
   );
   assertEquals([rows[0].reviewed_by, rows[0].review], ['Test Host', undefined]);
   assertEquals(rows[2].next_to, 'p2');
});

Deno.test('never answered: the same link again, longer open, no second question', async () => {
   const svc = svcWith([link()]);
   const out = await caught(async () => {
      const no = await sendApplicantAsk(
         svc as never,
         's1',
         { en: 'Another question entirely?', local: null, kind: 'question' },
         'Test Host',
         NOW
      );
      assertEquals(no.ok, false);
      const got = await sendApplicantAsk(svc as never, 's1', null, 'Test Host', NOW);
      assertEquals(got.ok && got.text, 'Asked again by Telegram');
   });
   assertEquals(out.length, 1);
   assert(out[0].includes('still waiting for your answer'), out[0]);
   assertEquals(svc.rows.proof_requests.length, 1);
   assertEquals(svc.rows.proof_requests[0].expires_at, ahead(7 * 24));
});

Deno.test('someone decided meanwhile gets nothing; a text only when nothing else reached them', async () => {
   const ask = { en: 'Who pays you each month?', local: null, kind: 'question' as const };
   const decided = svcWith([], {}, { team_decision: 'not_fit' });
   const none = svcWith([], { chat_id: null });
   const out = await caught(async () => {
      assertEquals(await sendApplicantAsk(decided as never, 's1', ask, 'Test Host', NOW), {
         ok: false,
         why: 'Already turned down. Nothing was sent.'
      });
      const got = await sendApplicantAsk(none as never, 's1', ask, 'Test Host', NOW);
      assertEquals(got.ok && got.ways, ['text']);
   });
   assertEquals(out, []);
   assertEquals(decided.writes, []);
   assert(askedLine([]).includes('no way to reach them'));
});

Deno.test('the words: one line, no chat, no long dash; a file only when one is asked for', () => {
   assertEquals(cleanAsk('Please send your payslip here on Messenger — both halves.'), 'Please send your payslip, both halves.');
   assertEquals(cleanAsk('Paki-send ang payslip mo dito sa Messenger.'), 'Paki-send ang payslip mo.');
   assertEquals(cleanAsk('How do you chat with your boss in the office?'), 'How do you chat with your boss in the office?');
   assertEquals(kindOf('Please send a photo of your work ID.'), 'proof');
   assertEquals(kindOf('How much do you send home each month?'), 'question');
   for (const en of [
      'Please take a direct, clear photo of your actual company ID card, not from a computer screen.',
      'Can you show us your company ID?',
      'Do you have a payslip you can send?',
      '₱19,088 came in from another account. Please send that account’s history for the same month.',
      'Your proof ends on Nov 2. Please upload the latest statement.',
      'How do you receive your salary, and could you send a photo of your latest payslip?',
      'You said ₱15,000 a month but we see ₱4,000, so how much do you earn from your jobs, and can you send a screenshot of your recent payments?',
      'We noticed the dates on your payslip, could you tell us what happened or share your most recent payslip?',
      'Can you take a live selfie with your company ID?',
      'Your GCash statement doesn’t show your name, so could you please send a screenshot of your GCash profile?',
      'Could you send a quick photo of your work setup, and share what other side job helps you repay?',
      'Nothing shows between Nov 21 and Dec 5, so please send screenshots of those dates too.',
      'We need your latest payslip.',
      'Can we see your GCash history for November?',
      'How are you paid, and can we see your payslip?'
   ])
      assertEquals(kindOf(en), 'proof', en);
   for (const en of [
      'In your history you often send ₱500 to Ben Testero. Who is he to you?',
      'Did you send money for the electric bill?',
      'Please share how much your bills are each month.',
      'Please tell us why you send money to this person in your history.',
      'What is your company ID number?',
      'We need the name of your boss on the payslip.',
      'We need to know why your payslip shows two dates.',
      'Your payslip says XML Operator. Please share your exact job title.',
      'Your statement shows two loans. Please tell us how much is left on each.',
      'Your payslip shows deductions leaving about ₱1,800 take-home pay, so how much do you usually have left?',
      'You said ₱10,000 a month but your statement shows ₱8,349, so how much do you usually take home each month?',
      'Your GCash statement doesn’t show your name. Whose account is it?',
      'The screenshot you sent has another name on the payslip. Who is that?',
      'You live with your sister, so how much is your share of the electric bill?',
      'Could you clarify why your payslip shows a payout date in September?',
      'Which urgent bills do you need to pay right now before your salary comes in?'
   ])
      assertEquals(kindOf(en), 'question', en);
   assertEquals(
      cleanAsk('This proof is under the name TEST SAMPLE M.. Who is that?'),
      'This proof is under the name TEST SAMPLE M. Who is that?'
   );
   assertEquals(readAsk({ en: ' ok ' }), null);
   assertEquals(readAsk({ en: 'Where do you work now?', kind: 'x' }), { en: 'Where do you work now?', local: null, kind: 'question' });
   assertEquals(isApplicantAsk([]), false);
   assertEquals(isApplicantAsk([item('a'), { id: 'papers_bill' }]), false);
   assertEquals(askedWhen(ago(1), NOW), 'today at 14:00');
   assertEquals(askedWhen(ago(24), NOW), 'yesterday at 15:00');
   assertEquals(askedWhen(ago(24 * 7), NOW), 'on Thu 17 Dec');
   assert(askMessage(item('Your last payslip', 'proof')).body.includes('Your last payslip. It takes'));
});

Deno.test('the list shows what was asked and what came back, and nobody leaves it', () => {
   const person = (userId: string, more: Partial<Applicant> = {}) =>
      ({ userId, group: 'ask', standing: { tone: 'warn', text: 'Waiting for your yes or no' }, asked: null, ...more }) as Applicant;
   const got = withAsks(
      [person('u1'), person('u2'), person('u3'), person('u4', { group: 'no', standing: { tone: 'bad', text: 'Turned down' } })],
      [
         link({ sent_at: ago(1) }),
         link({
            user_id: 'u2',
            status: 'submitted',
            submitted_at: ago(1),
            answers: { [ASK_ITEM]: { text: 'My cousin' } },
            files: [{}, {}]
         }),
         link({ user_id: 'u2', sent_at: ago(900), status: 'reviewed' }),
         link({ user_id: 'u3', status: 'reviewed' }),
         link({ user_id: 'u4' })
      ] as never,
      NOW
   );
   assertEquals(
      got.map((a) => a.standing.text),
      ['Asked today at 14:00, no answer yet', 'They answered: your yes or no', 'Waiting for your yes or no', 'Turned down']
   );
   assertEquals(got[1].page, { asked: 'What will you use the loan for?', answer: '2 files sent, “My cousin”' });
   assertEquals([got[2].page, got[3].page], [undefined, undefined]);
});

Deno.test('earlier links are told oldest first, one never answered is not told', () => {
   const answered = { status: 'reviewed', submitted_at: ago(5) };
   assertEquals(
      linkRounds([
         link({ items: [item('Never answered?')] }),
         link({ items: [item('Second?')], ...answered }),
         link({ items: [item('First?')], ...answered })
      ] as never).map((r) => r.questions[0]),
      ['First?', 'Second?']
   );
});

Deno.test('a question they never answered can be asked again once its link ran out', async () => {
   const svc = svcWith([link({ expires_at: ago(1) })]);
   let told: unknown = null;
   const got = await draftApplicantAsk(svc as never, 's1', NOW, (_svc, _id, rounds) => {
      told = rounds;
      return Promise.resolve([q('What will you use the loan for?')]);
   });
   assertEquals(told, []);
   assertEquals(got.ok && got.options.map((o) => o.en), ['What will you use the loan for?']);
});

Deno.test('the board keeps an answer the team pressed OK on, and says when nobody answered', () => {
   const person = (userId: string) =>
      ({ userId, group: 'ask', standing: { tone: 'warn', text: 'Waiting for your yes or no' }, asked: null }) as unknown as Applicant;
   const got = withAsks(
      [person('u1'), person('u2')],
      [
         link({ status: 'reviewed', submitted_at: ago(1), answers: { [ASK_ITEM]: { text: 'My cousin' } } }),
         link({ user_id: 'u2', expires_at: ago(1), sent_at: ago(24 * 7) })
      ] as never,
      NOW
   );
   assertEquals(
      got.map((a) => a.standing.text),
      ['They answered: your yes or no', 'Asked on Thu 17 Dec, never answered: your yes or no']
   );
   assertEquals(
      got.map((a) => a.page?.answer),
      ['“My cousin”', null]
   );
});

Deno.test('every paper question we write ourselves gets the photo button', async () => {
   const source = await Deno.readTextFile(new URL('./proofGaps.ts', import.meta.url));
   const written = [...source.matchAll(/[`']([^`\n]*\bplease\b[^`\n]*)[`'],/gi)].map((m) => m[1].replace(/\$\{[^}]*\}/g, 'Nov 2'));
   assert(written.length >= 8, `found ${written.length}`);
   for (const en of written) assertEquals(kindOf(cleanAsk(en)), 'proof', en);
   assertEquals(kindOf(PROOF_ASK), 'proof');
});
