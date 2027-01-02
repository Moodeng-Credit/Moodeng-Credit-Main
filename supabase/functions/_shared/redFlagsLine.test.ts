// The red-flag check after the score waits in Claude's line while Gemini is off (signupGrader.ts claudeChecksFlags). Made-up people, a line kept
// in memory, no network.
import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't', ADMIN_API_TOKEN: 'a' })) Deno.env.set(k, v);

import { type LineQuestion, type LineRow, type LineStore, setLineStore } from './claudeLine.ts';
import { fakeSvc } from './fakeSvc.test-helper.ts';
import { startHeldAgain, wakeHeld } from './heldAgain.ts';
import { AI_CHECK_FAILED, AI_CHECK_WAITS, CHECK_WAKE_GAP_MS, FLAG_LABEL, heldDue, heldKind, heldPlan, waitsForCheck } from './heldAsk.ts';
import { runLoanOffer, startLoanOffers } from './loanOffer.ts';
import { autoDecideOrAsk, checkWaitsNote, heldPreview, redFlagsForTests, warningsForLoan } from './preScreeningAsk.ts';
import { claudeChecksFlags, RED_FLAGS_LINE } from './signupGrader.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const NOW = Date.parse('2027-01-02T05:00:00Z'); // 1 PM in Manila
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const ID = '00000000-0000-4000-8000-000000000001';
const DEBT = `${FLAG_LABEL.debt_cycle} (pays two lending apps now)`;
const NOBODY = 'nobody on camera in an answer';

const line = () => {
   const rows = new Map<string, LineRow & { q: LineQuestion }>();
   const store: LineStore = {
      on: () => Promise.resolve(true),
      find: (hash) => Promise.resolve(rows.get(hash) ?? null),
      add: (q) => {
         if (!rows.has(q.hash)) rows.set(q.hash, { status: 'waiting', answer: null, asked_at: new Date().toISOString(), q });
         return Promise.resolve();
      }
   };
   const answer = (give: unknown) => {
      for (const r of rows.values()) if (r.status === 'waiting') Object.assign(r, { status: 'answered', answer: give });
   };
   return { store, rows, answer, features: () => [...rows.values()].map((r) => r.q.feature) };
};

const row = (more: Any = {}): Any => ({
   id: ID, name: 'Test Person', status: 'graded', user_id: 'u1', questions: [{ id: 'job', text: 'What is your job?' }], answers: [], asks: null,
   grade: { summary: 'Works in a shop.', flags: [], answers: [{ q: 'job', transcript: null, note: 'A cashier.' }], graded_by: 'claude-batch' },
   score: 86, income_files: [], team_decision: null, team_card: { chat: 1, msg: 7 }, graded_at: ago(3), followup_draft: null, followup_questions: null,
   followup_sent_at: null, followup_card: null, followup_answers: [], auto_check: null, ...more
});
const SETTINGS = [{ key: 'prescreen_auto_good_at', value: '80' }, { key: 'signup_grader', value: 'claude' }, { key: 'signup_red_flags', value: 'claude' }];
const db = (rows: Any[], o: { settings?: Any[]; key?: string; rpcs?: Any } = {}) =>
   fakeSvc(
      { pre_screenings: rows, users: [{ id: 'u1', messenger_psid: 'psid', market: 'PH', loan_access_status: 'none' }], telegram_bot_settings: o.settings ?? SETTINGS, messenger_contact_events: [] },
      { gemini_api_key: o.key ?? 'switched-off', ...(o.rpcs ?? {}) }
   );

/** Runs it with Google refusing the key, as it does while Gemini is off. Back comes what went to Telegram, to Messenger and to Google. */
const net = async <T>(l: ReturnType<typeof line> | null, go: () => Promise<T>) => {
   const real = globalThis.fetch;
   const team: string[] = [];
   const others: string[] = [];
   let google = 0;
   setLineStore(l?.store ?? null);
   globalThis.fetch = ((url: Any, init: Any) => {
      const u = String(url instanceof Request ? url.url : url);
      if (u.includes('api.telegram.org')) {
         if (u.endsWith('/sendMessage')) team.push(String(JSON.parse(String(init.body)).text));
         return Promise.resolve(Response.json({ ok: true, result: { message_id: 8, chat: { id: 1 } } }));
      }
      if (u.includes('generativelanguage') || u.includes('aiplatform')) {
         google++;
         return Promise.resolve(new Response('{"error":{"code":400,"message":"API key not valid"}}', { status: 400 }));
      }
      // Our own database (where the team's chat is looked up) is not a message to anybody.
      if (!u.startsWith('https://db.test/rest/')) others.push(u);
      return Promise.resolve(Response.json({}));
   }) as typeof fetch;
   try {
      return { out: await go(), team, others, google: () => google };
   } finally {
      globalThis.fetch = real;
      setLineStore(null);
   }
};
const checkOf = (d: ReturnType<typeof db>) => (d.rows.pre_screenings[0] as Any).auto_check as { result: string; runs: number; flags: string[]; at: string } | null;

