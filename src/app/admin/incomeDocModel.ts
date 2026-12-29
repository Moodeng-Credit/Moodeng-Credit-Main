// Rules about proof-of-income sends shared by Admin → Income docs and the Key decisions count.

/**
 * A proof-of-income send that is yours to decide: no decision yet, not already sent back to the borrower to
 * fix (unless it looks risky), and not from an account already rejected (rejected is final).
 */
export function incomeDocWaiting(doc: {
   decision: string | null;
   verdict: string | null;
   risk: string | null;
   user?: { loan_access_status?: string | null } | null;
}): boolean {
   if (doc.decision || doc.user?.loan_access_status === 'rejected') return false;
   return doc.verdict !== 'resend' || doc.risk === 'red';
}

/** The words the server saves on a paper that Claude's next batch reads (WAITS_WORDS in supabase/functions/_shared/claudeLine.ts). */
const WAITS_WORDS = 'waits for Claude';
/** In the same error while the paper is still in the line (AGAIN in supabase/functions/_shared/paperWait.ts). */
const AGAIN_WORDS = 'will try again by itself';

/** Is this stored error a paper for Claude's batch, not a read that broke? The server's own test, same words. Pure. */
export const waitsForClaude = (error: string | null | undefined): boolean => (error ?? '').includes(WAITS_WORDS);

/**
 * It waits for Claude's batch now, so nobody has to do anything. After 7 days, or when they sent the same files again, the
 * server stops waiting and gives it to the team: the error keeps "waits for Claude" but loses "will try again by itself".
 * Nothing reads that one any more, so it is the team's again. Pure.
 */
export const paperWaitsForClaude = (doc: { error?: string | null; decision?: string | null }): boolean =>
   !doc.decision && waitsForClaude(doc.error) && (doc.error ?? '').includes(AGAIN_WORDS);

export const WAITS_FOR_CLAUDE = 'Waits for Claude';
export const WAITS_FOR_CLAUDE_LINE = `${WAITS_FOR_CLAUDE}. It is read in the next batch (every 2 hours, 7:00 to 23:00 Philippine time). Nothing to do.`;
