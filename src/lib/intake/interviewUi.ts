// Income interview on the phone: the small pure pieces the cards use (src/app/screen/intake/InterviewFlow.tsx),
// kept here so they are tested without a browser (src/test/interviewUi.test.ts).
import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';
import {
   type AiRead,
   applyAnswer,
   type Evidence,
   evidenceOf,
   type InterviewState,
   nextQuestion,
   type RawAnswer,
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
   pub: { ai?: AiRead; read?: VideoRead | null } | null;
};
export type StartReply = {
   on?: boolean;
   status?: string;
   steps?: SavedStep[];
   late?: boolean;
   answers?: IntakeAnswers;
   reads?: IntakeReads;
} | null;

/**
 * What happens after the income cards: 'skip' = today's flow, exactly as before (the switch is off, the
 * call failed, or the pre-screening is no longer open); 'run' = the interview.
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
 * questions, seq 1–12; a step that no longer matches the question the engine asks is left out).
 */
export const resumeState = (
   answers: IntakeAnswers,
   reads: IntakeReads,
   steps: SavedStep[] = []
): { state: InterviewState; ev: Evidence; used: number } => {
   const ev = evidenceOf(answers, reads);
   let state = seedState(answers, ev);
   let used = 0;
   for (const s of [...steps].filter((x) => x.seq <= 12).sort((a, b) => a.seq - b.seq)) {
      const q = nextQuestion(state, ev, 'en');
      if (q.done) break;
      if (q.id !== s.qid) continue;
      state = applyAnswer(state, ev, rawFromStep(s), s.pub?.ai);
      used += 1;
   }
   return { state, ev, used };
};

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
