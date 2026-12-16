// Papers sent after the pre-screening was sent (2026-12-17). The interview and its help round ask for papers after Send
// too, and since PR 2336 they are kept (pre_screening_intake_save: income_files[].added_at). The grade ran at Send, so
// nothing read them for the 0-100 score or for gambling. Now the 30-min sweep does, once they have stopped sending.
//
// What it may never do (George: "you and Emma still decide"):
//   - turn anyone down or approve anyone. Gambling on these papers is kept apart from grade.gambling, which can turn
//     somebody down on its own (preScreeningAsk.gamblingNotFit): here it is a 🎰 line for the team and no automatic ✅.
//   - start the 2-hour medical clock again, or start one: graded_at and the medical read stay as they were.
//   - move the points of their answers: only what the papers show is graded again.
//   - touch the score while questions are out on Messenger (two rounds without good answers and a low score is an
//     automatic ❌): only the gambling check runs then, and the score waits until that is over.
//
// The reading is in latePapersRead.ts and the grade (preScreening.ts). Pure, no AI and no database here.
import type { LeftOutFile } from './leftOutPhotos.ts';

/** One entry of pre_screenings.income_files. A bill is a cost, never read for income or gambling. */
export type PaperFile = { path: string; name?: string | null; mime?: string | null; kind?: string | null; added_at?: string | null };
/**
 * On the grade. files = the gambling mark of each late paper; scored = the paths the score is done with: read, or the
 * team was told it could not be (a password, three tries that did not work).
 */
export type LatePapers = { files: LeftOutFile[]; scored: string[] };

export const latePapersOf = (files: unknown): PaperFile[] =>
   (Array.isArray(files) ? (files as Array<PaperFile | null>) : []).filter((f): f is PaperFile => Boolean(f?.path && f.added_at && f.kind !== 'bill'));

type Graded = { late_papers?: LatePapers | null } | null | undefined;
/** Not in the score yet. Pure. */
export const unscoredPapers = (files: unknown, grade: Graded): PaperFile[] => {
   const done = new Set(grade?.late_papers?.scored ?? []);
   return latePapersOf(files).filter((f) => !done.has(f.path));
};
/** Not checked for gambling yet. Pure. */
export const uncheckedPapers = (files: unknown, grade: Graded): PaperFile[] => {
   const done = new Set((grade?.late_papers?.files ?? []).map((f) => f.path));
   return latePapersOf(files).filter((f) => !done.has(f.path));
};
/** A red flag while one waits: no automatic ✅ over a paper nobody has read. Pure. */
export const unreadPaperFlag = (files: unknown, grade: Graded): string | null =>
   uncheckedPapers(files, grade).length ? 'a paper they sent after applying has not been read yet' : null;

const uniq = (v: string[]) => [...new Set(v)];
/** What the team reads, without the emoji: what was found, else what could not be checked; null = nothing to say. Pure. */
export const latePapersWords = (l: LatePapers | null | undefined): string | null => {
   if (!l) return null;
   const names = uniq(l.files.flatMap((f) => f.names ?? []));
   const ai = uniq(l.files.flatMap((f) => f.ai ?? [])).filter((n) => !names.includes(n));
   const where = 'a paper they sent after applying';
   if (names.length) return `Gambling on ${where}: ${names.slice(0, 4).join(', ')}. Open it in their files and decide`;
   if (ai.length) return `May be betting on ${where}: ${ai.slice(0, 3).join(', ')}. Open it in their files and look`;
   const open = l.files.filter((f) => !f.ok).length;
   return open ? `${open === 1 ? 'A paper' : `${open} papers`} they sent after applying couldn’t be checked for gambling` : null;
};
/** The same as a flag on the grade: it stops the automatic ✅ (plainRedFlags). Pure. */
export const latePapersFlag = (l: LatePapers | null | undefined): string | null => {
   const words = latePapersWords(l);
   return words ? `🎰 ${words}` : null;
};
/** The grade's flags with the late-paper line of `now` in place of the one of `before`. Pure. */
export const withLateFlag = (flags: readonly string[] | null | undefined, before: LatePapers | null | undefined, now: LatePapers): string[] => {
   const [was, is] = [latePapersFlag(before), latePapersFlag(now)];
   return [...(is ? [is] : []), ...(flags ?? []).filter((f) => f !== was && f !== is)].slice(0, 12);
};

