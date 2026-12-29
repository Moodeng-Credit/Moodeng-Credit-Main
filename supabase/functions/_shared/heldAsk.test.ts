import { assertEquals, assertMatch } from 'jsr:@std/assert@1';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { startHeldAgain } from './heldAgain.ts';
import { AI_CHECK_FAILED, FLAG_LABEL, heldDue, heldKind, heldPlan, heldWorries, MEDICAL_MIXED, medicalMixed, personAfter } from './heldAsk.ts';
import { AI_STAMP_FLAG, autoDecideOrAsk, evaluateFollowup, heldPreview, PAPERS_NOT_COMPARED, papersMorningForTests, redFlagNote, redFlagsForTests, rowFieldsForTests, rowRedFlags, warningsForLoan } from './preScreeningAsk.ts';
import { loopNext } from './preScreenLoop.ts';

// Made-up people.
const DEBT = `${FLAG_LABEL.debt_cycle} (a ₱1,000 deduction to a lending app on the payslip)`;
const RICH = `${FLAG_LABEL.no_real_need} (earns about ₱60k a month)`;
const MULE = `${FLAG_LABEL.mule_or_gambling} (₱300,000 in and out for someone who says ₱15k)`;
const UNREAD = '🎰 Gambling check couldn’t read every screenshot: look at the history yourself';
const NOW = Date.parse('2026-12-24T05:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

Deno.test('what they can explain is asked; what only a person can judge is not', () => {
   for (const f of [DEBT, RICH, FLAG_LABEL.allowance_only]) assertEquals(heldKind(f), 'ask', f);
   assertEquals(heldKind(MULE), 'ask_person');
   for (const f of [AI_CHECK_FAILED, UNREAD, 'a paper they sent after applying has not been read yet']) assertEquals(heldKind(f), 'ours', f);
   for (const f of [
      `${FLAG_LABEL.name_mismatch} (paper says Maria)`,
      `${FLAG_LABEL.fake_document} (template)`,
      `${FLAG_LABEL.sick_family} (mother)`,
      `${FLAG_LABEL.self_issued_proof} (owner)`,
      // Gambling is never a question to them, and neither is money that doesn't fit with no reason given.
      `${FLAG_LABEL.mule_or_gambling} (₱5,000 to Casino Plus)`,
      `${FLAG_LABEL.mule_or_gambling} (sends to OKBet)`,
      FLAG_LABEL.mule_or_gambling,
      '🎰 Gambling in their history: Lucky Reels (3)',
      'medical: aunt, broken arm, loan for a cost coming up',
      'nobody on camera in an answer',
      'linked to a bad account: @someone',
      'income questions: Bills late',
      'something new nobody sorted yet'
   ])
      assertEquals(heldKind(f), 'person', f);
   assertEquals(heldKind(`${FLAG_LABEL.mule_or_gambling} (money moves between accounts)`), 'ask_person'); // "between" is not a bet
});

Deno.test('one flag that needs a person holds them all; our own failure goes first', () => {
   assertEquals(heldPlan([]), 'none');
   assertEquals(heldPlan([DEBT, RICH]), 'ask');
   assertEquals(heldPlan([DEBT, 'nobody on camera in an answer']), 'person');
   assertEquals(heldPlan([DEBT, AI_CHECK_FAILED]), 'again');
   assertEquals(heldWorries({ stage: 'grade', result: 'held', flags: [DEBT, 'nobody on camera in an answer'] }), [DEBT]);
   assertEquals(heldWorries({ stage: 'answers', result: 'held', flags: [DEBT] }), []);
   assertEquals(heldWorries(null), []);
});

Deno.test('money that did not fit them: a person reads the answer even when the check is happy', () => {
   assertEquals(personAfter([DEBT, MULE], []), [MULE]);
   assertEquals(personAfter([MULE], [`${FLAG_LABEL.mule_or_gambling} (still not explained)`]), []);
   assertEquals(personAfter([DEBT], []), []);
});

Deno.test('the note under the card says who does what next', () => {
   assertMatch(redFlagNote(86, [DEBT], '', 'ask'), /The AI asks them about it on Messenger now/);
   assertMatch(redFlagNote(86, [AI_CHECK_FAILED], '', 'again'), /checked again by itself/);
   assertMatch(redFlagNote(86, [DEBT], ' after their answers'), /Your call/);
});

const mixed = [{ q: 'medical', text: 'My mother — Heart problem — medicine: yes, every month — more costs: no, done or already paid', choice: 'future' }];
Deno.test('"no more costs" next to "for a cost coming up": they are asked, then a person decides', () => {
   assertEquals(medicalMixed(mixed), true);
   assertEquals(medicalMixed([{ ...mixed[0], choice: 'paid' }]), false);
   assertEquals(medicalMixed([{ ...mixed[0], text: 'My mother — more costs: every month, about ₱5,000, paid by me' }]), false);
   assertEquals(medicalMixed(null), false);
   const high = { has_problem: true, who: 'mother', condition: 'Heart problem', loan_for: 'future' as const, chronic: true, size: 'medium' as const, severity: 'high' as const, consistent: true, note: '' };
   const flags = rowRedFlags({ grade: { medical: high }, questions: [], answers: mixed } as never);
   assertEquals([flags.length, flags[0].endsWith(MEDICAL_MIXED), heldKind(flags[0])], [1, true, 'ask_person']);
});

Deno.test('held and never one word back: asked twice, then a person, never an automatic no', () => {
   const at = { rejectAt: 50, silentToTeam: true };
   assertEquals(loopNext({ score: 76, failed: 1 }, 1, at).next, 'ask');
   assertEquals(loopNext({ score: 46, failed: 2 }, 2, at).next, 'team');
   assertEquals(loopNext({ score: 46, failed: 2 }, 2, { rejectAt: 50 }).next, 'reject'); // everyone else as before
});

const row = (more: Record<string, unknown> = {}) => ({
   id: '00000000-0000-4000-8000-000000000001',
   name: 'Test Person',
   status: 'graded',
   user_id: 'u1',
   questions: [],
   answers: [],
   asks: null,
   grade: { summary: 'Works in a shop.', flags: [], answers: [] },
   score: 86,
   income_files: [],
   team_decision: null,
   team_card: { chat: 1, msg: 7 },
   graded_at: ago(120),
   followup_draft: null,
   followup_questions: null,
   followup_sent_at: null,
   followup_card: null,
   followup_answers: [],
   auto_check: { stage: 'grade', result: 'held', flags: [AI_CHECK_FAILED], at: ago(60), runs: 1 },
   ...more
});

Deno.test('run again: only what we failed at, a few times, and never over a decision or a question', () => {
   const due = (more: Record<string, unknown> = {}, plain: string[] = []) => heldDue(row(more) as never, plain, NOW);
   const check = (c: Record<string, unknown>) => ({ auto_check: { ...row().auto_check, ...c } });
   assertEquals(due(), true);
   assertEquals(due(check({ runs: 3 })), false);
   assertEquals(due(check({ at: ago(10) })), false);
   assertEquals(due(check({ flags: [AI_CHECK_FAILED, 'nobody on camera in an answer'] })), false);
   assertEquals(due(check({ flags: [UNREAD, AI_CHECK_FAILED] }), [UNREAD]), false); // still not read
   assertEquals(due(check({ flags: [UNREAD, AI_CHECK_FAILED] }), []), true); // read since
   assertEquals(due(check({ flags: [DEBT] })), true); // the question never went out
   assertEquals(due(check({ flags: [DEBT], runs: 2 })), false);
   assertEquals(due({ auto_check: null }), false);
   assertEquals(due({ team_decision: 'good' }), false);
   assertEquals(due({ followup_sent_at: ago(30) }), false);
   assertEquals(due({ graded_at: ago(8 * 24 * 60) }), false);
   assertEquals(due({ user_id: null }), false);
});

Deno.test('the sweep starts one call each, skips closed and already approved accounts, and waits while our AI is down', async () => {
   const db = () =>
      fakeSvc({
         pre_screenings: [row({ id: 'a' }), row({ id: 'b', user_id: 'u2' }), row({ id: 'c', user_id: 'u3' })],
         users: [{ id: 'u1', loan_access_status: 'none' }, { id: 'u2', loan_access_status: 'rejected' }, { id: 'u3', loan_access_status: 'approved' }]
      });
   const started: string[] = [];
   const run = (o: Record<string, unknown>) => startHeldAgain(db() as never, { now: NOW, aiUp: () => Promise.resolve(true), start: (id) => started.push(id), ...o });
   assertEquals(await run({ dry: true }), ['Test Person']);
   assertEquals(started, []);
   assertEquals(await run({ aiUp: () => Promise.resolve(false) }), []);
   assertEquals(started, []);
   await run({});
   assertEquals(started, ['a']);
});

// ── the whole step, with the AI and the outside world played by a stand-in ───────────────────────────
type Call = { url: string; body: string };
const play = async (reply: (system: string, input: Record<string, unknown>) => unknown, fn: () => Promise<unknown>) => {
   const real = globalThis.fetch;
   const calls: Call[] = [];
   const asked: Array<{ system: string; input: Record<string, unknown> }> = [];
   globalThis.fetch = ((u: unknown, init?: { body?: unknown }) => {
      const url = String(u instanceof Request ? u.url : u);
      const body = typeof init?.body === 'string' ? init.body : '';
      calls.push({ url, body });
      if (body.includes('systemInstruction')) {
         const b = JSON.parse(body);
         const system = b.systemInstruction.parts[0].text as string;
         const input = JSON.parse(b.contents[0].parts[0].text);
         asked.push({ system, input });
         return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply(system, input)) }] } }] })));
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 1 } })));
   }) as typeof fetch;
   try {
      await fn();
   } finally {
      globalThis.fetch = real;
   }
   return { calls, asked };
};
const isFlagCheck = (system: string) => system.includes('Report ONLY these red flags');
const isDraft = (system: string) => system.includes('ask the person a few more questions');

