// Income interview on the server (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 3.9–3.12).
// Nothing worked out on the phone is trusted: every saved RAW answer is replayed here through the
// server's own copy of the engine, with the server's own reads (the proof, the AI's classification, the
// video read). This file is the logic only; it talks to the database and the outside world through a
// Store and Deps (intakeInterviewWire.ts has the real ones, the tests have stand-ins).
//   - check-loan-input kinds: prescreen_interview_read (classify one typed answer), _video (read one
//     recorded answer), _follow (the wording of a follow-up), _finish (work out and save the decision);
//   - the team card: interviewGate (posts the summary under the card; says whether an automatic ✅ may go on);
//   - Messenger: startFollowup and handleMessage (the same engine, numbered quick replies).
import { familyCardLine, type FamilySize } from './familyChange.ts';
import type { PayWait } from './payAnswer.ts';
import type { SameFlags } from './sameMessage.ts';
import { type IntakeAnswers, type IntakeReads, notYetReason } from './intakeCards.ts';
import {
   type AiRead,
   applyAnswer,
   closeInterview,
   type Engine,
   type Evidence,
   evidenceOf,
   evidenceTimeline,
   type ExplainRead,
   type InterviewState,
   limitsOf,
   MAX_VIDEO_TRIES,
   needsAi,
   needsExplain,
   nextQuestion,
   OPEN_QID,
   type Question,
   type RawAnswer,
   replayStep,
   seedState,
   settleVideoPick,
   type StepLog,
   UI_COPY,
   type VideoRead,
   withNotRight
} from './intakeInterview.ts';
import { type ExplainInput, type ExplainOut, type FollowUp, noWords, type OpenInput, type OpenOut, type VideoTry } from './intakeInterviewAi.ts';
import { type Bar, blocksAuto, COULDNT_RECORD, decide, type Decision, DEFAULT_BARS, teamCardLines, type VideoLine } from './intakeInterviewDecide.ts';
import {
   answerWords,
   askedKey,
   type AskedWords,
   explainedLines,
   explainFacts,
   gapLine,
   NO_EXPLAIN,
   payFix,
   shownWords,
   toRead,
   turnsLeft
} from './intakeInterviewExplain.ts';
import {
   clearedFlags,
   emptyHelp,
   type ExplainVia,
   HELP_COPY,
   helpApply,
   helpNext,
   helpNudged,
   helpNudgeDue,
   type HelpState,
   helpTeamLines,
   whatWouldHelp
} from './intakeInterviewHelp.ts';
import { teamQuietSince } from './preScreenLoop.ts';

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
   /** The option ids in the order they were numbered in our last message. */
   opts?: string[];
   /** The in-app question (a recording or a photo) they already got the help message for: the next message goes to the team. */
   again?: string | null;
   /** 3.10 addendum 2: the app could not record, they chose "send a short video to Moodeng on Messenger" for this question. */
   wait_video?: { qid: string; seq: number; at: string } | null;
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
      /** Their job as they typed it in the pre-screening. */
      job?: string | null;
   };
   iv: {
      state: InterviewState | null;
      result: Decision | null;
      messenger: MessengerState | null;
      finished_at: string | null;
      help?: HelpState | null;
      /** The rules this interview is played by (fixed when it started). Missing = 1. */
      engine?: Engine | null;
      /** The words our AI wrote for a question, by question (askedKey). */
      asked?: Record<string, AskedWords> | null;
   } | null;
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
   /** Their interview waiting for a Messenger video (messenger.wait_video set), if any. */
   waitingForUser(userId: string): Promise<Loaded | null>;
   takeAi(id: string, kind: 'classify' | 'follow' | 'video' | 'explain'): Promise<boolean>;
   /** What "About you" says of who lives on their money, and every change of it since. Null = no account, or an older database. */
   family?(userId: string): Promise<{ said: FamilySize; changes: unknown } | null>;
   /** What the income questions' end waits for (payAnswer.ts); null = nothing, or the switch is off. */
   payWait?(id: string): Promise<PayWait | null>;
   /** Engine 2: keeps our AI's read of an explanation, once: the first one saved is the one everybody follows (returned). */
   explainSave(id: string, channel: string, seq: number, explain: ExplainRead, extra: Record<string, unknown>): Promise<ExplainRead>;
   /** Engine 2: the words our AI wrote for a question, so a reload, Messenger and the team see the same ones. The first ones stay (returned). */
   askedSet(id: string, key: string, words: AskedWords): Promise<AskedWords>;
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
   place(
      id: string,
      state: InterviewState,
      result: Decision,
      steps: unknown[],
      finished: boolean,
      help?: (HelpState & { retry_on?: string | null; would_change?: string[] }) | null
   ): Promise<void>;
   messengerSet(id: string, m: MessengerState): Promise<boolean>;
};
export type Deps = {
   now(): number;
   classify(input: { fact: string; question: string; answer: string; options?: Array<{ id: string; label: string }> }): Promise<AiRead>;
   followUp(t: NonNullable<Ask['template']>): Promise<FollowUp>;
   explain(i: ExplainInput): Promise<{ out: ExplainOut | null; error?: string }>;
   openQuestion(i: OpenInput): Promise<OpenOut>;
   readVideo(
      path: string,
      input: { kind: 'answer' | 'show'; question: string; work: string | null; options: Array<{ id: string; label: string }>; maxMs?: number }
   ): Promise<VideoTry>;
   sendMessenger(psid: string, content: { text: string; quickReplies?: string[] } & SameFlags): Promise<{ ok: boolean; reason?: string }>;
   sendTeam(chat: number | string, text: string, replyTo: number): Promise<void>;
   teamStepIn(psid: string, since: string): Promise<boolean>;
   videoUrl(path: string): Promise<string | null>;
   /** The link back into the app's interview card (token-based, like the pre-screening's own resume). */
   resumeUrl(token: string): string;
   /** The step-by-step page for getting a 30-day money history out of their app (moodeng.app/guide/history/TOKEN). */
   guideUrl(token: string, lang: 'en' | 'fil'): string;
   /** Is their Messenger 24-hour window open right now? (Only then may a nudge go out.) */
   windowOpen(psid: string): Promise<boolean>;
   /** A Messenger video (fbcdn URL, it expires): downloaded at once, within the size and time limits. Null = could not. */
   fetchVideo(url: string): Promise<{ bytes: Uint8Array; mime: string } | null>;
   /** Puts a recorded answer in the link's folder (the same bucket and path rule as the phone's uploads). Null = failed. */
   putClip(token: string, video: string, bytes: Uint8Array, mime: string): Promise<string | null>;
   /** Saves a step exactly as the phone would (pre_screening_interview_save, by the service role). */
   saveAppStep(
      token: string,
      step: { seq: number; qid: string; kind: string; fact: string | null; level: number; videoPath: string }
   ): Promise<boolean>;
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
const explainOf = (step: StepRow): ExplainRead | undefined => (step.server?.explain ? (step.server.explain as ExplainRead) : undefined);
const engineOf = (l: Pick<Loaded, 'iv'>): Engine => (l.iv?.engine === 2 || l.iv?.engine === 3 ? l.iv.engine : 1);
/** The next question outside the app: the open question at the end is the app's only, so there it is the end. */
const askNext = (s: InterviewState, ev: Evidence, lang: 'en' | 'fil' = 'en'): Question => {
   const q = nextQuestion(s, ev, lang);
   return !q.done && q.id === OPEN_QID ? { done: true, why: 'complete' } : q;
};

/**
 * ev: the evidence the QUESTIONS follow, the same as the phone's (no account name: the phone never has it).
 * decideEv: everything, with the account's name compared with the name on the proof — for the decision only.
 */
export type Replay = {
   state: InterviewState;
   ev: Evidence;
   decideEv: Evidence;
   logs: Array<StepLog & { channel: string; step_seq: number }>;
   skipped: number;
   /** Each question as they saw it, with their answer in words, in order. */
   told: Array<{ qid: string; asked: string; answered: string }>;
};
/**
 * The saved raw answers, through the server's engine. A step whose question is not the one the engine
 * asks next (the phone and the server saw different evidence) is skipped and counted: the decision then
 * says so and goes to a person. Pure.
 */
export const replay = (l: Loaded, upTo: { channel: string; seq: number } | null = null): Replay => {
   const steps = l.steps
      .filter((s) => s.kind !== 'help')
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.seq - b.seq);
   // Each step with the evidence it was asked under (a photo sent at a photo question is on file only from its own step on).
   // HOTFIX 2026-12-01: without the account's name, as on the phone (with it, a recent proof in their own name
   // skipped "is this proof yours?" here while the phone asked it: every such step was dropped → a person).
   const tl = evidenceTimeline(
      l.ps.answers,
      l.ps.reads,
      { ...l.extra, accountName: null },
      steps.map((s) => s.qid)
   );
   const saved = steps.map((s) => ({ qid: s.qid, raw: rawOf(s), ai: aiOf(s), explain: explainOf(s) }));
   let state = seedState(tl.answers, tl.at[0], engineOf(l));
   const logs: Replay['logs'] = [];
   const told: Replay['told'] = [];
   let skipped = 0;
   let ev = tl.at[steps.length];
   for (const [i, step] of steps.entries()) {
      if (upTo && step.channel === upTo.channel && step.seq === upTo.seq) {
         ev = tl.at[i];
         break;
      }
      const q = nextQuestion(state, tl.at[i], 'en');
      if (q.done) break;
      const raw = rawOf(step);
      // The AI's read counts only if the server asked for it (it is on the step) and the engine would have.
      const ai = q.id === step.qid && needsAi(state, tl.at[i], raw) ? aiOf(step) : undefined;
      const explain = q.id === step.qid && needsExplain(state, tl.at[i], raw) ? explainOf(step) : undefined;
      const next = replayStep(state, tl.at, i, { qid: step.qid, raw, ai, explain }, saved);
      if (!next) {
         skipped += 1;
         continue;
      }
      const words = shownWords(q, l.iv?.asked);
      told.push({ qid: q.id, asked: words.text, answered: answerWords(raw, words.options) });
      state = next;
      if (state.last) logs.push({ ...state.last, channel: step.channel, step_seq: step.seq });
   }
   if (skipped && !state.flags.includes('replay_gap')) state = { ...state, flags: [...state.flags, 'replay_gap'] };
   return { state, ev, decideEv: evidenceOf(l.ps.answers, l.ps.reads, l.extra), logs, skipped, told };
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

// ── a recording our AI did not read ─────────────────────────────────────────────────────────────────
/**
 * What a later try found (videoRetry.ts). Kept NEXT to `read`, never in it: the replay above follows `read`, and the
 * phone was told "it did not work, type instead" at the time. Filling `read` in afterwards would change which
 * question came next, drop the typed answer and open a finished interview again (checked on 8 people, 2026-12-16).
 */
export type LateRead = {
   /** Tries that failed because of this file (our AI being down uses none up). */
   tries: number;
   /** The last try, whatever came of it. */
   at: string;
   read?: VideoRead;
   question?: string;
   /** Nothing can read this file: not tried again. */
   gave_up?: boolean;
   /** When the team was told. */
   told?: string;
};
export const lateOf = (step: Pick<StepRow, 'server'> | undefined): LateRead | null => (step?.server?.late as LateRead | undefined) ?? null;
/** A recording they made that WE did not read (not one past the retake limit, which is never read). Pure. */
export const aiMissed = (step: Pick<StepRow, 'video_path' | 'server'>): boolean =>
   Boolean(step.video_path && step.server && 'read' in step.server && !step.server.read && !step.server.refused);

/** Instead of "Couldn't record" when they did record and our AI could not read it. */
export const AI_MISSED_VIDEO = 'Our AI could not read their video, so they typed instead: open the video before you decide';
/** "Couldn't record" is only for people who could not. Still a person's call, not an automatic ✅. Pure. */
export const withHonestVideo = (d: Decision, l: Pick<Loaded, 'steps'>, logs: Replay['logs']): Decision => {
   const typed = logs.filter((g) => g.typedFallback);
   const notHeard = (s: StepRow) => (s.server?.read as VideoRead | null | undefined)?.heard === false;
   // Two with no words on one question: typing is offered at once on the next ones, with no recording there.
   const micFailed = l.steps.some((s) => l.steps.filter((x) => x.qid === s.qid && notHeard(x)).length >= MAX_VIDEO_TRIES);
   const why = typed.map((g) => {
      const own = l.steps.filter((s) => s.qid === g.qid && s.video_path);
      return own.some(notHeard) || (!own.length && micFailed) ? 'unheard' : own.some(aiMissed) ? 'missed' : null;
   });
   if (!typed.length || why.includes(null)) return d;
   const [line, mark] = why.includes('unheard') ? [NOT_HEARD_VIDEO, 'not_heard_video'] : [AI_MISSED_VIDEO, 'ai_missed_video'];
   return {
      ...d,
      personWhy: d.personWhy.map((w) => (w === COULDNT_RECORD ? line : w)),
      flags: d.flags.map((f) => (f === 'couldnt_record' ? mark : f))
   };
};

/** Instead of "Couldn't record" when they did record and we heard no words in it. */
export const NOT_HEARD_VIDEO = 'We could not hear their video, so they typed instead: listen to it before you decide';

/** Works out and saves the decision for one pre-screening. Null when it has no interview. Never throws. */
export const placeInterview = async (
   store: Store,
   id: string,
   finished = true
): Promise<{ decision: Decision; replay: Replay; loaded: Loaded; wait: PayWait | null } | null> => {
   try {
      const l = await store.byId(id);
      if (!l?.iv) return null;
      const { bars } = await store.settings();
      const r = replay(l);
      const state =
         finished && !r.state.closed ? closeInterview(r.state, askNext(r.state, r.ev).done ? 'complete' : 'silence') : r.state;
      const d = withHonestVideo(decide(state, r.decideEv, bars), l, r.logs);
      // A replay that dropped steps never clears anyone by itself.
      const matched: Decision = r.skipped
         ? { ...d, route: 'person', personWhy: [...d.personWhy, 'Some answers could not be matched to their questions: read the steps'] }
         : d;
      // The low figure of a history that may not be their pay account gives no tier here either.
      const wait = (await store.payWait?.(l.ps.id).catch(() => null)) ?? null;
      const decision: Decision = wait && wait.wait !== 'person' ? { ...matched, tier: null, tierName: null, route: 'person' } : matched;
      await store.place(id, state, decision, stepUpdates(r), finished);
      return { decision, replay: { ...r, state }, loaded: l, wait };
   } catch (err) {
      console.error('interview: place failed', err instanceof Error ? err.message : err);
      return null;
   }
};

/** Their own pre-screening with an interview: open, or already sent and not yet decided (the Messenger link and the help rounds come back to it). */
const mine = (l: Loaded | null): l is Loaded =>
   Boolean(
      l?.iv && l.ps.intake_flow && (l.ps.status === 'open' || ((l.ps.status === 'sent' || l.ps.status === 'graded') && !l.ps.team_decision))
   );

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

/**
 * Engine 2: our AI's look at ONE answer in a follow-up. What they mean, the pay on the paydays they named (looked up in
 * their own papers, by us), and the next question when it does not make sense yet. Never throws; nothing usable = the
 * rules go on without it.
 */
const lookAt = async (
   store: Store,
   deps: Deps,
   l: Loaded,
   r: Replay,
   q: Ask,
   raw: RawAnswer,
   lang: 'en' | 'fil'
): Promise<{ explain: ExplainRead; extra: Record<string, unknown> }> => {
   const words = shownWords(q, l.iv?.asked);
   // For the team: the question as they saw it, and their answer (a video's words are in its own read).
   const row = { q: words.text, ...(raw.kind === 'video' ? {} : { a: answerWords(raw, words.options) }) };
   try {
      if (!(await store.takeAi(l.ps.id, 'explain'))) return { explain: NO_EXPLAIN, extra: { ...row, fail: 'limit' } };
      const subject = `follow:${q.contra ?? 'open'}`;
      const got = await deps.explain({
         gap: q.contra ? gapLine(r.state, r.ev, q.contra) : null,
         question: words.text,
         options: words.options,
         answer: answerWords(raw, words.options),
         how: raw.kind === 'option' ? 'tapped' : raw.kind === 'video' ? 'said on video' : 'typed',
         earlier: r.told.filter((t) => t.qid === subject || t.qid.startsWith(`${subject}:`)),
         facts: explainFacts(l.ps.answers, l.ps.reads, r.state, r.ev, l.ps.job ?? null),
         left: turnsLeft(r.state, q),
         lang,
         // Our own question no longer names it (2026-12-27), so the AI's next one may not either.
         betting: false
      });
      if (!got.out) return { explain: NO_EXPLAIN, extra: { ...row, fail: got.error ?? 'empty' } };
      const fix = payFix(l.ps.answers, l.ps.reads, r.ev, got.out.paydays);
      return {
         explain: toRead(got.out, fix),
         extra: { ...row, note: got.out.note, ...(got.out.paydays.length ? { paydays: got.out.paydays } : {}), ...(got.out.why ? { why: got.out.why } : {}) }
      };
   } catch (err) {
      console.warn('interview: explanation not read', err instanceof Error ? err.message : err);
      return { explain: NO_EXPLAIN, extra: { ...row, fail: 'error' } };
   }
};
/** The same for one saved step in the app (typed, tapped or recorded). Asked twice (a slow phone tries again), the first read stays. */
const explainSaved = async (store: Store, deps: Deps, l: Loaded, seq: number, lang: 'en' | 'fil'): Promise<{ ok: boolean; error?: string; explain?: ExplainRead }> => {
   const step = l.steps.find((s) => s.channel === 'app' && s.seq === seq && s.kind !== 'help');
   if (!step) return { ok: false, error: 'no_step' };
   const had = explainOf(step);
   if (had) return { ok: true, explain: had };
   const r = replay(l, { channel: 'app', seq });
   const q = nextQuestion(r.state, r.ev, lang);
   const raw = rawOf(step);
   if (q.done || q.id !== step.qid || !needsExplain(r.state, r.ev, raw)) return { ok: true, explain: NO_EXPLAIN };
   const x = await lookAt(store, deps, l, r, q, raw, lang);
   return { ok: true, explain: await store.explainSave(l.ps.id, 'app', seq, x.explain, x.extra) };
};
/** check-loan-input prescreen_interview_explain: see lookAt. */
export const explainStep = async (
   store: Store,
   deps: Deps,
   userId: string,
   token: string,
   seq: number,
   lang: 'en' | 'fil'
): Promise<{ ok: boolean; error?: string; explain?: ExplainRead }> => {
   const l = await store.ownOpen(userId, token);
   return mine(l) ? explainSaved(store, deps, l, seq, lang) : { ok: false, error: 'not_found' };
};

/** Recordings made for this video question up to and including `step` (earlier saved recordings + this one's retakes + 1). Pure. */
export const videoAttempts = (steps: StepRow[], step: StepRow): number =>
   steps.filter((s) => s.qid === step.qid && s.video_path && s.seq < step.seq && s.kind !== 'help').length + (step.retakes ?? 0) + 1;

/**
 * check-loan-input prescreen_interview_video: Gemini's read of ONE saved recorded answer. `hears` = this phone asks
 * again when we heard no words (and the switch is on): only then is the read marked, as the replay follows the mark
 * and a page opened before this change would ask a different question.
 */
export const videoStep = async (
   store: Store,
   deps: Deps,
   userId: string,
   token: string,
   seq: number,
   hears = false,
   gate: SoundCheck | null = null
): Promise<{ ok: boolean; error?: string; read?: VideoRead | null }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false, error: 'not_found' };
   return readVideoOf(store, deps, l, seq, {}, hears, gate);
};
/** What the sound check (hearGate.ts) says about one sound file; null = it can't say. Given in by the caller: this file runs on the page's tests too. */
export type SoundHeard = { verdict: 'ok' | 'none' | 'hard'; why: string; words: string };
export type SoundCheck = (soundPath: string) => Promise<SoundHeard | null>;
/** The sound file the phone keeps next to a recorded answer: the same name, ending .wav. Pure. */
export const interviewSoundPath = (videoPath: string): string => videoPath.replace(/\.[a-z0-9]+$/i, '.wav');
/**
 * What the sound check alone can say when our video AI gave nothing: enough for "record again", nothing else in it.
 * `english` is the team's line under the video.
 */
