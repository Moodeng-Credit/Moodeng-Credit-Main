// SIGN-UP PAYROLL PATH on the admin pre-screening page (migration 20261220160000): the counts block's words and what one
// stamped row's box shows. Pure; the parts that draw them are in payrollPathBits.tsx.
import { PAYSLIP_EMPLOYER_OFF } from '@/lib/intake/cards';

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
   payroll?: { why?: string | null; abroadLines?: [string, string] | null } | null;
} | null;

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
