// Who is on the "Stuck people" list (George, 2026-12-25: "most recent first for stuck people, and anyone older than 7
// days removed", then "sort those who are no good and remove"). One rule for Admin → Stuck people, its box on Home and
// the 09:10 Telegram post, so they always show the same people. Pure, no imports: the browser uses this file too.

/** Only people who stopped in the last 7 days are on the list (when they stopped, not when they joined), and who waits for our yes or no. */
export const LIST_DAYS = 7;
const DAY = 86_400_000;

type Facts = {
   since: string | null;
   stage?: string | null;
   whose?: string | null;
   blocker?: string | null;
   detail?: Record<string, unknown> | null;
};

/**
 * Graded, and nobody of the team said yes or no yet (person_stage: 'decision' + 'team_decision', always our move). Somebody
 * rejected, blocked or closed has another stage or blocker, so they never count here.
 */
export const waitsForYesNo = (r: Pick<Facts, 'stage' | 'whose' | 'blocker'>): boolean =>
   r.stage === 'decision' && r.blocker === 'team_decision' && (r.whose ?? 'us') === 'us';

/** On the list: stopped in the last 7 days, or waiting for our yes or no however long. No day known = kept, so nobody is lost. */
export const onList = (r: Pick<Facts, 'since' | 'stage' | 'whose' | 'blocker'>, now: number): boolean => {
   if (waitsForYesNo(r)) return true;
   const at = r.since ? Date.parse(r.since) : NaN;
   return !Number.isFinite(at) || now - at <= LIST_DAYS * DAY;
};

// The words our own checks write (heldAsk.ts, the betting check). What a person said about games, or a photo the check
// could not read, is a question and not a warning here.
const WARNINGS: ReadonlyArray<[RegExp, string]> = [
   [/betting in their (?:statement|history)|gambling in their (?:statement|history)/i, 'betting in their history'],
   [/^borrowing to repay other loans/i, 'borrowing to repay loans'],
   [/^possible mule/i, 'money that does not fit them']
];
// The money check sometimes only repeats the betting ("… (over ₱1,000 spent on casino)"): one fact is one warning.
const SAME_AS_BETTING = /^possible mule.*\([^()]*(?:casino|betting|\bbets?\b)[^()]*\)/i;
/** The serious warnings on someone who waits for a yes or no, in plain words. */
export const warningsOf = (r: Pick<Facts, 'stage' | 'detail'>): string[] => {
   const flags = r.stage === 'decision' && Array.isArray(r.detail?.flags) ? (r.detail.flags as unknown[]) : [];
   const said = flags.filter((f): f is string => typeof f === 'string').map((f) => f.trim());
   return WARNINGS.filter(([found]) => said.some((f) => found.test(f) && !SAME_AS_BETTING.test(f))).map(([, words]) => words);
};
/**
 * Looks like a no: two or more different warnings. One alone can be a mistake, so they stay on the list. They are only
 * taken off the list and named apart: nothing is decided and nobody is messaged.
 */
export const looksLikeNo = (r: Pick<Facts, 'stage' | 'detail'>): boolean => warningsOf(r).length >= 2;

// ---- The ranking --------------------------------------------------------------------------------------

/** Before the interview is sent: the bottom of the ranking. */
const BOTTOM: readonly string[] = ['signup', 'contact', 'interview_start', 'interview_open'];
/** No answer for this long after we checked in = off the ranking. */
export const NO_ANSWER_HOURS = 24;
/**
 * George, 2026-12-27: "for the rankings, remove people who are on the bottom if no answer after 1 day from them if we offer
 * a check in". check_in_at (from the database) = when we checked in with them since the last thing they did: a reminder, or
 * somebody of the team writing. Nothing is decided and nobody is messaged: the next thing they do puts them back by itself.
 */
export const quietAtBottom = (r: { stage?: string | null; whose?: string | null; check_in_at?: string | null }, now: number): boolean => {
   const at = r.check_in_at ? Date.parse(r.check_in_at) : NaN;
   return r.whose === 'them' && BOTTOM.includes(r.stage ?? '') && Number.isFinite(at) && now - at >= NO_ANSWER_HOURS * 3_600_000;
};
