import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { askState, draftApplicantAsk, linkRounds, sendApplicantAsk } from './applicantAsk.ts';
import { ASK_ITEM, askedLine, askedWhen, askMessage, cleanAsk, isApplicantAsk, kindOf, readAsk } from './applicantAskWords.ts';
import { fakeSvc } from './fakeSvc.test-helper.ts';
import { withAsks } from './newApplicants.ts';
import type { Applicant } from './newApplicantsList.ts';

const NOW = Date.parse('2026-12-24T08:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const ahead = (hours: number) => ago(-hours);
// Made-up people.
const screen = (more = {}) => ({ id: 's1', status: 'graded', user_id: 'u1', team_decision: null, score: 55, asks: null, followup_sent_at: null, ...more });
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
   assertEquals(told, [{ questions: ['What will you use the loan for?'], answers: ['“For a phone”'], read: null, score: null, at: ago(1) }]);
   assertEquals(got, {
      ok: true,
      again: null,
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
      const got = await sendApplicantAsk(svc as never, 's1', { en: 'Who pays you each month?', local: null, kind: 'question' }, 'Test Host', NOW);
      assertEquals(got, { ok: true, ways: ['Telegram'], text: 'Asked by Telegram' });
   });
   assertEquals(out.length, 1);
   assert(out[0].includes('One question about your application'), out[0]);
   assert(out[0].includes('waiting, not rejected'), out[0]);
   assert(!out[0].includes('call'), out[0]);
   const saved = svc.rows.proof_requests[0] as { items: unknown; created_by: string; sent_via: string[] };
   assertEquals(saved.items, [{ id: ASK_ITEM, kind: 'question', label: 'Who pays you each month?' }]);
   assertEquals([saved.created_by, saved.sent_via], ['Test Host', ['Telegram']]);
   assertEquals(new Set(svc.writes.map((w) => w.table)), new Set(['proof_requests']));
});

Deno.test('asking on settles the old answer; a link of another kind nobody looked at stays', async () => {
   const papers = link({ id: 'p2', items: [{ id: 'papers_history', kind: 'proof', label: 'GCash' }], status: 'submitted', submitted_at: ago(5), sent_at: ago(100) });
   const svc = svcWith([link({ status: 'submitted', submitted_at: ago(1) }), papers]);
   await caught(async () => {
      assert((await sendApplicantAsk(svc as never, 's1', { en: 'Who pays you each month?', local: null, kind: 'question' }, 'Test Host', NOW)).ok);
   });
   const rows = svc.rows.proof_requests as Array<{ id: string; status: string; reviewed_by?: string; review?: string; next_to?: string }>;
   assertEquals(rows.map((r) => r.status), ['reviewed', 'submitted', 'open']);
   assertEquals([rows[0].reviewed_by, rows[0].review], ['Test Host', undefined]);
   assertEquals(rows[2].next_to, 'p2');
});

Deno.test('never answered: the same link again, longer open, no second question', async () => {
   const svc = svcWith([link()]);
   const out = await caught(async () => {
      const no = await sendApplicantAsk(svc as never, 's1', { en: 'Another question entirely?', local: null, kind: 'question' }, 'Test Host', NOW);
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
      assertEquals(await sendApplicantAsk(decided as never, 's1', ask, 'Test Host', NOW), { ok: false, why: 'Already turned down. Nothing was sent.' });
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
         link({ user_id: 'u2', status: 'submitted', submitted_at: ago(1), answers: { [ASK_ITEM]: { text: 'My cousin' } }, files: [{}, {}] }),
         link({ user_id: 'u2', sent_at: ago(900), status: 'reviewed' }),
         link({ user_id: 'u3', status: 'reviewed' }),
         link({ user_id: 'u4' })
      ] as never,
      NOW
   );
   assertEquals(got.map((a) => a.standing.text), ['Asked today at 14:00, no answer yet', 'They answered: your yes or no', 'Waiting for your yes or no', 'Turned down']);
   assertEquals(got[1].page, { asked: 'What will you use the loan for?', answer: '2 files sent, “My cousin”' });
   assertEquals([got[2].page, got[3].page], [undefined, undefined]);
});

Deno.test('earlier links are told oldest first', () => {
   assertEquals(linkRounds([link({ items: [item('Second?')] }), link({ items: [item('First?')] })] as never).map((r) => r.questions[0]), ['First?', 'Second?']);
});
