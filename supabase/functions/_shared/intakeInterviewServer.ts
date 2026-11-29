// Income interview on the server (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 3.9–3.12).
// Nothing worked out on the phone is trusted: every saved RAW answer is replayed here through the
// server's own copy of the engine, with the server's own reads (the proof, the AI's classification, the
// video read). This file is the logic only; it talks to the database and the outside world through a
// Store and Deps (intakeInterviewWire.ts has the real ones, the tests have stand-ins).
//   - check-loan-input kinds: prescreen_interview_read (classify one typed answer), _video (read one
//     recorded answer), _follow (the wording of a follow-up), _finish (work out and save the decision);
//   - the team card: interviewGate (posts the summary under the card; says whether an automatic ✅ may go on);
//   - Messenger: startFollowup and handleMessage (the same engine, numbered quick replies).
import { type IntakeAnswers, type IntakeReads, notYetReason } from './intakeCards.ts';
import {
   type AiRead,
   applyAnswer,
   type Bar,
   blocksAuto,
   closeInterview,
   decide,
   type Decision,
   DEFAULT_BARS,
   type Evidence,
   evidenceOf,
   type InterviewState,
   needsAi,
   nextQuestion,
   type Question,
   type RawAnswer,
   seedState,
   settleVideoPick,
   type StepLog,
   teamCardLines,
   UI_COPY,
   type VideoLine,
   type VideoRead
} from './intakeInterview.ts';
import type { FollowUp } from './intakeInterviewAi.ts';

type Ask = Extract<Question, { done: false }>;
export type StepRow = {
   channel: 'app' | 'messenger';
   seq: number;
   qid: string;
   kind: string;
   fact: string | null;
   raw: string | null;
   option_id: string | null;
   ms: number | null;
   video_path: string | null;
   retakes: number | null;
   server: Record<string, unknown> | null;
   created_at: string;
};
export type MessengerState = {
   active: boolean;
   card: { chat: number | string; msg: number } | null;
   lang: 'en' | 'fil';
   asked_at: string | null;
   qid: string | null;
   started_at: string;
};
export type Loaded = {
   ps: {
      id: string;
      user_id: string | null;
      token: string;
      status: string;
      name: string;
      team_decision: string | null;
      intake_flow: boolean;
      answers: IntakeAnswers;
      reads: IntakeReads;
   };
   iv: { state: InterviewState | null; result: Decision | null; messenger: MessengerState | null; finished_at: string | null } | null;
   steps: StepRow[];
   contact: { psid: string | null; lang: 'en' | 'fil' } | null;
   /** What other checks already stored (edited / AI-made proof, linked accounts, the urgent / CAPS rule). */
   extra: Partial<Evidence> & { accountName?: string | null };
};
export type Store = {
   settings(): Promise<{ on: boolean; bars: readonly Bar[] }>;
   byId(id: string): Promise<Loaded | null>;
   ownOpen(userId: string, token: string): Promise<Loaded | null>;
   activeForUser(userId: string): Promise<Loaded | null>;
   takeAi(id: string, kind: 'classify' | 'follow' | 'video'): Promise<boolean>;
   stepServer(id: string, channel: string, seq: number, server: unknown, pub: unknown): Promise<void>;
   stepAdd(
      id: string,
      step: {
         channel: string;
         seq: number;
         qid: string;
         kind: string;
         fact: string | null;
         level: number;
         raw: string | null;
         option: string | null;
         ms: number | null;
         server: unknown;
      }
   ): Promise<void>;
   place(id: string, state: InterviewState, result: Decision, steps: unknown[], finished: boolean): Promise<void>;
   messengerSet(id: string, m: MessengerState): Promise<boolean>;
};
export type Deps = {
   now(): number;
   classify(input: { fact: string; question: string; answer: string; options?: Array<{ id: string; label: string }> }): Promise<AiRead>;
   followUp(t: NonNullable<Ask['template']>): Promise<FollowUp>;
   readVideo(
      path: string,
      input: { kind: 'answer' | 'show'; question: string; work: string | null; options: Array<{ id: string; label: string }> }
   ): Promise<VideoRead | null>;
   sendMessenger(psid: string, content: { text: string; quickReplies?: string[] }): Promise<{ ok: boolean; reason?: string }>;
   sendTeam(chat: number | string, text: string, replyTo: number): Promise<void>;
   teamStepIn(psid: string, since: string): Promise<boolean>;
   videoUrl(path: string): Promise<string | null>;
};