Deno.test('86 with one lending app on the payslip: the question about it is written, not left on "Your call"', async () => {
   assertEquals(rowFieldsForTests.split(', ').includes('auto_check'), true);
   const db = fakeSvc(
      {
         pre_screenings: [row({ auto_check: null })],
         users: [{ id: 'u1', messenger_psid: 'psid', market: 'PH', loan_access_status: 'none' }],
         telegram_bot_settings: [{ key: 'prescreen_auto_good_at', value: '80' }]
      },
      { gemini_api_key: 'test-key' }
   );
   const { asked } = await play(
      (system) =>
         isFlagCheck(system)
            ? { red_flags: [{ code: 'debt_cycle', why: 'a deduction to a lending app' }] }
            : { questions: [{ team: 'other loan', en: 'Your payslip shows ₱1,000 taken out for a loan. How much is left to pay?', local: null }] },
      () => autoDecideOrAsk(db as never, row().id, { chat: 1, msg: 7 })
   );
   const saved = db.writes.map((w) => (w.values as { auto_check?: { result: string; runs: number; flags: string[] } }).auto_check).find(Boolean);
   assertEquals([saved?.result, saved?.runs, saved?.flags.length], ['held', 1, 1]);
   const draft = asked.find((a) => isDraft(a.system));
   assertEquals((draft?.input.held_for as string[])?.[0], `${FLAG_LABEL.debt_cycle} (a deduction to a lending app)`);
   assertEquals(db.writes.some((w) => (w.values as { team_decision?: string }).team_decision), false);
});

