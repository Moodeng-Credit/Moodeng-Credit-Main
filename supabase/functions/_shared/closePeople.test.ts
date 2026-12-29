import { assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { answerOf, askAbout, sendDraft, turnsOf } from './closeAsk.ts';
import { autoFor, nextQuiet } from './closeAuto.ts';
import { type AutoFacts, type CardInput, closeBoard, closeCard, type Follow, jobWords, leftLine, type StuckPerson, TOP, wantsWords } from './closeBoard.ts';
import { byDay, type ChatRead, forAll, type Heard, lookAtAll, nextFor, nextLook, nextSend, queueOnly, runFollows, startFollow } from './closeWork.ts';
import type { PathFacts } from './personPath.ts';
import { reminderText } from './personUpdate.ts';
import type { Look } from './personUpdateSend.ts';
import type { QuietRow } from './quietCheck.ts';

// Made-up people only.
const NOW = Date.parse('2026-12-27T04:00:00Z'); // noon in Manila
const h = (n: number) => new Date(NOW - n * 3600_000).toISOString();
const ID = '00000000-0000-4000-8000-000000000001';

const path = (o: Partial<PathFacts> = {}): PathFacts => ({
   user_id: ID, stage: 'papers', blocker: 'paper_missing', whose: 'them', contact: 'messenger', interview_sent: true, papers_known: true, yes: true,
   call_outcome: 'attended', id_ok: true, request: true,
   papers: [{ id: 'papers_history', tone: 'theirs', name: 'One month of GCash or bank history', asked: true }, { id: 'papers_payslips', tone: 'done', name: 'Payslips' }],
   wrote_at: h(3), ...o
});
const person = (o: Partial<StuckPerson> = {}): StuckPerson => ({
   user_id: ID, name: 'Ana Reyes', stage: 'papers', since: h(30), whose: 'them', blocker: 'paper_missing', reach: { messenger: true }, ...o
});
const message = { text: 'Hi Ana! One thing is left.', button: 'Send papers', ways: ['Messenger'], goesOn: true };
const card = (o: Partial<CardInput> = {}) => closeCard({ person: person(), path: path(), message, ...o }, NOW);

Deno.test('one thing left is said in one plain line', () => {
   assertEquals(card().leftLine, 'Only the GCash or bank history is left');
   assertEquals(leftLine(['payslip', 'video call']), 'The payslip and the video call are left');
   assertEquals(leftLine(['Messenger', 'interview', 'payslip']), 'Next: Messenger, then 2 more');
});

Deno.test('who does the next thing: them with a message, the AI, or one of us', () => {
   assertEquals(card().plan.doer, 'them');
   assertEquals(card().message, message);
   assertEquals(card({ message: null }).plan.line, 'Ana has to do this, and we have no way to reach them.');
   assertEquals(card({ message: { ...message, ways: [] } }).message, null);
   const auto = card({ auto: { line: 'The AI reminds Ana to book the call.', at: h(-4) } });
   assertEquals([auto.plan.doer, auto.plan.at], ['ai', h(-4)]);
   const ours = card({ person: person({ stage: 'decision', whose: 'us', blocker: 'team_decision' }), path: path({ stage: 'decision', whose: 'us', yes: false }) });
   assertEquals([ours.plan.doer, ours.todo?.label, ours.message], ['you', 'Say yes or no', message]);
});

const follow = (o: Partial<Follow> = {}): Follow => ({ user_id: ID, started_by_name: 'Emma', started_at: h(20), sent: 1, max_sends: 3, next_at: h(-4), ended_at: null, end_reason: null, ...o });
Deno.test('a person handed to the AI is the AI’s until it gives them back', () => {
   const on = card({ follow: follow() });
   assertEquals([on.plan.doer, on.plan.at, on.follow?.by], ['ai', h(-4), 'Emma']);
   const back = card({ follow: follow({ ended_at: h(2), end_reason: 'no_answer', next_at: null }) });
   assertEquals([back.plan.doer, back.follow, back.todo?.to], ['you', null, `/admin/user/${ID}`]);
   assertEquals(card({ follow: follow({ ended_at: h(2), end_reason: 'stopped' }) }).plan.doer, 'them');
   // Their chat closed: only a press can write again.
   const press = card({ follow: follow({ ended_at: h(2), end_reason: 'no_way' }) });
   assertEquals([press.plan.doer, press.message], ['them', message]);
   assertEquals(card({ message: null, follow: follow({ ended_at: h(2), end_reason: 'no_way' }) }).plan.doer, 'you');
});

Deno.test('what they wrote on Messenger: an answer that waits is ours, and “no loan any more” gets no reminder', () => {
   const wrote = card({ extra: { chat: { problem: 'question', waits: true } }, auto: { line: 'The AI reminds Ana.', at: h(-1) } });
   assertEquals([wrote.plan.doer, wrote.plan.line, wrote.todo?.label], ['you', 'Ana wrote on Messenger. Nobody answered yet.', 'Read and answer']);
   const no = card({ extra: { chat: { problem: 'no_loan', waits: true } } });
   assertEquals([no.plan.doer, no.message], ['them', null]);
   assertStringIncludes(no.plan.line, 'do not want the loan');
});
Deno.test('paused, or out of reach for a timer', () => {
   assertStringIncludes(card({ stopped: 'paused' }).plan.line, 'Paused');
   assertEquals(card({ stopped: 'lost' }).plan.line, 'The AI can’t write to Ana by itself any more. It can when you press.');
   assertEquals(card({ stopped: 'lost', message: null }).plan.line, 'Ana has to do this, and we have no way to reach them.');
});

Deno.test('what moved since the last look', () => {
   assertEquals(card({ before: ['signup', 'messenger', 'interview', 'yes', 'call', 'id', 'request'] }).news, 'Payslip is in');
   assertEquals(card({ before: null }).news, null);
});

Deno.test('job, reason and amount: short, and never health', () => {
   assertEquals(jobWords('  cashier at a grocery store. '), 'Cashier at a grocery store');
   assertEquals(jobWords('call me 09171234567'), null);
   assertEquals([wantsWords(15, 'school'), wantsWords('15.5', null), wantsWords(null, 'health'), wantsWords(15, 'health')], ['$15 for school', '$15.50', null, '$15']);
});

Deno.test('triage: closest first, our move before theirs, quiet and unreachable below, not more than TOP big', () => {
   const one = (id: string, o: Partial<CardInput> = {}): CardInput => ({ person: person({ user_id: id, name: id }), path: path({ user_id: id }), message, ...o });
   const early = { stage: 'contact', blocker: 'no_contact' };
   const board = closeBoard(
      [
         one('early', { person: person({ user_id: 'early', name: 'early', ...early }), path: path({ user_id: 'early', ...early, contact: null, interview_sent: false, yes: false, papers: [], call_outcome: null, id_ok: false, request: false }) }),
         one('silent', { person: person({ user_id: 'silent', name: 'silent', since: h(24 * 6) }) }),
         one('new', { person: person({ user_id: 'new', name: 'new', ...early, joined_at: '2026-12-25T17:00:00Z' }), path: path({ user_id: 'new', ...early, contact: null, interview_sent: false, yes: false, papers: [], call_outcome: null, id_ok: false, request: false }) }),
         one('paused', { person: person({ user_id: 'paused', name: 'paused' }), stopped: 'paused' }),
         one('dead', { person: person({ user_id: 'dead', name: 'dead' }), message: null }),
         one('theirs'),
         one('ours', { person: person({ user_id: 'ours', name: 'ours', whose: 'us', since: h(2) }) })
      ],
      NOW
   );
   assertEquals(board.map((p) => [p.name, p.lane]), [['ours', 'now'], ['theirs', 'now'], ['new', 'new'], ['silent', 'soon'], ['dead', 'later'], ['paused', 'later'], ['early', 'later']]);
   assertEquals(closeBoard(Array.from({ length: TOP + 3 }, (_, i) => one(`p${i}`)), NOW).filter((p) => p.lane === 'now').length, TOP);
});

Deno.test('no answer for a day after we checked in: no card', () => {
   const low = (id: string, asked: number | null, o: Partial<StuckPerson> = {}): CardInput => ({
      person: person({ user_id: id, stage: 'interview_open', since: h(60), check_in_at: asked === null ? null : h(asked), ...o }),
      path: path({ stage: 'interview_open' })
   });
   const all = [
      low('quiet', 30),
      low('today', 5),
      low('never', null),
      low('further', 30, { stage: 'papers' })
   ];
   assertEquals(closeBoard(all, NOW).map((p) => p.userId).sort(), ['further', 'never', 'today']);
});

Deno.test('graded and no yes or no from us: on the board however long, as ours, the closest to a loan first; never who is closed', () => {
   const waits = (id: string, days: number, o: Partial<StuckPerson> = {}, p: Partial<PathFacts> = {}): CardInput => {
      const at = { stage: 'decision', blocker: 'team_decision', whose: 'us', ...o };
      return { person: person({ user_id: id, name: id, since: h(24 * days), ...at }), path: path({ user_id: id, ...at, yes: false, call_outcome: null, id_ok: false, request: false, papers: [], ...p }) };
   };
   const board = closeBoard(
      [
         waits('day1', 1, {}, { papers: path().papers }),
         waits('day12', 12, {}, { papers: [{ id: 'papers_history', tone: 'theirs', name: 'x' }, { id: 'papers_payslips', tone: 'theirs', name: 'y' }] }),
         // 38 days, but two papers are missing: below somebody who is closer.
         waits('day38', 38, {}, { papers: [{ id: 'papers_history', tone: 'theirs', name: 'x' }, { id: 'papers_payslips', tone: 'theirs', name: 'y' }] }),
         waits('rejected', 12, { stage: 'closed', blocker: 'rejected', whose: 'nobody' }),
         waits('blocked', 12, { stage: 'closed', blocker: 'blocked', whose: 'nobody' }),
         // A no from before, and an answer to a later link: not a missing yes or no.
         waits('after a no', 12, { blocker: 'answer_not_read' }),
         waits('theirs', 12, { stage: 'asked', blocker: 'team_question_open', whose: 'them' }),
         waits('like a no', 12, { detail: { flags: ['Small betting in their statement: x', 'borrowing to repay other loans (x)'] } })
      ],
      NOW
   );
   assertEquals(board.map((p) => [p.userId, p.plan.doer, p.todo?.label]), [['day1', 'you', 'Say yes or no'], ['day38', 'you', 'Say yes or no'], ['day12', 'you', 'Say yes or no']]);
});

Deno.test('the next look is 6 AM, noon, 6 PM or midnight in Bangkok; messages go out by day in Manila', () => {
   assertEquals(nextLook(Date.parse('2026-12-27T04:59:00Z')), '2026-12-27T05:00:00.000Z');
   assertEquals(nextLook(Date.parse('2026-12-27T05:00:00Z')), '2026-12-27T11:00:00.000Z');
   assertEquals(nextLook(Date.parse('2026-12-27T23:30:00Z')), '2026-12-28T05:00:00.000Z');
   assertEquals(byDay(NOW), NOW);
   assertEquals(new Date(byDay(Date.parse('2026-12-27T13:00:00Z'))).toISOString(), '2026-12-28T01:00:00.000Z'); // 9 PM → 9 AM
   assertEquals(new Date(byDay(Date.parse('2026-12-27T20:00:00Z'))).toISOString(), '2026-12-28T01:00:00.000Z'); // 4 AM → 9 AM
});

const theCard = { on: true, step: 'send_papers', whose: 'you', link: '/request', items: [{ label: 'One month of GCash or bank history' }] };
const looked = (o: Partial<Look> = {}): Look => ({
   card: theCard, path: path(), reach: { messenger: true }, person: { name: 'Ana Reyes', locale: 'en', psid: '111', email: null }, ...o
});
const row = { step: 'send_papers', sent: 1, max_sends: 3, last_sent_at: h(25) };
const read = (o: Partial<NonNullable<ChatRead>> = {}): ChatRead => ({ read_to: h(1), problem: 'none', problem_at: null, answered: true, ...o });
const wrote = (n: number, o: Partial<PathFacts> = {}) => looked({ path: path({ wrote_at: h(n), ...o }) });
Deno.test('the timer: sends, waits or gives the person back', () => {
   assertEquals(nextFor(row, wrote(40), 'send_papers', null, NOW), { do: 'send', count: 2 });
   assertEquals(nextFor({ ...row, sent: 3 }, wrote(90), 'send_papers', null, NOW), { do: 'end', reason: 'no_answer' });
   // A new step: the count starts again.
   assertEquals(nextFor({ ...row, sent: 3 }, wrote(40), 'book_call', null, NOW), { do: 'send', count: 1 });
   assertEquals(nextFor(row, wrote(40, { stage: 'active' }), null, null, NOW), { do: 'end', reason: 'done' });
   assertEquals(nextFor(row, wrote(40, { stage: 'closed' }), null, null, NOW), { do: 'end', reason: 'closed' });
   assertEquals(nextFor(row, wrote(40, { whose: 'us' }), 'send_papers', null, NOW).do, 'wait');
   assertEquals(nextFor({ ...row, last_sent_at: h(5) }, wrote(40), 'send_papers', null, NOW).do, 'wait');
   assertEquals(nextFor(row, wrote(40), 'send_papers', null, Date.parse('2026-12-27T15:00:00Z')).do, 'wait');
});
Deno.test('they wrote back: a question goes to a person, “ok, tomorrow” does not stop the AI', () => {
   assertEquals(nextFor(row, wrote(4), 'send_papers', read({ problem: 'asked_us', answered: false }), NOW), { do: 'end', reason: 'wrote_back' });
   assertEquals(nextFor(row, wrote(4), 'send_papers', read(), NOW).do, 'wait'); // sent before their chat closes
   assertEquals(nextFor(row, wrote(1), 'send_papers', read({ read_to: h(30) }), NOW), { do: 'wait', until: NOW + 3600_000 });
   assertEquals(nextFor(row, wrote(5), 'send_papers', null, NOW), { do: 'end', reason: 'wrote_back' }); // nobody could read it
});
Deno.test('the next message comes before Facebook closes the chat, by day, and never within 12 hours', () => {
   const at = (iso: string) => Date.parse(iso);
   const iso = (n: number) => new Date(n).toISOString();
   // Wrote at noon Manila, we wrote at 2 PM: the next one at 10:30 AM the day after.
   assertEquals(iso(nextSend(at('2026-12-27T06:00:00Z'), at('2026-12-27T04:00:00Z'))), '2026-12-28T02:30:00.000Z');
   // The chat closes at night: 7:30 PM the evening before.
   assertEquals(iso(nextSend(at('2026-12-26T18:00:00Z'), at('2026-12-26T16:00:00Z'))), '2026-12-27T11:30:00.000Z');
   // No moment left in time: a day later, by day.
   assertEquals(iso(nextSend(at('2026-12-27T04:00:00Z'), at('2026-12-26T06:00:00Z'))), '2026-12-28T04:00:00.000Z');
   assertEquals(iso(nextSend(at('2026-12-27T04:00:00Z'), null)), '2026-12-28T04:00:00.000Z');
});

// ── a small stand-in for the database ──
type Row = Record<string, unknown>;
function db(o: { look?: Look; follows?: Row[]; updates?: Row[]; claim?: string | null; once?: boolean; board?: Row[]; heard?: Heard } = {}) {
   const log: Array<[string, unknown]> = [];
   const rpc = (name: string, args: unknown) => {
      log.push([name, args]);
      const data = { person_update_look: o.look ?? looked(), person_update_claim: o.claim === undefined ? 'u1' : o.claim, messenger_say_once: o.once ?? true, close_people_heard: { [ID]: o.heard ?? { heard_at: null, talk_at: null, stop: false } } }[name] ?? null;
      return Promise.resolve({ data, error: null });
   };
   const from = (table: string) => {
      const data = table === 'ai_follow' ? (o.follows ?? []) : table === 'person_updates' ? (o.updates ?? []) : [];
      // deno-lint-ignore no-explicit-any
      const q: any = {};
      for (const m of ['select', 'eq', 'is', 'lte', 'lt', 'gt', 'gte', 'in', 'order', 'limit']) q[m] = () => q;
      for (const m of ['insert', 'update', 'upsert', 'delete']) q[m] = (v: unknown) => (log.push([`${table}.${m}`, v]), q);
      q.maybeSingle = () => Promise.resolve({ data: table === 'close_boards' && o.board ? { read_at: h(1), new_others: 0, people: o.board } : null, error: null });
      q.single = () => Promise.resolve({ data: { id: 'u2' }, error: null });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok);
      return q;
   };
   return { rpc, from, log, saved: (name: string) => log.filter(([n]) => n === name).map(([, v]) => v as Row) };
}
const sends = (works = true) => {
   const said: Array<[string, Row]> = [];
   return {
      said,
      out: {
         messenger: (_: unknown, m: Row) => (said.push(['Messenger', m]), Promise.resolve({ ok: works })),
         push: () => Promise.resolve({ sent: 0 }),
         email: (_to: string, _t: string, text: string) => (said.push(['email', { text }]), Promise.resolve())
         // deno-lint-ignore no-explicit-any
      } as any
   };
};
const due = { user_id: ID, started_by: ID, started_by_name: 'Emma', started_at: h(26), step: 'send_papers', sent: 1, max_sends: 3, last_sent_at: h(25), next_at: h(1), ended_at: null, end_reason: null };
const free = () => Promise.resolve(false);