const rawOf = (step: StepRow): RawAnswer => {
   const ms = step.ms ?? null;
   // A recorded answer: a video question, or a follow-up answered by video.
   if (step.video_path)
      return { kind: 'video', read: (step.server?.read as VideoRead | undefined) ?? null, retakes: step.retakes ?? 0, ms };
   // A photo sent as the answer (the proof reader's own saved read is what counts as evidence, not this mark).
   if (step.option_id === 'photo_read' || step.option_id === 'photo_unread')
      return { kind: 'photo', ok: step.option_id === 'photo_read', ms };
   if (step.option_id) return { kind: 'option', id: step.option_id, ms };
   return { kind: 'text', text: step.raw ?? '', ms, numbered: step.channel === 'messenger' };
};
const aiOf = (step: StepRow): AiRead | undefined => (step.server?.ai ? (step.server.ai as AiRead) : undefined);

export type Replay = { state: InterviewState; ev: Evidence; logs: Array<StepLog & { channel: string; step_seq: number }>; skipped: number };
/**
 * The saved raw answers, through the server's engine. A step whose question is not the one the engine
 * asks next (the phone and the server saw different evidence) is skipped and counted: the decision then
 * says so and goes to a person. Pure.
 */
export const replay = (l: Loaded, upTo: { channel: string; seq: number } | null = null): Replay => {
   const ev = evidenceOf(l.ps.answers, l.ps.reads, l.extra);
   let state = seedState(l.ps.answers, ev);
   const logs: Replay['logs'] = [];
   let skipped = 0;
   const steps = l.steps
      .filter((s) => s.kind !== 'help')
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.seq - b.seq);
   for (const step of steps) {
      if (upTo && step.channel === upTo.channel && step.seq === upTo.seq) break;
      const q = nextQuestion(state, ev, 'en');
      if (q.done) break;
      if (q.id !== step.qid) {
         skipped += 1;
         continue;
      }
      const raw = rawOf(step);
      // The AI's read counts only if the server asked for it (it is on the step) and the engine would have.
      const ai = needsAi(state, ev, raw) ? aiOf(step) : undefined;
      state = applyAnswer(state, ev, raw, ai);
      if (state.last) logs.push({ ...state.last, channel: step.channel, step_seq: step.seq });
   }
   if (skipped && !state.flags.includes('replay_gap')) state = { ...state, flags: [...state.flags, 'replay_gap'] };
   return { state, ev, logs, skipped };
};

const stepUpdates = (r: Replay) =>
   r.logs.map((g) => ({
      channel: g.channel,
      seq: g.step_seq,
      level: g.level,
      parsed: g.parsed,
      how: g.how,
      resolved: g.resolved,
      seconds: g.seconds,
      lang: g.lang,
      typed_fallback: g.typedFallback
   }));

/** Works out and saves the decision for one pre-screening. Null when it has no interview. Never throws. */
export const placeInterview = async (
   store: Store,
   id: string,
   finished = true
): Promise<{ decision: Decision; replay: Replay; loaded: Loaded } | null> => {
   try {
      const l = await store.byId(id);
      if (!l?.iv) return null;
      const { bars } = await store.settings();
      const r = replay(l);
      const state =
         finished && !r.state.closed ? closeInterview(r.state, nextQuestion(r.state, r.ev).done ? 'complete' : 'silence') : r.state;
      const d = decide(state, r.ev, bars);
      // A replay that dropped steps never clears anyone by itself.
      const decision: Decision = r.skipped
         ? { ...d, route: 'person', personWhy: [...d.personWhy, 'Some answers could not be matched to their questions: read the steps'] }
         : d;
      await store.place(id, state, decision, stepUpdates(r), finished);
      return { decision, replay: { ...r, state }, loaded: l };
   } catch (err) {
      console.error('interview: place failed', err instanceof Error ? err.message : err);
      return null;
   }
};

