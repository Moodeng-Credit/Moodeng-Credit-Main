// What the papers AI is told about an old loan OUR TEAM closed under the old loan program (public.old_loan_plans,
// 20261224100000_old_loan_plan.sql). Until 2026-12-25 it only read "closed by us, no repayment seen", took that for an unpaid
// debt, said DECLINE because of it and asked why the loan was never repaid. It is none of that: we closed it on purpose, they
// got a new loan, and a little of the old one is paid back with each new loan. Say "closed", never "refunded".
// Imports nothing.

export const OLD_LOAN_STATUS = 'closed by our team, old loan program';
/** Closed with no active program: what it has said since 2026-12-24. */
export const CLOSED_STATUS = 'closed by us, no repayment seen';
export const CLOSED_UNREAD_STATUS = 'closed by us, reason not read';

const NOT_AGAINST_THEM = 'It is not a default, not an unpaid debt and not late: never a reason to decline, and nothing to ask about.';

/** left: is money still to pay on it (loanAccess.ts oldLoanLeft)? null = couldn't be read, which says no more than the plan does. Pure. */
export const aboutOldLoan = (left: boolean | null): string =>
   left === false
      ? `Our team closed this loan on purpose and offered them a new one. They have since paid it all back, a little with each new loan. ${NOT_AGAINST_THEM}`
      : `Our team closed this loan on purpose and offered them a new one. They are still paying it back, a little with each new loan (already inside that loan's repayment), so do not count it as repaid yet. ${NOT_AGAINST_THEM}`;

export type ClosedOldLoan = { status: string; about_this_loan?: string };

/**
 * A loan closed by us with no repayment seen, in words for the AI. plan: their active program (null = none, 'unread' =
 * couldn't be read: then it is not held against them, a person can look). Pure.
 */
export const closedLoanForAi = (loanId: unknown, plan: { old_loan_id: string; left: boolean | null } | null | 'unread'): ClosedOldLoan => {
   if (plan === 'unread')
      return {
         status: CLOSED_UNREAD_STATUS,
         about_this_loan: 'Our team closed this loan, and why could not be read just now. Do not count it as repaid, and do not hold it against them.'
      };
   return plan && plan.old_loan_id === loanId ? { status: OLD_LOAN_STATUS, about_this_loan: aboutOldLoan(plan.left) } : { status: CLOSED_STATUS };
};

/** For the opinion's system prompt. */
export const OLD_LOAN_RULE = `A past loan "${OLD_LOAN_STATUS}" is different: our team closed it on purpose, and "about_this_loan" says how it stands. It is not a default, not a debt they left unpaid, not late and not a mismatch. Never decline, lower "repay_chance" or ask a question because of it, and never write that they could not or would not pay it. Judge them on everything else. An earlier opinion that held this loan against them, or took it for one repaid on time, was wrong: go by the record.`;

const ABOUT_A_LOAN = /\b(loans?|debts?|balance|borrow\w*|default\w*|payments?|ow(?:e|es|ed|ing))\b/i;
const NOT_REPAID =
   /\b(default\w*|unpaid|unrepaid|uncollected|unresolved|unsettled|outstanding|overdue|past due|no repayment|repayment seen|closed|settled?|proof of payment|(?:is|was|still|already|days?|paid|repaid) late|(?:not|never|without)(?: \w+){0,2} (?:re)?(?:pay|paid|payments?))\b/i;
const NO_LOAN = /\b(?:cannot|can't|can not|should not|shouldn't|must not|decline)\b.*\b(?:loan|lend|lending|approve[ds]?|approval)\b/i;

const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-Z0-9₱$"'(])/).map((s) => s.trim()).filter(Boolean);
const heldLoanAgainstThem = (s: string) => ABOUT_A_LOAN.test(s) && NOT_REPAID.test(s);

/**
 * An earlier note (income_documents.ai_note, "DECLINE (votes): note Ask: questions") without the wrong reason: every sentence
 * about a loan not paid back goes, and with it the verdict and the questions, which stood on it. The rest stays (an edited
 * paper, betting lines, a missing name). How each loan really stands is in the record the AI gets next to it. Null = nothing
 * left. A note that never spoke of it is handed on as it was. Pure.
 */
export const withoutOldLoanReason = (note: string): string | null => {
   const [body, ...asks] = note.split(/\sAsk:\s/);
   if (![...sentences(body), ...asks.flatMap(sentences)].some(heldLoanAgainstThem)) return note;
   const kept = sentences(body.replace(/^\s*[A-Z][A-Z ]*\([^)]*\):\s*/, '')).filter((s) => !heldLoanAgainstThem(s) && !NO_LOAN.test(s));
   return kept.length ? `(Verdict and questions left out: they held a loan our team closed on purpose against them.) ${kept.join(' ')}` : null;
};

/** What the AI said about their earlier sends, as it is handed to the next opinion. Only people with such a loan get it cleaned. Pure. */
export const earlierOpinions = (
   borrower: { loans_with_us: ReadonlyArray<{ about_this_loan?: string }> },
   notes: ReadonlyArray<{ created_at: unknown; ai_note: string }>
): Array<{ on: string; said: string }> => {
   const clean = borrower.loans_with_us.some((l) => l.about_this_loan);
   return notes.flatMap((n) => {
      const said = clean ? withoutOldLoanReason(n.ai_note) : n.ai_note;
      return said ? [{ on: String(n.created_at).slice(0, 10), said }] : [];
   });
};