Deno.test('after their answers the check sees what held them, what we asked and what they said', async () => {
   const held = row({
      auto_check: { stage: 'grade', result: 'held', flags: [DEBT] },
      followup_questions: [{ team: 't', en: 'How much is left on that loan?', local: null }]
   });
   const seen = async (replies: string[]) => {
      let flags: string[] = [];
      const { asked } = await play(
         () => ({ red_flags: [] }),
         async () => void (flags = await redFlagsForTests(fakeSvc({}, { gemini_api_key: 'test-key' }) as never, held as never, replies))
      );
      return { flags, input: asked[0].input };
   };
   const after = await seen(['It is finished this month, the last payslip shows it']);
   assertEquals([after.input.held_before, after.input.we_asked], [[DEBT], ['How much is left on that loan?']]);
   assertEquals(after.flags, []);
   assertEquals('held_before' in (await seen([])).input, false); // the first check is not told what to find
});

Deno.test('the answers must clear the worry: "not cleared" is never an automatic yes', async () => {
   const db = fakeSvc(
      {
         pre_screenings: [
            row({
               created_at: ago(300),
               followup_sent_at: ago(60),
               followup_card: { chat: 1, msg: 7 },
               followup_questions: [{ team: 't', en: 'How much is left on that loan?', local: null }],
               followup_answers: [{ text: 'dont worry', at: ago(5) }],
               auto_check: { stage: 'grade', result: 'held', flags: [DEBT] }
            })
         ],
         users: [{ id: 'u1', messenger_psid: null, market: 'PH' }],
         telegram_bot_settings: [{ key: 'prescreen_auto_good_at', value: '80' }],
         messenger_contact_events: []
      },
      { gemini_api_key: 'test-key' }
   );
   const { asked } = await play(
      () => ({ read: 'Did not say.', answered_all: false, quality: 'weak', missing: ['how much is left'], score: 88, cleared: false, desperate: 'none', ai_made: false }),
      () => evaluateFollowup(db as never, row().id, { now: NOW })
   );
   assertEquals(asked[0].input.flags_before, [DEBT]);
   assertEquals(db.writes.some((w) => (w.values as { team_decision?: string }).team_decision), false);
});

