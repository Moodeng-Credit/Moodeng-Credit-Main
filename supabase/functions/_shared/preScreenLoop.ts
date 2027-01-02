// Pre-screening follow-up loop (George, 2026-11-29: "if the AI can't auto accept, auto ask questions until
// the user gets above the threshold … if they can't answer … it goes down, after 2-3 hours ask again … until
// 50 and at that point just autoreject"; "clearly super desperate and not answering questions after asking 2
// times … auto reject"; "anyone using clearly fake AI stuff should be an autoreject").
//
// Pure rules only; preScreeningAsk.ts does the I/O. State lives in pre_screenings.asks._loop:
//   score   the loop's running score (starts at the grade's score)
//   failed  rounds that ended with questions not answered, dodged or answered badly
//   desperate  the worst desperation the AI has seen so far
//   evaluated_through  the `at` of the last reply that was read (so a reply is read once)
//   stopped why the loop handed over to the team (send failed, out of rounds, a red flag)
// A person on the team writing in the chat is not a stop: the loop waits TEAM_QUIET_MS and carries on (George, 2026-12-27).

import { CLAUDE_MODEL } from './claudeLine.ts';

export type Desperation = 'none' | 'some' | 'clear';
export type Quality = 'good' | 'weak' | 'bad' | 'none';

export type LoopState = {
   score: number;
   failed: number;
   desperate?: Desperation;
   evaluated_through?: string | null;
   stopped?: string | null;
   /** The round (its followup_sent_at) whose "thanks, got your answers" went out, sent once the AI read their replies. */
   thanked_for?: string;
};

/** What the AI made of one round of Messenger replies (text + photos). */
export type RoundRead = {
   read: string | null;
   answered_all: boolean;
   quality: Quality;
   missing: string[];
   score: number | null;
   cleared?: boolean;
   desperate: Desperation;
   desperate_why: string | null;
   ai_made: boolean;
   ai_made_why: string | null;
};

const HOUR = 3_600_000;
/** A round stays open this long (borrower daytime only) before a missing answer counts against them. */
export const ROUND_WAIT_MS = 2.5 * HOUR;
/** Points off for each round that ended without good answers. */
export const FAILED_ROUND_PENALTY = 10;
/** At most this many rounds of questions; then it's the team's call (or ❌ when the score is low). */
export const LOOP_MAX_ROUNDS = 4;
/** A person on the team wrote in the chat: nothing automatic goes out or is decided until they have been quiet this long. */
export const TEAM_QUIET_MS = 2 * HOUR;
/** Read their replies once the chat has been quiet this long (photos come as separate messages). */
export const QUIET_MS = 60_000;

const str = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const level = (v: unknown): Desperation => (v === 'clear' || v === 'some' ? v : 'none');
const rank: Record<Desperation, number> = { none: 0, some: 1, clear: 2 };
export const worse = (a: Desperation | undefined, b: Desperation | undefined): Desperation =>
   rank[a ?? 'none'] >= rank[b ?? 'none'] ? (a ?? 'none') : (b ?? 'none');

/** The model's JSON → RoundRead, or null when it gave nothing usable. Pure. */
export const toRoundRead = (raw: unknown): RoundRead | null => {
   const o = (raw ?? {}) as Record<string, unknown>;
   const read = str(o.read, 400);
   const n = typeof o.score === 'number' ? o.score : Number(o.score);
   const score = Number.isFinite(n) && o.score !== null && o.score !== '' ? Math.max(0, Math.min(100, Math.round(n))) : null;
   if (!read && score == null) return null;
   const quality: Quality = o.quality === 'good' || o.quality === 'weak' || o.quality === 'bad' || o.quality === 'none' ? o.quality : 'weak';
   return {
      read,
      answered_all: o.answered_all === true,
      quality,
      missing: Array.isArray(o.missing) ? (o.missing.map((m) => str(m, 160)).filter(Boolean) as string[]).slice(0, 3) : [],
      score,
      ...(o.cleared === true ? { cleared: true } : {}),
      desperate: level(o.desperate),
      desperate_why: str(o.desperate_why, 200),
      ai_made: o.ai_made === true,
      ai_made_why: str(o.ai_made_why, 200)
   };
};

/**
 * "Ask them" on New applicants (applicantAsk.ts): a person of the team asked, on their own page. From then on only the
 * team decides: no more questions on Messenger, no automatic yes, no automatic no. "Ask more" on the card starts the
 * loop again.
 */