Deno.test('“Let the AI do it”: the words the team saw go out once, and the next one is planned by day', async () => {
   const words = 'Hi Ana! An update on your Moodeng application.';
   const s = sends();
   const wrong = await startFollow(db(), ID, words, { id: ID, name: 'Emma' }, s.out, NOW);
   assertEquals([wrong.ok, 'reason' in wrong && wrong.reason, s.said.length], [false, 'moved_on', 0]);
   const { draftUpdate } = await import('./personUpdateSend.ts');
   const draft = await draftUpdate(db(), ID, NOW);
   const base = db();
   const done = await startFollow(base, ID, draft.text as string, { id: ID, name: 'Emma' }, s.out, NOW);
   assertEquals([done.ok, s.said.length, s.said[0][1].humanAgent], [true, 1, true]);
   assertEquals(base.saved('ai_follow.upsert')[0].next_at, new Date(NOW + 24 * 3600_000).toISOString());
});

Deno.test('before our yes or no, the check on quiet applications goes on by itself: not two of them', async () => {
   const { draftUpdate } = await import('./personUpdateSend.ts');
   const base = db({ look: looked({ path: path({ stage: 'asked', blocker: 'team_question_open' }) }) });
   const draft = await draftUpdate(base, ID, NOW);
   const done = await startFollow(base, ID, draft.text as string, { id: ID, name: 'Emma' }, sends().out, NOW);
   assertEquals([done.ok, base.saved('ai_follow.upsert').length], [true, 0]);
   assertEquals(nextFor({ ...row, last_sent_at: h(40) }, wrote(60, { stage: 'asked' }), 'answer', null, NOW).do, 'wait');
});