type KeptAnswer = { q: string; transcript?: string | null; score?: number | null; note?: string; seen?: unknown; photo_check?: unknown };
type KeptGrade = { overall?: number | null; graded_by?: string | null; answers?: KeptAnswer[] } | null | undefined;
/**
 * The answers as they were graded, for a grade that only reads new papers: same words, same pictures, same points, so
 * the score moves by the papers alone and not because the AI judged the same videos a little differently. Null = the
 * earlier grade cannot be kept (the backup AI saw no video, no score, a question it does not know): all is graded. Pure.
 */
export const keptAnswers = (before: KeptGrade, questions: ReadonlyArray<{ id: string }>) => {
   if (before?.overall == null || !/^gemini/i.test(before.graded_by ?? '')) return null;
   const byId = new Map((before.answers ?? []).map((a) => [a.q, a]));
   if (questions.some((q) => !byId.has(q.id))) return null;
   const pick = <T>(of: (a: KeptAnswer) => T) => Object.fromEntries(questions.map((q) => [q.id, of(byId.get(q.id)!)]));
   return {
      transcripts: pick((a) => a.transcript ?? null),
      seen: pick((a) => a.seen ?? null),
      photoSeen: pick((a) => a.photo_check ?? null),
      // No score stays no score: a null here would be read as 0 points.
      answers: questions.map((q) => ({ q: q.id, score: byId.get(q.id)!.score ?? undefined, note: byId.get(q.id)!.note ?? '' }))
   };
};

/** "Only part of the month shown, ask for the whole month", "covers two days", "not readable": a new paper can make it untrue. */
const PAPER_GAP = /month|\bhalf\b|\bdays?\b|\bweeks?\b|\bcovers?\b|\bshown\b|\bask for\b|\bmissing\b|readable|\bfiles?\b|screenshot|upload|submitted|provided/i;
/**
 * What the AI noted about their answers the first time and does not say now. Not what it said about the papers, or what
 * was missing from them: that is read again, and an old "ask for the whole month" would be asked of somebody who has sent
 * it. `notesOf` = preScreenCard.aiNotesOf, which drops paper notes and repeats (two that say the same give one). Pure.
 */
export const keptNotes = (before: readonly string[] | null | undefined, now: readonly string[] | null | undefined, notesOf: (flags: string[]) => string[]): string[] =>
   (before ?? []).filter((f) => !PAPER_GAP.test(f) && notesOf([f]).length === 1 && !(now ?? []).some((g) => notesOf([g]).length === 1 && notesOf([g, f]).length === 1));

const MIN = 60_000;
const DAY = 86_400_000;
/** They may still be sending: wait this long after the last one, so a few papers are one read and one post. */
export const QUIET_MS = 10 * MIN;
/** Longer than a read can take, so it never runs twice at once. */
const RETRY_GAP_MS = 20 * MIN;
export const LATE_MAX_TRIES = 3;
/** Papers are taken for 30 days after Send (app_private.pre_screening_takes_papers). */
const LATE_DAYS = 31;

export type LateRow = {
   status: string;
   team_decision: string | null;
   team_card: { chat: number | string; msg: number } | null;
   files_removed_at: string | null;
   sent_at: string | null;
   created_at: string;
   income_files: unknown;
   late_tries: number | null;
   late_tried_at: string | null;
   grade: Graded;
};
/** Tries already used on these papers: a newer paper starts again at 0. Pure. */
export const lateTries = (r: Pick<LateRow, 'income_files' | 'late_tries' | 'late_tried_at'>): number => {
   const newest = Math.max(0, ...latePapersOf(r.income_files).map((f) => Date.parse(f.added_at!) || 0));
   return r.late_tried_at && Date.parse(r.late_tried_at) > newest ? (r.late_tries ?? 0) : 0;
};
/**
 * What to do for this person now: 'score' (the papers, the points and the gambling check), 'check' (only the gambling
 * check: questions are out on Messenger) or null. `asking` = those questions are still out; `mainDue` = the main AI is
 * about to grade all of it again anyway (videoRetry.wantsMainGrade). Pure.
 */
