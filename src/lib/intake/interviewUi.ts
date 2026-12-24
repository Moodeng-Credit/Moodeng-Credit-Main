// Income interview on the phone: the small pure pieces the cards use (src/app/screen/intake/InterviewFlow.tsx),
// kept here so they are tested without a browser (src/test/interviewUi.test.ts).
import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';
import {
   type AiRead,
   applyAnswer,
   type Engine,
   ENGINE,
   type Evidence,
   evidenceTimeline,
   type ExplainRead,
   type InterviewState,
   needsExplain,
   nextQuestion,
   type Question,
   type RawAnswer,
   replayStep,
   seedState,
   type VideoRead
} from '@/lib/intake/interview';

/** One saved step as pre_screening_interview_start returns it (their own raw answer + the public part of the server's read). */
export type SavedStep = {
   seq: number;
   qid: string;
   kind: string;
   fact: string | null;
   raw: string | null;
   option_id: string | null;
   ms: number | null;
   video: boolean;
   retakes: number | null;
   pub: { ai?: AiRead; read?: VideoRead | null; explain?: ExplainRead } | null;
};
/** The words our AI wrote for a question (by question id and level), as the server kept them. */
export type AskedWords = { text?: string; options?: Array<{ id: string; label: string }>; skip?: boolean };
export type StartReply = {
   on?: boolean;
   status?: string;
   steps?: SavedStep[];
   late?: boolean;
   answers?: IntakeAnswers;
   reads?: IntakeReads;
   /** The rules this interview is played by (fixed when it started). Missing = 1. */
   engine?: number;
   asked?: Record<string, AskedWords>;
} | null;
export const engineIn = (r: StartReply): Engine => (r?.engine === 2 || r?.engine === 3 ? (Math.min(r.engine, ENGINE) as Engine) : 1);

/**
 * What happens after the income cards: 'skip' = today's flow, exactly as before (the switch is off, or the
 * pre-screening is no longer open); 'run' = the interview. (A call that failed never comes here from the
 * interview itself: it shows "Try again", InterviewStartCard.tsx.)
 */
export const afterCards = (reply: StartReply, failed = false): 'skip' | 'run' => (!failed && reply?.on === true ? 'run' : 'skip');

export const rawFromStep = (s: SavedStep): RawAnswer => {
   if (s.video) return { kind: 'video', read: s.pub?.read ?? null, retakes: s.retakes ?? 0, ms: s.ms };
   if (s.option_id === 'photo_read' || s.option_id === 'photo_unread') return { kind: 'photo', ok: s.option_id === 'photo_read', ms: s.ms };
   if (s.option_id) return { kind: 'option', id: s.option_id, ms: s.ms };
   return { kind: 'text', text: s.raw ?? '', ms: s.ms };
};

/**
 * A second sitting, a reload, another phone: the state rebuilt from their saved steps (only the main
 * questions, not the help rounds from 101 on; a step that no longer matches the question the engine asks is left out).
 * `unread`: the last answer is a follow-up our AI has not looked at yet (they reloaded while it was looking).
 */
export const resumeState = (
   answers: IntakeAnswers,
   reads: IntakeReads,
   steps: SavedStep[] = [],
   engine: Engine = 1
): { state: InterviewState; ev: Evidence; used: number; unread: number | null } => {
   const list = [...steps].filter((x) => x.seq <= 100).sort((a, b) => a.seq - b.seq);
   // Each step with the evidence it was asked under, as the server's replay does (a photo is on file from its own step on).
   const tl = evidenceTimeline(
      answers,
      reads,
      {},
      list.map((s) => s.qid)
   );
   let state = seedState(tl.answers, tl.at[0], engine);
   let used = 0;
   let unread: number | null = null;
   const saved = list.map((s) => ({ qid: s.qid, raw: rawFromStep(s), ai: s.pub?.ai, explain: s.pub?.explain }));
   for (const [i, s] of saved.entries()) {
      if (nextQuestion(state, tl.at[i], 'en').done) break;
      const next = replayStep(state, tl.at, i, s, saved);
      if (!next) continue;
      unread = i === saved.length - 1 && !s.explain && needsExplain(state, tl.at[i], s.raw) ? list[i].seq : null;
      state = next;
      used += 1;
   }
   return { state, ev: tl.at[list.length], used, unread };
};

/** What the server rebuilds from a saved step with no recording, no option and no words (rawOf): a recording that did not work. */
export const NOT_RECORDED: RawAnswer = { kind: 'text', text: '' };

/**
 * What the phone saves and applies for one answer, in order. Words on a video card the engine does not take
 * words on yet (hotfix 2026-12-01: the camera was refused on this card, so the engine never heard of a
 * failed recording, and the first typed answer was lost): the refusal first, saved and applied as the failed
 * attempt the server rebuilds (NOT_RECORDED), then the words on the re-ask (when it comes). A recording that
 * could not be uploaded is saved with no video, so it is applied as NOT_RECORDED too (as the server does). Pure.
 */
export const phoneSteps = (state: InterviewState, ev: Evidence, ask: Ask, raw: RawAnswer, videoPath: string | null = null): PhoneStep[] => {
   if (raw.kind === 'video' && !videoPath) return [{ ask, raw: { ...NOT_RECORDED, ms: raw.ms } }];
   if (raw.kind !== 'text' || ask.kind !== 'video' || ask.allowType) return [{ ask, raw }];
   const failed: PhoneStep = { ask, raw: { ...NOT_RECORDED, ms: raw.ms } };
   const again = nextQuestion(applyAnswer(state, ev, failed.raw), ev, 'en');
   return !again.done && again.id === ask.id && again.allowType ? [failed, { ask: again, raw }] : [failed];
};
type Ask = Extract<Question, { done: false }>;
export type PhoneStep = { ask: Ask; raw: RawAnswer };

/** "2 of about 5". */
export const progressText = (template: string, n: number, of: number) => template.replace('{n}', String(n)).replace('{of}', String(of));

/** Which intake upload card a photo ask uses (the same bucket folder, reader and file rules as the income cards). */
export const PHOTO_CARD: Record<string, 'proof' | 'bill' | 'gcash' | 'extra'> = {
   proof: 'proof',
   history: 'gcash',
   bill: 'bill',
   other_account: 'extra'
};
/** Where a recorded answer goes in the pre-screenings bucket (the database only takes this folder + prefix). */
export const interviewClipPath = (token: string, video: string, mime: string, id: string) =>
   `${token}/interview-${video.replace(/[^a-z0-9_]/g, '')}-${id}.${mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4'}`;