// ── papers first (papersRule.ts, George 2026-12-25) ──
const MISSING = ['One month of GCash or bank history'];
const papersDb = (more: Record<string, unknown>, link: Record<string, unknown>[] = [], user: Record<string, unknown> = {}) =>
   fakeSvc(
      {
         pre_screenings: [row({ auto_check: null, ...more })],
         users: [{ id: 'u1', messenger_psid: 'psid', market: 'PH', loan_access_status: 'none', ...user }],
         telegram_bot_settings: [{ key: 'prescreen_auto_good_at', value: '80' }, { key: 'papers_rule', value: 'on' }, { key: 'prescreen_auto_reject', value: 'on' }],
         proof_requests: link,
         messenger_contact_events: []
      },
      {
         gemini_api_key: 'test-key',
         papers_look: { on: true, missing: MISSING, waiting: [], asked_before: false },
         papers_for_prescreen: { on: true, missing: MISSING, asked: true, asked_before: false }
      }
   );
const OPEN_LINK = [{ pre_screening_id: '00000000-0000-4000-8000-000000000001', status: 'open', created_at: ago(1), items: [{ id: 'papers_history', label: MISSING[0] }] }];
const asksIn = (calls: Call[]) => calls.filter((c) => c.body.includes('Papers missing')).length;

Deno.test('papers first: a held person is asked for them at once, and the chat never asks for them again', async () => {
   const db = papersDb({}, OPEN_LINK);
   const { asked, calls } = await play(
      (system) => (isFlagCheck(system) ? { red_flags: [{ code: 'debt_cycle', why: 'a lending app' }] } : { questions: [{ team: 'loan', en: 'How much is left on that loan?', local: null }] }),
      () => autoDecideOrAsk(db as never, row().id, { chat: 1, msg: 7 }, { now: NOW })
   );
   const line = calls.findIndex((c) => c.body.includes('Papers missing'));
   const hold = calls.findIndex((c) => c.body.includes('red flag'));
   assertEquals([asksIn(calls), line >= 0 && line < hold], [1, true]);
   const draft = asked.find((a) => isDraft(a.system));
   assertEquals(draft?.input.papers_on_link, MISSING);
   assertEquals(draft?.system.includes('Never ask for those papers'), true);
});

Deno.test('papers first: not on a second run, not when a person of the team asked them', async () => {
   for (const [more, opts] of [
      [{}, { again: true }],
      [{ asks: { _loop: { stopped: 'you asked them on their page' } } }, {}]
   ] as Array<[Record<string, unknown>, { again?: boolean }]>) {
      const { calls } = await play(() => ({ red_flags: [], questions: [] }), () => autoDecideOrAsk(papersDb(more) as never, row().id, { chat: 1, msg: 7 }, { ...opts, now: NOW }));
      assertEquals(calls.filter((c) => c.body.includes('They got one link to send them. No automatic')).length, 0, JSON.stringify(more));
   }
});

const SENT = 'They got one link to send them. No automatic';