export const soundOnlyRead = (why: 'none' | 'hard'): VideoRead => ({
   answers: false,
   heard: false,
   why,
   lang: '',
   seconds: 0,
   transcript: '',
   english: why === 'none' ? 'Sound check: no words heard.' : 'Sound check: a voice, but the words could not be made out.',
   amounts: [],
   months: null,
   work: null,
   role: null,
   pattern: null,
   people: null,
   tenure_months: null,
   pick: null,
   auth: { reading: false, prompted: false, lying_down: false, person_visible: null },
   show: null
});
/**
 * The sound check's say on one recorded answer (George, 2026-12-20). No words = record again, as when the video AI
 * heard none. Words that can't be made out = asked ONCE per question: after any "record again" there, the clip is
 * kept (two of those send every later question to typing, which is for a phone we cannot hear at all). Pure.
 */
export const soundAsk = (heard: SoundHeard | null, askedBefore: number): 'none' | 'hard' | null =>
   heard?.verdict === 'none' ? 'none' : heard?.verdict === 'hard' && !askedBefore ? 'hard' : null;
/** The read of one saved recorded answer (from the phone, or a video sent on Messenger): `server` in full, `pub` for the phone. */
const readVideoOf = async (
   store: Store,
   deps: Deps,
   l: Loaded,
   seq: number,
   note: Record<string, unknown> = {},
   hears = false,
   gate: SoundCheck | null = null
): Promise<{ ok: boolean; error?: string; read?: VideoRead | null }> => {
   const token = l.ps.token;
   const step = l.steps.find((s) => s.channel === 'app' && s.seq === seq);
   if (!step?.video_path || !step.video_path.startsWith(`${token}/interview-`)) return { ok: false, error: 'no_step' };
   if (step.server && 'read' in step.server) return { ok: true, read: publicRead(step.server.read as VideoRead | null) };
   const r = replay(l, { channel: 'app', seq });
   const q = nextQuestion(r.state, r.ev, 'en');
   if (q.done || q.id !== step.qid || !q.allowVideo) return { ok: false, error: 'not_asked' };
   // The retake limit (MAX_VIDEO_TRIES recordings per video question, the phone enforces it too): a step past it
   // is not read; the server's replay then treats it as a recording that did not work ("Type instead").
   if (videoAttempts(l.steps, step) > MAX_VIDEO_TRIES) {
      await store.stepServer(l.ps.id, 'app', seq, { read: null, refused: 'retake_limit', ...note }, { read: null });
      return { ok: true, read: null };
   }
   // The speech AI listens to the sound file meanwhile (never the show-me video: there they show, not talk).
   const spoken = hears && q.kind === 'video' && q.video && q.video !== 'v_show';
   const listening = gate && spoken ? gate(interviewSoundPath(step.video_path)).catch(() => null) : Promise.resolve(null);
   const got: VideoTry = (await store.takeAi(l.ps.id, 'video'))
      ? await deps
           .readVideo(step.video_path, {
              kind: q.video === 'v_show' ? 'show' : 'answer',
              question: shownWords(q, l.iv?.asked).text,
              work: r.state.story.workKind,
              options: q.options
           })
           .catch((): VideoTry => ({ read: null, fail: 'down' }))
      : { read: null, fail: 'limit' };
   const heardRead = got.read ? settleVideoPick(q, got.read) : null;
   // Engine 2: "I'm paid on the 5th and 20th", said on any video: looked up in their own papers.
   const fix = heardRead?.paydays && engineOf(l) > 1 ? payFix(l.ps.answers, l.ps.reads, r.ev, heardRead.paydays) : null;
   const settled = heardRead && fix ? { ...heardRead, fix } : heardRead;
   const heard = await listening;
   const ask = soundAsk(heard, (q.video && r.state.vids[q.video]?.unheard) || 0);
   const read: VideoRead | null = ask
      ? settled
         ? { ...settled, heard: false, why: ask }
         : soundOnlyRead(ask)
      : settled && hears && q.kind === 'video' && noWords(settled)
        ? { ...settled, heard: false, why: 'none' }
        : settled;
   const sound = heard ? { sound: { verdict: heard.verdict, why: heard.why, words: heard.words.slice(0, 700) } } : {};
   // Not read: why is kept, and videoRetry.ts tries it again later (the phone goes on with "Type instead").
   await store.stepServer(
      l.ps.id,
      'app',
      seq,
      { read, ...(read && settled ? {} : { fail: got.fail ?? 'down' }), ...sound, ...note },
      { read: publicRead(read) }
   );
   return { ok: true, read: publicRead(read) };
};