Deno.test('the timer never writes as a person, and only while the chat is open', async () => {
   // They wrote 22.6 h ago, we wrote an hour after that.
   const open = wrote(22.6);
   const f = { ...due, last_sent_at: h(21.6) };
   const s = sends();
   const base = db({ look: open, follows: [f] });
   assertEquals(await runFollows(base, {}, { out: s.out, teamIn: free }, NOW), [{ user_id: ID, did: 'sent number 2' }]);
   assertEquals(s.said[0][1].humanAgent, false);
   assertStringIncludes(s.said[0][1].text as string, 'still open');
   assertEquals(base.saved('ai_follow.update').at(-1)?.sent, 2);
   // Closed chat, no other way: given back to the team, nothing sent.
   const t = sends();
   const shut = db({ look: wrote(50), follows: [due] });
   assertEquals((await runFollows(shut, {}, { out: t.out, teamIn: free }, NOW))[0].did, 'ended: no_way');
   assertEquals(t.said.length, 0);
});

Deno.test('the timer keeps quiet while the team is in the chat, when it was said already, and on a dry run', async () => {
   const l = wrote(22.6);
   const f = { ...due, last_sent_at: h(21.6) };
   const s = sends();
   assertEquals((await runFollows(db({ look: l, follows: [f] }), {}, { out: s.out, teamIn: () => Promise.resolve(true) }, NOW))[0].did, 'the team is in the chat');
   assertEquals((await runFollows(db({ look: l, follows: [f], once: false }), {}, { out: s.out, teamIn: free }, NOW))[0].did, 'said already');
   assertEquals((await runFollows(db({ look: l, follows: [f], claim: null }), {}, { out: s.out, teamIn: free }, NOW))[0].did, 'told in the last 12 hours');
   const dry = db({ look: l, follows: [f] });
   assertEquals((await runFollows(dry, { dry: true }, { out: s.out, teamIn: free }, NOW))[0].did, 'would send number 2');
   assertEquals([s.said.length, dry.log.filter(([n]) => n !== 'person_update_look').length], [0, 0]);
});

