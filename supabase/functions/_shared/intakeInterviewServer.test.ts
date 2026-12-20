import { assert, assertEquals } from 'jsr:@std/assert@1';

import { hearSound } from './hearGate.ts';
import type { IntakeAnswers, IntakeReads } from './intakeCards.ts';
import { type AiRead, type InterviewState, type VideoRead } from './intakeInterview.ts';
import { noWords } from './intakeInterviewAi.ts';
import { COULDNT_RECORD, type Decision, DEFAULT_BARS } from './intakeInterviewDecide.ts';
import {
   classifyStep,
   type Deps,
   explained,
   finishInterview,
   followWording,
   handleMessage,
   interviewGate,
   interviewSoundPath,
   type Loaded,
   messengerQuestion,
   type MessengerState,
   NOT_HEARD_VIDEO,
   placeInterview,
   publicRead,
   replay,
   RESUME_GAP_MS,
   soundAsk,
   startFollowup,
   type StepRow,
   type Store,
   videoAttempts,
   videoStep,
   aiMissed
} from './intakeInterviewServer.ts';
import { MESSENGER_VIDEO_WAIT_MS, messengerVideo, messengerVideoStrings, waitVideo } from './intakeInterviewServer.ts';
// ── help rounds, end to end through the server turn ─────────────────────────────────────────────────
import { helpNudge as nudge, helpTurn as turn } from './intakeInterviewServer.ts';
import { hasBannedWord } from './intakeInterviewSignals.ts';
import { hearCheckOn } from './intakeInterviewWire.ts';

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
   windowOpen: boolean;
   fetched?: boolean;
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
   sendOk: true,
   windowOpen: true
});
const store = (w: World): Store => ({
   settings: () => Promise.resolve({ on: w.on, bars: DEFAULT_BARS }),
   byId: (id) => Promise.resolve(id === w.l.ps.id ? structuredClone(w.l) : null),
   ownOpen: (userId, token) =>
      Promise.resolve(
         userId === w.l.ps.user_id && token === w.l.ps.token && ['open', 'sent', 'graded'].includes(w.l.ps.status)
            ? structuredClone(w.l)
            : null
      ),
   activeForUser: (userId) => Promise.resolve(userId === w.l.ps.user_id && w.l.iv?.messenger?.active ? structuredClone(w.l) : null),
   waitingForUser: (userId) => Promise.resolve(userId === w.l.ps.user_id && w.l.iv?.messenger?.wait_video ? structuredClone(w.l) : null),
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
   place: (_id, state, result, steps, finished, help) => {
      w.placed.push({ state, result, steps, finished });
      if (w.l.iv) w.l.iv = { ...w.l.iv, state, result, ...(help ? { help } : {}) };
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
   readVideo: () => Promise.resolve({ read: w.video, fail: w.video ? null : 'down' }),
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
   resumeUrl: (token) => `https://example.test/screen-interview/${token}`,
   guideUrl: (token, lang) => `https://example.test/guide/history/${token}${lang === 'fil' ? '?lang=fil' : ''}`,
   windowOpen: () => Promise.resolve(w.windowOpen),
   fetchVideo: (url) =>
      Promise.resolve(w.fetched === false || !url.startsWith('https://') ? null : { bytes: new Uint8Array(2048), mime: 'video/mp4' }),
   putClip: (token, video) => Promise.resolve(`${token}/interview-${video}-mv1.mp4`),
   saveAppStep: (_token, st) => {
      appStep(w, st.seq, st.qid, { kind: st.kind, video_path: st.videoPath, retakes: 0, created_at: new Date(w.now).toISOString() });
      return Promise.resolve(true);
   }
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

Deno.test('video step: the retake limit (2 recordings per video question) is enforced on the server too', async () => {
   const mk = () => world({}, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill') }, { proof: read('proof', 12_000) });
   // One retake (2 recordings): read as usual.
   const ok = mk();
   appStep(ok, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, retakes: 1 });
   ok.video = VIDEO;
   assertEquals((await videoStep(store(ok), deps(ok), 'u1', TOKEN, 1)).read?.work, 'cashier');
   // Two retakes (3 recordings) from a phone that ignored the limit: not read, no AI budget used.
   const over = mk();
   appStep(over, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, retakes: 2 });
   over.video = VIDEO;
   assertEquals(await videoStep(store(over), deps(over), 'u1', TOKEN, 1), { ok: true, read: null });
   assertEquals([over.budgets.video, (over.l.steps[0].server as { refused?: string }).refused], [14, 'retake_limit']);
   // A failed first recording + a second one with a retake = 3: refused as well.
   const again = mk();
   appStep(again, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, server: { read: null } });
   appStep(again, 2, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-2.mp4`, retakes: 1 });
   again.video = VIDEO;
   assertEquals(await videoStep(store(again), deps(again), 'u1', TOKEN, 2), { ok: true, read: null });
   assertEquals(videoAttempts(again.l.steps, again.l.steps[1]), 3);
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

Deno.test('video step: the sound check (speech AI on the sound file) asks to record again, also when the video AI is down', async () => {
   const mk = () => world({}, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill') }, { proof: read('proof', 12_000) });
   const gate =
      (words: string, seen: string[] = [], wav: Uint8Array | null = new Uint8Array([1])) =>
      (path: string) => (
         seen.push(path),
         hearSound({ sound: () => Promise.resolve(wav), hear: () => Promise.resolve(words), reads: () => Promise.resolve(null) }, path, null)
      );
   const CLEAR = 'Cashier po ako sa isang grocery, sahod ko every 15 and 30.';
   assertEquals(interviewSoundPath(`${TOKEN}/interview-v_work-1.mp4`), `${TOKEN}/interview-v_work-1.wav`);
   assertEquals([soundAsk(null, 0), soundAsk({ verdict: 'ok', why: 'speech', words: 'a' }, 0)], [null, null]);
   assertEquals(
      [soundAsk({ verdict: 'hard', why: 'few_words', words: 'a' }, 0), soundAsk({ verdict: 'hard', why: 'few_words', words: 'a' }, 1)],
      ['hard', null]
   );
   assertEquals(soundAsk({ verdict: 'none', why: 'no_words', words: '' }, 1), 'none');

   // The video AI is down (as since 2026-12-17) and the sound file has no words: "record again", not "type instead".
   const down = mk();
   const seen: string[] = [];
   appStep(down, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4` });
   const first = await videoStep(store(down), deps(down), 'u1', TOKEN, 1, true, gate('', seen));
   assertEquals([first.read?.heard, first.read?.why, first.read?.answers], [false, 'none', false]);
   assertEquals(seen, [`${TOKEN}/interview-v_work-1.wav`]);
   const kept = down.l.steps[0].server as { read: VideoRead; fail?: string; sound?: { verdict: string } };
   assertEquals([kept.read.english, kept.fail, kept.sound?.verdict], ['Sound check: no words heard.', 'down', 'none']);
   assertEquals(replay(down.l).state.vids.v_work?.unheard, 1);

   // They record again, clearly, and the video AI is still down: not read. The engine then asks them to type; the
   // page words that as "type your answer too" (never "I still can't hear you"), and the retry job reads it later.
   appStep(down, 2, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-2.mp4` });
   assertEquals(await videoStep(store(down), deps(down), 'u1', TOKEN, 2, true, gate(CLEAR)), { ok: true, read: null });
   const again = down.l.steps[1].server as { read: null; fail?: string; sound?: { verdict: string } };
   assertEquals([again.read, again.fail, again.sound?.verdict, aiMissed(down.l.steps[1]), aiMissed(down.l.steps[0])], [null, 'down', 'ok', true, false]);
   assertEquals([replay(down.l).state.vids.v_work?.typeOnly, replay(down.l).state.vids.v_work?.unheard], [true, 1]);

   // The video AI wrote words down, the speech AI could not make any out: asked once ("not clearly").
   const hard = mk();
   appStep(hard, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4` });
   hard.video = VIDEO;
   const h = await videoStep(store(hard), deps(hard), 'u1', TOKEN, 1, true, gate('Cain reaganas, meigis asers o, sersers dot o no.'));
   assertEquals([h.read?.heard, h.read?.why], [false, 'hard']);
   // The second recording there is unclear again: kept, as the video AI read it.
   appStep(hard, 2, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-2.mp4` });
   const h2 = await videoStep(store(hard), deps(hard), 'u1', TOKEN, 2, true, gate('Cain reaganas, meigis asers o, sersers dot o no.'));
   assertEquals([h2.read?.heard, h2.read?.work], [undefined, 'cashier']);
   assertEquals((hard.l.steps[1].server as { sound?: { verdict: string } }).sound?.verdict, 'hard');

   // Clear words: nothing changes. No sound file, an old page (no `hears`), or no check: nothing changes either.
   for (const [hears, g] of [
      [true, gate(CLEAR)],
      [true, gate('', [], null)],
      [false, gate('')],
      [true, null]
   ] as const) {
      const w = mk();
      appStep(w, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4` });
      w.video = VIDEO;
      const out = await videoStep(store(w), deps(w), 'u1', TOKEN, 1, hears, g);
      assertEquals([out.read?.heard, out.read?.work], [undefined, 'cashier']);
   }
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
   assertEquals([g.source, g.question], ['fallback', 'Your proof shows about ₱11,773 a month. You told us ₱25,001. Help us understand.']);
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

