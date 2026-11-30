// Statement step: the rules the cards follow, kept pure (src/test/statementStep.test.ts).
//   - Who sees it: my_statement_state() says required AND stale. Anything unclear = not required (fail open).
//   - Which card comes next after a read, a submit, a locked file, a blocked picker.
//   - What the upload card's buttons are (Add more pages / Send n pages / That is all I have).
// The server decides for real: statement_submit refuses "not enough" unless they said "That is all I have",
// chose other proof, or said they can't (a person decides).
import type { CoverageView, Range } from '@/lib/statement/words';

export type StatementState = {
   required: boolean;
   stale: boolean;
   last_at: string | null;
   reason: 'never' | 'older_than' | 'partial' | null;
   source_hint: string | null;
   min_days: number;
   refresh_days: number;
   open_id: string | null;
   test: boolean;
};
export type Context = 'registration' | 'loan_request';
export type Problem = 'wrong_doc' | 'unreadable' | 'other_name' | 'locked' | 'old' | 'upload_failed';
export type ReadReply = {
   ok: true;
   files: Array<{ path: string; from: string | null; to: string | null; problem: Problem | null; doc_word?: string | null }>;
   problem: Problem | null;
   doc_word: string | null;
   locked_path: string | null;
   coverage: CoverageView & { window: Range };
   intake_read?: unknown;
};

/** The RPC's answer, or null when it is not a clear one. Pure. */
export const parseStatementState = (raw: unknown): StatementState | null => {
   if (!raw || typeof raw !== 'object') return null;
   const r = raw as Record<string, unknown>;
   if (typeof r.required !== 'boolean') return null;
   const reason = r.reason === 'never' || r.reason === 'older_than' || r.reason === 'partial' ? r.reason : null;
   const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
   return {
      required: r.required,
      stale: r.stale === true,
      last_at: typeof r.last_at === 'string' ? r.last_at : null,
      reason,
      source_hint: typeof r.source_hint === 'string' ? r.source_hint : null,
      min_days: n(r.min_days, 28),
      refresh_days: n(r.refresh_days, 30),
      open_id: typeof r.open_id === 'string' ? r.open_id : null,
      test: r.test === true
   };
};

export type Gate = 'none' | 'ask' | 'loan';
/** Does this place show the step, and which first card? none = today's screen, unchanged. Pure. */
export const gateOf = (s: StatementState | null | undefined, context: Context): Gate => {
   if (!s || !s.required || !s.stale) return 'none';
   return context === 'loan_request' ? 'loan' : 'ask';
};

export type View =
   | 'ask'
   | 'loan'
   | 'which'
   | 'howto'
   | 'pw'
   | 'upload'
   | 'read'
   | 'saw'
   | 'follow'
   | 'done'
   | 'cant'
   | 'noshot'
   | 'photo'
   | 'web'
   | 'alt'
   | 'altdrop'
   | 'person'
   | 'lock'
   | 'lock3'
   | 'wrong'
   | 'blur'
   | 'blank'
   | 'name'
   | 'block'
   | 'msgr'
   | 'chrome'
   | 'nocheck';

/**
 * After a file is read: its problem card, else back to the upload card (the coverage sentence). Pure.
 * null = the read itself failed (an error, a timeout, a 500): we could not check the file, which is not the
 * same as the server saying it is unreadable (that comes back as problem 'unreadable' → the blur card).
 */
export const viewAfterRead = (r: Pick<ReadReply, 'problem'> | null): View => {
   if (!r) return 'nocheck';
   switch (r.problem) {
      case 'locked':
         return 'lock';
      case 'wrong_doc':
         return 'wrong';
      case 'unreadable':
      case 'upload_failed':
         return 'blur';
      case 'other_name':
         return 'name';
      default:
         return 'upload';
   }
};

/** Could-not-check: "Try again" re-sends the same files; after this many failed retries they may go on. */
export const MAX_READ_RETRIES = 2;
/** The could-not-check card's buttons after `failedRetries` failed retries. Pure. */
export const noCheckButtons = (failedRetries: number): { main: 'retry' | 'continue'; retryLink: boolean } =>
   failedRetries >= MAX_READ_RETRIES ? { main: 'continue', retryLink: true } : { main: 'retry', retryLink: false };

export const MAX_PASSWORD_TRIES = 3;
/** A typed password that did not open it: try again, or (after 3) the other ways. Pure. */
export const viewAfterWrongPassword = (tries: number): View => (tries >= MAX_PASSWORD_TRIES ? 'lock3' : 'lock');

export type UploadButtons = { main: 'add' | 'more' | 'send'; another: boolean; thatIsAll: boolean };
/** The upload card's buttons for what she has seen so far. Pure. */
export const uploadButtons = (files: number, c: Pick<CoverageView, 'complete' | 'all'> | null): UploadButtons => {
   if (!files) return { main: 'add', another: false, thatIsAll: false };
   if (c?.complete) return { main: 'send', another: !c.all, thatIsAll: false };
   return { main: 'more', another: false, thatIsAll: true };
};

/** Can Send go to the server? (the server checks again). Pure. */
export const canSubmit = (c: Pick<CoverageView, 'complete'> | null, thatIsAll: boolean, files: number) =>
   files > 0 && (Boolean(c?.complete) || thatIsAll);

/** The end card for a submit answer. Pure. */
export const doneKind = (status: string | null | undefined): 'all' | 'part' | 'person' =>
   status === 'complete' ? 'all' : status === 'partial' ? 'part' : 'person';

/** The step may let the request / registration go on: anything submitted, or the "a person decides" routes. Pure. */
export const isFinished = (status: string | null | undefined) =>
   status === 'complete' || status === 'partial' || status === 'alternative' || status === 'no_statement';

/** The 60 s nudge on the first card (nothing added, no other card opened). */
export const IDLE_NUDGE_MS = 60_000;

/** The interviewer's betting follow-up after Send (at most one, only when the read saw betting). Pure. */
export const needsFollowUp = (betTotal: number | null | undefined) => (Number(betTotal) || 0) > 0;