Deno.test('a reminder starts with other words and keeps the rest', () => {
   const text = 'Hi Ana! An update on your Moodeng application.\n\n👉 Next\n\nStuck?';
   assertEquals(reminderText({ lang: 'en', text }, 1), text);
   assertEquals(reminderText({ lang: 'en', text }, 2), 'Hi Ana! Your Moodeng application is still open.\n\n👉 Next\n\nStuck?');
   assertStringIncludes(reminderText({ lang: 'fil', text }, 3), 'Huling paalala');
});

Deno.test('Ask: only a question of ours is answered, and a draft is never sent by itself', async () => {
   assertEquals(turnsOf([{ who: 'us', text: 'What is missing?' }])?.length, 1);
   assertEquals([turnsOf([{ who: 'ai', text: 'x' }]), turnsOf([]), turnsOf('x'), turnsOf([{ who: 'us', text: 'a'.repeat(1001) }])], [null, null, null, null]);
   const base = db();
   const got = await askAbout(base, ID, [{ who: 'us', text: 'Write to them' }], { ask: () => Promise.resolve({ text: 'It asks for the history.', draft: 'Hi Ana, please send it today.' }), read: () => Promise.resolve(null) }, NOW);
   assertEquals(got.draft, 'Hi Ana, please send it today.');
   assertEquals(base.log.some(([n]) => /insert|claim/.test(n)), false);
   assertEquals(answerOf({ text: 'Yes.' }).draft, null);
   await assertRejects(() => Promise.resolve().then(() => answerOf({})));
});