Deno.test(
   'Messenger: a recorded answer or a photo goes out as a link back to the app card and uses no question until answered there',
   async () => {
      const w = world(
         { status: 'graded' },
         { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill'), people: 'few' },
         { proof: read('proof', 12_000) }
      );
      w.l.extra = { own: true, recent: true };
      await startFollowup(store(w), deps(w), 'ps1', CARD);
      assertEquals(
         w.sent[0].text,
         `Tell us about a normal work day: what you do and who pays you.\n\nThis one is a short video answer. Tap to record it in the app: https://example.test/screen-interview/${TOKEN}`
      );
      assertEquals(w.sent[0].quickReplies, undefined);
      // Typing in the chat does not answer it and does not use a question: the ask is NOT repeated, the link comes
      // with "reply here and our team will help".
      await handleMessage(store(w), deps(w), 'u1', 'psid1', 'kahera po ako sa grocery');
      assertEquals([w.l.steps.length, w.sent.length, replay(w.l).state.asked], [0, 2, 0]);
      assert(w.sent[1].text.startsWith('Tap this link to do it in the app 👉 https://example.test/screen-interview/'), w.sent[1].text);
      assert(!w.sent[1].text.includes('Tell us about a normal work day'));
      // The message after that goes on to the team (a ticket).
      assertEquals(await handleMessage(store(w), deps(w), 'u1', 'psid1', 'hindi ko ma-send sa app'), false);
      assertEquals(w.sent.length, 2);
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
      // Asked once; a message after it gets the step-by-step guide, not the ask again; the next one is the team's.
      assertEquals(await handleMessage(store(p), deps(p), 'u1', 'psid1', 'I cant send gcash transactions'), true);
      assertEquals(
         p.sent[1].text,
         `Not sure how? Here is a step-by-step guide 👉 https://example.test/guide/history/${TOKEN}\n\nStill stuck? Reply here and our team will help.`
      );
      assertEquals(await handleMessage(store(p), deps(p), 'u1', 'psid1', 'still cant'), false);
      assertEquals(p.sent.length, 2);
      // A history the statement step already read (the card closed with no file, "sent another way") is not asked for again.
      const had = world(
         { status: 'graded' },
         { ...ANSWERS, band: 'b10', people: 'few', gcash: { files: [], skipped: true } },
         { proof: read('proof', 12_000), gcash: { ...read('gcash', 12_000), statement: true } }
      );
      had.l.extra = { own: true, recent: true };
      await startFollowup(store(had), deps(had), 'ps1', CARD);
      assert(!had.sent.some((x) => x.text.startsWith('Send screenshots of your GCash')), had.sent[0]?.text);
      // ...and it counts as given (the team card no longer lists the history as missing).
      assertEquals([replay(had.l).ev.hasHistory, replay(p.l).ev.hasHistory], [true, false]);
   }
);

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
   // Sells, says ₱20,000+ kept on sales of ₱22,000: the sales-vs-keep follow-up (the least in "₱20,001 – 25,000" is ₱20,001).
   const w = world(
      { status: 'graded' },
      {
         ...ANSWERS,
         work: 'sell',
         band: 'b20',
         sales: 22_000,
         gcash: file('gcash'),
         bill: file('bill'),
         proof: { files: [], skipped: true }
      },
      {}
   );
   await startFollowup(store(w), deps(w), 'ps1', CARD);
   const first = w.sent[0];
   assert(first.text.includes('AI: You said sales of ₱22,000 and that you keep ₱20,001.'), first.text);
   assertEquals(w.budgets.follow, 2);
   assertEquals(w.l.iv?.messenger?.opts, ['sales', 'keep', 'unsure']);
   await handleMessage(store(w), deps(w), 'u1', 'psid1', '1');
   assertEquals([w.l.steps[0].option_id, w.l.steps[0].raw], ['sales', null]);
   assertEquals(replay(w.l).state.contras.sales_vs_keep?.status, 'resolved');
   // The 3.8 card keeps its fixed wording and never uses the AI.
   const gap = world(
      { status: 'graded' },
      { ...ANSWERS, band: 'b25', gcash: file('gcash'), bill: file('bill') },
      { proof: read('proof', 11_773) }
   );
   await startFollowup(store(gap), deps(gap), 'ps1', CARD);
   assert(gap.sent[0].text.includes('Your proof shows about ₱11,773 a month. You told us ₱25,001. Help us understand.'));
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
      held.team[0].text.includes('⏸ A person decides: Said at least twice what the proof shows (₱25,001 vs ₱11,773)'),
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

/** ₱11,000 proven, every question answered, but no history and no bill on file: below the 10–12k bar only for the proofs. */
const helpWorld = () => {
   const w = world({ status: 'graded' }, { ...ANSWERS, band: 'b10', people: 'few' }, { proof: read('proof', 11_000) });
   w.l.extra = { own: true, recent: true };
   w.l.steps = [];
   appStep(w, 1, 'photo:history', { kind: 'photo', option_id: 'none' });
   appStep(w, 2, 'photo:bill', { kind: 'photo', option_id: 'none' });
   for (const [i, v] of (['v_work', 'v_pay', 'v_costs', 'v_show'] as const).entries())
      appStep(w, 3 + i, `video:${v}`, {
         kind: 'video',
         video_path: `${TOKEN}/interview-${v}-1.mp4`,
         server: {
            read: {
               ...VIDEO,
               auth: { ...VIDEO.auth, reading: false },
               pattern: 'd1530',
               work: 'cashier',
               show: v === 'v_show' ? { visible: 'office', matches: true } : null
            }
         }
      });
   w.l.iv = {
      ...w.l.iv!,
      messenger: { active: false, card: CARD, lang: 'en', asked_at: null, qid: null, started_at: new Date(T0).toISOString() }
   };
   return w;
};
const give = (w: World, card: 'gcash' | 'bill') => {
   w.l.ps.answers = { ...w.l.ps.answers, [card]: file(card) };
   w.l.ps.reads = { ...w.l.ps.reads, [card]: read(card, null) };
};

Deno.test('help rounds: one ask, an alternative when they cannot, re-scored from the server’s evidence, over the bar', async () => {
   const w = helpWorld();
   const first = await turn(store(w), deps(w), 'u1', TOKEN, 'en', null);
   assert(first.ok && !first.done);
   if (!first.ok || first.done) return;
   assertEquals([first.item, first.alt, first.card, first.multiple, first.round], ['history', null, 'gcash', true, 1]);
   assertEquals(
      first.text,
      'One more thing would help: screenshots of your GCash history for the whole last month (scroll down and send every screen, not just 1 or 2).'
   );
   assert(!/score|bar|\d+\s*\/\s*\d+/i.test(JSON.stringify(first)));
   const alt = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'history', result: 'cant' });
   assert(alt.ok && !alt.done && alt.alt === 'passbook' && alt.text.startsWith('No e-wallet history? That’s okay.'));
   give(w, 'gcash');
   const bill = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'history', result: 'given' });
   assert(bill.ok && !bill.done && bill.item === 'bill' && bill.round === 2);
   give(w, 'bill');
   const end = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'bill', result: 'given' });
   assertEquals(end, { ok: true, done: true, outcome: 'passed', text: 'Thank you. That’s all we need for now.', link: null });
   assertEquals(
      w.l.iv?.help?.log.map((x) => [x.item, x.alt, x.result, x.lifted]),
      [
         ['history', null, 'cant', false],
         ['history', 'passbook', 'given', false],
         ['bill', null, 'given', true]
      ]
   );
   assert(w.team.at(-1)!.text.includes('lifted over the bar'));
   assertEquals(w.placed.at(-1)!.result.bar.passes, true);
});