// High medical costs are a warning only (George, 2026-12-26): no "no" is coming, so they send their papers like anyone else.
Deno.test('papers first: with high medical costs they are asked too, and nothing is decided', async () => {
   const high = { has_problem: true, severity: 'high', consistent: true };
   for (const score of [86, 45]) {
      const db = papersDb({ score, grade: { summary: '', flags: [], answers: [], medical: high } });
      const { calls } = await play(() => ({ red_flags: [], questions: [] }), () => autoDecideOrAsk(db as never, row().id, { chat: 1, msg: 7 }, { now: NOW }));
      assertEquals([calls.filter((c) => c.body.includes(SENT)).length, db.rows.pre_screenings[0].team_decision], [1, null], String(score));
   }
});
Deno.test('a low score: asked for papers only when no question went out, so nothing else is coming for them', async () => {
   const run = async (more: Record<string, unknown>, user: Record<string, unknown> = {}, interview: Record<string, unknown>[] = []) => {
      const db = papersDb({ score: 45, ...more }, [], user);
      db.rows.intake_interviews = interview;
      const { calls } = await play(() => ({ red_flags: [], questions: [] }), () => autoDecideOrAsk(db as never, row().id, { chat: 1, msg: 7 }, { now: NOW }));
      return [calls.filter((c) => c.body.includes(SENT)).length, (db.rows.pre_screenings[0].asks as Record<string, unknown> | null)?._papers_morning ?? null];
   };
   assertEquals(await run({}, { messenger_psid: null }), [1, null]); // nobody could ask them
   assertEquals(await run({}), [1, null]); // no question was written
   assertEquals(await run({ followup_sent_at: ago(5) }), [0, null]); // questions are out: they can still end in a no
   // The interview still asks: kept until it is done.
   assertEquals(await run({}, {}, [{ pre_screening_id: row().id, messenger: { active: true } }]), [0, MISSING]);
});

Deno.test('night in Manila: nobody is messaged, the team is told, and the sweep sends the link in the morning', async () => {
   const NIGHT = Date.parse('2026-12-25T20:26:00Z'); // 4:26 AM in Manila
   for (const score of [86, 45]) {
      const db = papersDb({ score }, [], { messenger_psid: null });
      const rpcs: string[] = [];
      const rpc = db.rpc;
      db.rpc = (fn, args) => (rpcs.push(fn), rpc(fn, args));
      const night = await play(() => ({ red_flags: [], questions: [] }), () => autoDecideOrAsk(db as never, row().id, { chat: 1, msg: 7 }, { now: NIGHT }));
      assertEquals([rpcs.includes('papers_for_prescreen'), night.calls.filter((c) => c.body.includes('night in Manila')).length], [false, 1], String(score));
      const person = db.rows.pre_screenings[0];
      assertEquals([(person.asks as Record<string, unknown>)._papers_morning, person.team_decision], [MISSING, null]);
      // The stand-in knows no JSON paths: the column the sweep filters on is put there by hand.
      person['asks->_papers_morning'] = MISSING;
      assertEquals(await papersMorningForTests(db as never, true), ['Test Person: ask']);
      assertEquals(rpcs.includes('papers_for_prescreen'), false);
      const morning = await play(() => ({}), () => papersMorningForTests(db as never, false));
      assertEquals([rpcs.filter((f) => f === 'papers_for_prescreen').length, morning.calls.filter((c) => c.body.includes(SENT)).length], [1, 1]);
      assertEquals('_papers_morning' in (person.asks as Record<string, unknown>), false);
   }
   const decided = papersDb({ team_decision: 'not_fit', asks: { _papers_morning: MISSING }, 'asks->_papers_morning': MISSING });
   const { calls } = await play(() => ({}), async () => assertEquals(await papersMorningForTests(decided as never, false), ['Test Person: left out']));
   assertEquals(calls.length, 0);
});

Deno.test('no link of ours: the chat asks as before', async () => {
   const { asked } = await play(
      (system) => (isFlagCheck(system) ? { red_flags: [{ code: 'debt_cycle', why: 'a lending app' }] } : { questions: [{ team: 'loan', en: 'How much is left?', local: null }] }),
      () => autoDecideOrAsk(papersDb({}) as never, row().id, { chat: 1, msg: 7 }, { now: NOW })
   );
   const draft = asked.find((a) => isDraft(a.system));
   assertEquals([draft?.input.papers_on_link, draft?.system.includes('papers_on_link')], [undefined, false]);
});