Deno.test('sending a draft: once, as the team, and it says when nothing took it', async () => {
   const s = sends();
   const base = db();
   assertEquals(await sendDraft(base, ID, 'Please send it today, Ana.', { id: ID, name: 'Emma' }, s.out, NOW), { ok: true, ways: ['Messenger'] });
   assertEquals(base.saved('person_updates.insert')[0].sent_by_name, 'Emma');
   const again = await sendDraft(db({ updates: [{ id: 'x', ways: ['Messenger'] }] }), ID, 'Please send it today, Ana.', { id: ID, name: 'Emma' }, s.out, NOW);
   assertEquals([again.ok, s.said.length], [false, 1]);
   assertEquals(await sendDraft(db(), ID, 'Please send it today, Ana.', { id: ID, name: null }, sends(false).out, NOW), { ok: false, reason: 'not_delivered' });
});

Deno.test('“the AI does this” is only said when it is due and arrives', () => {
   const p = person({ stage: 'book_call', blocker: 'call_not_booked', reach: { messenger: true } });
   const at = (o: Partial<StuckPerson>, a: AutoFacts, wrote: string | null = h(1)) => autoFor({ ...p, ...o }, path({ wrote_at: wrote }), a, 'Ana', NOW);
   // Yes 2 h ago, the first reminder goes 6 h after it: 4 PM Manila, at the next run of the timer.
   assertEquals(at({}, { good_at: h(2), book_nudges: 0 }), { line: 'The AI reminds Ana to pick a time for the call.', at: '2026-12-27T08:20:00.000Z' });
   assertEquals(at({}, { good_at: h(2), book_nudges: 0 }, h(30)), null); // Messenger closed, no other way
   assertEquals(at({ reach: { push: true } }, { good_at: h(2), book_nudges: 0 }, null)?.at, '2026-12-27T08:20:00.000Z');
   assertEquals(at({}, { good_at: h(60), book_nudges: 2, book_nudged_at: h(20) }), null); // both are out
   assertEquals(at({}, { good_at: h(60), book_nudges: 0 }), null); // should have gone long ago: not promised
   const start = { stage: 'interview_start', blocker: 'not_started', reach: { email: true } };
   assertEquals(at(start, { connected_at: h(5), start_nudges: 1, start_nudged_at: h(4) }, null)?.at, '2026-12-28T01:40:00.000Z');
   assertEquals(at({ stage: 'asked', blocker: 'team_question_open' }, {}), null);
   assertEquals(at({ whose: 'system' }, {})?.line, 'Our AI is reading what Ana sent.');
   assertStringIncludes(at({ stage: 'papers', blocker: 'paper_missing' }, { guard_remove_at: h(-10) })?.line ?? '', 'Dec 27, 10:00 PM');
   assertEquals(autoFor(person({ whose: 'us' }), path(), {}, 'Ana', NOW), null);
});

