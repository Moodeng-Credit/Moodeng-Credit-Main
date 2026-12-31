// A paper our AI could not read because OUR side failed waits and is read again by itself (George 2026-12-21: "okay
// improve"). Once both AI accounts ran out of credit: proofs of income were saved as "read failed", the
// people on the loan form were told to send it again (one did, many times), and nothing read them once there was credit.
//
// This file is the small part incomeDocs.ts needs; the runner is paperRetry.ts. While a paper waits, its row says
// status 'failed' as before, with read_retry_at = when to try again. Only a read made with the switch on sets that
// column, so papers that failed before are never picked up. Switch: telegram_bot_settings.paper_retry = 'on'.

import { waitsForClaude } from './claudeLine.ts';

export const PAPER_RETRY_KEY = 'paper_retry';
export const paperRetryOn = (rows: unknown): boolean =>
   String((Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : []).find((r) => r?.key === PAPER_RETRY_KEY)?.value ?? '')
      .trim()
      .toLowerCase() === 'on';

const MIN = 60_000;
/** A read is killed at 150 s: a row still "processing" after this long was one of those, and is read again. */
export const KILLED_AFTER_MS = 10 * MIN;
/** Reads that failed while our AI was working. An outage uses up none. */
export const MAX_READ_TRIES = 3;
/** After this the team opens it by hand: nobody is waiting for the AI any more. */
export const WAIT_DAYS = 7;
/**
 * A paper that waits for Claude's batch (claudeLine.ts) is woken by the batch itself, as soon as it has answered
 * ({"claude_wake": true}). This is only for a wake-up that never came: longer than the 6 hours between two batches.
 */
export const CLAUDE_WAIT_MIN = 7 * 60;
/** Starts like the other failed reads: unreadPapers.ts and the admin pages know them by "read failed" / "download failed". */
const AGAIN = 'our AI will try again by itself';

/** Our AI account or their servers, not the paper. The words are incomeDocs.ts deepseekJson's and photoReader.ts's. Pure. */
export const isOutage = (message: string): boolean => /\b(?:DeepSeek|Gemini|photo reader)\b\D{0,20}\b(?:401|402|403|429|5\d\d)\b/i.test(message);

/** The error on the row while it waits, and the same without the waiting part. Pure. */
export const waitingError = (error: string): string => error.replace(/^(read|download) failed:/i, (m) => `${m.slice(0, -1)}, ${AGAIN}:`);
// One that waited for Claude's batch carries the whole refusal ("gemini 529: {…WAITS_FOR_CLAUDE…}"): the team reads it on the paper, so it is said
// in words. "waits for Claude" stays in it: the admin pages and the database know such a paper by that.
export const settledError = (error: string | null): string =>
   waitsForClaude(error) ? 'read failed: it waits for Claude, and no batch read it in time' : (error ?? '').replace(`, ${AGAIN}:`, ':') || 'read failed: it took too long';

/** What to save after a failed read. `tries` = reads already used up, this one included. Null = stop, the team opens it. Pure. */
export const waitAfter = (o: { error: string; tries: number; createdAt: string; now: number }): { read_retry_at: string; read_tries: number } | null => {
   if (o.now - Date.parse(o.createdAt) > WAIT_DAYS * 24 * 60 * MIN) return null;
   // Not a failed read: no try is used up.
   if (waitsForClaude(o.error)) return { read_retry_at: new Date(o.now + CLAUDE_WAIT_MIN * MIN).toISOString(), read_tries: Math.max(0, o.tries - 1) };
   if (isOutage(o.error)) return { read_retry_at: new Date(o.now + 25 * MIN).toISOString(), read_tries: Math.max(0, o.tries - 1) };
   if (o.tries >= MAX_READ_TRIES) return null;
   // The paper itself may be the problem: a little longer each time.
   return { read_retry_at: new Date(o.now + [25, 25, 120][o.tries] * MIN).toISOString(), read_tries: o.tries };
};

export const WAIT_LINE = '⏳ Not read yet: our AI was not working. It will be read by itself and the result comes here. Nothing to do.';
export const TEAM_ONLY_LINE = 'ℹ️ They sent another paper after this one. This late read is only for you: nothing was approved, asked or sent.';
export const GAVE_UP_LINE = `our AI tried ${MAX_READ_TRIES} more times and could not read it. Please open it by hand`;

/** The team decided while a second read was running: their answer stands. */
export class DecidedMeanwhile extends Error {}
