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