const quiet = (o: Partial<QuietRow> = {}): QuietRow => ({
   user_id: ID, name: 'Ana Reyes', username: null, contact_id: '111', stage: 'interview_open', act_at: h(2), wrote_at: h(2), out_at: null, told_at: null, asks: 0, asked_first: null,
   own_asks: 0, fails: 0, lost: false, warned_at: null, pause_on: null, paused_id: null, paused_at: null, chat_read: true, skip: null, ...o
});
Deno.test('the check on quiet applications: the card says what it does next, by its own rule', () => {
   const iso = (r: QuietRow | null) => {
      const n = nextQuiet(r, NOW);
      return n && [n.kind, new Date(n.at).toISOString()];
   };
   assertEquals(iso(quiet()), ['ask', '2026-12-27T05:22:00.000Z']); // 3 hours quiet at 1 PM
   // The team wrote by hand: 20 hours from that message, by day.
   assertEquals(iso(quiet({ skip: 'team_in_chat', act_at: h(9), out_at: h(1) })), ['ask', '2026-12-28T01:22:00.000Z']);
   assertEquals(iso(quiet({ skip: 'team_in_chat', act_at: h(20), out_at: h(18) })), ['ask', '2026-12-27T06:22:00.000Z']);
   assertEquals(iso(quiet({ act_at: h(30), told_at: h(10), asks: 1, asked_first: h(10) })), ['ask', '2026-12-28T01:22:00.000Z']);
   assertEquals(iso(quiet({ act_at: h(24 * 6), told_at: h(24 * 4 + 1), asks: 2, asked_first: h(24 * 5) }))?.[0], undefined); // four runs went by: held back
   assertEquals(iso(quiet({ act_at: h(70), told_at: h(40), asks: 2, asked_first: h(60) }))?.[0], 'help'); // 3 days: what stopped them
   assertEquals(iso(quiet({ act_at: h(24 * 4), told_at: h(20), asks: 3, asked_first: h(24 * 3) }))?.[0], 'warn');
   assertEquals(iso(quiet({ act_at: h(24 * 6), told_at: h(30), warned_at: h(30), pause_on: '2026-12-29', asks: 3, asked_first: h(24 * 5) })), ['pause', '2026-12-29T01:22:00.000Z']);
   assertEquals([iso(quiet({ skip: 'said_no_loan' })), iso(quiet({ paused_id: ID })), iso(null)], [null, null, null]);

   const p = person({ stage: 'interview_open', blocker: 'interview_open' });
   const say = (o: Partial<StuckPerson>, wrote: string | null, step: string | null = 'finish_interview') => autoFor({ ...p, ...o }, path({ wrote_at: wrote }), null, 'Ana', NOW, { row: quiet(), step });
   assertEquals(say({}, h(2)), { line: 'The AI reminds Ana to finish the interview.', at: '2026-12-27T05:22:00.000Z' });
   assertEquals(say({}, h(30)), null); // their chat is closed and there is no other way
   assertEquals(say({ reach: { email: true } }, h(30))?.at, '2026-12-27T05:22:00.000Z');
   assertEquals(say({}, h(2), 'wait'), null); // their own card says it is our turn
});