Deno.test('the switch: only while Gemini is off and Claude scores; a dry look may use the line before it is on', async () => {
   assertEquals(await claudeChecksFlags(db([]) as never), true);
   assertEquals(await claudeChecksFlags(db([], { key: 'a-real-key' }) as never), false);
   assertEquals(await claudeChecksFlags(db([], { settings: [{ key: 'signup_grader', value: 'claude' }] }) as never), false);
   assertEquals(await claudeChecksFlags(db([], { settings: [{ key: 'signup_red_flags', value: 'claude' }] }) as never), false);
   assertEquals(await claudeChecksFlags(db([], { settings: [] }) as never, { trial: true }), true);
   assertEquals(await claudeChecksFlags(db([], { settings: [], key: 'a-real-key' }) as never, { trial: true }), false);
});

Deno.test('waiting is ours, like a check that did not run, and a flag for a person still holds them', () => {
   assertEquals(heldKind(AI_CHECK_WAITS), 'ours');
   assertEquals(heldPlan([AI_CHECK_WAITS]), 'again');
   assertEquals(heldPlan([NOBODY, AI_CHECK_WAITS]), 'person');
   assertMatch(checkWaitsNote(86, []), /^⏳ 86\/100\. .*waits for Claude’s next batch/);
   assertEquals(checkWaitsNote(86, []).includes('Seen so far'), false);
   assertMatch(checkWaitsNote(86, [NOBODY]), /Seen so far: nobody on camera in an answer\.$/);
});

Deno.test('who is woken: the check waits, nobody decided, nothing asked, not started a moment ago; tries do not count', () => {
   const held = (c: Any = {}, more: Any = {}) => row({ auto_check: { stage: 'grade', result: 'held', flags: [AI_CHECK_WAITS], at: ago(10), runs: 0, ...c }, ...more });
   assertEquals(waitsForCheck(held(), NOW), true);
   assertEquals(waitsForCheck(held({ flags: [NOBODY, AI_CHECK_WAITS] }), NOW), true); // the team still gets the whole list
   assertEquals(waitsForCheck(held({ runs: 3 }), NOW), true);
   assertEquals(waitsForCheck(held({ at: ago(1) }), NOW), false);
   assertEquals(waitsForCheck(held({ at: ago(30) }), NOW, 55 * 60_000), false); // the sweep asks once an hour
   assertEquals(waitsForCheck(held({ flags: [AI_CHECK_FAILED] }), NOW), false);
   assertEquals(waitsForCheck(held({ stage: 'answers' }), NOW), false);
   assertEquals(waitsForCheck(held({}, { team_decision: 'good' }), NOW), false);
   assertEquals(waitsForCheck(held({}, { followup_sent_at: ago(5) }), NOW), false);
   assertEquals(waitsForCheck(held({}, { graded_at: ago(8 * 24 * 60) }), NOW), false);
   assertEquals(waitsForCheck(held({}, { team_card: null }), NOW), false);
   assert(CHECK_WAKE_GAP_MS >= 60_000);
   // The old re-check leaves them to the wake, so nobody is started twice.
   assertEquals(heldDue(held({ at: ago(60) }), [], NOW), false);
   assertEquals(heldDue(held({ at: ago(60), flags: [AI_CHECK_FAILED], runs: 1 }), [], NOW), true);
});

Deno.test('the check: first it waits with its question in the line, then Claude’s answer gives the flags', async () => {
   const l = line();
   const d = db([row()]);
   const first = await net(l, () => redFlagsForTests(d as never, row(), [], 'on'));
   assertEquals(first.out, [AI_CHECK_WAITS]);
   assertEquals([l.features(), first.google()], [[RED_FLAGS_LINE], 0]);
   // Asked again before the batch: still one question, still waiting.
   assertEquals((await net(l, () => redFlagsForTests(d as never, row(), [], 'on'))).out, [AI_CHECK_WAITS]);
   assertEquals(l.rows.size, 1);
   l.answer({ red_flags: [{ code: 'debt_cycle', why: 'pays two lending apps now' }, { code: 'made_up', why: 'x' }] });
   assertEquals((await net(l, () => redFlagsForTests(d as never, row(), [], 'on'))).out, [DEBT]);
   const clean = line();
   await net(clean, () => redFlagsForTests(d as never, row(), [], 'on'));
   clean.answer({ red_flags: [] });
   assertEquals((await net(clean, () => redFlagsForTests(d as never, row(), [], 'on'))).out, []);
});