Deno.test('help rounds: cannot provide anything → a kind "not now" with what would help and the date, stored', async () => {
   const w = helpWorld();
   let r = await turn(store(w), deps(w), 'u1', TOKEN, 'en', null);
   const asked: string[] = [];
   for (let i = 0; i < 10 && r.ok && !r.done; i += 1) {
      asked.push(`${r.item}${r.alt ? '*' : ''}`);
      r = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: r.item, result: 'cant' });
   }
   assertEquals(asked, ['history', 'history*', 'bill', 'bill*']);
   assert(r.ok && r.done && r.outcome === 'not_now');
   if (r.ok && r.done)
      assertEquals(
         r.text,
         'Thank you for trying. It’s a “not now” for this time. What would help next time: your e-wallet or bank history for a full month, one bill at home. You can try again from 2026-12-30.'
      );
   assertEquals([w.l.iv?.help?.closed, (w.l.iv?.help as { retry_on?: string }).retry_on], ['not_now', '2026-12-30']);
   // The card words "what would help" itself (item keys, no score); the server's sentence is for Messenger / the team.
   if (r.ok && r.done) assertEquals([r.retry_on, r.would], ['2026-12-30', ['history', 'bill']]);
   assert(w.team.at(-1)!.text.includes('Not now — would change it'));
});