// ── "Write to everyone" ──
const quietFor = (n: number): Heard => ({ heard_at: h(n), talk_at: h(n), stop: false });
Deno.test('“Write to everyone”: who is in it', () => {
   const open = { messenger: true, push: false, email: false };
   const may = (heard: Heard | undefined, o: Partial<Parameters<typeof forAll>[0]> = {}) => forAll({ goesOn: true, ways: open, heard, ...o }, NOW);
   assertEquals([may(quietFor(21)), may({ heard_at: null, talk_at: null, stop: false })], ['yes', 'yes']);
   assertEquals([may(quietFor(19)), may({ ...quietFor(30), talk_at: h(1) })], ['lately', 'lately']);
   // They wait for our answer, or want no loan; paused or "not now"; nothing open for a timer; we do not know when we last wrote.
   assertEquals(may({ ...quietFor(30), stop: true }), 'card');
   assertEquals(may(quietFor(30), { goesOn: false }), 'card');
   assertEquals(may(quietFor(30), { ways: { messenger: false, push: false, email: false } }), 'card');
   assertEquals(may(undefined), 'card');
});

const listed = (all: 'yes' | 'lately' | 'card' = 'yes', o: Row = {}): Row[] => [{ userId: ID, plan: { doer: 'them', line: '', at: null }, message: { ...message, all }, ...o }];
Deno.test('“Write to everyone” is checked again right before each message', async () => {
   const { draftUpdate } = await import('./personUpdateSend.ts');
   const text = (await draftUpdate(db(), ID, NOW)).text as string;
   const by = { id: ID, name: 'George' };
   const press = async (o: Parameters<typeof db>[0]) => {
      const s = sends();
      const base = db(o);
      const done = await startFollow(base, ID, text, by, s.out, NOW, true);
      return { done: done.ok ? 'sent' : done.reason, said: s.said, base };
   };
   const ok = await press({ board: listed(), heard: quietFor(30) });
   // As a timer, never as somebody's own reply, and the AI goes on after it.
   assertEquals([ok.done, ok.said.length, ok.said[0][1].humanAgent, ok.base.saved('ai_follow.upsert').length], ['sent', 1, false, 1]);
   for (const [o, why] of [
      [{ board: listed(), heard: quietFor(3) }, 'heard_lately'], // told since the list was made
      [{ board: listed(), heard: { ...quietFor(30), stop: true } }, 'own_card'], // wrote to us, nobody answered
      [{ board: listed('card'), heard: quietFor(30) }, 'own_card'],
      [{ board: listed('yes', { plan: { doer: 'ai', line: '', at: null } }), heard: quietFor(30) }, 'own_card'],
      [{ board: [], heard: quietFor(30) }, 'own_card'], // not on the list any more
      [{ heard: quietFor(30) }, 'own_card']
   ] as Array<[Parameters<typeof db>[0], string]>) {
      const no = await press(o);
      assertEquals([no.done, no.said.length, no.base.saved('person_update_claim').length], [why, 0, 0]);
   }
   // One card pressed by hand: as before.
   assertEquals((await startFollow(db({ heard: quietFor(3) }), ID, text, by, sends().out, NOW)).ok, true);
});

