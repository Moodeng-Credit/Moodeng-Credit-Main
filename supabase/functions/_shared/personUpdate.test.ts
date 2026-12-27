import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type UpdateCard, updateText, updateWays } from './personUpdate.ts';
import { draftUpdate, sendUpdate, type UpdateSenders } from './personUpdateSend.ts';

const NOW = Date.parse('2026-12-27T05:00:00Z');
const HISTORY = 'One month of GCash or bank history';
const PAPERS: UpdateCard = {
   on: true,
   step: 'send_papers',
   link: '/proof/secret-token',
   items: [{ label: HISTORY, kind: 'paper' }],
   have: [{ label: 'Payslips for the whole month', state: 'done' }, { label: 'Your GScore', state: 'checking' }]
};

Deno.test('says what is done, what we check and the one next thing', () => {
   const t = updateText(PAPERS, ['signup', 'messenger', 'interview', 'history', 'yes'], 'Ana', 'en')!;
   assertEquals(
      t.text,
      [
         'Hi Ana! An update on your Moodeng application.',
         '',
         '✅ Done: sign-up, Messenger, interview, Payslips for the whole month',
         '🔎 We are checking: Your GScore',
         '👉 Next, your turn: Send your papers. Moo-lenders can’t see your request until we have them.',
         '• One month of GCash or bank history',
         '',
         'Stuck on something? Just reply here and we will help.'
      ].join('\n')
   );
   assertEquals(t.button, { title: 'Send papers', path: '/proof/secret-token' });
   // The private link is only behind the button.
   assert(!t.text.includes('secret-token') && !t.short.includes('secret-token'));
});

Deno.test('in Filipino, with the papers’ own names', () => {
   const t = updateText(PAPERS, ['signup'], null, 'fil')!;
   assert(t.text.startsWith('Hi! Update tungkol sa Moodeng application mo.'));
   assert(t.text.includes('• Isang buwan ng GCash o bank history'));
   assert(!/Done|Next, your turn/.test(t.text));
});

Deno.test('our turn: nothing to do, and no button', () => {
   const t = updateText({ on: true, step: 'team_check' }, ['signup'], 'Ben', null)!;
   assert(t.text.includes('⏳ Now, our turn: Our team is checking your request. Nothing to do now. We will message you.'));
   assertEquals(t.button, null);
});

Deno.test('betting, a promise and health are never named in a message', () => {
   const items = ['Who made the betting payments?', 'Sign your promise', 'The prescription or hospital bill'].map((label) => ({ label, kind: 'paper' }));
   for (const locale of ['en', 'fil']) {
      const t = updateText({ on: true, step: 'answer', link: '/proof/x', items }, [], null, locale)!;
      assert(!/bet|promise|hospital|prescription|reseta/i.test(t.text), t.text);
   }
});

Deno.test('a paper is missing while our team decides: it is named, with the page that opens a link for it', () => {
   const card = { on: true, step: 'answer', link: '/papers', items: [{ label: 'Payslips for the whole month', kind: 'paper' }] };
   const en = updateText(card, ['signup'], 'Ben', null)!;
   assert(en.text.includes('👉 Next, your turn: Send us what we still need. Your application is waiting, not rejected.\n• Payslips for the whole month'), en.text);
   assert(!/nothing to do/i.test(en.text));
   assertEquals(en.button, { title: 'Open it', path: '/papers' });
   assert(updateText(card, [], null, 'fil')!.text.includes('I-send ang kailangan pa namin.'));
});

Deno.test('steps with nothing to tell: no card, a hidden hold, closed, one we do not know', () => {
   for (const card of [null, { on: false }, { on: true, step: null }, { on: true, step: 'closed' }, { on: true, step: 'new_step' }]) {
      assertEquals(updateText(card, [], null, 'en'), null);
   }
});