const mine = (l: Loaded | null): l is Loaded => Boolean(l?.iv && l.ps.status === 'open' && l.ps.intake_flow);

/** What the phone may have back of a video read: no transcript, no authenticity flags. Pure. */
export const publicRead = (r: VideoRead | null): VideoRead | null =>
   r ? { ...r, transcript: '', english: '', auth: { reading: false, prompted: false, lying_down: false, person_visible: null } } : null;

/** check-loan-input prescreen_interview_read: the AI's classification of ONE saved typed answer (budget 4, counted in the database). */
export const classifyStep = async (
   store: Store,
   deps: Deps,
   userId: string,
   token: string,
   seq: number
): Promise<{ ok: boolean; error?: string; ai?: AiRead }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false, error: 'not_found' };
   const step = l.steps.find((s) => s.channel === 'app' && s.seq === seq);
   if (!step || step.option_id || !step.raw) return { ok: false, error: 'no_step' };
   if (step.server?.ai) return { ok: true, ai: step.server.ai as AiRead };
   const r = replay(l, { channel: 'app', seq });
   const q = nextQuestion(r.state, r.ev, 'en');
   const raw: RawAnswer = { kind: 'text', text: step.raw, ms: step.ms };
   if (q.done || q.id !== step.qid || !needsAi(r.state, r.ev, raw)) return { ok: true, ai: { failed: true } };
   if (!(await store.takeAi(l.ps.id, 'classify'))) return { ok: true, ai: { failed: true } };
   const ai = await deps
      .classify({
         fact: q.kind === 'follow' ? 'follow' : (q.fact ?? 'kept'),
         question: q.text,
         answer: step.raw,
         options: q.kind === 'follow' ? q.options : undefined
      })
      .catch((): AiRead => ({ failed: true }));
   await store.stepServer(l.ps.id, 'app', seq, { ai }, { ai });
   return { ok: true, ai };
};

/** check-loan-input prescreen_interview_video: Gemini's read of ONE saved recorded answer. */
export const videoStep = async (
   store: Store,
   deps: Deps,
   userId: string,
   token: string,
   seq: number
): Promise<{ ok: boolean; error?: string; read?: VideoRead | null }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false, error: 'not_found' };
   const step = l.steps.find((s) => s.channel === 'app' && s.seq === seq);
   if (!step?.video_path || !step.video_path.startsWith(`${token}/interview-`)) return { ok: false, error: 'no_step' };
   if (step.server && 'read' in step.server) return { ok: true, read: publicRead(step.server.read as VideoRead | null) };
   const r = replay(l, { channel: 'app', seq });
   const q = nextQuestion(r.state, r.ev, 'en');
   if (q.done || q.id !== step.qid || !q.allowVideo) return { ok: false, error: 'not_asked' };
   const got = (await store.takeAi(l.ps.id, 'video'))
      ? await deps
           .readVideo(step.video_path, {
              kind: q.video === 'v_show' ? 'show' : 'answer',
              question: q.text,
              work: r.state.story.workKind,
              options: q.options
           })
           .catch(() => null)
      : null;
   const read = got ? settleVideoPick(q, got) : null;
   await store.stepServer(l.ps.id, 'app', seq, { read }, { read: publicRead(read) });
   return { ok: true, read: publicRead(read) };
};

