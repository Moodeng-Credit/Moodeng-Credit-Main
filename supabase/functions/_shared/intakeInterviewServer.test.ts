import { assert, assertEquals } from 'jsr:@std/assert@1';

import type { IntakeAnswers, IntakeReads } from './intakeCards.ts';
import { type AiRead, type Decision, DEFAULT_BARS, type InterviewState, type VideoRead } from './intakeInterview.ts';
import {
   classifyStep,
   type Deps,
   finishInterview,
   followWording,
   handleMessage,
   interviewGate,
   type Loaded,
   messengerQuestion,
   type MessengerState,
   placeInterview,
   publicRead,
   replay,
   RESUME_GAP_MS,
   startFollowup,
   type StepRow,
   type Store,
   videoStep
} from './intakeInterviewServer.ts';

const T0 = Date.UTC(2026, 10, 30, 3);
const TOKEN = 'a'.repeat(32);
const file = (card: string) => ({ files: [{ path: `${TOKEN}/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const read = (card: string, php: number | null) => ({
   path: `${TOKEN}/intake-${card}-1.jpg`,
   status: 'read' as const,
   readable: true,
   doc_type: 'payslip',
   monthly_php: php,
   period_days: 30,
   currency: 'PHP',
   warnings: []
});
/** A made-up applicant: job, ₱20–25k said, payslip shows ₱22,400, cards answered. Asked next: proof_own, household. */
const ANSWERS: IntakeAnswers = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band: 'b20',
   proof: file('proof'),
   debts: { has: 'no', who: [], monthly: null, late: null }
};
const READS: IntakeReads = { proof: read('proof', 22_400) };

type World = {
   l: Loaded;
   on: boolean;
   budgets: Record<string, number>;
   sent: Array<{ psid: string; text: string; quickReplies?: string[] }>;
   team: Array<{ chat: number | string; text: string; replyTo: number }>;
   placed: Array<{ state: InterviewState; result: Decision; steps: unknown[]; finished: boolean }>;
   classified: Array<{ fact: string; answer: string }>;
   now: number;
   stepIn: boolean;
   ai: AiRead;
   video: VideoRead | null;
   sendOk: boolean;
};
const world = (over: Partial<Loaded['ps']> = {}, answers: IntakeAnswers = ANSWERS, reads: IntakeReads = READS): World => ({
   l: {
      ps: {
         id: 'ps1',
         user_id: 'u1',
         token: TOKEN,
         status: 'open',
         name: 'Applicant One',
         team_decision: null,
         intake_flow: true,
         answers,
         reads,
         ...over
      },
      iv: { state: null, result: null, messenger: null, finished_at: null },
      steps: [],
      contact: { psid: 'psid1', lang: 'en' },
      extra: {}
   },
   on: true,
   budgets: { classify: 4, follow: 3, video: 14 },
   sent: [],
   team: [],
   placed: [],
   classified: [],
   now: T0,
   stepIn: false,
   ai: { failed: true },
   video: null,
   sendOk: true
});
const store = (w: World): Store => ({
   settings: () => Promise.resolve({ on: w.on, bars: DEFAULT_BARS }),
   byId: (id) => Promise.resolve(id === w.l.ps.id ? structuredClone(w.l) : null),
   ownOpen: (userId, token) =>
      Promise.resolve(userId === w.l.ps.user_id && token === w.l.ps.token && ['open', 'sent', 'graded'].includes(w.l.ps.status) ? structuredClone(w.l) : null),
   activeForUser: (userId) => Promise.resolve(userId === w.l.ps.user_id && w.l.iv?.messenger?.active ? structuredClone(w.l) : null),
   takeAi: (_id, kind) => {
      if (w.budgets[kind] <= 0) return Promise.resolve(false);
      w.budgets[kind] -= 1;
      return Promise.resolve(true);
   },
   stepServer: (_id, channel, seq, server) => {
      const s = w.l.steps.find((x) => x.channel === channel && x.seq === seq);
      if (s) s.server = server as Record<string, unknown>;
      return Promise.resolve();
   },
   stepAdd: (_id, s) => {
      if (!w.l.steps.some((x) => x.channel === s.channel && x.seq === s.seq))
         w.l.steps.push({
            channel: s.channel as 'messenger',
            seq: s.seq,
            qid: s.qid,
            kind: s.kind,
            fact: s.fact,
            raw: s.raw,
            option_id: s.option,
            ms: s.ms,
            video_path: null,
            retakes: null,
            server: s.server as Record<string, unknown> | null,
            created_at: new Date(w.now + w.l.steps.length).toISOString()
         });
      return Promise.resolve();
   },
   place: (_id, state, result, steps, finished) => {
      w.placed.push({ state, result, steps, finished });
      if (w.l.iv) w.l.iv = { ...w.l.iv, state, result };
      return Promise.resolve();
   },
   messengerSet: (_id, m: MessengerState) => {
      if (!w.l.ps.intake_flow) return Promise.resolve(false);
      w.l.iv = { ...(w.l.iv ?? { state: null, result: null, finished_at: null }), messenger: m };
      return Promise.resolve(true);
   }
});
const deps = (w: World): Deps => ({
   now: () => w.now,
   classify: (input) => {
      w.classified.push({ fact: input.fact, answer: input.answer });
      return Promise.resolve(w.ai);
   },
   followUp: (t) =>
      Promise.resolve({
         question: `AI: ${t.fallback}`,
         options: t.options,
         followups_left: t.followups_left,
         source: 'ai' as const,
         why: null
      }),
   readVideo: () => Promise.resolve(w.video),
   sendMessenger: (psid, content) => {
      if (w.sendOk) w.sent.push({ psid, ...content });
      return Promise.resolve({ ok: w.sendOk, reason: w.sendOk ? undefined : 'window_closed' });
   },
   sendTeam: (chat, text, replyTo) => {
      w.team.push({ chat, text, replyTo });
      return Promise.resolve();
   },
   teamStepIn: () => Promise.resolve(w.stepIn),
   videoUrl: (path) => Promise.resolve(`https://example.test/${path}`),
   resumeUrl: (token) => `https://example.test/screen-interview/${token}`
});
const appStep = (w: World, seq: number, qid: string, x: Partial<StepRow>) =>
   w.l.steps.push({
      channel: 'app',
      seq,
      qid,
      kind: qid.split(':')[0],
      fact: qid.startsWith('fact:') ? qid.slice(5) : null,
      raw: null,
      option_id: null,
      ms: 3000,
      video_path: null,
      retakes: null,
      server: null,
      created_at: new Date(T0 + seq * 1000).toISOString(),
      ...x
   });
const CARD = { chat: -100, msg: 7 };

Deno.test('replay: raw answers go through the server’s engine; the phone’s claims are not trusted', () => {
   const w = world();
   appStep(w, 1, 'fact:proof_own', { option_id: 'mine_recent' });
   appStep(w, 2, 'fact:household', { raw: 'asawa at 2 anak' });
   const r = replay(w.l);
   assertEquals(r.skipped, 0);
   assertEquals([r.state.facts.proof_own.value, r.state.facts.household.value], ['mine_recent', 'many']);
   assertEquals(
      r.logs.map((g) => [g.step_seq, g.how, g.parsed]),
      [
         [1, 'buttons', 'mine_recent'],
         [2, 'parser', 'many']
      ]
   );
   // A step that claims to answer a question the server would not ask is dropped and flagged.
   const bad = world();
   appStep(bad, 1, 'fact:kept', { raw: '90k' });
   appStep(bad, 2, 'fact:proof_own', { option_id: 'mine_recent' });
   const rb = replay(bad.l);
   assertEquals([rb.skipped, rb.state.story.saidMonthly, rb.state.flags.includes('replay_gap')], [1, 22_400, true]);
   // An AI classification sent by anyone but the server (not on the step) is never used.
   const noAi = world({}, { work: 'job', band: 'b20' }, {});
   appStep(noAi, 1, 'photo:history', { option_id: 'none' });
   assertEquals(replay(noAi.l).skipped, 0);
});

Deno.test('place: the decision is saved with per-step meaning; a dropped step sends it to a person', async () => {
   const w = world();
   appStep(w, 1, 'fact:proof_own', { option_id: 'mine_recent' });
   appStep(w, 2, 'fact:household', { option_id: 'few' });
   const out = await placeInterview(store(w), 'ps1');
   assertEquals(out?.decision.route, 'auto_ok');
   assertEquals([out?.decision.tier, out?.decision.rank_score, out?.decision.bar.pass], [4, 79, 65]);
   assertEquals(w.placed[0].finished, true);
   assertEquals(w.placed[0].steps, [
      {
         channel: 'app',
         seq: 1,
         level: 1,
         parsed: 'mine_recent',
         how: 'buttons',
         resolved: false,
         seconds: null,
         lang: null,
         typed_fallback: false
      },
      { channel: 'app', seq: 2, level: 1, parsed: 'few', how: 'buttons', resolved: false, seconds: null, lang: null, typed_fallback: false }
   ]);
   const bad = world();
   appStep(bad, 1, 'fact:kept', { raw: '90k' });
   const b = await placeInterview(store(bad), 'ps1');
   assertEquals(b?.decision.route, 'person');
   assert(b?.decision.personWhy.at(-1)?.startsWith('Some answers could not be matched'));
   // No interview row: nothing happens.
   const none = world();
   none.l.iv = null;
   assertEquals(await placeInterview(store(none), 'ps1'), null);
});

Deno.test('classify step: only their own open row, only when the parser cannot read it, budget of four', async () => {
   const w = world();
   appStep(w, 1, 'fact:proof_own', { raw: 'yung galing sa hr namin nung isang linggo' });
   w.ai = { fact: 'proof_own', value: 'mine_recent', answered: true, off_topic: false, note: 'from HR last week' };
   assertEquals(await classifyStep(store(w), deps(w), 'someone-else', TOKEN, 1), { ok: false, error: 'not_found' });
   assertEquals(await classifyStep(store(w), deps(w), 'u1', 'b'.repeat(32), 1), { ok: false, error: 'not_found' });
   const out = await classifyStep(store(w), deps(w), 'u1', TOKEN, 1);
   assertEquals(out, { ok: true, ai: w.ai });
   assertEquals(w.classified, [{ fact: 'proof_own', answer: 'yung galing sa hr namin nung isang linggo' }]);
   assertEquals(w.budgets.classify, 3);
   // Asked again: the stored read comes back, no second call.
   await classifyStep(store(w), deps(w), 'u1', TOKEN, 1);
   assertEquals([w.classified.length, w.budgets.classify], [1, 3]);
   assertEquals(replay(w.l).state.facts.proof_own, {
      status: 'said',
      value: 'mine_recent',
      tries: 0,
      via: 'ai',
      partial: null,
      explicit: false
   });
   // The parser reads it: the AI is not called and no budget is used.
   const p = world();
   appStep(p, 1, 'fact:proof_own', { raw: 'oo akin yan' });
   assertEquals(await classifyStep(store(p), deps(p), 'u1', TOKEN, 1), { ok: true, ai: { failed: true } });
   assertEquals([p.classified.length, p.budgets.classify], [0, 4]);
   // Budget used up: failed, without a call.
   const e = world();
   e.budgets.classify = 0;
   appStep(e, 1, 'fact:proof_own', { raw: 'medyo mahirap sabihin eh' });
   assertEquals(await classifyStep(store(e), deps(e), 'u1', TOKEN, 1), { ok: true, ai: { failed: true } });
   assertEquals(e.classified.length, 0);
   // A tap has nothing to classify; a sent pre-screening takes nothing.
   const t = world();
   appStep(t, 1, 'fact:proof_own', { option_id: 'mine_recent' });
   assertEquals(await classifyStep(store(t), deps(t), 'u1', TOKEN, 1), { ok: false, error: 'no_step' });
   // Sent and already decided by the team: nothing more is taken.
   const sent = world({ status: 'graded', team_decision: 'good' });
   assertEquals(await classifyStep(store(sent), deps(sent), 'u1', TOKEN, 1), { ok: false, error: 'not_found' });
});

const VIDEO: VideoRead = {
   answers: true,
   lang: 'tl',
   seconds: 22,
   transcript: 'Kahera po ako…',
   english: 'Cashier at a grocery; paid by the store.\nSpeaks freely.',
   amounts: [],
   months: null,
   work: 'cashier',
   role: 'worker',
   pattern: 'd1530',
   people: null,
   tenure_months: null,
   pick: null,
   auth: { reading: true, prompted: false, lying_down: false, person_visible: true },
   show: null
};

Deno.test('video step: read once by the server; the phone gets no transcript and no authenticity flags', async () => {
   // Said ₱12k, proof ₱12k: the two lowest tiers get the recorded questions.
   const w = world({}, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill') }, { proof: read('proof', 12_000) });
   appStep(w, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, retakes: 1 });
   w.video = VIDEO;
   const out = await videoStep(store(w), deps(w), 'u1', TOKEN, 1);
   assertEquals(out.ok, true);
   assertEquals([out.read?.transcript, out.read?.english, out.read?.auth.reading, out.read?.work], ['', '', false, 'cashier']);
   assertEquals((w.l.steps[0].server as { read: VideoRead }).read.auth.reading, true);
   assertEquals(publicRead(null), null);
   // The server's replay uses the full read: the "reading from a screen" check reaches the decision.
   const d = (await placeInterview(store(w), 'ps1'))!.decision;
   assert(d.personWhy.includes('Reading from a screen on video'));
   assertEquals(w.budgets.video, 13);
   // Someone else's file, or a question that is not a recorded one: refused.
   const x = world({}, { ...ANSWERS, band: 'b10' }, { proof: read('proof', 12_000) });
   appStep(x, 1, 'video:v_work', { kind: 'video', video_path: `${'b'.repeat(32)}/interview-v_work-1.mp4` });
   assertEquals(await videoStep(store(x), deps(x), 'u1', TOKEN, 1), { ok: false, error: 'no_step' });
   const y = world();
   appStep(y, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4` });
   assertEquals(await videoStep(store(y), deps(y), 'u1', TOKEN, 1), { ok: false, error: 'not_asked' });
   // Gemini down: saved as not processed (the card then offers "Type it instead").
   const z = world({}, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill') }, { proof: read('proof', 12_000) });
   appStep(z, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4` });
   assertEquals(await videoStep(store(z), deps(z), 'u1', TOKEN, 1), { ok: true, read: null });
});

Deno.test('a photo sent in the interview counts as evidence only through the saved card answer and the server’s own read', () => {
   // No history on file: the interview asks for it. The phone says "photo_read"…
   const base: IntakeAnswers = { ...ANSWERS, band: 'b10', bill: file('bill') };
   const claim = world({}, base, { proof: read('proof', 12_000) });
   appStep(claim, 1, 'photo:history', { kind: 'photo', option_id: 'photo_read' });
   // …but with no saved card answer and no server read, the server still has no history.
   const r1 = replay(claim.l);
   assertEquals([r1.skipped, r1.ev.hasHistory], [0, false]);
   // With the card answer saved (what the screen does) and the server's own read, it is evidence.
   const real = world(
      {},
      { ...base, gcash: file('gcash') },
      {
         proof: read('proof', 12_000),
         gcash: { ...read('gcash', null), doc_type: 'ewallet_history', betting: { total_php: 3_200, count: 9 } }
      }
   );
   appStep(real, 1, 'photo:history', { kind: 'photo', option_id: 'photo_read' });
   const r2 = replay(real.l);
   assertEquals([r2.ev.hasHistory, r2.ev.bet?.total], [true, 3_200]);
});

Deno.test('a recorded answer to a follow-up: the pick is settled on the server, so phone and server agree', async () => {
   const w = world({}, { ...ANSWERS, work: 'sell', band: 'b20', sales: 22_000, gcash: file('gcash'), bill: file('bill') }, {});
   const first = replay(w.l);
   assertEquals(first.state.contras.sales_vs_keep, undefined);
   appStep(w, 1, 'follow:sales_vs_keep', { kind: 'follow', video_path: `${TOKEN}/interview-sales_vs_keep-1.mp4` });
   // Gemini gives no pick, only words: "that is my sales".
   w.video = {
      ...VIDEO,
      pick: null,
      transcript: 'Benta ko po yan, hindi pa bawas ang puhunan.',
      english: 'Says the figure is her sales, before costs.\nSpeaks freely.'
   };
   const out = await videoStep(store(w), deps(w), 'u1', TOKEN, 1);
   assertEquals([out.read?.pick, out.read?.transcript, out.read?.english], ['sales', '', '']);
   // The server's replay (full read) and the phone's (public read) reach the same state.
   const server = replay(w.l).state;
   const phone = replay({ ...w.l, steps: w.l.steps.map((s) => ({ ...s, server: { read: out.read } })) }).state;
   assertEquals(server.contras.sales_vs_keep?.status, 'resolved');
   assertEquals(phone.contras, server.contras);
   assertEquals(phone.facts, server.facts);
});

Deno.test('follow-up wording: the 3.8 card keeps its fixed text; others may be re-worded while the budget lasts', async () => {
   const gap = world({}, { ...ANSWERS, band: 'b25', gcash: file('gcash'), bill: file('bill') }, { proof: read('proof', 11_773) });
   const g = await followWording(store(gap), deps(gap), 'u1', TOKEN, 'en');
   assertEquals([g.source, g.question], ['fallback', 'Your proof shows about ₱11,773 a month. You told us ₱25,000. Help us understand.']);
   assertEquals(gap.budgets.follow, 3);
   const none = world();
   assertEquals(await followWording(store(none), deps(none), 'u1', TOKEN, 'en'), { ok: false, error: 'no_follow' });
});

Deno.test('finish: the phone is told only that it is saved', async () => {
   const w = world();
   appStep(w, 1, 'fact:proof_own', { option_id: 'mine_recent' });
   assertEquals(await finishInterview(store(w), deps(w), 'u1', TOKEN), { ok: true });
   assertEquals(w.placed.length, 1);
   assertEquals(await finishInterview(store(w), deps(w), 'someone-else', TOKEN), { ok: false });
});

Deno.test('Messenger: numbered quick replies, typed answers, the summary under the card at the end', async () => {
   const w = world({ status: 'graded' });
   assertEquals(await startFollowup(store(w), deps(w), 'ps1', CARD), true);
   assertEquals(w.sent[0], {
      psid: 'psid1',
      text: '(1 of about 2) Is the proof you sent yours, from the last 2 months?\n\n1. Yes, mine and recent\n2. It’s mine but older\n3. It belongs to someone else',
      quickReplies: ['1', '2', '3']
   });
   assert(w.team[0].text.startsWith('🗣 Income interview: asking on Messenger'));
   assertEquals(w.l.iv?.messenger?.active, true);
   // Starting twice does not ask twice.
   assertEquals(await startFollowup(store(w), deps(w), 'ps1', CARD), true);
   assertEquals(w.sent.length, 1);
   // A quick-reply tap comes back as the number.
   w.now += 60_000;
   assertEquals(await handleMessage(store(w), deps(w), 'u1', 'psid1', '1'), true);
   assertEquals([w.l.steps[0].option_id, w.l.steps[0].raw], ['mine_recent', null]);
   assertEquals(w.l.steps[0].ms, 60_000);
   assert(w.sent[1].text.includes('Who else lives on this money?'));
   // A typed answer in Taglish.
   w.now += 30_000;
   assertEquals(await handleMessage(store(w), deps(w), 'u1', 'psid1', 'asawa ko at 1 anak'), true);
   assertEquals(w.sent[2].text, 'Thank you. That’s all we need for now.');
   assertEquals(w.l.iv?.messenger?.active, false);
   const d = w.placed.at(-1)!;
   assertEquals(
      [d.finished, d.result.route, d.result.facts.proof_own.value, d.result.facts.household.value],
      [true, 'auto_ok', 'mine_recent', 'few']
   );
   assertEquals(
      d.steps.map((s) => (s as { how: string }).how),
      ['buttons', 'parser']
   );
   const summary = w.team.at(-1)!;
   assertEquals([summary.chat, summary.replyTo], [-100, 7]);
   assert(summary.text.startsWith('🗣 Income interview: tier 4 GROWTH (proven)'));
   assert(summary.text.includes('📊 rank '));
   // The applicant was never sent a tier, a score or a bar.
   for (const m of w.sent) assert(!/tier|GROWTH|rank|score|\bbar\b/i.test(m.text), m.text);
   // Finished: a later message is not ours.
   assertEquals(await handleMessage(store(w), deps(w), 'u1', 'psid1', 'hello'), false);
});

Deno.test('Messenger: an unreadable reply gets the simpler wording, then buttons only; the AI budget is the same four', async () => {
   const w = world({ status: 'graded' });
   await startFollowup(store(w), deps(w), 'ps1', CARD);
   await handleMessage(store(w), deps(w), 'u1', 'psid1', 'medyo mahirap sabihin eh');
   assertEquals(w.classified.length, 1);
   assert(w.sent[1].text.includes('Whose name is on that paper?'));
   await handleMessage(store(w), deps(w), 'u1', 'psid1', 'basta');
   assert(w.sent[2].text.includes('Tap one about the proof you sent.'));
   assertEquals(w.sent[2].quickReplies, ['1', '2', '3', '4']);
   await handleMessage(store(w), deps(w), 'u1', 'psid1', '4');
   assert(w.sent[3].text.includes('Who else lives on this money?'));
   for (let i = 0; i < 12 && w.l.iv?.messenger?.active; i += 1)
      await handleMessage(store(w), deps(w), 'u1', 'psid1', 'medyo mahirap sabihin eh');
   assertEquals(w.l.iv?.messenger?.active, false);
   assertEquals(w.budgets.classify, 0);
   assert(w.l.steps.length <= 8);
   // What they would not give is recorded as not given (the proven payslip and the cards still stand).
   const res = w.placed.at(-1)!.result;
   assertEquals([res.facts.proof_own.status, res.facts.household.status, res.facts.kept.status], ['not_given', 'not_given', 'proven']);
});

Deno.test('Messenger: after a long silence the open question is sent again and no try is used', async () => {
   const w = world({ status: 'graded' });
   await startFollowup(store(w), deps(w), 'ps1', CARD);
   w.now += RESUME_GAP_MS + 60_000;
   assertEquals(await handleMessage(store(w), deps(w), 'u1', 'psid1', 'hello po good morning'), true);
   assertEquals(w.l.steps.length, 0);
   assertEquals(w.classified.length, 0);
   assert(w.sent[1].text.startsWith('Welcome back. Let’s pick up where we stopped.\n\n(1 of about 2) Is the proof you sent yours'));
   // A real answer after the silence is simply taken.
   w.now += RESUME_GAP_MS + 60_000;
   await handleMessage(store(w), deps(w), 'u1', 'psid1', 'oo akin yan');
   assertEquals(w.l.steps.length, 1);
   assert(w.sent[2].text.includes('Who else lives on this money?'));
});

Deno.test('Messenger: yields to the team, to a decision, to the switch, and to a closed window', async () => {
   const w = world({ status: 'graded' });
   await startFollowup(store(w), deps(w), 'ps1', CARD);
   w.stepIn = true;
   assertEquals(await handleMessage(store(w), deps(w), 'u1', 'psid1', '1'), false);
   w.stepIn = false;
   w.l.ps.team_decision = 'good';
   assertEquals(await handleMessage(store(w), deps(w), 'u1', 'psid1', '1'), false);
   assertEquals(await handleMessage(store(w), deps(w), 'someone-else', 'psid9', '1'), false);
   // Switch off and never stamped: the usual "Ask more" goes on.
   const off = world({ status: 'graded' });
   off.on = false;
   off.l.iv = null;
   assertEquals(await startFollowup(store(off), deps(off), 'ps1', CARD), false);
   assertEquals(off.sent.length, 0);
   // No Messenger, not an income-questions row, already decided, nothing left to ask, or the send fails.
   const noPsid = world({ status: 'graded' });
   noPsid.l.contact = { psid: null, lang: 'en' };
   assertEquals(await startFollowup(store(noPsid), deps(noPsid), 'ps1', CARD), false);
   const notIntake = world({ status: 'graded', intake_flow: false });
   assertEquals(await startFollowup(store(notIntake), deps(notIntake), 'ps1', CARD), false);
   const decided = world({ status: 'graded', team_decision: 'not_fit' });
   assertEquals(await startFollowup(store(decided), deps(decided), 'ps1', CARD), false);
   const done = world({ status: 'graded' }, { ...ANSWERS, people: 'few' }, READS);
   done.l.extra = { own: true, recent: true };
   assertEquals(await startFollowup(store(done), deps(done), 'ps1', CARD), false);
   const closed = world({ status: 'graded' });
   closed.sendOk = false;
   assertEquals(await startFollowup(store(closed), deps(closed), 'ps1', CARD), false);
   assertEquals(closed.l.iv?.messenger?.active ?? false, false);
});

Deno.test('Messenger: a recorded answer or a photo goes out as a link back to the app card and uses no question until answered there', async () => {
   const w = world({ status: 'graded' }, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill'), people: 'few' }, { proof: read('proof', 12_000) });
   w.l.extra = { own: true, recent: true };
   await startFollowup(store(w), deps(w), 'ps1', CARD);
   assertEquals(w.sent[0].text, `Tell us about a normal work day: what you do and who pays you.\n\nThis one is a short video answer. Tap to record it in the app: https://example.test/screen-interview/${TOKEN}`);
   assertEquals(w.sent[0].quickReplies, undefined);
   // Typing in the chat does not answer it and does not use a question: the link comes again.
   await handleMessage(store(w), deps(w), 'u1', 'psid1', 'kahera po ako sa grocery');
   assertEquals([w.l.steps.length, w.sent.length, replay(w.l).state.asked], [0, 2, 0]);
   assert(w.sent[1].text.includes('/screen-interview/'));
   // They record it in the app (a step saved there, read by the server): the chat moves on to the next question.
   appStep(w, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, server: { read: VIDEO } });
   await handleMessage(store(w), deps(w), 'u1', 'psid1', 'done na po');
   assert(w.sent[2].text.startsWith('How and when do you get paid?'), w.sent[2].text);
   // A photo ask is a link too.
   const p = world({ status: 'graded' }, { ...ANSWERS, band: 'b10', people: 'few' }, { proof: read('proof', 12_000) });
   p.l.extra = { own: true, recent: true };
   await startFollowup(store(p), deps(p), 'ps1', CARD);
   assert(p.sent[0].text.startsWith('Send screenshots of your GCash or bank history for the last 30 days.'));
   assert(p.sent[0].text.includes('Tap to add it in the app: https://example.test/screen-interview/'));
});

Deno.test('Messenger: finishing in the app after a link closes the follow-up and posts the summary under the card', async () => {
   const w = world({ status: 'graded' });
   await startFollowup(store(w), deps(w), 'ps1', CARD);
   appStep(w, 1, 'fact:proof_own', { option_id: 'mine_recent' });
   appStep(w, 2, 'fact:household', { option_id: 'few' });
   assertEquals(await finishInterview(store(w), deps(w), 'u1', TOKEN), { ok: true });
   assertEquals(w.l.iv?.messenger?.active, false);
   assert(w.team.at(-1)!.text.startsWith('🗣 Income interview: tier 4 GROWTH (proven)'));
});

Deno.test('Messenger: a follow-up is worded by the AI from the validated template; numbers pick from OUR numbering', async () => {
   // Sells, says ₱20,000+ kept on sales of ₱22,000: the sales-vs-keep follow-up.
   const w = world({ status: 'graded' }, { ...ANSWERS, work: 'sell', band: 'b20', sales: 22_000, gcash: file('gcash'), bill: file('bill'), proof: { files: [], skipped: true } }, {});
   await startFollowup(store(w), deps(w), 'ps1', CARD);
   const first = w.sent[0];
   assert(first.text.includes('AI: You said sales of ₱22,000 and that you keep ₱20,000.'), first.text);
   assertEquals(w.budgets.follow, 2);
   assertEquals(w.l.iv?.messenger?.opts, ['sales', 'keep', 'unsure']);
   await handleMessage(store(w), deps(w), 'u1', 'psid1', '1');
   assertEquals([w.l.steps[0].option_id, w.l.steps[0].raw], ['sales', null]);
   assertEquals(replay(w.l).state.contras.sales_vs_keep?.status, 'resolved');
   // The 3.8 card keeps its fixed wording and never uses the AI.
   const gap = world({ status: 'graded' }, { ...ANSWERS, band: 'b25', gcash: file('gcash'), bill: file('bill') }, { proof: read('proof', 11_773) });
   await startFollowup(store(gap), deps(gap), 'ps1', CARD);
   assert(gap.sent[0].text.includes('Your proof shows about ₱11,773 a month. You told us ₱25,000. Help us understand.'));
   assertEquals(gap.budgets.follow, 3);
});

Deno.test('the team card gate: summary under the card; says whether an automatic ✅ may go on', async () => {
   // Clean and complete: nothing is asked, nothing stops the usual automatic ✅.
   const ok = world({ status: 'graded' }, { ...ANSWERS, people: 'few' }, READS);
   ok.l.extra = { own: true, recent: true };
   assertEquals(await interviewGate(store(ok), deps(ok), 'ps1', CARD), false);
   assertEquals(ok.team.length, 1);
   assert(ok.team[0].text.includes('✅ Nothing from the interview stops an automatic ✅'));
   assertEquals(ok.sent.length, 0);
   // Questions still open: they go out on Messenger and the automatic ✅ waits.
   const open = world({ status: 'graded' });
   assertEquals(await interviewGate(store(open), deps(open), 'ps1', CARD), true);
   assertEquals(open.sent.length, 1);
   assert(open.team.at(-1)!.text.includes('Still asking on Messenger'));
   // A person decides: blocked, with the reason on the card.
   const held = world(
      { status: 'graded' },
      { ...ANSWERS, band: 'b25', people: 'few', mismatch: { v: 'cash' } },
      { proof: read('proof', 11_773) }
   );
   held.l.extra = { own: true, recent: true, hasHistory: true, hasBill: true };
   held.l.contact = { psid: null, lang: 'en' };
   assertEquals(await interviewGate(store(held), deps(held), 'ps1', CARD), true);
   assert(
      held.team[0].text.includes('⏸ A person decides: Said at least twice what the proof shows (₱25,000 vs ₱11,773)'),
      held.team[0].text
   );
   // No interview on this pre-screening: nothing is posted and nothing changes.
   const none = world({ status: 'graded' });
   none.l.iv = null;
   assertEquals(await interviewGate(store(none), deps(none), 'ps1', CARD), false);
   assertEquals(none.team.length, 0);
});

Deno.test('a Messenger question: numbered, with quick replies, in their language', () => {
   const q = {
      done: false as const,
      id: 'fact:debts',
      kind: 'fact' as const,
      fact: 'debts' as const,
      video: null,
      contra: null,
      photo: null,
      level: 1 as const,
      mode: 'tap' as const,
      text: 'May binabayaran ka bang utang kada buwan?',
      sub: null,
      options: [
         { id: 'd0', label: 'Walang utang' },
         { id: 'd1', label: 'Meron' }
      ],
      allowType: true,
      allowVideo: false,
      allowPhoto: false,
      maxSeconds: null,
      last: false,
      progress: { n: 2, of: 5 },
      template: null
   };
   assertEquals(messengerQuestion(q, null, 'fil'), {
      text: '(2 sa mga 5) May binabayaran ka bang utang kada buwan?\n\n1. Walang utang\n2. Meron',
      quickReplies: ['1', '2']
   });
});