Deno.test('the check: switch off, Gemini on, or a call that names no line = as before, and nothing goes into the line', async () => {
   for (const [d, claude] of [
      [db([row()], { settings: [{ key: 'signup_grader', value: 'claude' }] }), 'on'],
      [db([row()], { key: 'a-real-key' }), 'on'],
      [db([row()], { key: 'a-real-key' }), 'trial'],
      [db([row()]), undefined]
   ] as const) {
      const l = line();
      const r = await net(l, () => redFlagsForTests(d as never, row(), [], claude));
      assertEquals([r.out, l.rows.size, r.google()], [[AI_CHECK_FAILED], 0, 1]);
   }
   // The dry look: the line, also before the switch is on.
   const l = line();
   const r = await net(l, () => redFlagsForTests(db([row()], { settings: [] }) as never, row(), [], 'trial'));
   assertEquals([r.out, l.features()], [[AI_CHECK_WAITS], [RED_FLAGS_LINE]]);
});

Deno.test('86 and the check waits: said once under the card, no try used, nothing decided, nothing to the borrower', async () => {
   const l = line();
   const d = db([row()]);
   const first = await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { now: NOW }));
   assertEquals([checkOf(d)?.result, checkOf(d)?.runs, checkOf(d)?.flags], ['held', 0, [AI_CHECK_WAITS]]);
   assertEquals(first.team.filter((t) => t.includes('waits for Claude’s next batch')).length, 1);
   assertEquals(first.team.some((t) => t.startsWith('🚩') || t.includes('Auto good fit')), false);
   assertEquals(first.others, []); // no Messenger, no push
   assertEquals((d.rows.pre_screenings[0] as Any).team_decision, null);
   // The sweep asks again before the batch came: no second line, still no try.
   const second = await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { again: true, now: NOW }));
   assertEquals([second.team, second.others, checkOf(d)?.runs, l.rows.size], [[], [], 0, 1]);
});

Deno.test('the batch answered "a lending app": the usual note under the card, one try, and no yes', async () => {
   const l = line();
   const d = db([row()]);
   await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { now: NOW }));
   l.answer({ red_flags: [{ code: 'fake_document', why: 'the payslip looks edited' }] });
   const after = await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { again: true, now: NOW }));
   assertEquals([checkOf(d)?.result, checkOf(d)?.runs, checkOf(d)?.flags.length], ['held', 1, 1]);
   assertEquals(after.team.filter((t) => t.startsWith('🚩 86/100')).length, 1);
   assertMatch(after.team.find((t) => t.startsWith('🚩')) ?? '', /Your call/);
   assertEquals((d.rows.pre_screenings[0] as Any).team_decision, null);
});

Deno.test('the batch answered "nothing": the check is saved as passed and the yes step runs', async () => {
   const l = line();
   const d = db([row()]);
   await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { now: NOW }));
   l.answer({ red_flags: [] });
   await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { again: true, now: NOW }));
   assertEquals([checkOf(d)?.result, checkOf(d)?.runs, checkOf(d)?.flags], ['approved', 1, []]);
   assertEquals((d.rows.pre_screenings[0] as Any).team_decision, 'good');
   assertMatch(String((d.rows.pre_screenings[0] as Any).team_decided_by), /^AI \(86\/100, no red flags\)$/);
});

Deno.test('a flag of our own rules and the check waits: the wait is said with what was seen, and the whole list comes after the batch', async () => {
   const l = line();
   const noFace = row({ grade: { ...row().grade, answers: [{ q: 'job', transcript: null, note: 'A cashier.', seen: { person_visible: false } }] } });
   const d = db([noFace]);
   const first = await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { now: NOW }));
   assertMatch(first.team.find((t) => t.startsWith('⏳')) ?? '', /Seen so far: nobody on camera in an answer\./);
   l.answer({ red_flags: [] });
   const after = await net(l, () => autoDecideOrAsk(d as never, ID, { chat: 1, msg: 7 }, { again: true, now: NOW }));
   assertEquals([checkOf(d)?.flags, after.team.filter((t) => t.startsWith('🚩')).length], [[NOBODY], 1]);
   assertEquals((d.rows.pre_screenings[0] as Any).team_decision, null);
});