// ── a video sent on Messenger when the app could not record (3.10 addendum 2) ───────────────────────
/** How long a "send it on Messenger" stays open. */
export const MESSENGER_VIDEO_WAIT_MS = 2 * 3_600_000;
const MV_COPY = {
   got: { en: 'Got it. Thank you! Tap to go on in the app:', fil: 'Nakuha ko. Salamat! I-tap para ituloy sa app:' },
   unknown: {
      en: 'I couldn’t open that video here. Tap the link and type your answer instead:',
      fil: 'Hindi ko mabuksan ang video dito. I-tap ang link at i-type na lang ang sagot mo:'
   },
   stale: { en: 'Thank you! Please open the link to go on:', fil: 'Salamat! Buksan ang link para ituloy:' }
} as const;
export const messengerVideoStrings = (): string[] => Object.values(MV_COPY).flatMap((t) => [t.en, t.fil]);

/**
 * check-loan-input prescreen_interview_wait_video: the phone could not record; they chose to send a short
 * video on Messenger for the question now on screen. The question and its step number are worked out here
 * from the server's own replay (never taken from the phone).
 */
export const waitVideo = async (store: Store, deps: Deps, userId: string, token: string): Promise<{ ok: boolean; error?: string }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false, error: 'not_found' };
   const r = replay(l);
   const q = nextQuestion(r.state, r.ev, 'en');
   if (q.done || !q.allowVideo) return { ok: false, error: 'not_asked' };
   const m: MessengerState = l.iv?.messenger ?? {
      active: false,
      card: null,
      lang: l.contact?.lang ?? 'en',
      asked_at: null,
      qid: null,
      started_at: new Date(deps.now()).toISOString()
   };
   const ok = await store.messengerSet(l.ps.id, {
      ...m,
      wait_video: { qid: q.id, seq: r.state.asked + 1, at: new Date(deps.now()).toISOString() }
   });
   return ok ? { ok: true } : { ok: false, error: 'not_saved' };
};