/** check-loan-input prescreen_interview_follow: the wording of the follow-up now on screen (AI from the template, else the rule-written one). */
export const followWording = async (
   store: Store,
   deps: Deps,
   userId: string,
   token: string,
   lang: 'en' | 'fil'
): Promise<{ ok: boolean; error?: string; question?: string; options?: Array<{ id: string; label: string }>; source?: string }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false, error: 'not_found' };
   const r = replay(l);
   const q = nextQuestion(r.state, r.ev, lang);
   if (q.done || q.kind !== 'follow' || !q.template) return { ok: false, error: 'no_follow' };
   // The 3.8 card keeps its fixed wording; the others may be re-worded, while the budget lasts.
   if (q.contra === 'said_vs_shown' || q.last || !(await store.takeAi(l.ps.id, 'follow')))
      return { ok: true, question: q.text, options: q.options, source: 'fallback' };
   const f = await deps.followUp(q.template).catch(() => null);
   return f
      ? { ok: true, question: f.question, options: f.options, source: f.source }
      : { ok: true, question: q.text, options: q.options, source: 'fallback' };
};

/** check-loan-input prescreen_interview_finish: the decision is worked out and saved. The phone is told nothing about it. */
export const finishInterview = async (store: Store, userId: string, token: string): Promise<{ ok: boolean }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false };
   return { ok: Boolean(await placeInterview(store, l.ps.id, true)) };
};

const videoLines = async (deps: Deps, r: Replay, l: Loaded): Promise<VideoLine[]> => {
   const out: VideoLine[] = [];
   for (const g of r.logs) {
      const step = l.steps.find((s) => s.channel === g.channel && s.seq === g.step_seq);
      const read = (step?.server?.read as VideoRead | undefined) ?? null;
      if (g.mode !== 'video' && !g.typedFallback) continue;
      out.push({
         qid: g.qid,
         question: g.qid,
         english: read?.english || (g.typedFallback ? `Typed instead: “${(step?.raw ?? '').slice(0, 160)}”` : 'Could not be read.'),
         lang: read?.lang ?? '',
         seconds: read?.seconds ?? 0,
         answers: read?.answers ?? Boolean(g.typedFallback && g.how === 'parser'),
         url: step?.video_path ? await deps.videoUrl(step.video_path).catch(() => null) : null,
         typed: g.typedFallback
      });
   }
   return out;
};

// ── Messenger ───────────────────────────────────────────────────────────────────────────────────────
/** How long after our last question a reply still counts as an answer; later, the question is sent again first. */
export const RESUME_GAP_MS = 6 * 3_600_000;
/** The follow-up stays open this long after it started. */
export const FOLLOWUP_OPEN_MS = 7 * 24 * 3_600_000;

/** One question as a Messenger message: the text, the numbered options, and "1"…"n" as quick replies. Pure. */
export const messengerQuestion = (q: Ask, lead: string | null = null, lang: 'en' | 'fil' = 'en') => {
   const lines = q.options.map((o, i) => `${i + 1}. ${o.label}`);
   const text = [
      ...(lead ? [lead, ''] : []),
      `(${UI_COPY.progress[lang].replace('{n}', String(q.progress.n)).replace('{of}', String(q.progress.of))}) ${q.text}`,
      ...(q.sub && !q.options.length ? [q.sub] : []),
      ...(lines.length ? ['', ...lines] : [])
   ].join('\n');
   return { text: text.slice(0, 1900), quickReplies: q.options.map((_, i) => String(i + 1)) };
};

/**
 * Messenger cannot record the short videos: a video question is asked there as a typed one (tagged typed
 * instead of video), which the engine only allows after a recording that did not work. So the missing
 * recording is written down first. Returns the next question that can be asked on Messenger, or null.
 */