Deno.test(
   'help rounds: a major flag gets none; "later" keeps the ask and gives the link; one nudge per round inside the window',
   async () => {
      const major = helpWorld();
      major.l.extra = { ...major.l.extra, linkedDocument: true };
      assertEquals(await turn(store(major), deps(major), 'u1', TOKEN, 'en', null), {
         ok: true,
         done: true,
         outcome: 'major',
         text: null,
         link: null
      });
      const w = helpWorld();
      await turn(store(w), deps(w), 'u1', TOKEN, 'en', null);
      const later = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'history', result: 'later' });
      assertEquals(later, {
         ok: true,
         done: true,
         outcome: 'nothing_fixable',
         text: null,
         link: `https://example.test/screen-interview/${TOKEN}`
      });
      const again = await turn(store(w), deps(w), 'u1', TOKEN, 'en', null);
      assert(again.ok && !again.done && again.item === 'history' && again.alt === null);
      // No ask answered yet: no nudge. After one, a nudge goes out once for that round, and only inside the window.
      assertEquals(await nudge(store(w), deps(w), 'ps1'), false);
      await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'history', result: 'cant' });
      w.windowOpen = false;
      assertEquals(await nudge(store(w), deps(w), 'ps1'), false);
      w.windowOpen = true;
      assertEquals(await nudge(store(w), deps(w), 'ps1'), true);
      // Always true, even when another round follows; then the link.
      assertEquals(w.sent.at(-1)!.text, `One more thing would help.\nhttps://example.test/screen-interview/${TOKEN}`);
      assertEquals(await nudge(store(w), deps(w), 'ps1'), false);
      // Taglish (draft, needs a native check).
      const fil = helpWorld();
      fil.l.contact = { psid: 'psid1', lang: 'fil' };
      await turn(store(fil), deps(fil), 'u1', TOKEN, 'fil', null);
      await turn(store(fil), deps(fil), 'u1', TOKEN, 'fil', { item: 'history', result: 'cant' });
      assertEquals(await nudge(store(fil), deps(fil), 'ps1'), true);
      assertEquals(fil.sent.at(-1)!.text, `Isa pang makakatulong.\nhttps://example.test/screen-interview/${TOKEN}`);
      assert(!/done|tapos/i.test(fil.sent.at(-1)!.text + w.sent.at(-1)!.text));
      // Someone else cannot take a turn on this link.
      assertEquals(await turn(store(w), deps(w), 'someone-else', TOKEN, 'en', null), { ok: false, error: 'not_found' });
   }
);

