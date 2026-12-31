import type { Extracted, ExtractedTransaction } from './incomeDocChecks.ts';

// The accounts printed on the pages of one paper: which account a row belongs to, and how to name it.
// Kept apart from docAccounts.ts on purpose: this file imports nothing of the paper checks (types only).
// The payslip and statement maths (incomeDocChecks.ts) uses it, and so do functions that only show a saved
// result (admin-fund-loan, loan-weekly-digest). Do NOT import docAccounts.ts, incomeDocs.ts or any file of the
// paper checks here with running code: src/test/functionSize.test.ts fails then.

/** One more bank or wallet account in the same send, with its own rows and balances. */
export type AccountRead = Pick<
   Extracted,
   | 'doc_type'
   | 'holder_name'
   | 'institution'
   | 'institution_guess'
   | 'currency'
   | 'period_start'
   | 'period_end'
   | 'opening_balance'
   | 'closing_balance'
   | 'transactions'
   | 'unseen'
   | 'list_top'
   | 'as_of'
> & {
   /** Read from photos: a balance that doesn't follow is our misread, never an edit sign. */
   from_photos: boolean;
};
/** What the reader says a photo page belongs to, when the photos come from more than one account (ACCOUNTS_NOTE). */
export type PageAccount = { page: number; institution: string | null; currency: string | null; holder_name: string | null };
export const cur = (c: string | null | undefined) => c?.trim().toUpperCase() || null;

/** The other accounts of a read, as documents of their own (no payslip, no fields). Pure. */
export const otherAccounts = (doc: Pick<Extracted, 'accounts'> | null | undefined): Array<Extracted & { from_photos: boolean }> =>
   (Array.isArray(doc?.accounts) ? doc.accounts : []).map((a) => ({
      readable: true,
      unreadable_reason: null,
      payslip: null,
      fields: [],
      visual_anomalies: [],
      ...a,
      transactions: Array.isArray(a.transactions) ? a.transactions : []
   }));

/** Every row of every account in the send. Pure. */
export const allRows = (doc: Pick<Extracted, 'transactions' | 'accounts'>): ExtractedTransaction[] => [
   ...(doc.transactions ?? []),
   ...otherAccounts(doc).flatMap((a) => a.transactions)
];

/** "UnionBank (PHP)": an account as the team's card names it. Pure. */
export const accountLabel = (a: Pick<Extracted, 'institution' | 'currency' | 'doc_type'>): string =>
   `${a.institution ?? a.doc_type.replace(/_/g, ' ')} (${cur(a.currency) ?? 'currency not printed'})`;

/** The team's line: which accounts came in one send, and which one the figures are from. Null with one account. Pure. */
export const accountsLine = (doc: Extracted): string | null => {
   const others = otherAccounts(doc);
   if (!others.length) return null;
   const rows = (n: number) => `${n} row${n === 1 ? '' : 's'}`;
   return `${others.length + 1} accounts in this send, each checked on its own: ${[doc, ...others].map((a) => `${accountLabel(a)}, ${rows(a.transactions.length)}`).join('; ')}. The income and the score are from ${accountLabel(doc)}.`;
};
