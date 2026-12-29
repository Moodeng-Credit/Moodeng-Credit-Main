// Small words for a 30-day statement (public.borrower_statements) in team text: the app's name, pesos and a short
// date. Pure: riskVerdict.ts (check 8) and statementCard.ts (the Pre Screening card) both use it.
import { type BettingFacts, bettingFound, bettingView, clashOf } from './photoGambling.ts';

const APPS: Record<string, string> = {
   gcash: 'GCash',
   maya: 'Maya',
   bpi: 'BPI',
   bdo: 'BDO',
   unionbank: 'UnionBank',
   landbank: 'Landbank',
   gotyme: 'GoTyme',
   cimb: 'CIMB',
   seabank: 'SeaBank',
   shopeepay: 'ShopeePay',
   tonik: 'Tonik',
   coins: 'Coins.ph',
   metrobank: 'Metrobank',
   securitybank: 'Security Bank',
   grabpay: 'GrabPay',
   palawanpay: 'Palawan Pay'
};

/** "gcash" → "GCash"; unknown → as written; none → "Bank / e-wallet". */
export const statementApp = (sourceApp: string | null | undefined): string => {
   const s = String(sourceApp ?? '')
      .trim()
      .toLowerCase();
   if (!s) return 'Bank / e-wallet';
   return APPS[s] ?? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');
};

export const peso = (n: unknown) => `₱${Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US')}`;

/** The fields both readers use (risk_check_input 'statements' or a public.borrower_statements row). */
export type StatementFacts = BettingFacts & {
   status?: string | null;
   income_in_php?: number | null;
   lender_out_php?: number | null;
   holder_match?: boolean | null;
   unlock?: string | null;
   problems?: string[] | null;
};

/** What is worth a look about betting: found, only the AI says so, or photos nobody checked. Pure. */
const bettingWorries = (s: StatementFacts): string[] => {
   const bet = bettingView(s);
   return [
      ...(bettingFound(bet) ? ['betting'] : []),
      ...(bet.maybe.length ? ['maybe betting'] : []),
      ...(bet.unchecked ? ['photos not checked for gambling'] : [])
   ];
};

/**
 * What the team should look at in one statement; [] = a complete statement with money in, no other name, no
 * betting (and every photo checked for it), no other lenders, opened. The step's own UX notes (problems like
 * no_screenshot / picker_blocked) never count. Pure.
 */
export const statementWorries = (s: StatementFacts): string[] => {
   if (s.status === 'open') return ['not finished'];
   if (s.status === 'no_statement' || s.status === 'alternative') {
      return [
         Array.isArray(s.problems) && s.problems.includes('read_failed') ? 'could not check the files' : 'no statement',
         ...bettingWorries(s)
      ];
   }
   const clash = clashOf(s);
   const out: string[] = clash ? ['two histories that can’t both be true'] : [];
   if (s.status === 'partial') out.push('partial');
   if (s.unlock === 'failed') out.push('could not open');
   if (!clash && !(Number(s.income_in_php) > 0)) out.push('no money in');
   out.push(...bettingWorries(s));
   if (Number(s.lender_out_php) > 0) out.push('other lenders');
   if (s.holder_match === false) out.push('other name on it');
   return out;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-06" (or an ISO time) → "Dec 6". The date part as written: no time zone shift. */
export const shortDate = (d: string | null | undefined): string | null => {
   const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d ?? ''));
   if (!m) return null;
   const month = MONTHS[Number(m[2]) - 1];
   return month ? `${month} ${Number(m[3])}` : null;
};