Deno.test('they sent the papers on the link but not a word in the chat: a person looks, never an automatic no', async () => {
   const closing = async (status: string) => {
      const db = papersDb(
         {
            score: 55,
            created_at: ago(3000),
            followup_sent_at: ago(300),
            followup_card: { chat: 1, msg: 7 },
            followup_questions: [{ team: 't', en: 'What is this loan for?', local: null }],
            followup_answers: [],
            asks: { _loop: { score: 52, failed: 1 }, _followups: [{ questions: ['x'], answers: [], read: 'no reply', score: 52, at: ago(600) }] }
         },
         [{ ...OPEN_LINK[0], status }],
         { messenger_psid: null }
      );
      const { calls } = await play(() => ({ questions: [] }), () => evaluateFollowup(db as never, row().id, { closing: true, now: NOW }));
      return [db.writes.some((w) => (w.values as { team_decision?: string }).team_decision === 'not_fit'), calls.some((c) => c.body.includes('look at them first'))];
   };
   assertEquals(await closing('submitted'), [false, true]);
   assertEquals(await closing('open'), [true, false]); // as before
});

Deno.test('the dry run says what it would ask and changes nothing', async () => {
   const db = fakeSvc(
      { pre_screenings: [row({ auto_check: null })], users: [{ id: 'u1', messenger_psid: 'psid', market: 'PH' }], telegram_bot_settings: [] },
      { gemini_api_key: 'test-key' }
   );
   let out: Awaited<ReturnType<typeof heldPreview>> | null = null;
   const { calls } = await play(
      (system) => (isFlagCheck(system) ? { red_flags: [{ code: 'no_real_need', why: 'big income' }] } : { questions: [{ team: 't', en: 'What is this loan for?', local: null }] }),
      async () => void (out = await heldPreview(db as never, row().id))
   );
   const o = out as unknown as { plan: string; would_ask: Array<{ en: string }>; after_answers: unknown };
   assertEquals([o.plan, o.would_ask.map((q) => q.en), o.after_answers], ['ask', ['What is this loan for?'], null]);
   assertEquals(db.writes, []);
   assertEquals(calls.every((c) => c.body.includes('systemInstruction')), true); // nobody was messaged
});

Deno.test('a file the AI refuses never blocks what they wrote, and never ends in an automatic yes', async () => {
   const path = 'u1/link-x/statement.pdf';
   const locked = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt 2 0 R >>\n%%EOF');
   const open = new TextEncoder().encode('%PDF-1.4\nopened\n%%EOF');
   const go = async (stored: Record<string, Uint8Array<ArrayBuffer>>, refuse = false) => {
      const db = fakeSvc(
         {
            pre_screenings: [
               row({
                  created_at: ago(300),
                  followup_sent_at: ago(60),
                  followup_card: { chat: 1, msg: 7 },
                  followup_questions: [{ team: 't', en: 'Please send your bank history.', local: null }],
                  followup_answers: [{ text: 'It is my company loan', at: ago(9) }, { photo: path, at: ago(8) }],
                  auto_check: { stage: 'grade', result: 'held', flags: [DEBT] }
               })
            ],
            users: [{ id: 'u1', messenger_psid: null, market: 'PH' }],
            telegram_bot_settings: [{ key: 'prescreen_auto_good_at', value: '80' }],
            messenger_contact_events: []
         },
         { gemini_api_key: 'test-key' }
      );
      const svc = Object.assign(db, {
         storage: { from: () => ({ download: (p: string) => Promise.resolve({ data: stored[p] ? new Blob([stored[p]], { type: 'application/pdf' }) : null }) }) }
      });
      const real = globalThis.fetch;
      const sent: Array<{ files: string[]; input: Record<string, unknown> }> = [];
      globalThis.fetch = ((_u: unknown, init?: { body?: unknown }) => {
         const body = typeof init?.body === 'string' ? init.body : '';
         if (!body.includes('systemInstruction')) return Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}'));
         const b = JSON.parse(body);
         if (isFlagCheck(b.systemInstruction.parts[0].text)) return Promise.resolve(new Response('{"candidates":[{"content":{"parts":[{"text":"{\\"red_flags\\":[]}"}]}}]}'));
         const files = (b.contents[0].parts as Array<{ inlineData?: { data: string } }>).flatMap((x) => (x.inlineData ? [atob(x.inlineData.data)] : []));
         sent.push({ files, input: JSON.parse(b.contents[0].parts[0].text) });
         if (refuse && files.length) return Promise.resolve(new Response('{"error":{"code":400}}', { status: 400 }));
         const read = { read: 'Explained.', answered_all: true, quality: 'good', missing: [], score: 90, cleared: true, desperate: 'none', ai_made: false };
         return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(read) }] } }] })));
      }) as typeof fetch;
      try {
         const res = await evaluateFollowup(svc as never, row().id, { now: NOW });
         return { sent, done: res.done, good: db.writes.some((w) => (w.values as { team_decision?: string }).team_decision === 'good') };
      } finally {
         globalThis.fetch = real;
      }
   };
   const opened = await go({ [path]: locked, 'u1/link-x/statement.open.pdf': open });
   assertEquals([opened.sent[0].files.length, opened.sent[0].files[0].includes('opened'), 'files_not_opened' in opened.sent[0].input], [1, true, false]);
   const shut = await go({ [path]: locked });
   assertEquals([shut.sent.length, shut.sent[0].files.length, shut.sent[0].input.files_not_opened, shut.done, shut.good], [1, 0, 1, 'red_flag', false]);
   const refused = await go({ [path]: open }, true);
   assertEquals([refused.sent.length, refused.sent[1].files.length, refused.sent[1].input.files_not_opened, refused.done, refused.good], [2, 0, 1, 'red_flag', false]);
});