Deno.test('“Write to everyone” with a closed chat goes by email, and to nobody without one', async () => {
   const { draftUpdate } = await import('./personUpdateSend.ts');
   const shut = wrote(50);
   const mail = { ...shut, reach: { messenger: true, email: true }, person: { ...shut.person, email: 'ana@example.com' } };
   const text = (await draftUpdate(db({ look: shut }), ID, NOW)).text as string;
   const press = async (look: Look) => {
      const s = sends();
      const done = await startFollow(db({ look, board: listed(), heard: quietFor(30) }), ID, text, { id: ID, name: 'George' }, s.out, NOW, true);
      return [done.ok ? 'sent' : done.reason, s.said.map(([way]) => way)];
   };
   assertEquals(await press(mail), ['sent', ['email']]);
   assertEquals(await press(shut), ['own_card', []]);
});

Deno.test('Claude’s own words: the same rules, its name on it, and a dry run sends nothing', async () => {
   const say = async (o: Parameters<typeof db>[0], dry = false) => {
      const s = sends();
      const base = db(o);
      const done = await sendDraft(base, ID, 'Please send it today, Ana.', { id: null, name: 'Claude' }, s.out, NOW, { everyone: true, dry });
      return { done, said: s.said, saved: base.saved('person_updates.insert') };
   };
   const ok = await say({ board: listed(), heard: quietFor(30) });
   assertEquals([ok.done.ok, ok.said[0][1].humanAgent, ok.saved[0].sent_by_name, ok.saved[0].sent_by], [true, false, 'Claude', null]);
   const dry = await say({ board: listed(), heard: quietFor(30) }, true);
   assertEquals([dry.done, dry.said.length, dry.saved.length], [{ ok: true, ways: [], would: 'Messenger' }, 0, 0]);
   assertEquals((await say({ board: listed(), heard: quietFor(3) })).done, { ok: false, reason: 'heard_lately' });
   assertEquals((await say({ board: [], heard: quietFor(30) })).done, { ok: false, reason: 'own_card' });
});

// ── the list and the dots: one read ──
const LISTED = [person(), person({ user_id: `${ID.slice(0, -1)}2`, name: 'Ben Cruz' })];
const dotsOf = (id: string) => path({ user_id: id });
/** `missing` = who comes without dots. `fault` = what admin_stuck_page says instead of an answer. */
function lists(o: { missing?: string[]; fault?: { code: string; message: string } } = {}) {
   const s = db();
   const rpc = async (name: string, args: { p_users?: string[] }) => {
      const other = await s.rpc(name, args);
      if (name === 'admin_stuck_page')
         return o.fault ? { data: null, error: o.fault } : { data: LISTED.map((p) => (o.missing?.includes(p.user_id) ? p : { ...p, path: dotsOf(p.user_id) })), error: null };
      if (name === 'admin_stuck_people') return { data: LISTED, error: null };
      return name === 'admin_people_paths' ? { data: args.p_users?.map(dotsOf), error: null } : other;
   };
   const asked = () => s.log.filter(([n]) => n.startsWith('admin_')).map(([n, a]) => [n, (a as { p_users?: string[] }).p_users?.length ?? 0]);
   return { ...s, rpc, asked };
}
const NOT_THERE = { code: 'PGRST202', message: 'Could not find the function public.admin_stuck_page(p_days) in the schema cache' };

Deno.test('the list brings the dots along: one call, and the same cards and post as from two', async () => {
   const one = lists();
   const two = lists({ fault: NOT_THERE });
   const cards = await lookAtAll(one, { save: false }, NOW);
   assertEquals(cards.people.map((p) => p.name).sort(), ['Ana Reyes', 'Ben Cruz']);
   assertEquals(cards, await lookAtAll(two, { save: false }, NOW));
   assertEquals(one.asked(), [['admin_stuck_page', 0]]);
   assertEquals(two.asked(), [['admin_stuck_page', 0], ['admin_stuck_people', 0], ['admin_people_paths', 2]]);
   assertEquals(await queueOnly(lists(), true, NOW), await queueOnly(lists({ fault: NOT_THERE }), true, NOW));
});

Deno.test('who came without dots is asked for, and nobody else', async () => {
   const s = lists({ missing: [LISTED[1].user_id] });
   assertEquals((await lookAtAll(s, { save: false }, NOW)).people.length, 2);
   assertEquals(s.asked(), [['admin_stuck_page', 0], ['admin_people_paths', 1]]);
});

Deno.test('the list is too slow: it says so, and does not ask the older way on top', async () => {
   const s = lists({ fault: { code: '57014', message: 'canceling statement due to statement timeout' } });
   await assertRejects(() => lookAtAll(s, { save: false }, NOW), Error, 'statement timeout');
   assertEquals(s.asked(), [['admin_stuck_page', 0]]);
});
