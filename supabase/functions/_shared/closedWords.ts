// What someone we can't lend to is told, in the automatic message (loanAccess.ts) and on the proof of income
// page (src/app/documents). One copy, so both always say the same. Words agreed with George, 2026-12-16:
// thank them first, "we can't offer" (about us, never "rejected" or "failed"), a clear end (nothing more to
// send), no "maybe later", and never why.
//   repaid    they borrowed, repaid, and owe nothing
//   owing     a loan is still open: never "you don't owe us anything"
//   old_loan  an old loan we closed for them is still being paid off (old_loan_plans): it reads "Paid" in their loans, so
//             never "you don't owe us anything", and never "by its due date" (it has none any more)
//   applied   they never had a loan from us
//   unknown   their loans or their old loan couldn't be read: true for everyone
//
// When they write back after the no, closedAnswer below is the whole answer (George, 2026-12-30): warm and final, never
// why, and above all never betting (people who learn the reason teach the next ones to hide it). No "maybe later", no
// "sorry", and no promise that a person will explain.
//
// Imports nothing: the site reads this file too.

export type ClosedKind = 'repaid' | 'owing' | 'old_loan' | 'applied' | 'unknown';
export type ClosedWords = { title: string; lines: string[] };

const NOT_THE_NEWS = "We know that's not the news you wanted.";

export const CLOSED_WORDS: Record<ClosedKind, ClosedWords> = {
   repaid: {
      title: 'Thank you for repaying your loan 💜',
      lines: [`We can't offer you another loan. ${NOT_THE_NEWS}`, "You don't owe us anything, and you don't need to send anything more."]
   },
   owing: {
      title: 'Thank you for being with Moodeng 💜',
      lines: [
         `We can't offer you another loan. ${NOT_THE_NEWS}`,
         "Please repay your current loan by its due date. You don't need to send us any more papers."
      ]
   },
   old_loan: {
      title: 'Thank you for being with Moodeng 💜',
      lines: [`We can't offer you another loan. ${NOT_THE_NEWS}`, "Your old loan is still to be repaid. You don't need to send us any more papers."]
   },
   applied: {
      title: 'Thank you for applying 💜',
      lines: [`We can't offer you a loan. ${NOT_THE_NEWS}`, "You don't need to send anything more."]
   },
   unknown: {
      title: 'Thank you for being with Moodeng 💜',
      lines: [
         `We can't offer you a new loan. ${NOT_THE_NEWS}`,
         "You don't need to send us any more papers. If you have a loan with us, please repay it by its due date."
      ]
   }
};

/**
 * Turned down for good, from their users row: a borrower (or no role picked yet) and no day they can ask again. The same
 * rule as isGoodbye in src/lib/goodbyeGate.ts. Pure.
 */
export const turnedDownForGood = (
   user: { user_role?: string | null; loan_access_status?: string | null; loan_access_retry_at?: string | null } | null | undefined
): boolean => (user?.user_role ?? 'borrower') === 'borrower' && user?.loan_access_status === 'rejected' && !user.loan_access_retry_at;

const CLOSED_ANSWER: Record<'en' | 'fil', { bye: string; body: Record<'applied' | 'repaid', { thanks: string; no: string; end: string }> }> = {
   en: {
      bye: 'We wish you and your family all the best 🌷',
      body: {
         applied: {
            thanks: 'Thank you for writing to us, and for the time and trust you gave Moodeng.',
            no: "We read everything you sent with care. We look at many things together, and we can't offer you a loan. This is not a judgement of you as a person.",
            end: "We can't share the details, and our decision is final. You don't need to send anything more."
         },
         repaid: {
            thanks: 'Thank you for writing to us, and thank you again for repaying your loan.',
            no: "We read everything you sent with care. We look at many things together, and we can't offer you another loan. This is not a judgement of you as a person.",
            end: "We can't share the details, and our decision is final. You don't owe us anything, and you don't need to send anything more."
         }
      }
   },
   fil: {
      bye: 'Hangad namin ang lahat ng mabuti para sa iyo at sa pamilya mo 🌷',
      body: {
         applied: {
            thanks: 'Salamat sa mensahe mo, at sa oras at tiwala na ibinigay mo sa Moodeng.',
            no: 'Binasa namin nang mabuti ang lahat ng ipinadala mo. Marami kaming tinitingnan nang sabay-sabay, at hindi ka namin mabibigyan ng loan. Hindi ito paghusga sa iyo bilang tao.',
            end: 'Hindi namin maibabahagi ang mga detalye, at pinal na ang desisyon namin. Wala ka nang kailangang ipadala.'
         },
         repaid: {
            thanks: 'Salamat sa mensahe mo, at salamat ulit sa pagbayad mo ng loan mo.',
            no: 'Binasa namin nang mabuti ang lahat ng ipinadala mo. Marami kaming tinitingnan nang sabay-sabay, at hindi ka namin mabibigyan ng panibagong loan. Hindi ito paghusga sa iyo bilang tao.',
            end: 'Hindi namin maibabahagi ang mga detalye, at pinal na ang desisyon namin. Wala kang utang sa amin, at wala ka nang kailangang ipadala.'
         }
      }
   }
};

/**
 * The answer when they write to us after the no. Null = no automatic answer: someone with money still to pay (or whose
 * loans couldn't be read) may be writing about paying back. Pure.
 */
export const closedAnswer = (kind: ClosedKind, locale: 'en' | 'fil', firstName: string | null): string | null => {
   if (kind !== 'applied' && kind !== 'repaid') return null;
   const { bye, body } = CLOSED_ANSWER[locale];
   const { thanks, no, end } = body[kind];
   return [`${firstName ? `Hi ${firstName} 💜` : 'Hi 💜'} ${thanks}`, no, end, bye].join('\n\n');
};

/** The message body: one line under the other. */
export const closedBody = (kind: ClosedKind): string => CLOSED_WORDS[kind].lines.join('\n');

export type ClosedLoan = {
   loan_status?: string | null;
   repayment_status?: string | null;
   refunded_at?: string | null;
   offplatform_settled_at?: string | null;
};

/**
 * Which words fit, from their own loans (null = couldn't be read) and their old loan plan: `oldLoanLeft` true = money is
 * still to pay on it, null = couldn't be read. Pure.
 */
export const closedKindOf = (loans: readonly ClosedLoan[] | null | undefined, oldLoanLeft: boolean | null): ClosedKind => {
   if (!loans) return 'unknown';
   const theirs = loans.filter((l) => l.loan_status === 'Lent' && !l.refunded_at);
   if (theirs.some((l) => l.repayment_status !== 'Paid' && !l.offplatform_settled_at)) return 'owing';
   if (oldLoanLeft !== false) return oldLoanLeft ? 'old_loan' : 'unknown';
   return theirs.some((l) => l.repayment_status === 'Paid') ? 'repaid' : 'applied';
};