// ── papers that can't all be true (paperFindings.ts, George 2026-12-29); all made up ──
const PAPER = (extracted: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
   id: crypto.randomUUID(), user_id: 'u1', origin: 'statement', doc_type: 'bank_statement', readable: true, created_at: new Date().toISOString(), file_hashes: [],
   extracted: { doc_type: 'bank_statement', institution: 'SunnyBank', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30', ...extracted }, ...more
});
const T = (date: string, amount: number, balance: number) => ({ date: `2026-11-${date}`, amount, balance, description: 'x' });
const TWO = [
   PAPER({ opening_balance: 60.5, closing_balance: 7.25, transactions: [T('03', -50, 10.5), T('05', -3.25, 7.25)] }),
   PAPER({ closing_balance: 120000, transactions: [T('10', -8000, 40000), T('12', 20000, 60000), T('28', 60000, 120000)] })
];
const flagsWith = async (rows: Record<string, unknown>[]) => {
   let flags: string[] = [];
   await play(() => ({ red_flags: [] }), async () => void (flags = await redFlagsForTests(fakeSvc({ document_scans: rows }, { gemini_api_key: 'test-key' }) as never, row() as never)));
   return flags;
};

Deno.test('papers that can not all be true hold them for a person, first on the list; nobody is asked and nobody is turned down by it', async () => {
   const flags = await flagsWith(TWO);
   assertMatch(flags[0], /can't both be true for one account/);
   assertEquals([heldKind(flags[0]), heldPlan(flags)], ['person', 'person']);
   assertEquals(/carries an? .+ tag/i.test(flags[0]), false);
   assertEquals(await flagsWith(TWO.slice(0, 1)), []);
});

Deno.test('an AI stamp on a paper our reader could not use is a warning at sign-up too', async () => {
   const unread = PAPER({ readable: false }, { readable: false, doc_type: 'other', doc_checks: { hold: [], made_with: 'labelled as AI-made (Content Credentials)' } });
   assertEquals(await flagsWith([unread]), [AI_STAMP_FLAG]);
});

Deno.test('the papers could not be compared: our own failure, looked at again by itself, and no loan offer meanwhile', async () => {
   assertEquals([heldKind(PAPERS_NOT_COMPARED), heldPlan([PAPERS_NOT_COMPARED])], ['ours', 'again']);
   const db = fakeSvc({ pre_screenings: [row()] });
   assertEquals(await warningsForLoan(db as never, row().id, () => Promise.resolve([PAPERS_NOT_COMPARED])), null);
   assertEquals(db.writes.length, 0);
});
