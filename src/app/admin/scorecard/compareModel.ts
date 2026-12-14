import { INCOME_KNOWN_MAX, incomeKnown, parseStoredIncome, type StoredIncome } from '@/app/admin/scorecard/incomePicture';
import { CELL_KEYS, type StoredScorecard } from '@/app/admin/scorecard/scorecardStore';

// Admin → Users → Compare: borrowers side by side on the stored income numbers (public.borrower_scorecards.income)
// and on how much we know about each. Team only. It ranks what we KNOW and what a payslip shows; it is not a
// prediction of who repays (docs/deductions/README.md: nobody with a payslip has paid late yet). Pure.

export type ComparePerson = { id: string; user_role?: string | null; username?: string | null; display_name?: string | null };

export type CompareRow = {
   id: string;
   name: string;
   /** False = no stored numbers, or stored before the income numbers existed. */
   worked: boolean;
   /** How many of the 11 numbers plus the 4 income things we have. null when not worked out. */
   known: number | null;
   income: StoredIncome | null;
   repays: number | null;
};

/** 11 scorecard numbers + 4 income things. */
export const KNOWN_MAX = CELL_KEYS.length + INCOME_KNOWN_MAX;

export type CompareSortKey = 'known' | 'gross' | 'left' | 'loans' | 'landing' | 'history' | 'repays';
export const COMPARE_SORT_LABEL: Record<CompareSortKey, string> = {
   known: 'Known',
   gross: 'Gross on the payslip',
   left: 'Left for them',
   loans: 'Loans',
   landing: 'Pay landing',
   history: 'History',
   repays: 'Repays'
};

/** What can be missing, in the order shown, with the words for the Compare view. 'not_worked' = no income numbers stored. */
export const MISSING_LABEL: Record<string, string> = {
   not_worked: 'Income not worked out yet',
   payslip: 'No payslip',
   payslip_clear: 'Payslip does not add up',
   deduction_lines: 'Deductions not broken down',
   unexplained: 'Part of deductions not explained',
   history: 'No money history',
   history_long: 'Under a month of history',
   landing: 'Pay not seen arriving',
   landing_named: 'Deposit not named as pay'
};
export const MISSING_ORDER = Object.keys(MISSING_LABEL);

/** Borrowers only, one row each, in the order given. Pure. */
export function compareRows<T extends ComparePerson>(users: T[], stored: ReadonlyMap<string, StoredScorecard>): CompareRow[] {
   return users
      .filter((u) => u.user_role === 'borrower')
      .map((u) => {
         const row = stored.get(u.id);
         const income = row ? parseStoredIncome(row.income) : null;
         return {
            id: u.id,
            name: u.display_name?.trim() || u.username?.trim() || 'Unknown',
            worked: income !== null,
            known: row && income ? row.seen + incomeKnown(income) : null,
            income,
            repays: row?.repays ?? null
         };
      });
}

/** The keys missing for one row: 'not_worked' alone when there are no income numbers. Pure. */
export const missingKeys = (r: CompareRow): string[] => (r.income ? r.income.missing.filter((k) => k in MISSING_LABEL) : ['not_worked']);

const valueOf = (r: CompareRow, key: CompareSortKey): number | null => {
   if (key === 'known') return r.known;
   if (key === 'repays') return r.repays;
   const i = r.income;
   if (!i) return null;
   // Money is ranked in pesos only: another currency's figure is not comparable, so it goes last with "no number".
   const php = i.currency === 'PHP';
   return key === 'gross'
      ? php
         ? i.gross
         : null
      : key === 'left'
        ? i.left
        : key === 'loans'
          ? i.loans
          : key === 'landing'
            ? php
               ? i.landing
               : null
            : i.history_days;
};

/**
 * Rows in order of one number. People with no number for it ALWAYS go last, in the order given, both ways (no number
 * is never read as 0). Ties keep the order given. Pure.
 */
export function sortCompare(rows: CompareRow[], key: CompareSortKey, direction: 'high' | 'low'): CompareRow[] {
   const withNumber: Array<{ r: CompareRow; v: number; i: number }> = [];
   const without: CompareRow[] = [];
   rows.forEach((r, i) => {
      const v = valueOf(r, key);
      if (typeof v === 'number' && Number.isFinite(v)) withNumber.push({ r, v, i });
      else without.push(r);
   });
   withNumber.sort((a, b) => (a.v === b.v ? a.i - b.i : direction === 'high' ? b.v - a.v : a.v - b.v));
   return [...withNumber.map((x) => x.r), ...without];
}

/** How many of the rows miss each thing, in MISSING_ORDER, leaving out what nobody misses. Pure. */
export function missingCounts(rows: CompareRow[]): Array<{ key: string; label: string; n: number }> {
   const n = new Map<string, number>();
   for (const r of rows) for (const k of missingKeys(r)) n.set(k, (n.get(k) ?? 0) + 1);
   return MISSING_ORDER.filter((k) => n.has(k)).map((k) => ({ key: k, label: MISSING_LABEL[k], n: n.get(k) ?? 0 }));
}

/** The middle value of the rows that have one (for "typical" in the header); null when none do. Pure. */
export function median(rows: CompareRow[], key: CompareSortKey): number | null {
   const v = rows
      .map((r) => valueOf(r, key))
      .filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
      .sort((a, b) => a - b);
   if (!v.length) return null;
   const mid = Math.floor(v.length / 2);
   return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}