Deno.test('the wake: each waiting person once, closed accounts left out, two wakes at the same moment start one run', async () => {
   const held = (id: string, user: string, more: Any = {}) => row({ id, user_id: user, auto_check: { stage: 'grade', result: 'held', flags: [AI_CHECK_WAITS], at: ago(10), runs: 0 }, ...more });
   const make = () => {
      const d = db([held('a', 'u1'), held('b', 'u2'), held('c', 'u3'), held('d', 'u4', { auto_check: { stage: 'grade', result: 'held', flags: [AI_CHECK_FAILED], at: ago(10), runs: 1 } })]);
      d.rows.users.push({ id: 'u2', loan_access_status: 'rejected' }, { id: 'u3', loan_access_status: 'none' }, { id: 'u4', loan_access_status: 'none' });
      return d;
   };
   const started: string[] = [];
   const run = (id: string) => Promise.resolve(void started.push(id));
   assertEquals(await wakeHeld(make() as never, { now: NOW, dry: true, run }), { checks: 2 });
   assertEquals(started, []);
   const d = make();
   const [one, two] = await Promise.all([wakeHeld(d as never, { now: NOW, run }), wakeHeld(d as never, { now: NOW, run })]);
   assertEquals([one.checks + two.checks, [...started].sort()], [2, ['a', 'c']]);
   // Started a moment ago: the next wake leaves them.
   assertEquals(await wakeHeld(d as never, { now: NOW + 30_000, run }), { checks: 0 });
   // Switch off: nobody.
   const off = make();
   off.rows.telegram_bot_settings = [{ key: 'signup_grader', value: 'claude' }];
   assertEquals(await wakeHeld(off as never, { now: NOW, run }), { checks: 0 });
   // A run that fails does not stop the next one.
   const again = make();
   const seen: string[] = [];
   await wakeHeld(again as never, { now: NOW, run: (id) => (seen.push(id), id === 'a' ? Promise.reject(new Error('546')) : Promise.resolve()) });
   assertEquals(seen, ['a', 'c']);
});

Deno.test('the old re-check and the loan button start while Claude answers, without asking Gemini if it is there', async () => {
   const failed = row({ graded_at: ago(120), auto_check: { stage: 'grade', result: 'held', flags: [AI_CHECK_FAILED], at: ago(60), runs: 1 } });
   const started: string[] = [];
   const on = await net(null, () => startHeldAgain(db([failed]) as never, { now: NOW, start: (id) => started.push(id) }));
   assertEquals([on.out, started, on.google()], [['Test Person'], [ID], 0]);
   const loans: string[] = [];
   const due = { clean_for_loan_due: [{ id: ID, name: 'Test Person', needs_check: true }] };
   const offer = await net(null, () => startLoanOffers(db([row()], { rpcs: due }) as never, { start: (id) => loans.push(id) }));
   assertEquals([offer.out, loans, offer.google()], [['Test Person'], [ID], 0]);
   // Switch off: Gemini is asked, says no, and nobody starts (as before).
   const off = await net(null, () => startLoanOffers(db([row()], { rpcs: due, settings: [] }) as never, { start: (id) => loans.push(id) }));
   assertEquals([off.out, loans.length, off.google() > 0], [[], 1, true]);
});

Deno.test('the check for the loan button: while it waits nothing is saved, and the next sweep looks again', async () => {
   const l = line();
   const d = db([row()], { rpcs: { clean_for_loan: { clean: false, needs_check: true, why: 'our check for warnings has not run since their newest paper' } } });
   const first = await net(l, () => warningsForLoan(d as never, ID));
   assertEquals([first.out, checkOf(d), l.features()], [null, null, [RED_FLAGS_LINE]]);
   const before = Date.now();
   const offer = await net(l, () => runLoanOffer(d as never, ID));
   assertEquals((offer.out as Any).ok, false);
   const at = Date.parse((d.rows.pre_screenings[0] as Any).loan_check_at);
   // public.clean_for_loan_due() waits 3 hours from this time: set back, it is due again in about half an hour.
   assert(before - at >= 149 * 60_000 && before - at <= 151 * 60_000);
   l.answer({ red_flags: [] });
   const after = await net(l, () => warningsForLoan(d as never, ID));
   assertEquals([after.out, checkOf(d)?.result], [[], 'approved']);
});

Deno.test('the dry look at one person: the line, nothing saved, nothing sent', async () => {
   const l = line();
   const d = db([row()], { settings: [] });
   const look = await net(l, () => heldPreview(d as never, ID));
   assertEquals([(look.out as Any).flags_now, (look.out as Any).plan, l.features()], [[AI_CHECK_WAITS], 'again', [RED_FLAGS_LINE]]);
   assertEquals([d.writes.length, look.team, look.others], [0, [], []]);
   l.answer({ red_flags: [{ code: 'no_real_need', why: 'earns about ₱60k a month' }] });
   const again = await net(l, () => heldPreview(d as never, ID));
   assertEquals((again.out as Any).flags_now, [`${FLAG_LABEL.no_real_need} (earns about ₱60k a month)`]);
   assertEquals(d.writes.length, 0);
});