/**
 * sendpulse-events: an attachment from someone whose interview waits for a Messenger video. A video (Messenger's
 * shape: type "video", payload.url) is downloaded into the link's folder, saved as their answer to the waiting
 * question and read by the same video reader; the bot thanks them and sends the link back. Anything it cannot
 * use (no URL: the payload shape is unverified) → they are asked to tap the link and type instead.
 * True = handled. Never throws.
 */
export const messengerVideo = async (
   store: Store,
   deps: Deps,
   userId: string,
   contactId: string,
   videoUrls: string[]
): Promise<boolean> => {
   try {
      const l = await store.waitingForUser(userId);
      const m = l?.iv?.messenger;
      const w = m?.wait_video;
      if (!l || !m || !w || l.ps.team_decision || !mine(l)) return false;
      if (deps.now() - Date.parse(w.at) > MESSENGER_VIDEO_WAIT_MS) return false;
      const lang = m.lang ?? 'en';
      const link = deps.resumeUrl(l.ps.token);
      const say = (k: keyof typeof MV_COPY) =>
         deps.sendMessenger(contactId, { text: `${MV_COPY[k][lang]}\n${link}`, answers: true }).catch(() => undefined);
      const clear = () => store.messengerSet(l.ps.id, { ...m, wait_video: null });
      const r = replay(l);
      const q = nextQuestion(r.state, r.ev, 'en');
      // Answered some other way since (or the question changed): nothing to attach it to.
      if (q.done || q.id !== w.qid || r.state.asked + 1 !== w.seq || !q.allowVideo) {
         await clear();
         await say('stale');
         return true;
      }
      const got = videoUrls.length ? await deps.fetchVideo(videoUrls[0]).catch(() => null) : null;
      if (!got) {
         console.warn('interview: Messenger video not usable', videoUrls.length ? 'download_failed' : 'no_url');
         await say('unknown');
         return true;
      }
      const path = await deps.putClip(l.ps.token, q.video ?? q.contra ?? 'answer', got.bytes, got.mime);
      const saved =
         path &&
         (await deps.saveAppStep(l.ps.token, { seq: w.seq, qid: q.id, kind: q.kind, fact: q.fact, level: q.level, videoPath: path }));
      if (!saved) {
         await say('unknown');
         return true;
      }
      const fresh = (await store.byId(l.ps.id)) ?? l;
      await readVideoOf(store, deps, fresh, w.seq, { via: 'messenger_video', mime: got.mime, bytes: got.bytes.length });
      if (engineOf(l) > 1 && q.kind === 'follow') await explainSaved(store, deps, (await store.byId(l.ps.id)) ?? fresh, w.seq, lang);
      await clear();
      await say('got');
      return true;
   } catch (err) {
      console.error('interview: Messenger video failed', err instanceof Error ? err.message : err);
      return false;
   }
};

