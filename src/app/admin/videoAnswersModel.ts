// What admin_video_answers sends back, checked, and the lines the team reads. Pure (src/test/videoAnswersModel.test.ts).
import { fairFit, type Fit } from '../../../supabase/functions/_shared/videoQuestions';

export type { Fit };
export type TeamAnswer = {
   n: number;
   kind: string;
   question: string;
   paper: string;
   via: 'page' | 'camera' | 'typed' | null;
   path: string | null;
   seconds: number | null;
   typed: string | null;
   shownAt: string | null;
   shownCount: number;
   savedAt: string | null;
   readError: string | null;
   read: {
      transcript: string;
      english: string;
      fit: Fit;
      why: string;
      personVisible: boolean | null;
      onePerson: boolean | null;
      reading: boolean;
      prompted: boolean;
   } | null;
};
export type TeamVideoAnswers = {
   on: boolean;
   set: {
      id: string;
      context: 'new' | 'loan';
      status: 'open' | 'sent' | 'waived';
      sentAt: string | null;
      decision: 'ok' | 'call' | null;
      decidedBy: string | null;
   } | null;
   answers: TeamAnswer[];
};

export const FIT_LABEL: Record<Fit, string> = { fits: 'Fits the paper', differs: 'Different from the paper', cant_tell: 'Cannot compare' };

const rec = (v: unknown): Record<string, unknown> | null =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);

const toAnswer = (raw: unknown): TeamAnswer | null => {
   const a = rec(raw);
   if (!a || typeof a.n !== 'number') return null;
   const r = rec(a.read);
   return {
      n: a.n,
      kind: str(a.kind) ?? '',
      question: str(a.question) ?? '',
      paper: str(a.paper) ?? '',
      via: a.via === 'page' || a.via === 'camera' || a.via === 'typed' ? a.via : null,
      path: str(a.path),
      seconds: num(a.seconds),
      typed: str(a.typed),
      shownAt: str(a.shown_at),
      shownCount: num(a.shown_count) ?? 0,
      savedAt: str(a.saved_at),
      readError: str(a.read_error),
      read: r
         ? {
              transcript: str(r.transcript) ?? '',
              english: str(r.english) ?? '',
              fit: r.fit === 'fits' || r.fit === 'differs' ? r.fit : 'cant_tell',
              why: str(r.why) ?? '',
              personVisible: bool(r.person_visible),
              onePerson: bool(r.one_person),
              reading: r.reading === true,
              prompted: r.prompted === true
           }
         : null
   };
};

export const parseVideoAnswers = (raw: unknown): TeamVideoAnswers | null => {
   const r = rec(raw);
   if (!r || typeof r.on !== 'boolean') return null;
   const s = rec(r.set);
   return {
      on: r.on,
      set:
         s && typeof s.id === 'string'
            ? {
                 id: s.id,
                 context: s.context === 'new' ? 'new' : 'loan',
                 status: s.status === 'sent' || s.status === 'waived' ? s.status : 'open',
                 sentAt: str(s.sent_at),
                 decision: s.decision === 'ok' || s.decision === 'call' ? s.decision : null,
                 decidedBy: str(s.decided_by)
              }
            : null,
      answers: (Array.isArray(r.answers) ? r.answers : []).map(toAnswer).filter((a): a is TeamAnswer => Boolean(a))
   };
};

/**
 * The AI's comparison as the team may read it: an answer read before the code's own check (fairFit) is held to it here,
 * so the clips never say "fits" next to a "What doesn't add up" line that says it was not checked. Pure.
 */
export const shownFit = (a: TeamAnswer, ownNames: readonly (string | null)[]): { fit: Fit; why: string } | null =>
   a.read ? fairFit(a, a.read, ownNames) : null;
/** Whose name is on the money decides this one: wait for their name before saying it fits. Pure. */
export const needsOwnName = (d: TeamVideoAnswers | null): boolean =>
   !!d?.answers.some((a) => a.kind === 'money_in' && a.read?.fit === 'fits');

/** Minutes between seeing the question and sending the answer that make it worth a line (videoAnswers.ts SLOW_ANSWER_S). */
const SLOW_MINUTES = 5;
/** What stands out about one answer. Facts only, the same ones the Telegram card carries (videoAnswers.ts answerNotes). */
export const answerNoteLines = (a: TeamAnswer): string[] => {
   const out: string[] = [];
   if (a.via === 'typed') out.push('Typed, no video');
   if (a.via === 'camera') out.push('Filmed with the phone’s camera app, so they saw the question first');
   if (a.via === 'page' && a.shownCount > 2) out.push(`Started recording ${a.shownCount} times`);
   const minutes = a.shownAt && a.savedAt ? (Date.parse(a.savedAt) - Date.parse(a.shownAt)) / 60_000 : 0;
   if (minutes > SLOW_MINUTES) out.push(`Sent ${Math.round(minutes)} minutes after seeing the question`);
   if (a.read?.personVisible === false) out.push('Face not visible');
   // Only next to their own face: with nobody in view (a dark or covered camera) the AI says "not one person" too.
   if (a.read?.personVisible === true && a.read.onePerson === false) out.push('Someone else in the picture');
   if (a.read?.reading) out.push('Seems to read the answer out');
   if (a.read?.prompted) out.push('Someone tells them what to say');
   return out;
};

/** The server's reads (and its one retry) are over by then: what is still missing will not come by itself. */
const READS_OVER_MS = 6 * 60_000;
/** reading = the AI is still at it · ask = it gave up (Gemini was busy): ask it again · done = nothing to wait for. Pure. */
export const readsState = (d: TeamVideoAnswers, now: number): 'done' | 'reading' | 'ask' => {
   if (d.set?.status !== 'sent' || d.answers.every((a) => !a.savedAt || a.read)) return 'done';
   return d.set.sentAt && now - Date.parse(d.set.sentAt) < READS_OVER_MS ? 'reading' : 'ask';
};

/** The one line under the title. */
export const videoAnswersLine = (d: TeamVideoAnswers): string => {
   const { set, answers } = d;
   if (!set) return 'Not asked yet. They get three questions with their next step in the app.';
   if (set.status === 'waived') return `Skipped${set.decidedBy ? ` by ${set.decidedBy}` : ''}. They are not asked for videos.`;
   if (set.status === 'open') return `Started: ${answers.filter((a) => a.savedAt).length} of ${answers.length} answered.`;
   if (set.decision) return `${set.decision === 'ok' ? 'Answers fit' : 'Ask on a call'}${set.decidedBy ? `, says ${set.decidedBy}` : ''}.`;
   return 'All answered. Watch them, then say what you think.';
};
