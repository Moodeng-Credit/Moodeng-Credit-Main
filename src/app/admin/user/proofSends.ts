import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';

// Pure helpers for the account page's "Proof of income" cards (proofOfIncome/): which loan request each send of
// proof belongs to, and in one line what happened to it after the AI read it.

export interface ProofLoan {
   id: string;
   amount: number | null;
   loan_status: string | null;
   created_at: string;
}

export type ProofLoanMatch = { loan: ProofLoan; how: 'linked' | 'sent_before' } | null;

// A send only counts as "for" a request made within this long after it.
const MATCH_WINDOW_MS = 3 * 86_400_000;

/**
 * The loan request a send of proof was for. The database stores the loan that was open when it was read
 * (loan_id, 'linked'); proof sent before asking usually has none, so it goes with the first request made
 * after it, within 3 days, and when the send says how much they wanted, only a request of that amount
 * ('sent_before'). Null when no request followed.
 */
export function loanForSend(
   doc: Pick<AdminIncomeDocument, 'created_at' | 'loan_id' | 'requested_amount'>,
   loans: ProofLoan[]
): ProofLoanMatch {
   if (doc.loan_id) {
      const loan = loans.find((l) => l.id === doc.loan_id);
      if (loan) return { loan, how: 'linked' };
   }
   const at = Date.parse(doc.created_at);
   const asked = doc.requested_amount != null ? Number(doc.requested_amount) : null;
   const after = loans
      .filter((l) => {
         const t = Date.parse(l.created_at);
         return t >= at && t - at <= MATCH_WINDOW_MS;
      })
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
   const loan = after.find((l) => asked == null || l.amount == null || Math.abs(Number(l.amount) - asked) < 0.01) ?? null;
   return loan ? { loan, how: 'sent_before' } : null;
}

/** The earlier send with exactly the same file(s), if any: its AI read was copied, not redone. */
export function sameFilesAs(
   doc: Pick<AdminIncomeDocument, 'id' | 'created_at' | 'file_hashes'>,
   all: Array<Pick<AdminIncomeDocument, 'id' | 'created_at' | 'file_hashes'>>
) {
   const mine = doc.file_hashes ?? [];
   if (!mine.length) return null;
   return (
      all
         .filter((o) => o.id !== doc.id && Date.parse(o.created_at) < Date.parse(doc.created_at))
         .filter((o) => mine.every((h) => (o.file_hashes ?? []).includes(h)))
         .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null
   );
}

/** Why the AI asked them to send something else, in plain words. */
export const RESEND_REASON: Record<string, string> = {
   password_protected: 'the PDF has a password',
   scanned_pdf: 'a scanned PDF',
   unsupported_file: 'a file the AI can’t open',
   unreadable: 'could not be read',
   cut_off: 'amounts cut off',
   garbled_print: 'garbled print, looks AI-made',
   not_financial: 'not proof of income',
   old_document: 'too old',
   short_history: 'too short a history',
   no_income: 'no money coming in'
};

/** What the AI concluded, in one or two sentences. Resends keep it in `error`, not `ai_note`. */
export function aiReadOf(doc: Pick<AdminIncomeDocument, 'verdict' | 'ai_note' | 'error' | 'resend_reason' | 'status'>): string | null {
   if (doc.status === 'pending' || doc.status === 'processing') return 'Still being read…';
   if (doc.ai_note?.trim()) {
      // "DECLINE (decline, decline, decline): …. Ask: …" → the part before "Ask:" (questions show apart).
      return doc.ai_note.split(/\sAsk:\s/)[0].trim();
   }
   const why = doc.error?.replace(/^not income:\s*/i, '').trim();
   if (why) return why;
   if (doc.verdict === 'resend' && doc.resend_reason)
      return `Asked to send again: ${RESEND_REASON[doc.resend_reason] ?? doc.resend_reason.replace(/_/g, ' ')}.`;
   return null;
}

/** The questions the AI's read ended with, for the team ("Ask: …"). */
export function aiAskOf(doc: Pick<AdminIncomeDocument, 'ai_note'>): string | null {
   const ask = doc.ai_note?.split(/\sAsk:\s/)[1]?.trim();
   return ask || null;
}

export type ContactLine = { tone: 'good' | 'warn' | 'bad' | 'default'; text: string };

/** Whether the borrower heard anything back about this send, and if not, why not. */
export function contactOf(
   doc: Pick<AdminIncomeDocument, 'verdict' | 'notified_at' | 'questions' | 'answers' | 'risk' | 'decision' | 'decided_by' | 'status'>
): ContactLine {
   if (doc.status === 'pending' || doc.status === 'processing') return { tone: 'default', text: 'Being read now' };
   const asked = doc.questions?.length ?? 0;
   const answered = doc.answers?.length ?? 0;
   if (doc.verdict === 'resend') {
      return doc.notified_at
         ? { tone: 'default', text: 'They were told to send something else' }
         : { tone: 'warn', text: 'Asked to resend, but no message went out' };
   }
   if (asked) {
      return answered >= asked
         ? { tone: 'good', text: `Asked ${asked} question${asked > 1 ? 's' : ''} · all answered` }
         : { tone: 'warn', text: `Asked ${asked} question${asked > 1 ? 's' : ''} · ${answered} answered` };
   }
   if (doc.decision) {
      return doc.notified_at
         ? { tone: 'default', text: `Team ${doc.decision} it · they were told` }
         : { tone: 'warn', text: `Team ${doc.decision} it · not told yet` };
   }
   if (doc.risk === 'red') return { tone: 'bad', text: 'Nobody asked them anything: a red flag stops the AI asking, so the team has to' };
   return { tone: 'default', text: 'No questions: the AI had none' };
}