/** A follow-up in our AI's words; engine 2 keeps "That's not right, let me explain" on it and remembers the words. */
const wordFollow = async (store: Store, deps: Deps, l: Loaded, q: Ask, lang: 'en' | 'fil'): Promise<FollowUp | null> => {
   const f = q.template ? await deps.followUp(q.template).catch(() => null) : null;
   if (!f || engineOf(l) < 2) return f;
   const options = withNotRight(f.options, lang);
   if (f.source !== 'ai') return { ...f, options };
   const kept = await store.askedSet(l.ps.id, askedKey(q), { text: f.question, options });
   return { ...f, question: kept.text, options: kept.options ?? options };
};
/** check-loan-input prescreen_interview_follow: the wording of the follow-up now on screen (AI from the template, else the rule-written one). */
export const followWording = async (
   store: Store,
   deps: Deps,
   userId: string,
   token: string,
   lang: 'en' | 'fil'
): Promise<{ ok: boolean; error?: string; question?: string; options?: Array<{ id: string; label: string }>; source?: string; skip?: boolean }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false, error: 'not_found' };
   const r = replay(l);
   const q = nextQuestion(r.state, r.ev, lang);
   const own = q.done ? null : l.iv?.asked?.[askedKey(q)];
   if (own?.skip) return { ok: true, skip: true };
   if (own?.text && !q.done) return { ok: true, question: own.text, options: own.options ?? q.options, source: 'ai' };
   // Engine 3: the one question our AI picks from everything they told and showed us, or none.
   if (!q.done && q.id === OPEN_QID) {
      const o: OpenOut = (await store.takeAi(l.ps.id, 'explain'))
         ? await deps
              .openQuestion({
                 facts: explainFacts(l.ps.answers, l.ps.reads, r.state, r.ev, l.ps.job ?? null),
                 told: r.told.filter((t) => t.answered && !t.qid.startsWith('follow:betting_seen') && !t.qid.startsWith('photo:')),
                 lang
              })
              .catch((): OpenOut => ({ ask: null, choices: [], note: '', why: 'error' }))
         : { ask: null, choices: [], note: '', why: 'limit' };
      const options = o.choices.map((label, i) => ({ id: `c${i + 1}`, label }));
      const kept = await store.askedSet(l.ps.id, askedKey(q), o.ask ? { text: o.ask, options, note: o.note } : { text: '', skip: true, ...(o.why ? { note: o.why } : {}) });
      return kept.text ? { ok: true, question: kept.text, options: kept.options ?? [], source: 'ai' } : { ok: true, skip: true };
   }
   if (q.done || q.kind !== 'follow' || !q.template) return { ok: false, error: 'no_follow' };
   // The 3.8 card keeps its fixed wording; the others may be re-worded, while the budget lasts.
   // (so does the wallet question: it says what came in AND went out, and is never set against what they said)
   if (q.contra === 'said_vs_shown' || q.contra === 'wallet_turnover' || q.last || !(await store.takeAi(l.ps.id, 'follow')))
      return { ok: true, question: q.text, options: q.options, source: 'fallback' };
   const f = await wordFollow(store, deps, l, q, lang);
   return f
      ? { ok: true, question: f.question, options: f.options, source: f.source }
      : { ok: true, question: q.text, options: q.options, source: 'fallback' };
};

/** check-loan-input prescreen_interview_finish: the decision is worked out and saved. The phone is told nothing about it. */
export const finishInterview = async (store: Store, deps: Deps, userId: string, token: string): Promise<{ ok: boolean }> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false };
   // Finished in the app after a Messenger link: the follow-up is closed and the summary goes under the team card.
   if (l.iv?.messenger?.active) {
      await wrapUp(store, deps, l, null);
      return { ok: true };
   }
   return { ok: Boolean(await placeInterview(store, l.ps.id, true)) };
};

const NOT_READ_YET = 'Our AI could not read this one yet. It tries again by itself; or open the video.';
const NOT_READ = 'Our AI could not read this one. Open the video.';
const videoLines = async (deps: Deps, r: Replay, l: Loaded): Promise<VideoLine[]> => {
   const out: VideoLine[] = [];
   for (const g of r.logs) {
      const step = l.steps.find((s) => s.channel === g.channel && s.seq === g.step_seq);
      const late = lateOf(step);
      const read = (step?.server?.read as VideoRead | undefined) ?? late?.read ?? null;
      if (g.mode !== 'video' && !g.typedFallback) continue;
      const missed = !read && step ? aiMissed(step) : false;
      out.push({
         qid: g.qid,
         question: g.qid,
         english: read?.english || (g.typedFallback ? `Typed instead: “${(step?.raw ?? '').slice(0, 160)}”` : missed && !late?.gave_up ? NOT_READ_YET : NOT_READ),
         lang: read?.lang ?? '',
         seconds: read?.seconds ?? 0,
         answers: read?.answers ?? Boolean(g.typedFallback && g.how === 'parser'),
         url: step?.video_path ? await deps.videoUrl(step.video_path).catch(() => null) : null,
         typed: g.typedFallback,
         ...(missed ? { unread: true } : {}),
         ...(read && noWords(read) ? { unheard: true } : {})
      });
   }
   return out;
};

// ── Messenger ───────────────────────────────────────────────────────────────────────────────────────
/** How long after our last question a reply still counts as an answer; later, the question is sent again first. */
export const RESUME_GAP_MS = 6 * 3_600_000;
/** The follow-up stays open this long after it started. */
export const FOLLOWUP_OPEN_MS = 7 * 24 * 3_600_000;
const LINK_COPY = {
   video: {
      en: 'This one is a short video answer. Tap to record it in the app:',
      fil: 'Maikling video ang sagot dito. I-tap para mag-record sa app:'
   },
   photo: { en: 'Tap to add it in the app:', fil: 'I-tap para ilagay ito sa app:' }
} as const;

