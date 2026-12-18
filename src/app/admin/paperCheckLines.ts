// What the paper checks found (supabase/functions/_shared/paperChecks.ts), in the team's words, for Admin → Requests.
// Facts: public.admin_paper_checks (migration 20261218120000). Pure.
import { holdWords, loanWords, type PaperChecks } from '../../../supabase/functions/_shared/paperChecks';

/** One paper from the last 90 days with a failed check, or with loans on it. settled = the team already looked at it. */
export type PaperCheck = { type: string | null; sent_at: string; doc: string | null; settled: boolean | null; checks: PaperChecks };
export type CheckLine = { label: string; words: string; tone: 'wait' | 'info' };

const TYPE: Record<string, string> = {
   payslip: 'Payslip',
   coe: 'Work certificate',
   contract: 'Contract',
   salary_notice: 'Salary notice',
   gcash_history: 'GCash history',
   maya_history: 'Maya history',
   bank_statement: 'Bank statement',
   gig_earnings: 'Rider earnings',
   seller_payout: 'Seller earnings',
   freelance_earnings: 'Online work earnings',
   remittance: 'Money sent to them',
   business_permit: 'Business permit',
   sss_contributions: 'SSS contributions'
};
const typeWord = (t: string | null) => TYPE[t ?? ''] ?? 'Bill or other paper';
const HISTORY = new Set(['gcash_history', 'maya_history', 'bank_statement']);
/** The paper on the loan form a kind of document is for. */
const rowOf = (t: string | null): string[] =>
   HISTORY.has(t ?? '') ? ['papers_history'] : t === 'other' || !t ? ['papers_bill', 'papers_electric'] : ['papers_payslips'];

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
const failed = (c: PaperCheck) => Boolean(c.checks?.hold?.length) && !c.settled;

/** Why a paper waits for us: the checks that failed on the papers of that kind. Same words once. Pure. */
export const failedOn = (paperId: string, checks: readonly PaperCheck[] | null | undefined): string[] => [
   ...new Set((checks ?? []).filter((c) => failed(c) && rowOf(c.type).includes(paperId)).flatMap((c) => holdWords(c.checks)))
];

/** Every failed check and every payslip's loans, newest first, the same line once. Pure. */
export const checkLines = (checks: readonly PaperCheck[] | null | undefined): CheckLine[] => {
   const out = new Map<string, CheckLine>();
   for (const c of checks ?? []) {
      const label = `${typeWord(c.type)}, ${day(c.sent_at)}`;
      const add = (words: string, tone: CheckLine['tone']) => {
         if (!out.has(`${label}|${words}`)) out.set(`${label}|${words}`, { label, words, tone });
      };
      if (failed(c)) add(holdWords(c.checks).join('; '), 'wait');
      const loans = c.checks?.loans ? loanWords(c.checks) : null;
      if (loans) add(loans, 'info');
   }
   return [...out.values()];
};