export const lateWork = (r: LateRow, o: { asking: boolean; mainDue: boolean; now: number }): 'score' | 'check' | null => {
   if (r.status !== 'graded' || r.team_decision || !r.team_card || r.files_removed_at || o.mainDue) return null;
   if (o.now - Date.parse(r.sent_at ?? r.created_at) > LATE_DAYS * DAY) return null;
   const waiting = o.asking ? uncheckedPapers(r.income_files, r.grade) : unscoredPapers(r.income_files, r.grade);
   if (!waiting.length || waiting.some((f) => o.now - Date.parse(f.added_at!) < QUIET_MS)) return null;
   if (lateTries(r) >= LATE_MAX_TRIES) return null;
   if (r.late_tried_at && o.now - Date.parse(r.late_tried_at) < RETRY_GAP_MS) return null;
   return o.asking ? 'check' : 'score';
};

/** 15:04, Bangkok. Pure. */
const clock = (t: number) => new Date(t + 7 * 3_600_000).toISOString().slice(11, 16);
export type LatePost = {
   name: string;
   /** New papers this time, and how many of them are PDFs with a password we could not open. */
   papers: number;
   locked: number;
   before: number | null;
   /** The new score; null = not graded again, `why` says the reason. */
   after: number | null;
   why?: 'asking' | 'failed' | 'locked';
   income?: { before: number | null; after: number | null; note: string | null; edited: string | null } | null;
   late: LatePapers | null;
   /** When the medical rule turns them down on its own, if it does: the first grade's clock, which did not move. */
   declinesAt: number | null;
};
/** The one post under their card. Pure. */
export const latePostText = (p: LatePost): string => {
   const n = `${p.papers} more paper${p.papers === 1 ? '' : 's'}`;
   const head =
      p.after != null
         ? `🔁 ${p.name}: ${p.before === p.after ? `still ${p.after}` : `${p.before ?? '?'} → ${p.after}`}/100. They sent ${n} after applying and our AI has read ${p.locked ? 'what it could open' : p.papers === 1 ? 'it' : 'them'} now.`
         : `📄 ${p.name} sent ${n} after applying. ${
              p.why === 'asking'
                 ? `They are still answering questions on Messenger, so the score stays ${p.before ?? '?'}/100 until that is done.`
                 : p.why === 'locked'
                   ? `The score stays ${p.before ?? '?'}/100.`
                   : `Our AI could not add ${p.papers === 1 ? 'it' : 'them'} to the score, so ${p.before ?? '?'}/100 is without ${p.papers === 1 ? 'it' : 'them'}. Open ${p.papers === 1 ? 'it' : 'them'} in Admin.`
           }`;
   const points = (x: number | null) => (x == null ? 'none' : `${x}/10`);
   const income = p.after != null ? p.income : null;
   const flag = latePapersFlag(p.late);
   return [
      head,
      ...(income ? [`📄 Proof of income: ${income.before === income.after ? points(income.after) : `${points(income.before)} → ${points(income.after)}`}${income.note ? `. ${income.note.slice(0, 200)}` : ''}`] : []),
      ...(income?.edited ? [`⚠️ ${income.edited}`] : []),
      ...(p.locked ? [`🔒 ${p.locked === 1 ? 'One is a PDF' : `${p.locked} are PDFs`} with a password we could not open.`] : []),
      ...(p.late?.files.length ? [flag ?? '🎰 No gambling found on them.'] : []),
      ...(p.declinesAt ? [`🏥 High medical costs: turned down by itself at ${clock(p.declinesAt)} unless you decide first. The new papers did not change that time.`] : []),
      'Nothing was decided. Your call: ✅ or ❌ on the card.'
   ].join('\n');
};