/**
 * The second message for the same in-app ask: never the ask again. For the money history, the step-by-step guide;
 * for anything else, the link once more. Both say a person helps next (the third message is a ticket).
 */
export const STUCK_COPY = {
   guide: {
      en: 'Not sure how? Here is a step-by-step guide 👉 {link}\n\nStill stuck? Reply here and our team will help.',
      fil: 'Hindi sigurado kung paano? Ito ang step-by-step na guide 👉 {link}\n\nHirap pa rin? Mag-reply dito at tutulungan ka ng team namin.'
   },
   link: {
      en: 'Tap this link to do it in the app 👉 {link}\n\nIf it does not work, reply here and our team will help.',
      fil: 'I-tap ang link na ito para gawin sa app 👉 {link}\n\nKung hindi gumana, mag-reply dito at tutulungan ka ng team namin.'
   }
} as const;
/** The text of that second message. Pure. */
export const stuckText = (q: { id: string }, lang: 'en' | 'fil', links: { guide: string; resume: string }) =>
   q.id === 'photo:history' ? STUCK_COPY.guide[lang].replace('{link}', links.guide) : STUCK_COPY.link[lang].replace('{link}', links.resume);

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
/** Recorded answers and photos are given in the app (a link back to that card); they use no question until answered there. */
export const inApp = (q: Ask) => (q.kind === 'video' && !q.allowType) || q.kind === 'photo';
const lastSeq = (l: Loaded) => Math.max(0, ...l.steps.filter((s) => s.channel === 'messenger').map((s) => s.seq));

/**
 * Sends one question on Messenger. A recorded answer or a photo goes out as a link back to the app's card.
 * A follow-up is worded by the AI from the same validated template as in the app (rule-written when that
 * fails or the budget is used). Returns the option ids in the order they were numbered.
 */
const sendQuestion = async (
   store: Store,
   deps: Deps,
   l: Loaded,
   psid: string,
   q: Ask,
   lang: 'en' | 'fil',
   lead: string | null
): Promise<{ ok: boolean; opts: string[] }> => {
   if (inApp(q)) {
      const text = [
         ...(lead ? [lead, ''] : []),
         q.text,
         '',
         `${LINK_COPY[q.kind === 'photo' ? 'photo' : 'video'][lang]} ${deps.resumeUrl(l.ps.token)}`
      ].join('\n');
      return { ok: (await deps.sendMessenger(psid, { text, label: 'interview_question' })).ok, opts: [] };
   }
   const own = l.iv?.asked?.[askedKey(q)];
   let shown = own?.text ? { ...q, text: own.text, options: own.options ?? q.options } : q;
   if (
      !own?.text &&
      q.kind === 'follow' &&
      q.template &&
      q.contra !== 'said_vs_shown' &&
      q.contra !== 'wallet_turnover' &&
      !q.last &&
      (await store.takeAi(l.ps.id, 'follow'))
   ) {
      const f = await wordFollow(store, deps, l, q, lang);
      if (f?.source === 'ai') shown = { ...q, text: f.question, options: f.options };
   }
   const sent = await deps.sendMessenger(psid, { ...messengerQuestion(shown, lead, lang), label: 'interview_question' });
   return { ok: sent.ok, opts: shown.options.map((o) => o.id) };
};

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
      const at = new Date(deps.now()).toISOString();
      if (
         !l.iv &&
         !(await store.messengerSet(id, { active: false, card, lang: l.contact.lang, asked_at: null, qid: null, started_at: at }))
      )
         return false;
      const fresh = (await store.byId(id)) ?? l;
      const r = replay(fresh);
      const q = askNext(r.state, r.ev, l.contact.lang);
      if (q.done) return false;
      const sent = await sendQuestion(store, deps, fresh, l.contact.psid, q, l.contact.lang, null);
      if (!sent.ok) return false;
      await store.messengerSet(id, {
         active: true,
         card,
         lang: l.contact.lang,
         asked_at: at,
         qid: q.id,
         started_at: fresh.iv?.messenger?.started_at ?? at,
         opts: sent.opts
      });
      await deps
         .sendTeam(
            card.chat,
            `🗣 Income interview: asking on Messenger, one short question at a time (at most ${limitsOf(r.state, r.ev).total - r.state.asked} more). The summary posts here when they finish.`,
            card.msg
         )
         .catch(() => undefined);
      return true;
   } catch (err) {
      console.error('interview: start follow-up failed', err instanceof Error ? err.message : err);
      return false;
   }
};

/** Who lives on their money, when sign-up and the interview do not say the same: one line with both, or nothing. */
const familyLines = async (store: Store, l: Loaded, state: InterviewState): Promise<string[]> => {
   const f = l.ps.user_id ? await store.family?.(l.ps.user_id).catch(() => null) : null;
   const line = f ? familyCardLine(f.said, f.changes, state.facts.household.value) : null;
   return line ? [`👪 Lives on their money. ${line}`] : [];
};