/** ₱11,000 proven, every proof on file, but two minor flags (a bill late under 2 months, one lending app not late) where the band allows one. */
const flagWorld = () => {
   const w = helpWorld();
   w.l.ps.answers = {
      ...w.l.ps.answers,
      late: { v: 'little', amount: 800 },
      debts: { has: 'yes', who: ['app'], monthly: 1000, late: 'no' }
   };
   give(w, 'gcash');
   give(w, 'bill');
   return w;
};
const helpStep = (w: World, seq: number, item: string, x: Partial<StepRow>) => appStep(w, seq, `help:${item}`, { kind: 'help', ...x });

Deno.test(
   'help rounds: "bill late under 2 months" explained in words is saved for the team but still counts; a picture then clears the other flag',
   async () => {
      const w = flagWorld();
      assertEquals((await placeInterview(store(w), 'ps1'))!.decision.minorFlags, [
         'a bill late under 2 months',
         'one lending app, not late'
      ]);
      const first = await turn(store(w), deps(w), 'u1', TOKEN, 'en', null);
      assert(first.ok && !first.done);
      if (!first.ok || first.done) return;
      assertEquals([first.item, first.alt, first.card, first.explain, first.seq], ['late_bill', null, 'extra', true, 101]);
      assertEquals(first.text, 'This helps us say yes: a photo that shows your late bill is now paid.');
      // "Given" with nothing saved: not counted, the same ask comes back.
      const nothing = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'late_bill', result: 'given' });
      assert(nothing.ok && !nothing.done && nothing.item === 'late_bill' && nothing.seq === 101);
      assertEquals(w.l.iv?.help?.asks ?? 0, 0);
      // Too short to be an explanation: still not counted.
      helpStep(w, 101, 'late_bill', { raw: 'ok' });
      assert((await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'late_bill', result: 'given' })).ok);
      assertEquals(w.l.iv?.help?.asks ?? 0, 0);
      // A typed explanation: saved, counted as given (not asked again), shown to the team — but the flag still counts.
      w.l.steps.find((s) => s.seq === 101)!.raw = 'Paid it last Friday, they gave me until the 15th for the rest';
      const next = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'late_bill', result: 'given' });
      assert(next.ok && !next.done && next.item === 'lending_app' && next.seq === 102);
      assertEquals(w.placed.at(-1)!.result.minorFlags, ['a bill late under 2 months', 'one lending app, not late']);
      assertEquals(
         w.l.iv?.help?.log.map((x) => [x.item, x.result, x.via, x.lifted]),
         [['late_bill', 'given', 'typed', false]]
      );
      // A picture for the lending app clears that one: one minor flag left, which this band allows → over the bar.
      helpStep(w, 102, 'lending_app', { option_id: 'receipt', raw: `${TOKEN}/intake-extra-1.jpg` });
      const end = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'lending_app', result: 'given' });
      assertEquals(end, { ok: true, done: true, outcome: 'passed', text: 'Thank you. That’s all we need for now.', link: null });
      assertEquals(w.placed.at(-1)!.result.minorFlags, ['a bill late under 2 months']);
      assertEquals(w.l.iv?.help?.log.at(-1)?.via, 'picture');
      assert(w.team.at(-1)!.text.includes('typed explanation: read it; the flag still counts'));
      // The help step is not an interview answer: the replay is the same with or without it.
      assertEquals(replay(w.l).skipped, replay({ ...w.l, steps: w.l.steps.filter((x) => x.kind !== 'help') }).skipped);
   }
);

Deno.test('help rounds: a short video explaining the late bill clears it like a picture', async () => {
   const w = flagWorld();
   await turn(store(w), deps(w), 'u1', TOKEN, 'en', null);
   helpStep(w, 101, 'late_bill', { video_path: `${TOKEN}/interview-help_late_bill-1.mp4` });
   const r = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'late_bill', result: 'given' });
   assert(r.ok && r.done && r.outcome === 'passed');
   assertEquals(w.placed.at(-1)!.result.minorFlags, ['one lending app, not late']);
   assertEquals(
      w.l.iv?.help?.log.map((x) => [x.item, x.via, x.lifted]),
      [['late_bill', 'video', true]]
   );
});