Deno.test('nobody is promised a loan, a limit or a reason, in any step', () => {
   const steps = ['finish_signup', 'connect', 'start_interview', 'finish_interview', 'reading', 'answers_in', 'answer', 'answer_again', 'answer_chat', 'book_call', 'rebook_call', 'call_again', 'call_booked', 'call_done', 'call_over', 'request', 'request_ended', 'finish_request', 'send_papers', 'papers_check', 'cannot_get', 'team_check', 'on_board'];
   for (const step of steps)
      for (const locale of ['en', 'fil']) {
         const t = updateText({ on: true, step, call_at: '2026-12-29T03:00:00Z' }, [], 'Ana', locale)!;
         assert(t, step);
         assert(!/approved|guarantee|limit|score|flag|undefined|null/i.test(t.text), `${step}: ${t.text}`);
         assert((t.button?.title.length ?? 0) <= 20, step);
      }
   assert(updateText({ on: true, step: 'call_booked', call_at: '2026-12-29T03:00:00Z' }, [], null, 'en')!.text.includes('Tue, Dec 29, 11:00 AM (Philippine time)'));
   // After a no, "not rejected" would be wrong.
   assert(!updateText({ on: true, step: 'answer_again' }, [], null, 'en')!.text.includes('not rejected'));
});

Deno.test('the ways: Messenger for 7 days after they wrote, else email', () => {
   const all = { messenger: true, push: true, email: true };
   const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();
   assertEquals(updateWays(all, ago(30), NOW), { messenger: true, push: true, email: false, hours: 30 });
   assertEquals(updateWays(all, ago(24 * 9), NOW), { messenger: false, push: true, email: true, hours: 216 });
   assertEquals(updateWays({ messenger: true }, null, NOW), { messenger: false, push: false, email: false, hours: null });
});

// ── sending, with made-up senders ──
const setup = (over: Record<string, unknown> = {}, claim: string | null = 'row-1') => {
   const calls: string[] = [];
   const sent: Array<{ way: string; to: unknown; what: Record<string, unknown> }> = [];
   const look = {
      card: PAPERS,
      path: { user_id: 'u1', stage: 'papers', contact: 'messenger', interview_sent: true, papers_known: true, papers: [], wrote_at: '2026-12-25T05:00:00Z' },
      reach: { messenger: true, push: true, email: true },
      person: { name: 'Ana Reyes', locale: 'en', psid: 'p1', email: 'ana@example.com' },
      ...over
   };
   const svc = {
      rpc: (name: string, args: Record<string, unknown>) => {
         calls.push(name === 'person_update_sent' ? `${name}:${(args.p_ways as string[]).join('+')}` : name);
         return Promise.resolve({ data: name === 'person_update_look' ? look : name === 'person_update_claim' ? claim : null, error: null });
      }
   };
   const out = (messenger = true, push = 1): UpdateSenders =>
      ({
         messenger: (to: unknown, what: Record<string, unknown>) => (sent.push({ way: 'Messenger', to, what }), Promise.resolve({ ok: messenger })),
         push: (_: unknown, to: unknown, build: () => Record<string, unknown>) => (sent.push({ way: 'push', to, what: build() }), Promise.resolve({ sent: push })),
         email: (to: unknown, subject: string, text: string) => (sent.push({ way: 'email', to, what: { subject, text } }), Promise.resolve())
      }) as unknown as UpdateSenders;
   return { svc, calls, sent, out };
};
const BY = { id: 'admin', name: 'Rosa' };
const TEXT = 'Hi Ana! Please send us one month of your history.';

Deno.test('the draft shows the words and the ways, and sends nothing', async () => {
   const t = setup();
   const d = (await draftUpdate(t.svc, 'u1', NOW)) as Record<string, unknown>;
   assertEquals([d.ok, d.step, d.button, d.ways], [true, 'send_papers', 'Send papers', ['Messenger', 'push']]);
   assert(!JSON.stringify(d).includes('secret-token') && !JSON.stringify(d).includes('ana@example.com'));
   assertEquals(t.calls, ['person_update_look']);
});