/** The end, from either channel: decision saved, the Messenger follow-up closed, the summary under the team card. */
const wrapUp = async (store: Store, deps: Deps, l: Loaded, thank: string | null): Promise<void> => {
   const placed = await placeInterview(store, l.ps.id, true);
   const m = l.iv?.messenger;
   if (!placed || !m) return;
   await store.messengerSet(l.ps.id, { ...m, active: false, qid: null });
   if (thank) await deps.sendMessenger(thank, { text: UI_COPY.thanks[m.lang], answers: true }).catch(() => undefined);
   if (m.card)
      await deps
         .sendTeam(
            m.card.chat,
            [
               ...teamCardLines(placed.decision, await videoLines(deps, placed.replay, placed.loaded)),
               ...(placed.wait ? [placed.wait.line] : []),
               ...(await familyLines(store, placed.loaded, placed.replay.state)),
               ...explainedLines(placed.loaded.steps)
            ]
               .join('\n')
               .slice(0, 3900),
            m.card.msg
         )
         .catch(() => undefined);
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
      // A person on the team is talking with them: their conversation until they have been quiet for 2 hours.
      if (await deps.teamStepIn(contactId, teamQuietSince(m.asked_at, now))) return false;
      const r = replay(l);
      const cur = askNext(r.state, r.ev, m.lang);
      if (cur.done) {
         await wrapUp(store, deps, l, contactId);
         return true;
      }
      const ask = async (q: Ask, lead: string | null) => {
         const sent = await sendQuestion(store, deps, l, contactId, q, m.lang, lead);
         if (sent.ok) await store.messengerSet(l.ps.id, { ...m, asked_at: new Date(now).toISOString(), qid: q.id, opts: sent.opts });
         else console.warn('interview: question not sent');
         return sent.ok;
      };
      // Waiting on a recording or a photo in the app (or the question changed since we asked, e.g. they
      // answered in the app): the current question goes out; no try is used. The SAME in-app question is asked
      // ONCE: a message after it gets help instead (the how-to guide for the money history, else the link once
      // more), and the one after that is not ours (false), so it reaches the team as a ticket ("I can't send
      // it" must be read by a person).
      if (inApp(cur) || m.qid !== cur.id) {
         const same = m.qid === cur.id;
         if (same && m.again === cur.id) return false;
         if (same) {
            const text = stuckText(cur, m.lang, { guide: deps.guideUrl(l.ps.token, m.lang), resume: deps.resumeUrl(l.ps.token) });
            if ((await deps.sendMessenger(contactId, { text, answers: true })).ok)
               await store.messengerSet(l.ps.id, { ...m, asked_at: new Date(now).toISOString(), again: cur.id });
            else console.warn('interview: help not sent');
            return true;
         }
         const sent = await sendQuestion(store, deps, l, contactId, cur, m.lang, null);
         if (!sent.ok) console.warn('interview: question not sent');
         else await store.messengerSet(l.ps.id, { ...m, asked_at: new Date(now).toISOString(), qid: cur.id, opts: sent.opts, again: null });
         return true;
      }
      // A numbered reply picks from the options as they were numbered in OUR message.
      const pick = /^\s*#?(\d{1,2})[.)]?\s*$/.exec(text);
      const picked = pick && m.opts?.[Number(pick[1]) - 1];
      const raw: RawAnswer = picked
         ? { kind: 'option', id: picked, ms: Math.max(0, now - Date.parse(m.asked_at)) }
         : { kind: 'text', text, numbered: !m.opts?.length, ms: Math.max(0, now - Date.parse(m.asked_at)) };
      const wantsAi = needsAi(r.state, r.ev, raw);
      const wantsLook = needsExplain(r.state, r.ev, raw);
      // Back after a long silence with something that is not an answer: the open question again, no try used.
      // (engine 2: a follow-up is answered in their own words, so only a "hi" or an "ok" is not an answer)
      const greeting = wantsLook && raw.kind === 'text' && raw.text.trim().split(/\s+/).length < 3 && !/\d/.test(raw.text);
      if (now - Date.parse(m.asked_at) > RESUME_GAP_MS && (wantsAi || greeting)) return await ask(cur, UI_COPY.welcomeBack[m.lang]);
      let ai: AiRead | undefined;
      if (wantsAi && (await store.takeAi(l.ps.id, 'classify'))) {
         ai = await deps
            .classify({
               fact: cur.kind === 'follow' ? 'follow' : (cur.fact ?? 'kept'),
               question: cur.text,
               answer: text,
               options: cur.kind === 'follow' ? cur.options : undefined
            })
            .catch((): AiRead => ({ failed: true }));
      }
      const look = wantsLook ? await lookAt(store, deps, l, r, cur, raw, m.lang) : null;
      await store.stepAdd(l.ps.id, {
         channel: 'messenger',
         seq: lastSeq(l) + 1,
         qid: cur.id,
         kind: cur.kind,
         fact: cur.fact,
         level: cur.level,
         raw: picked ? null : text.slice(0, 500),
         option: picked || null,
         ms: raw.ms ?? null,
         server: ai ? { ai } : look ? { explain: look.explain, ...look.extra } : null
      });
      const state = applyAnswer(r.state, r.ev, raw, ai, r.ev, look?.explain);
      const next = askNext(state, r.ev, m.lang);
      if (next.done) {
         await wrapUp(store, deps, (await store.byId(l.ps.id)) ?? l, contactId);
         return true;
      }
      await ask(next, null);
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
export const interviewGate = async (store: Store, deps: Deps, id: string, card: { chat: number | string; msg: number }): Promise<boolean> =>
   (await interviewGateInfo(store, deps, id, card))?.stop ?? false;

/**
 * interviewGate with the why: stop = a person decides or it's still asking; asking = still asking on Messenger;
 * major = the major flags (late bill, late with a lender, …). Null = no interview on this pre-screening.
 * Posts the summary under the card (and may start the Messenger follow-up), like interviewGate.
 */
export const interviewGateInfo = async (
   store: Store,
   deps: Deps,
   id: string,
   card: { chat: number | string; msg: number },
   /** The check runs again (heldAgain.ts): its summary is already under the card. */
   quiet = false
): Promise<{ stop: boolean; asking: boolean; major: string[] } | null> => {
   const placed = await placeInterview(store, id, false);
   if (!placed) return null;
   const { decision, replay: r, loaded } = placed;
   const asking = !askNext(r.state, r.ev).done && (await startFollowup(store, deps, id, card));
   const lines = quiet
      ? []
      : [
           ...teamCardLines(decision, await videoLines(deps, r, loaded)),
           ...(placed.wait ? [placed.wait.line] : []),
           ...(await familyLines(store, loaded, r.state)),
           ...explainedLines(loaded.steps)
        ];
   if (!quiet) await deps
      .sendTeam(
         card.chat,
         [...lines, ...(asking ? ['', '💬 Still asking on Messenger; this updates when they finish.'] : [])].join('\n').slice(0, 3900),
         card.msg
      )
      .catch(() => undefined);
   return { stop: asking || blocksAuto(decision), asking, major: decision?.majorFlags ?? [] };
};

// ── help rounds (spec 3.12 addendum) ────────────────────────────────────────────────────────────────
/** The upload card a help item's photo goes to (the same reader and evidence as the income cards). */
export const HELP_CARD: Record<string, 'proof' | 'gcash' | 'bill'> = { proof: 'proof', history: 'gcash', bill: 'bill' };
/**
 * The two minor flags that can be explained (3.12: "a minor flag that can be explained"): a bill late under
 * 2 months, one lending app not late. Taken: a receipt / payment-plan picture (the help table's ask and its
 * alternative), a short video, or a typed explanation. Saved as a help step (seq 101–106, qid help:<item>);
 * the files go to the link's "extra" folder and never replace an income card's answer.
 * Only a picture or a video clears the flag for scoring (EXPLAIN_CLEARS, intakeInterviewHelp.ts); a typed
 * explanation is kept for the team and the flag still counts.
 */
export const HELP_EXPLAIN = new Set(['late_bill', 'lending_app']);
const EXPLAIN_OPTIONS = new Set(['receipt', 'plan']);
/** How they explained this item, from their saved help steps (a picture or a video wins over words); null = nothing usable. Pure. */
export const explained = (steps: StepRow[], item: string): ExplainVia | null => {
   const mine = steps.filter((s) => s.kind === 'help' && s.qid === `help:${item}`);
   if (mine.some((s) => EXPLAIN_OPTIONS.has(s.option_id ?? ''))) return 'picture';
   if (mine.some((s) => Boolean(s.video_path))) return 'video';
   if (mine.some((s) => (s.raw ?? '').trim().length >= 8)) return 'typed';
   return null;
};
/** The evidence with the cleared minor flags taken out (through Loaded.extra, which evidenceOf already honours). Pure. */
const withExplained = (l: Loaded, h: HelpState): Loaded => {
   const done = new Set(clearedFlags(h));
   if (!done.size) return l;
   return {
      ...l,
      extra: {
         ...l.extra,
         ...(done.has('late_bill') ? { lateBill: 'none' as const } : {}),
         desperation: { ...(l.extra.desperation ?? {}), ...(done.has('lending_app') ? { lendingApps: 0 } : {}) } as Evidence['desperation']
      }
   };
};
export type HelpReply =
   | { ok: false; error: string }
   | {
        ok: true;
        done: false;
        item: string;
        alt: string | null;
        round: number;
        text: string;
        /** Where its files go: an income card, or "extra" for an explain item (never an income card's answer). */
        card: 'proof' | 'gcash' | 'bill' | 'extra';
        multiple: boolean;
        options: Array<{ id: string; label: string }>;
        /** The help step's number for pre_screening_interview_save (101–106). */
        seq: number;
        /** A minor flag to explain: a picture, or a short typed / recorded explanation. */
        explain: boolean;
     }
   | {
        ok: true;
        done: true;
        outcome: 'passed' | 'not_now' | 'major' | 'nothing_fixable';
        text: string | null;
        link: string | null;
        retry_on?: string | null;
        /** For "not now": what would help next time, as item keys (the card words them; never a score). */
        would?: string[];
     };

/**
 * check-loan-input prescreen_interview_help: one turn of the help rounds. With no `input` it says what to
 * ask now (or that there is nothing to ask); with `input` it records what they did with the ask
 * ('given' = they added it and the reader has read it, or left their explanation; 'cant'; 'later'),
 * re-scores from the server's own evidence, and says what comes next. Asked here: the three proofs (income
 * proof, 30-day history, one bill) and the two explainable minor flags, each with its alternative. The
 * phone is told the words to show, never a score or a bar.
 */
export const helpTurn = async (
   store: Store,
   deps: Deps,
   userId: string,
   token: string,
   lang: 'en' | 'fil',
   input: { item: string; result: 'given' | 'cant' | 'later' } | null
): Promise<HelpReply> => {
   const l = await store.ownOpen(userId, token);
   if (!mine(l)) return { ok: false, error: 'not_found' };
   const { bars } = await store.settings();
   const today = new Date(deps.now() + 7 * 3_600_000).toISOString().slice(0, 10);
   const work = (h: HelpState) => {
      const r = replay(withExplained(l, h));
      const state = r.state.closed ? r.state : closeInterview(r.state, 'complete');
      const d = decide(state, r.decideEv, bars);
      // Only evidence items and the explainable flags are asked in the wired rounds; fact asks are not (yet).
      let help = h;
      let ask = helpNext(d, r.decideEv, help, lang, today);
      for (let i = 0; i < 8 && !ask.done && !(ask.item in HELP_CARD) && !HELP_EXPLAIN.has(ask.item); i += 1) {
         help = { ...help, cantAlt: [...help.cantAlt, ask.item] };
         ask = helpNext(d, r.decideEv, help, lang, today);
      }
      return { r, state, d, help, ask };
   };
   // The ask they are answering is the one we last sent (kept with the help state): by now the evidence may
   // already hold what they added, so it cannot be worked out again from the evidence.
   type Saved = HelpState & { pending?: { item: string; alt: string | null } | null };
   const saved = (l.iv?.help ?? emptyHelp()) as Saved;
   let help: HelpState = saved;
   const pending = saved.pending ?? null;
   // "Given" for an explain item counts only when their explanation or picture is saved.
   const via = pending && HELP_EXPLAIN.has(pending.item) ? explained(l.steps, pending.item) : null;
   const given = input?.result === 'given' && pending && HELP_EXPLAIN.has(pending.item) ? via !== null : true;
   if (input && pending && pending.item === input.item && given) {
      if (input.result === 'later') {
         return { ok: true, done: true, outcome: 'nothing_fixable', text: null, link: deps.resumeUrl(token) };
      }
      const before = l.iv?.result ?? work(saved).d;
      const asked = {
         done: false as const,
         item: pending.item as Parameters<typeof helpApply>[1]['item'],
         alt: pending.alt,
         round: Math.floor(saved.asks / 2) + 1,
         kind: 'photo' as const,
         fact: null,
         text: '',
         options: [],
         allowPhoto: true,
         allowType: false
      };
      // Re-scored with what was just added (for an explain item, the explanation itself).
      const how = input.result === 'given' ? (via ?? undefined) : undefined;
      const after = input.result === 'given' ? work(helpApply(saved, asked, 'given', before, null, how)).d : null;
      help = helpApply(saved, asked, input.result, before, after, how);
   }
   const cur = work(help);
   const end = cur.ask.done ? cur.ask : null;
   const next = cur.ask.done ? null : { item: cur.ask.item, alt: cur.ask.alt };
   await store.place(l.ps.id, cur.state, cur.d, [], true, {
      ...cur.help,
      closed: end ? end.outcome : null,
      retry_on: end?.retryOn ?? null,
      would_change: end?.wouldChange ?? [],
      pending: next
   } as HelpState);
   if (end) {
      // The team sees which asks lifted them over, or what "not now" would need.
      const card = l.iv?.messenger?.card;
      const lines = helpTeamLines(cur.help, end);
      if (card && lines.length && input) await deps.sendTeam(card.chat, lines.join('\n'), card.msg).catch(() => undefined);
      return {
         ok: true,
         done: true,
         outcome: end.outcome,
         text: end.outcome === 'major' || end.outcome === 'nothing_fixable' ? null : end.text,
         link: null,
         ...(end.outcome === 'not_now'
            ? {
                 retry_on: end.retryOn,
                 would: [
                    ...new Set(whatWouldHelp(cur.d, cur.r.decideEv, emptyHelp()).map((x) => (x.item.startsWith('fact:') ? 'fact' : x.item)))
                 ]
              }
            : {})
      };
   }
   const ask = cur.ask as Extract<typeof cur.ask, { done: false }>;
   const explain = HELP_EXPLAIN.has(ask.item);
   return {
      ok: true,
      done: false,
      item: ask.item,
      alt: ask.alt,
      round: ask.round,
      text: ask.text,
      card: explain ? 'extra' : HELP_CARD[ask.item],
      multiple: ask.item === 'history',
      options: ask.options,
      seq: 101 + Math.min(5, cur.help.asks),
      explain
   };
};

/**
 * One kind Messenger nudge per help round, only while their 24-hour window is open (otherwise nothing is
 * sent at all). True when it went out. Called per pre-screening by whatever schedules it.
 */
export const helpNudge = async (store: Store, deps: Deps, id: string): Promise<boolean> => {
   const l = await store.byId(id);
   const h = l?.iv?.help;
   if (!l || !h || h.closed || !h.asks || l.ps.team_decision || !l.contact?.psid) return false;
   if (!helpNudgeDue(h, await deps.windowOpen(l.contact.psid).catch(() => false))) return false;
   const sent = await deps.sendMessenger(l.contact.psid, { text: `${HELP_COPY.nudge[l.contact.lang]}\n${deps.resumeUrl(l.ps.token)}`, label: 'interview_help_nudge' });
   if (!sent.ok || !l.iv?.state || !l.iv.result) return false;
   await store.place(id, l.iv.state, l.iv.result, [], true, helpNudged(h));
   return true;
};

export { DEFAULT_BARS };