Deno.test('help rounds: "one lending app, not late" — the alternative from the table, then a receipt picture or a recording', async () => {
   const w = flagWorld();
   await turn(store(w), deps(w), 'u1', TOKEN, 'en', null);
   const alt = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'late_bill', result: 'cant' });
   assert(alt.ok && !alt.done && alt.item === 'late_bill' && alt.alt === 'payment_plan' && alt.explain && alt.seq === 102);
   if (alt.ok && !alt.done) assert(alt.text.startsWith('Not paid in full yet? That’s okay.'));
   const app = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'late_bill', result: 'cant' });
   assert(app.ok && !app.done);
   if (!app.ok || app.done) return;
   assertEquals([app.item, app.alt, app.card, app.explain, app.round, app.seq], ['lending_app', null, 'extra', true, 2, 103]);
   assertEquals(app.text, 'One more thing would help: a screenshot of your lending app that shows your payments are on time.');
   const appAlt = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'lending_app', result: 'cant' });
   assert(appAlt.ok && !appAlt.done && appAlt.alt === 'last_payment');
   if (appAlt.ok && !appAlt.done) assert(appAlt.text.startsWith('Can’t open it? That’s okay.'));
   // A picture of the last payment receipt (saved as a help step, the files in the link's "extra" folder).
   helpStep(w, 104, 'lending_app', { option_id: 'receipt', raw: `${TOKEN}/intake-extra-1.jpg` });
   const end = await turn(store(w), deps(w), 'u1', TOKEN, 'en', { item: 'lending_app', result: 'given' });
   assert(end.ok && end.done);
   assertEquals(
      w.l.iv?.help?.log.map((x) => [x.item, x.alt, x.result]),
      [
         ['late_bill', null, 'cant'],
         ['late_bill', 'payment_plan', 'cant'],
         ['lending_app', null, 'cant'],
         ['lending_app', 'last_payment', 'given']
      ]
   );
   assertEquals(w.placed.at(-1)!.result.minorFlags, ['a bill late under 2 months']);
   // The income cards' answers were never touched by these asks.
   assertEquals(w.l.ps.answers.bill, file('bill'));
   // How each kind of explanation is read (a picture or a video wins over words).
   const st = { ...w.l.steps[0], kind: 'help', qid: 'help:late_bill', raw: null, option_id: null, video_path: null };
   assertEquals(explained([{ ...st, video_path: `${TOKEN}/interview-help_late_bill-1.mp4` }], 'late_bill'), 'video');
   assertEquals(
      explained(
         [
            { ...st, raw: 'Binayaran ko na po' },
            { ...st, option_id: 'plan' }
         ],
         'late_bill'
      ),
      'picture'
   );
   assertEquals(explained([{ ...st, raw: 'Binayaran ko na po' }], 'late_bill'), 'typed');
   assertEquals(explained([{ ...st, raw: 'ok' }], 'late_bill'), null);
});

// ── 3.10 addendum 2: a video sent on Messenger when the app could not record ─────────────────────────
const tier2 = () => world({}, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill') }, { proof: read('proof', 12_000) });

Deno.test('Messenger video: the waiting question gets the video, read by the same reader; the bot thanks them with the link', async () => {
   const w = tier2();
   assertEquals(await waitVideo(store(w), deps(w), 'u1', TOKEN), { ok: true });
   // The question and step number come from the server's replay, not the phone.
   assertEquals([w.l.iv?.messenger?.wait_video?.qid, w.l.iv?.messenger?.wait_video?.seq], ['video:v_work', 1]);
   w.video = VIDEO;
   w.now += 60_000;
   assertEquals(await messengerVideo(store(w), deps(w), 'u1', 'psid1', ['https://video.xx.fbcdn.net/v/a.mp4']), true);
   const step = w.l.steps.find((x) => x.seq === 1)!;
   assertEquals(
      [step.qid, step.video_path, (step.server as { via?: string }).via],
      ['video:v_work', `${TOKEN}/interview-v_work-mv1.mp4`, 'messenger_video']
   );
   assertEquals((step.server as { read: VideoRead }).read.work, 'cashier');
   assertEquals(w.sent.at(-1)!.text, `Got it. Thank you! Tap to go on in the app:\nhttps://example.test/screen-interview/${TOKEN}`);
   assertEquals(w.l.iv?.messenger?.wait_video, null);
   // A real video arrived: the "couldn't record" rule does not fire, and the replay counts it as a video.
   const r = replay(w.l);
   assertEquals([r.state.vids.v_work?.ok, r.state.video.typed], [true, 0]);
   // Nothing waits any more: the next attachment is not ours.
   assertEquals(await messengerVideo(store(w), deps(w), 'u1', 'psid1', ['https://video.xx.fbcdn.net/v/b.mp4']), false);
});

Deno.test(
   'Messenger video: an unknown attachment shape or a failed download → "tap the link and type instead"; stale or expired waits',
   async () => {
      const w = tier2();
      await waitVideo(store(w), deps(w), 'u1', TOKEN);
      // No URL in the payload (the shape is unverified): asked to type in the app; the wait stays for a real video.
      assertEquals(await messengerVideo(store(w), deps(w), 'u1', 'psid1', []), true);
      assert(w.sent.at(-1)!.text.startsWith('I couldn’t open that video here. Tap the link and type your answer instead:'));
      assert(w.l.iv?.messenger?.wait_video);
      w.fetched = false;
      assertEquals(await messengerVideo(store(w), deps(w), 'u1', 'psid1', ['https://video.xx.fbcdn.net/v/a.mp4']), true);
      assertEquals(w.l.steps.length, 0);
      // Answered in the app meanwhile (typed after a failed try): nothing to attach to, the wait is cleared.
      const s = tier2();
      await waitVideo(store(s), deps(s), 'u1', TOKEN);
      appStep(s, 1, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, server: { read: null } });
      appStep(s, 2, 'video:v_work', { kind: 'video', raw: 'cashier sa grocery, kinsenas' });
      assertEquals(await messengerVideo(store(s), deps(s), 'u1', 'psid1', ['https://video.xx.fbcdn.net/v/a.mp4']), true);
      assert(s.sent.at(-1)!.text.startsWith('Thank you! Please open the link'));
      assertEquals(s.l.iv?.messenger?.wait_video, null);
      // Too long ago: not handled here (falls through to the usual photo / support paths).
      const old = tier2();
      await waitVideo(store(old), deps(old), 'u1', TOKEN);
      old.now += MESSENGER_VIDEO_WAIT_MS + 1;
      assertEquals(await messengerVideo(store(old), deps(old), 'u1', 'psid1', ['https://video.xx.fbcdn.net/v/a.mp4']), false);
      // Not a recorded question now (tier 4, no base videos): no wait.
      const t4 = world();
      assertEquals(await waitVideo(store(t4), deps(t4), 'u1', TOKEN), { ok: false, error: 'not_asked' });
      for (const t of messengerVideoStrings()) assertEquals(hasBannedWord(t), null);
   }
);