export const ASKED_ON_PAGE = 'you asked them on their page';
export const askedOnPage = (asks: Record<string, unknown> | null | undefined): boolean =>
   (asks?._loop as Partial<LoopState> | null | undefined)?.stopped === ASKED_ON_PAGE;

/** The loop so far, from pre_screenings.asks._loop (or a fresh one at the grade's score). Pure. */
export const loopOf = (asks: Record<string, unknown> | null | undefined, gradeScore: number | null): LoopState => {
   const l = (asks?._loop ?? null) as Partial<LoopState> | null;
   return {
      score: typeof l?.score === 'number' ? l.score : (gradeScore ?? 50),
      failed: typeof l?.failed === 'number' ? l.failed : 0,
      desperate: level(l?.desperate),
      evaluated_through: l?.evaluated_through ?? null,
      stopped: l?.stopped ?? null,
      ...(typeof l?.thanked_for === 'string' ? { thanked_for: l.thanked_for } : {})
   };
};

/** A round failed: not everything answered, or the answers were bad / nothing came. Pure. */
export const roundFailed = (r: RoundRead | null) => !r || !r.answered_all || r.quality === 'bad' || r.quality === 'none';

/** From when a message of the team means "they are talking now": the last 2 hours, never before our question. Pure. */
export const teamQuietSince = (sentAt: string, now: number): string => new Date(Math.max(Date.parse(sentAt), now - TEAM_QUIET_MS)).toISOString();

/**
 * Close a round: good or weak-but-complete answers take the AI's new score; a failed round costs
 * FAILED_ROUND_PENALTY (and never goes up). teamWrote: a person on the team wrote with them during the round, so a
 * silent or half answered one says nothing about them and costs nothing. Pure.
 */
export const closeRound = (loop: LoopState, r: RoundRead | null, teamWrote = false): LoopState => {
   const failed = roundFailed(r);
   if (failed && teamWrote) return { ...loop, desperate: worse(loop.desperate, r?.desperate) };
   const score = failed
      ? Math.min(loop.score - FAILED_ROUND_PENALTY, r?.score ?? Number.POSITIVE_INFINITY)
      : (r?.score ?? loop.score);
   return {
      ...loop,
      score: Math.max(0, Math.round(score)),
      failed: loop.failed + (failed ? 1 : 0),
      desperate: worse(loop.desperate, r?.desperate)
   };
};

/**
 * After a round closed (and auto ✅ didn't happen): ❌ when two rounds failed and they're at or under
 * the reject line or clearly desperate; ❌ too when out of rounds at or under the line; another round
 * while rounds are left; else the team decides. silentToTeam (held at 80+ by one worry and never wrote back,
 * heldAsk.ts): asked twice, then the team decides, never an automatic ❌. Pure.
 */
export const loopNext = (
   loop: LoopState,
   roundsDone: number,
   opts: { rejectAt: number; maxRounds?: number; silentToTeam?: boolean }
): { next: 'reject' | 'ask' | 'team'; why: string } => {
   const max = opts.maxRounds ?? LOOP_MAX_ROUNDS;
   const low = loop.score <= opts.rejectAt;
   if (opts.silentToTeam) {
      if (loop.failed < 2 && roundsDone < max) return { next: 'ask', why: `${loop.score}/100` };
      return { next: 'team', why: `asked ${roundsDone}×, no reply at all — a good application with one open question` };
   }
   if (loop.failed >= 2 && loop.desperate === 'clear') return { next: 'reject', why: `asked ${roundsDone}×, still no good answers, and clearly desperate` };
   if (loop.failed >= 2 && low) return { next: 'reject', why: `asked ${roundsDone}×, still no good answers — down to ${loop.score}/100` };
   if (roundsDone >= max) return low ? { next: 'reject', why: `${max} rounds of questions, still ${loop.score}/100` } : { next: 'team', why: `${max} rounds of questions done, ${loop.score}/100` };
   return { next: 'ask', why: `${loop.score}/100` };
};

/** telegram_bot_settings.prescreen_auto_reject: 'on' | 'dry' (say what it would do) | 'off' (default). Pure. */
export const autoRejectMode = (v: string | null | undefined): 'on' | 'dry' | 'off' => {
   const s = (v ?? '').trim().toLowerCase();
   return s === 'on' || s === 'true' ? 'on' : s === 'dry' ? 'dry' : 'off';
};
/** telegram_bot_settings.prescreen_auto_reject_at (default 50). Pure. */
export const rejectLine = (v: string | null | undefined) => {
   const n = Number((v ?? '').trim());
   return Number.isFinite(n) && n > 0 && n < 100 ? n : 50;
};