const messengerNext = async (
   store: Store,
   l: Loaded,
   r: { state: InterviewState; ev: Evidence },
   lang: 'en' | 'fil',
   seqFrom: number
): Promise<{ q: Ask | null; state: InterviewState; seq: number }> => {
   let state = r.state;
   let seq = seqFrom;
   for (let i = 0; i < 12; i += 1) {
      const q = nextQuestion(state, r.ev, lang);
      if (q.done) return { q: null, state, seq };
      if (q.kind === 'video' && !q.allowType) {
         seq += 1;
         await store.stepAdd(l.ps.id, {
            channel: 'messenger',
            seq,
            qid: q.id,
            kind: 'video',
            fact: null,
            level: q.level,
            raw: '[no recording on Messenger]',
            option: null,
            ms: null,
            server: { read: null }
         });
         state = applyAnswer(state, r.ev, { kind: 'video', read: null });
         continue;
      }
      if (q.kind === 'photo') {
         // Photos sent in the chat go to the existing proof reader; here the ask is noted as not given.
         seq += 1;
         await store.stepAdd(l.ps.id, {
            channel: 'messenger',
            seq,
            qid: q.id,
            kind: 'photo',
            fact: null,
            level: 1,
            raw: null,
            option: 'none',
            ms: null,
            server: null
         });
         state = applyAnswer(state, r.ev, { kind: 'option', id: 'none' });
         continue;
      }
      return { q, state, seq };
   }
   return { q: null, state, seq };
};
const lastSeq = (l: Loaded) => Math.max(0, ...l.steps.filter((s) => s.channel === 'messenger').map((s) => s.seq));

/**
 * Starts (or picks up) the interview as the Messenger follow-up for one pre-screening, instead of open
 * "Ask more" questions. True when a question went out. False = nothing to ask or cannot ask (then the
 * caller's usual path goes on). Never throws.
 */
export const startFollowup = async (
   store: Store,
   deps: Deps,
   id: string,
   card: { chat: number | string; msg: number }
): Promise<boolean> => {
   try {
      const l = await store.byId(id);
      // "Not yet" (student, nothing coming in, an allowance) is closed kindly by the income questions: no interview.
      if (!l || !l.ps.intake_flow || l.ps.team_decision || !l.contact?.psid || notYetReason(l.ps.answers)) return false;
      const { on } = await store.settings();
      if (!l.iv && !on) return false;
      if (l.iv?.messenger?.active) return true;
      if (
         !l.iv &&
         !(await store.messengerSet(id, {
            active: false,
            card,
            lang: l.contact.lang,
            asked_at: null,
            qid: null,
            started_at: new Date(deps.now()).toISOString()
         }))
      )
         return false;
      const fresh = (await store.byId(id)) ?? l;
      const r = replay(fresh);
      const next = await messengerNext(store, fresh, r, l.contact.lang, lastSeq(fresh));
      if (!next.q) return false;
      const sent = await deps.sendMessenger(l.contact.psid, messengerQuestion(next.q, null, l.contact.lang));
      if (!sent.ok) return false;
      const at = new Date(deps.now()).toISOString();
      await store.messengerSet(id, {
         active: true,
         card,
         lang: l.contact.lang,
         asked_at: at,
         qid: next.q.id,
         started_at: fresh.iv?.messenger?.started_at ?? at
      });
      await deps
         .sendTeam(
            card.chat,
            `🗣 Income interview: asking on Messenger, one short question at a time (at most ${12 - next.state.asked} more). The summary posts here when they finish.`,
            card.msg
         )
         .catch(() => undefined);
      return true;
   } catch (err) {
      console.error('interview: start follow-up failed', err instanceof Error ? err.message : err);
      return false;
   }
};

/**
 * sendpulse-events: a typed Messenger message from someone whose interview follow-up is open. Their
 * answer is read (parser first, the AI only if needed and while the budget lasts), saved, and the next
 * question goes out; at the end the summary is posted under the team card. After a long silence the open
 * question is sent again first. True = handled (not also a support ticket). Never throws.
 */
