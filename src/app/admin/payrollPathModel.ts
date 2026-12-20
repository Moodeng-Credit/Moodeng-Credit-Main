// SIGN-UP PAYROLL PATH on the admin pre-screening page (migration 20261220190000): the counts block's words and what one
// stamped row's box shows. Pure; the parts that draw them are in payrollPathBits.tsx.
import { PAYSLIP_EMPLOYER_OFF } from '@/lib/intake/cards';
import { hasOwnWord } from '@/lib/intake/payroll';

export type PayrollCounts = {
   signups: number;
   found: number;
   found_name: number;
   found_payslip: number;
   waiting: number;
   reasons: Record<PayrollWaitReason, number>;
};
export type PayrollWaitReason = 'not_as_said' | 'cash' | 'no_history' | 'short_history' | 'changed' | 'employer' | 'abroad' | 'other';
const REASON_WORDS: Record<PayrollWaitReason, string> = {
   not_as_said: 'pay not as they said',
   cash: 'cash',
   no_history: 'no history',
   short_history: 'wrong or short history',
   changed: 'changed answer',
   employer: 'another employer on the payslip',
   abroad: 'client abroad',
   other: 'other'
};
const REASON_ORDER: PayrollWaitReason[] = ['not_as_said', 'cash', 'no_history', 'short_history', 'changed', 'employer', 'abroad', 'other'];

/** The block's two lines; null = show nothing (no stamped row in 30 days, or no answer). Pure. */
export const payrollCountsLines = (c: PayrollCounts | null | undefined): [string, string | null] | null => {
   if (!c || !(c.signups > 0)) return null;
   const first = `Payroll path, last 30 days: ${c.signups} sign-up${c.signups === 1 ? '' : 's'} · pay found ${c.found} (by name ${c.found_name}, by payslip ${c.found_payslip}) · waiting for a person ${c.waiting}`;
   const why = REASON_ORDER.filter((k) => (c.reasons?.[k] ?? 0) > 0).map((k) => `${REASON_WORDS[k]} ${c.reasons[k]}`);
   return [first, why.length ? `Waiting: ${why.join(' · ')}` : null];
};

export type PayrollRowResult = {
   outcome?: string | null;
   flags?: string[] | null;
   payroll?: { why?: string | null; company?: string | null; employer?: string | null; abroadLines?: [string, string] | null } | null;
} | null;

/**
 * "Same company" on one row (review A4): the two names the flag compared, from the saved result (the RPC pairs exactly
 * these), the confirm box's words, or why it cannot be paired. Pure.
 */
export const PAIR_TOO_GENERAL = 'These names are too general to pair';
export const sameCompanyAsk = (result: PayrollRowResult): { confirm: string } | { refused: string } => {
   const said = result?.payroll?.company?.trim() ?? '';
   const seen = result?.payroll?.employer?.trim() ?? '';
   if (!said || !seen) return { refused: 'No names to pair on this row' };
   if (!hasOwnWord(said) || !hasOwnWord(seen)) return { refused: `${PAIR_TOO_GENERAL}: ${said} / ${seen}` };
   return {
      confirm: `Same company? ${said} = ${seen}\n\nFrom now on these two names count as one company for sign-ups started after this tap. This person and anyone already signed up are not changed: decide them yourself.`
   };
};

/** One saved pair as the admin list shows it (intake_company_pairs_list). */
export type CompanyPairItem = { id: number; said: string; seen: string; made_by_name: string | null; made_at: string; source_id: string | null };
/** "Northwind Contact Co. = NORTHWIND PHILS. CORPORATION · by Ana, Dec 20". Pure. */
export const companyPairLine = (p: CompanyPairItem): string => {
   const d = new Date(p.made_at);
   const day = Number.isNaN(d.getTime()) ? '' : `, ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Bangkok' })}`;
   return `${p.said} = ${p.seen} · by ${p.made_by_name ?? 'admin'}${day}`;
};

/** What the box shows for one row; null when the row is not on the payroll path (or has no result yet). Pure. */
export const payrollBoxView = (
   rules: unknown,
   result: PayrollRowResult
): { lines: string[]; flags: string[]; sameCompany: boolean } | null => {
   const stamped = Boolean(rules && typeof rules === 'object' && (rules as { payroll?: unknown }).payroll === true);
   if (!stamped || !result) return null;
   const flags = (result.flags ?? []).filter((f) => typeof f === 'string' && f.startsWith('Pay check: '));
   return {
      lines: result.payroll?.abroadLines ? [...result.payroll.abroadLines] : [],
      flags,
      sameCompany: flags.includes(PAYSLIP_EMPLOYER_OFF)
   };
};