/** Borrower daytime (07:00–20:59 Bangkok = 08:00–21:59 Manila) between two times, in ms. Pure. */
export const daytimeBetween = (from: number, to: number) => {
   if (!(to > from)) return 0;
   let total = 0;
   // Hour by hour (at most a few days): count the part of each hour that falls in the daytime.
   for (let t = from; t < to; ) {
      const next = Math.min(to, Math.floor(t / HOUR) * HOUR + HOUR);
      const h = new Date(t + 7 * HOUR).getUTCHours();
      if (h >= 7 && h < 21) total += next - t;
      t = next;
   }
   return total;
};

/** The round asked at `sentAt` has had its daytime wait. Pure. */
export const roundExpired = (sentAt: string | null | undefined, now: number) =>
   !!sentAt && daytimeBetween(Date.parse(sentAt), now) >= ROUND_WAIT_MS;

/**
 * Plainly fake, AI-made proof in the pre-screening itself (most of the AI reads agree, or the file
 * names the AI tool that made it) → why, else null. The AI stamp without a tool's name never counts: a photo
 * enhancer like Remini leaves it too (George 2026-12-22), so a person looks (plainRedFlags). "Stock photo", payslip math or "edited" alone never count
 * (a stock J&T photo and a payslip with bad math were both approved by the team). Pure.
 */
type MaybeAiMade = {
   answers?: Array<{ photo_check?: { ai_made?: boolean | null; note?: string } | null }>;
   income?: { read?: Record<string, unknown> | null } | null;
   graded_by?: string;
} | null | undefined;
export const aiMadeEvidence = (grade: MaybeAiMade): string | null => {
   const photo = (grade?.answers ?? []).find((a) => a.photo_check?.ai_made === true);
   if (photo) return `job photo made by an AI image generator${photo.photo_check?.note ? ` (${photo.photo_check.note.slice(0, 120)})` : ''}`;
   const read = grade?.income?.read as { ai_made?: unknown; warnings?: unknown } | null | undefined;
   if (read?.ai_made === true) return 'proof of income made by an AI generator';
   const warnings = Array.isArray(read?.warnings) ? (read!.warnings as unknown[]) : [];
   if (warnings.some((w) => typeof w === 'string' && /carries an? .+ tag/i.test(w))) return 'proof of income carries an AI-made tag';
   return null;
};

/**
 * The same, for the automatic no after a grade. "Made by AI" needed most of three reads; Claude's batch reads once (claudeLine.ts), and one
 * read never turns anyone down: then it stays a red flag and a person looks. A tool's name inside the file still counts. Pure.
 */
export const aiMadeForNo = (grade: MaybeAiMade): string | null =>
   grade?.graded_by === CLAUDE_MODEL
      ? aiMadeEvidence({ income: grade.income ? { ...grade.income, read: grade.income.read ? { ...grade.income.read, ai_made: false } : null } : null })
      : aiMadeEvidence(grade);

/** One reply in pre_screenings.followup_answers: typed text or a photo they sent (storage path). */
export type FollowupAnswer = { text?: string; photo?: string; at: string };
export const answerTexts = (answers: FollowupAnswer[] | null | undefined) =>
   (answers ?? []).filter((a) => typeof a.text === 'string' && a.text.trim()).map((a) => a.text as string);
export const answerPhotos = (answers: FollowupAnswer[] | null | undefined) =>
   (answers ?? []).filter((a) => typeof a.photo === 'string' && a.photo).map((a) => a.photo as string);
/** The last reply's time (ms), or null. Pure. */
export const lastAnswerAt = (answers: FollowupAnswer[] | null | undefined) => {
   const t = (answers ?? []).map((a) => Date.parse(a.at)).filter(Number.isFinite);
   return t.length ? Math.max(...t) : null;
};
/** Replies came since the last read and the chat has been quiet QUIET_MS. Pure. */
export const readyToRead = (answers: FollowupAnswer[] | null | undefined, evaluatedThrough: string | null | undefined, now: number) => {
   const last = lastAnswerAt(answers);
   if (last == null || now - last < QUIET_MS) return false;
   return !evaluatedThrough || last > Date.parse(evaluatedThrough);
};

/** "14:05" Bangkok. Pure. */
export const bkk = (iso: string | null | undefined) => {
   const t = iso ? Date.parse(iso) : NaN;
   if (!Number.isFinite(t)) return '—';
   const d = new Date(t + 7 * HOUR);
   return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
