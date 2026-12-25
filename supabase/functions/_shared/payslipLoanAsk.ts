// A loan on a payslip is asked about as soon as the payslip is read (George, 2026-12-24). The question existed already
// (notAddingUp.ts: they said "no debts" and the payslip takes a loan; a deduction nobody can name), but the app only put it
// to them with a loan request. Somebody who sent payslips after sign-up, before any request, was never asked.
// Same words, same ids and same switch (request_questions) as at the request, so nobody is asked twice.
import { type AskQuestion, requestQuestions, sameAsk } from './askMore.ts';
import { type DoubtInput, notAddingUp } from './notAddingUp.ts';
import { loadDoubtInput } from './notAddingUpLoad.ts';
import { UNNAMED_PAYS, unnamedRuns } from './unnamedPays.ts';

const PAYSLIP = ['debts_payslip', 'payslip_unexplained'];
type Paper = NonNullable<DoubtInput['docs']>[number];

/** The lines a paper is asked about as soon as it is read: a payslip's loans, a history's payments with no name (George,
 *  2026-12-25). Empty = nothing on this paper to ask, so nothing has to be loaded. No paper = a dry run: all of them. Pure. */
export const linesToAsk = (paper: Paper | null): ReadonlySet<string> => {
   if (!paper) return new Set([...PAYSLIP, UNNAMED_PAYS]);
   if (paper.doc_type === 'payslip') return new Set(PAYSLIP);
   const doc = (paper.extracted && typeof paper.extracted === 'object' ? paper.extracted : {}) as { transactions?: unknown; accounts?: unknown };
   const accounts = [doc, ...(Array.isArray(doc.accounts) ? (doc.accounts as Array<typeof doc | null>) : [])];
   return new Set(accounts.some((a) => Array.isArray(a?.transactions) && unnamedRuns(a.transactions).length) ? [UNNAMED_PAYS] : []);
};

/** `input` = everything we hold on them, `paper` = the paper just read (not saved yet), `saved` = this send itself is
 * already among the papers (a dry run). A question they answered is not asked again; one they left open on an older send is,
 * because the app only shows the questions of the newest send. Pure. */
export const payslipLoanQuestions = (input: DoubtInput, paper: Paper | null): AskQuestion[] => {
   // Papers that could not be loaded: we cannot say what was asked before, so nothing is asked now.
   if (!input.docs) return [];
   const answered = input.docs.flatMap((d) => {
      const said = new Set((Array.isArray(d.answers) ? d.answers : []).map((a) => String((a as { id?: unknown } | null)?.id ?? '')));
      return (Array.isArray(d.questions) ? (d.questions as AskQuestion[]) : []).filter((q) => said.has(q.id));
   });
   const { lines } = notAddingUp({ ...input, docs: paper ? [paper, ...input.docs] : input.docs });
   const keys = linesToAsk(paper);
   return requestQuestions({ lines: lines.filter((l) => keys.has(l.key)) } as Parameters<typeof requestQuestions>[0], [], answered);
};

/** The AI's own version of a question we already ask in fixed words is left out. Pure. */
export const withoutSameAsk = <Q extends { en: string }>(ai: readonly Q[], ours: readonly { en: string }[]): Q[] =>
   ai.filter((q) => !ours.some((o) => sameAsk(q.en, o.en)));

// deno-lint-ignore no-explicit-any
export const askOnPaper = async (svc: any, userId: string, paper: Paper | null): Promise<AskQuestion[]> => {
   try {
      if (!linesToAsk(paper).size) return [];
      return payslipLoanQuestions(await loadDoubtInput(svc, userId), paper);
   } catch (err) {
      console.error('question about the paper failed', err instanceof Error ? err.message : err);
      return [];
   }
};