// ── "I couldn't hear you, record again" (2026-12-16) ──
const LOW_ANSWERS: IntakeAnswers = { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill') };
const lowWorld = () => world({}, LOW_ANSWERS, { proof: read('proof', 12_000) });
const SILENT: VideoRead = {
   ...VIDEO,
   answers: false,
   transcript: '',
   english: 'No speech can be heard.',
   seconds: 0,
   work: null,
   pattern: null
};
const clip = (w: World, seq: number, qid = 'video:v_work', x: Partial<StepRow> = {}) =>
   appStep(w, seq, qid, { kind: qid.split(':')[0], video_path: `${TOKEN}/interview-${qid.split(':')[1]}-${seq}.mp4`, retakes: 0, ...x });

Deno.test('no words heard: marks are not words, digits are, and an answered question was heard', () => {
   const no = (transcript: string, answers = false) => noWords({ transcript, answers });
   for (const t of ['', '  ', '...', '[unclear]', '[unclear] (TV in the background) …', '(silence)']) assertEquals([t, no(t)], [t, true]);
   for (const t of ['oo', 'po.', '15, 30. 16,000.', '[unclear] sari-sari store', 'ñ']) assertEquals([t, no(t)], [t, false]);
   // A real answer whose transcript came back empty: the AI says it answered, so it was heard.
   assertEquals(no('', true), false);
});

Deno.test('a recording with no words is marked only for a phone that asks again, and only on a video question', async () => {
   const w = lowWorld();
   clip(w, 1);
   w.video = SILENT;
   const out = await videoStep(store(w), deps(w), 'u1', TOKEN, 1, true);
   assertEquals([out.ok, out.read?.heard, out.read?.transcript, out.read?.english], [true, false, '', '']);
   assertEquals((w.l.steps[0].server as { read: VideoRead }).read.heard, false);
   // Asked again for the same one: the saved read, not another call.
   assertEquals((await videoStep(store(w), deps(w), 'u1', TOKEN, 1, true)).read?.heard, false);
   assertEquals(w.budgets.video, 13);
   // A page opened before this change (or the switch off): taken as before, no mark.
   const old = lowWorld();
   clip(old, 1);
   old.video = SILENT;
   assertEquals((await videoStep(store(old), deps(old), 'u1', TOKEN, 1)).read?.heard, undefined);
   // Words that miss the question: heard.
   const off = lowWorld();
   clip(off, 1);
   off.video = { ...SILENT, transcript: 'Hello po, good morning.' };
   assertEquals((await videoStep(store(off), deps(off), 'u1', TOKEN, 1, true)).read?.heard, undefined);
   // A follow-up answered by video has its own tap answers: no mark.
   const f = world({}, { ...ANSWERS, work: 'sell', band: 'b20', sales: 22_000, gcash: file('gcash'), bill: file('bill') }, {});
   clip(f, 1, 'follow:sales_vs_keep');
   f.video = SILENT;
   assertEquals((await videoStep(store(f), deps(f), 'u1', TOKEN, 1, true)).read?.heard, undefined);
});

Deno.test('not heard twice, then typed: server and phone agree, the team is told to listen, nothing says "couldn’t record"', async () => {
   const w = lowWorld();
   w.video = SILENT;
   clip(w, 1);
   await videoStep(store(w), deps(w), 'u1', TOKEN, 1, true);
   clip(w, 2);
   assertEquals((await videoStep(store(w), deps(w), 'u1', TOKEN, 2, true)).read?.heard, false);
   // A recording past those two is not read; only typing is asked.
   const third = structuredClone(w.l);
   clip(w, 3);
   assertEquals(await videoStep(store(w), deps(w), 'u1', TOKEN, 3, true), { ok: false, error: 'not_asked' });
   w.l.steps = third.steps;
   appStep(w, 3, 'video:v_work', { kind: 'video', raw: 'cashier sa grocery, sahod kinsenas' });
   // The next one typed at once (this phone's microphone does not work here).
   appStep(w, 4, 'video:v_pay', { kind: 'video', raw: 'sahod tuwing kinsenas, 6000 kada sahod' });
   const server = replay(w.l);
   const phone = replay({
      ...w.l,
      steps: w.l.steps.map((s) => ({ ...s, server: s.server ? { read: publicRead((s.server as { read: VideoRead }).read) } : null }))
   });
   assertEquals([server.skipped, phone.skipped], [0, 0]);
   assertEquals(phone.state.vids, server.state.vids);
   assertEquals(server.state.vids.v_work?.done, true);
   const d = (await placeInterview(store(w), 'ps1'))!.decision;
   assertEquals([d.route, d.personWhy.includes(NOT_HEARD_VIDEO), d.personWhy.includes(COULDNT_RECORD)], ['person', true, false]);
   assert(d.flags.includes('not_heard_video') && !d.flags.includes('couldnt_record'));
});

Deno.test('the switch: on unless video_hear_check says off', async () => {
   const svc = (value: string | null) =>
      ({
         from: () => ({
            select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: value === null ? null : { value } }) }) })
         })
      }) as unknown as Parameters<typeof hearCheckOn>[0];
   assertEquals(await Promise.all([null, 'on', '"on"', 'off', '"off"', ' OFF '].map((v) => hearCheckOn(svc(v)))), [
      true,
      true,
      true,
      false,
      false,
      false
   ]);
});