Deno.test('sends what the team wrote, as a person’s reply, and writes down which way took it', async () => {
   const t = setup();
   assertEquals(await sendUpdate(t.svc, 'u1', { step: 'send_papers', text: TEXT }, BY, t.out(), NOW), { ok: true, ways: ['Messenger', 'push'] });
   assertEquals(t.calls, ['person_update_look', 'person_update_claim', 'person_update_sent:Messenger+push']);
   assertEquals([t.sent[0].to, t.sent[0].what.text, t.sent[0].what.humanAgent], ['p1', TEXT, true]);
   assert(JSON.stringify(t.sent[0].what.card).includes('/proof/secret-token'));
   // Changed words are what the notification says too.
   assertEquals(t.sent[1].what.body, TEXT);
});

Deno.test('Messenger did not take it: the whole text goes by email', async () => {
   const t = setup();
   assertEquals(await sendUpdate(t.svc, 'u1', { step: 'send_papers', text: TEXT }, BY, t.out(false, 0), NOW), { ok: true, ways: ['email'] });
});

Deno.test('never "nothing to do now" to someone who still owes a paper: the team asks for it first', async () => {
   const reading = { on: true, step: 'reading', whose: 'us' };
   const owes = (tone: string, over = {}) => ({
      card: reading,
      path: { user_id: 'u1', stage: 'decision', contact: 'messenger', interview_sent: true, papers_known: true, papers: [{ id: 'papers_payslips', tone, name: 'Payslips' }], wrote_at: '2026-12-25T05:00:00Z', ...over }
   });
   const t = setup(owes('theirs'));
   const d = (await draftUpdate(t.svc, 'u1', NOW)) as Record<string, unknown>;
   assertEquals([d.ok, d.reason, d.papers], [false, 'papers_first', ['Payslips']]);
   assertEquals(((await sendUpdate(t.svc, 'u1', { step: 'reading', text: TEXT }, BY, t.out(), NOW)) as { reason: string }).reason, 'papers_first');
   assertEquals([t.sent.length, t.calls.includes('person_update_claim')], [0, false]);
   // Sent and with us, or let go on without papers: the update is right.
   for (const ok of [owes('ours'), owes('theirs', { papers_pass: true })]) assertEquals(((await draftUpdate(setup(ok).svc, 'u1', NOW)) as { ok: boolean }).ok, true);
   // They told us they can't get it: "our team will tell you what to do" is right too.
   assertEquals(((await draftUpdate(setup({ ...owes('theirs'), card: { on: true, step: 'cannot_get' } }).svc, 'u1', NOW)) as { ok: boolean }).ok, true);
});

Deno.test('nothing goes out twice, after they moved on, or with nothing to say', async () => {
   const twice = setup({}, null);
   assertEquals(((await sendUpdate(twice.svc, 'u1', { step: 'send_papers', text: TEXT }, BY, twice.out(), NOW)) as { reason: string }).reason, 'already_told');
   const moved = setup();
   assertEquals(((await sendUpdate(moved.svc, 'u1', { step: 'book_call', text: TEXT }, BY, moved.out(), NOW)) as { reason: string }).reason, 'moved_on');
   const quiet = setup({ card: { on: true, step: null } });
   assertEquals(((await sendUpdate(quiet.svc, 'u1', { step: 'team_check', text: TEXT }, BY, quiet.out(), NOW)) as { reason: string }).reason, 'nothing_to_say');
   const noWay = setup({ reach: {} });
   assertEquals(((await sendUpdate(noWay.svc, 'u1', { step: 'send_papers', text: TEXT }, BY, noWay.out(), NOW)) as { reason: string }).reason, 'no_way');
   const failed = setup();
   assertEquals(((await sendUpdate(failed.svc, 'u1', { step: 'send_papers', text: TEXT }, BY, { ...failed.out(false, 0), email: () => Promise.reject(new Error('down')) } as UpdateSenders, NOW)) as { reason: string }).reason, 'not_delivered');
   assertEquals(failed.calls.at(-1), 'person_update_sent:');
   assertEquals([twice.sent, moved.sent, quiet.sent, noWay.sent].map((s) => s.length), [0, 0, 0, 0]);
});
