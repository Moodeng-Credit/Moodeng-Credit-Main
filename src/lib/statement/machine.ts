// Statement step: the rules the cards follow, kept pure (src/test/statementStep.test.ts).
//   - Who sees it: my_statement_state() says required AND stale. Anything unclear = not required (fail open).
//   - Which card comes next after a read, a submit, a locked file, a blocked picker.
//   - What the upload card's buttons are (Add more pages / Send n pages / That is all I have).
// The server decides for real: statement_submit refuses "not enough" unless they said "That is all I have",
// chose other proof, or said they can't (a person decides).
import type { HowToRoute } from '@/lib/statement/howto';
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
   /** Proof required at registration (switch proof_required, migration 20261202070000). Missing = off (today). */
   proof_required: boolean;
   /** A history was sent and could not be read (Gemini off, migration 20270103221000): don't ask for it again. */
   history_in?: boolean;
};
export type Context = 'registration' | 'loan_request';
export type DocKind = 'home' | 'receipt' | 'qr' | 'id' | 'payslip' | 'bill' | 'other';
export type Problem = 'wrong_doc' | 'unreadable' | 'other_name' | 'locked' | 'old' | 'upload_failed';
export type ReadReply = {
   ok: true;
   files: Array<{ path: string; from: string | null; to: string | null; problem: Problem | null; doc_word?: string | null }>;
   problem: Problem | null;
   doc_word: string | null;
   /** What a wrong document was (statementRead.docKindOf); missing on an older reader. */
   doc_kind?: DocKind | null;
   /** The unreadable files have their amounts cut off: the blur card asks for the whole page (missing on an older reader). */
   cut?: boolean;
   locked_path: string | null;
   coverage: CoverageView & { window: Range };
   /**
    * Money in and rows over every file so far; missing on an older reader or a long PDF (then nobody is asked).
    * foreign = every row is in another currency (Wise, PayPal, Payoneer).
    */
   seen?: { money_in: number; rows: number; foreign?: boolean } | null;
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
      min_days: n(r.min_days, 26),
      refresh_days: n(r.refresh_days, 30),
      open_id: typeof r.open_id === 'string' ? r.open_id : null,
      test: r.test === true,
      proof_required: r.proof_required === true,
      ...(r.history_in === true ? { history_in: true } : {})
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
   | 'users'
   | 'quiet'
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
   | 'browser'
   | 'reading'
   | 'nocheck'
   | 'later';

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
// 0 since 2027-01-02: with Gemini off nothing reads while they wait, so "try again" can't work. Continue at once (Try again stays a link).
export const MAX_READ_RETRIES = 0;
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

// ── A quiet account (2026-12-15) ─────────────────────────────────────────────────────────────────────────
// A history that shows little (a full GCash month with ₱0 in was "All set") still helps us: it shows betting,
// other lenders and that the account is theirs. But it is not where their money moves, so before Send we ask once
// for the account they use most (Maya, their bank…). Its pages join the same statement. Never blocks: "This is
// the only one I use" sends it as it is and the team card says so.
// An account in another currency (Wise, PayPal) is where pay lands, not where it is spent (2026-12-27): asked too, however
// much comes in.
/** Less money in than this over the days seen = a quiet account. */
export const QUIET_IN_PHP = 5000;
/** Fewer rows than this = a quiet account, whatever the amounts. */
export const QUIET_ROWS = 5;
/** Do we still need the account they use most: little money here, or another currency? Unknown (an older reader, a long PDF) = no. Pure. */
export const isQuiet = (seen: ReadReply['seen']) =>
   seen?.foreign === true ||
   (Boolean(seen) &&
      Number.isFinite(seen?.money_in) &&
      Number.isFinite(seen?.rows) &&
      ((seen?.money_in ?? 0) < QUIET_IN_PHP || (seen?.rows ?? 0) < QUIET_ROWS));
/**
 * The days are all in, so Send stays in reach: on the steps for one more account and on the card of a refused picture
 * there was only "Add it again", and nobody could send the full month we already had (2026-12-27). Pure.
 */
const SEND_STAYS: ReadonlySet<View> = new Set<View>(['howto', 'blur', 'wrong', 'upload']);
export const sendStays = (view: View, c: Pick<CoverageView, 'complete'> | null, files: number) =>
   SEND_STAYS.has(view) && files > 0 && Boolean(c?.complete);

/** On Send: the second-account card first? Once per statement, and never for the "other proof" routes. Pure. */
export const askSecondAccount = (seen: ReadReply['seen'], alreadyAsked: boolean) => !alreadyAsked && isQuiet(seen);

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

// ── Proof required at registration (2026-12-01, switch proof_required) ──────────────────────────────────
/** Strict = proof is required: no exit without proof, the cards react in place. Registration only. Pure. */
export const isStrict = (s: Pick<StatementState, 'proof_required'> | null | undefined, context: Context) =>
   context === 'registration' && s?.proof_required === true;

export type MissKind = 'wrong' | 'skip';
export type Escalation = { level: 1 | 2 | 3; pose: string; line: 'x_wrong1' | 'x_skip1' | 'x_2' | 'x_3' };
/**
 * Each miss (a wrong document, "I can't do this" / "I don't have one", a skipped proof) makes her firmer, on the
 * same card: 1 friendly help, 2 "this is not good", 3+ "I can't send your application without proof". Pure.
 */
export const escalationOf = (misses: number, kind: MissKind): Escalation => {
   const level = Math.min(3, Math.max(1, misses)) as 1 | 2 | 3;
   if (level === 3) return { level, pose: 'h-serious', line: 'x_3' };
   if (level === 2) return { level, pose: 'h-disappointed', line: 'x_2' };
   return kind === 'wrong' ? { level, pose: 'h-think', line: 'x_wrong1' } : { level, pose: 'h-sad', line: 'x_skip1' };
};

/** The one line under their thumbnail: what we think they sent. Pure. */
export const docKindKey = (kind: DocKind | null | undefined) =>
   `dk_${kind && ['home', 'receipt', 'qr', 'id', 'payslip', 'bill'].includes(kind) ? kind : 'other'}` as
      | 'dk_home'
      | 'dk_receipt'
      | 'dk_qr'
      | 'dk_id'
      | 'dk_payslip'
      | 'dk_bill'
      | 'dk_other';

export type ProofStatus = 'readable' | 'checking' | 'unreadable' | 'none';
/** "I sent it" / "Check again": go on only when readable proof is in; else what she says. Pure. */
export const afterProofCheck = (status: ProofStatus | null): { go: boolean; line: 'ck_got' | 'ck_none' | 'ck_bad' } =>
   status === 'readable'
      ? { go: true, line: 'ck_got' }
      : status === 'unreadable'
        ? { go: false, line: 'ck_bad' }
        : { go: false, line: 'ck_none' };

/** The other-ways card's options: strict drops "other proof" (never read, so never proof) for the send page. Pure. */
export const noShotOptionIds = (strict: boolean, hasFileRoute: boolean): string[] => [
   ...(hasFileRoute ? ['file'] : []),
   'photo',
   'web',
   strict ? 'send' : 'other'
];

// ── The file first (George 2026-12-21) ──────────────────────────────────────────────────────────────────
// Over 30 days on live: files covered the whole month in 14 of 18, screenshots in 8 of 31 (most about 14 days), and
// screenshots let them choose what we see (columns cropped off, a few clean days). So the how-to leads with the
// app's own statement file; screenshots only after "My app can't make a file", or for an app with no file.
export type HowToShow = {
   /** The steps on the card. */
   route: HowToRoute;
   /** This app makes a file (howto.ts has a PDF / emailed-file route). */
   fileLead: boolean;
   /** The card shows screenshot steps (and what screenshots must show). */
   shots: boolean;
   /** The quiet link that swaps the steps: "My app can't make a file" ('shots') or "Get the file instead" ('file'). */
   switchTo: 'shots' | 'file' | null;
};
/** Which steps the how-to shows: the file when the app has one, unless they said it can't make one. Pure. */
export const howToShow = (routes: readonly HowToRoute[], wantShots: boolean): HowToShow => {
   const file = routes.find((r) => r.output !== 'screenshots') ?? null;
   const shots = routes.find((r) => r.output === 'screenshots') ?? null;
   if (!file) return { route: shots ?? routes[0], fileLead: false, shots: true, switchTo: null };
   if (wantShots && shots) return { route: shots, fileLead: true, shots: true, switchTo: 'file' };
   return { route: file, fileLead: true, shots: false, switchTo: shots ? 'shots' : null };
};
/**
 * The route mark for what was really picked: the button they came from says file / screenshots, but the picker takes
 * both, so the files decide (any PDF = file), as the server's read does. Photo / website / null stay as they are. Pure.
 */
export const routeMarkOf = (fromButton: string | null, types: readonly string[]): string | null =>
   fromButton === 'file' || fromButton === 'screenshots' ? (types.includes('application/pdf') ? 'file' : 'screenshots') : fromButton;