// Review P6: every reply the borrower's page or chat gets from the interview, with a marker in every private part of the
// reads the server puts back (the pay check, the paper check, the AI's notes): none of them comes back.
Deno.test('P6: no interview reply and no message to the borrower carries the private pay parts of the reads', async () => {
   const S = 'SENTINEL';
   const reads: IntakeReads = {
      rules: { payroll: true },
      proof: { ...read('proof', 22_400), slip_check: { ok: false, why: [`${S}-SLIP`] } } as never,
      gcash: {
         ...read('gcash', 18_000),
         pay_key: `${S}-KEY`,
         payroll_check: { status: 'matched', judged: '2026-11-14', rows: [{ date: '2026-11-14', amount: 9000, sender: `${S}-ROW` }], from_self: false, route: `${S}-ROUTE`, lines: [{ date: '2026-11-14', amount: 9000, kind: 'none', sender: `${S}-LINE` }], unnamed: { ai: { verdict: 'salary', why: `${S}-AI`, key: `${S}-K` } } }
      } as never
   };
   const w = world({}, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill') }, reads);
   appStep(w, 1, 'fact:proof_own', { raw: 'yung galing sa hr namin nung isang linggo' });
   appStep(w, 2, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, retakes: 1 });
   w.ai = { fact: 'proof_own', value: 'mine_recent', answered: true, off_topic: false, note: 'from HR last week' };
   w.video = VIDEO;
   const replies = [
      await classifyStep(store(w), deps(w), 'u1', TOKEN, 1),
      await videoStep(store(w), deps(w), 'u1', TOKEN, 2),
      await followWording(store(w), deps(w), 'u1', TOKEN, 'en'),
      await waitVideo(store(w), deps(w), 'u1', TOKEN),
      await finishInterview(store(w), deps(w), 'u1', TOKEN)
   ];
   for (const r of replies) assert(!JSON.stringify(r).includes(S), JSON.stringify(r).slice(0, 300));
   for (const m of w.sent) assert(!JSON.stringify(m).includes(S), m.text);
});

// Review P6 (client abroad): the same, with a client abroad's history lines and the team's "Same company" pairs on the
// reads the server loads (intakeInterviewWire.load puts both there): none of it in any reply or message.
Deno.test('P6: no interview reply carries a client abroad\'s history lines or the team\'s company pairs', async () => {
   const S = 'SENTINEL';
   const reads = {
      rules: { payroll: true },
      proof: read('proof', 22_400),
      gcash: {
         ...read('gcash', 18_000),
         abroad_key: `${S}-AKEY`,
         abroad_check: { route: `${S}-ROUTE`, near: true, rows: [{ date: '2026-11-15', amount: 480, sender: `${S}-SENDER`, currency: 'USD', marks: ['service'] }] }
      },
      company_pairs: [{ said: `${S}-SAID`, seen: `${S}-SEEN` }]
   } as unknown as IntakeReads;
   const abroad = { via: 'wise', client: 'Brightline LLC', where: 'gcash', when: 'once', days: [15], amount: 24000 };
   const w = world({}, { ...ANSWERS, band: 'b10', gcash: file('gcash'), bill: file('bill'), payer: 'abroad', abroad } as never, reads);
   appStep(w, 1, 'fact:proof_own', { raw: 'yung galing sa hr namin nung isang linggo' });
   appStep(w, 2, 'video:v_work', { kind: 'video', video_path: `${TOKEN}/interview-v_work-1.mp4`, retakes: 1 });
   w.ai = { fact: 'proof_own', value: 'mine_recent', answered: true, off_topic: false, note: 'from HR last week' };
   w.video = VIDEO;
   const replies = [
      await classifyStep(store(w), deps(w), 'u1', TOKEN, 1),
      await videoStep(store(w), deps(w), 'u1', TOKEN, 2),
      await followWording(store(w), deps(w), 'u1', TOKEN, 'en'),
      await waitVideo(store(w), deps(w), 'u1', TOKEN),
      await finishInterview(store(w), deps(w), 'u1', TOKEN)
   ];
   for (const r of replies) assert(!JSON.stringify(r).includes(S), JSON.stringify(r).slice(0, 300));
   for (const m of w.sent) assert(!JSON.stringify(m).includes(S), m.text);
});