export const handleMessage = async (store: Store, deps: Deps, userId: string, contactId: string, text: string): Promise<boolean> => {
   try {
      const l = await store.activeForUser(userId);
      const m = l?.iv?.messenger;
      if (!l || !m?.active || !m.asked_at || l.ps.team_decision) return false;
      const now = deps.now();
      if (now - Date.parse(m.started_at) > FOLLOWUP_OPEN_MS) return false;
      // The team took over the chat: their conversation now.
      if (await deps.teamStepIn(contactId, m.asked_at)) return false;
      const r = replay(l);
      const cur = await messengerNext(store, l, r, m.lang, lastSeq(l));
      const { bars } = await store.settings();
      const finish = async (state: InterviewState) => {
         const closed = closeInterview(state, 'complete');
         const d = decide(closed, r.ev, bars);
         const again = replay({ ...l, steps: (await store.byId(l.ps.id))?.steps ?? l.steps });
         await store.place(l.ps.id, closed, d, stepUpdates(again), true);
         await store.messengerSet(l.ps.id, { ...m, active: false, qid: null });
         await deps.sendMessenger(contactId, { text: UI_COPY.thanks[m.lang] }).catch(() => undefined);
         if (m.card) await deps.sendTeam(m.card.chat, teamCardLines(d).join('\n'), m.card.msg).catch(() => undefined);
      };
      if (!cur.q) {
         await finish(cur.state);
         return true;
      }
      const raw: RawAnswer = { kind: 'text', text, numbered: true, ms: Math.max(0, now - Date.parse(m.asked_at)) };
      const wantsAi = needsAi(cur.state, r.ev, raw);
      // Back after a long silence with something that is not an answer: the open question again, no try used.
      if (now - Date.parse(m.asked_at) > RESUME_GAP_MS && wantsAi) {
         const again = await deps.sendMessenger(contactId, messengerQuestion(cur.q, UI_COPY.welcomeBack[m.lang], m.lang));
         if (again.ok) await store.messengerSet(l.ps.id, { ...m, asked_at: new Date(now).toISOString(), qid: cur.q.id });
         return again.ok;
      }
      let ai: AiRead | undefined;
      if (wantsAi && (await store.takeAi(l.ps.id, 'classify'))) {
         ai = await deps
            .classify({
               fact: cur.q.kind === 'follow' ? 'follow' : (cur.q.fact ?? 'kept'),
               question: cur.q.text,
               answer: text,
               options: cur.q.kind === 'follow' ? cur.q.options : undefined
            })
            .catch((): AiRead => ({ failed: true }));
      }
      const seq = cur.seq + 1;
      await store.stepAdd(l.ps.id, {
         channel: 'messenger',
         seq,
         qid: cur.q.id,
         kind: cur.q.kind,
         fact: cur.q.fact,
         level: cur.q.level,
         raw: text.slice(0, 500),
         option: null,
         ms: raw.ms ?? null,
         server: ai ? { ai } : null
      });
      const state = applyAnswer(cur.state, r.ev, raw, ai);
      const next = await messengerNext(store, l, { state, ev: r.ev }, m.lang, seq);
      if (!next.q) {
         await finish(next.state);
         return true;
      }
      const sent = await deps.sendMessenger(contactId, messengerQuestion(next.q, null, m.lang));
      await store.messengerSet(l.ps.id, { ...m, asked_at: new Date(now).toISOString(), qid: next.q.id });
      if (!sent.ok) console.warn('interview: next question not sent', sent.reason);
      return true;
   } catch (err) {
      console.error('interview: message failed', err instanceof Error ? err.message : err);
      return false;
   }
};

/**
 * Right after the team card is posted: the interview's decision is worked out from the saved answers,
 * its summary goes under the card, anything still to ask goes out on Messenger, and the caller is told
 * whether the interview stops an automatic ✅ (true). False for rows with no interview: nothing changes.
 */
export const interviewGate = async (
   store: Store,
   deps: Deps,
   id: string,
   card: { chat: number | string; msg: number }
): Promise<boolean> => {
   const placed = await placeInterview(store, id, false);
   if (!placed) return false;
   const { decision, replay: r, loaded } = placed;
   const asking = !nextQuestion(r.state, r.ev).done && (await startFollowup(store, deps, id, card));
   const lines = teamCardLines(decision, await videoLines(deps, r, loaded));
   await deps
      .sendTeam(
         card.chat,
         [...lines, ...(asking ? ['', '💬 Still asking on Messenger; this updates when they finish.'] : [])].join('\n').slice(0, 3900),
         card.msg
      )
      .catch(() => undefined);
   return asking || blocksAuto(decision);
};

export { DEFAULT_BARS };
