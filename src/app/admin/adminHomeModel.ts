// Admin → Home: the money totals from the loans, the daily data check in plain words, and where bare /admin lands.
// Pure helpers. What needs somebody now is in home/homeWorkModel.ts.
import { type AdminTab, adminTabPath } from '@/app/admin/adminNav';
import type { AdminIntegrityRun } from '@/app/admin/adminSupabase';
import { isLoanLate, lateOwed } from '@/app/admin/lateRule';

export interface HomeMoney {
   /** Still owed on funded, unpaid loans. */
   outstanding: number;
   /** The part of `outstanding` on loans past their due date. */
   late: number;
   /** Everything borrowers have paid back so far. */
   repaid: number;
   activeLoans: number;
   borrowersOwing: number;
   borrowersLate: number;
}

export interface MoneyLoan {
   /** Needed for the loan's labels (loanLabels.ts); a loan read without it has none. */
   id?: string;
   borrower_user_id: string;
   total_repayment_amount: number | string | null;
   repaid_amount: number | string | null;
   repayment_status: string | null;
   funded_at: string | null;
   due_date: string | null;
   due_timezone?: string | null;
   repayment_schedule?: unknown;
}

/**
 * Money totals from the loans themselves (real loans only: the caller leaves out test and refunded ones).
 * Owed = funded, unpaid loans less what was already paid on them; late = what should be in by now (lateRule.ts).
 * `countsLate` = false for a loan the team marked "not counted" (loanLabels.ts): still owed, never in the late money.
 */
export function homeMoney(loans: MoneyLoan[], now: number = Date.now(), countsLate: (loan: MoneyLoan) => boolean = () => true): HomeMoney {
   const money: HomeMoney = { outstanding: 0, late: 0, repaid: 0, activeLoans: 0, borrowersOwing: 0, borrowersLate: 0 };
   const owing = new Set<string>();
   const late = new Set<string>();
   for (const loan of loans) {
      const repaid = Number(loan.repaid_amount ?? 0);
      money.repaid += repaid;
      if (loan.repayment_status === 'Paid' || !loan.funded_at) continue;
      const left = Math.max(0, Number(loan.total_repayment_amount ?? 0) - repaid);
      if (left <= 0) continue;
      money.outstanding += left;
      money.activeLoans += 1;
      owing.add(loan.borrower_user_id);
      if (isLoanLate(loan, now) && countsLate(loan)) {
         money.late += lateOwed(loan, now);
         late.add(loan.borrower_user_id);
      }
   }
   money.borrowersOwing = owing.size;
   money.borrowersLate = late.size;
   return money;
}

// The daily data check's rules (run_admin_daily_integrity_check) in plain words, and the tool to fix each in.
const DAILY_CHECK_RULES: Record<string, { label: string; tab: AdminTab }> = {
   active_loan_missing_borrower_profile: { label: 'Active loan with no borrower account', tab: 'loans' },
   restriction_account_status_mismatch: { label: 'Ban or watchlist does not match the account status', tab: 'users' },
   open_request_missing_borrower_profile: { label: 'Open request with no borrower account', tab: 'requests' },
   flagged_request_still_open: { label: 'Flagged request still open', tab: 'requests' },
   borrower_over_active_loan_limit: { label: 'Borrower with too many active loans', tab: 'loans' },
   verified_borrower_missing_wallet: { label: 'Verified borrower with no wallet', tab: 'users' }
};

// Checked every day, but nothing to do: nobody has ever used recovery plans, so it named every late loan, every day.
// Late loans are followed up on the Collect page.
const NOT_WORK = new Set(['overdue_loan_missing_recovery_case']);

export interface DailyCheckLine {
   code: string;
   label: string;
   count: number;
   tab: AdminTab | null;
}

/** What the latest daily data check found that somebody must fix, one line per rule, biggest first. Empty when it passed. */
export function dailyCheckLines(run: Pick<AdminIntegrityRun, 'status' | 'summary'> | null): DailyCheckLine[] {
   if (!run || run.status === 'success') return [];
   const counts = (run.summary?.issue_counts ?? {}) as Record<string, unknown>;
   return Object.entries(counts)
      .map(([code, value]) => ({
         code,
         label: DAILY_CHECK_RULES[code]?.label ?? code.replace(/_/g, ' '),
         count: Number(value) || 0,
         tab: DAILY_CHECK_RULES[code]?.tab ?? null
      }))
      .filter((line) => line.count > 0 && !NOT_WORK.has(line.code))
      .sort((a, b) => b.count - a.count);
}

/**
 * The latest check as Home and the sidebar badge show it. Passed also when all it found is not work (NOT_WORK).
 * A check that found something but does not say what, or that broke, never counts as passed.
 */
export function dailyCheckResult(run: Pick<AdminIntegrityRun, 'status' | 'summary' | 'issue_count'> | null): {
   ok: boolean;
   issues: number;
   lines: DailyCheckLine[];
} {
   const lines = dailyCheckLines(run);
   const issues = lines.reduce((sum, line) => sum + line.count, 0);
   if (!run || run.status === 'success') return { ok: true, issues: 0, lines };
   const counts = (run.summary?.issue_counts ?? {}) as Record<string, unknown>;
   const notWork = [...NOT_WORK].reduce((sum, code) => sum + (Number(counts[code]) || 0), 0);
   const onlyNotWork = run.status === 'warning' && notWork > 0 && Number(run.issue_count ?? 0) <= notWork;
   return lines.length || onlyNotWork ? { ok: !lines.length, issues, lines } : { ok: false, issues: Number(run.issue_count ?? 0), lines };
}

/** Where bare /admin lands: legacy ?tab= links first, then the directory for ?q= / ?user= deep links, else Home. */
export function bareAdminTab(search: string): AdminTab {
   const params = new URLSearchParams(search);
   const tab = params.get('tab');
   // The points pages are gone; the numbers are on each person.
   if (tab === 'iou' || tab === 'points' || tab === 'trust' || tab === 'trust-points') return 'users';
   if (params.get('q') || params.get('user')) return 'users';
   return 'home';
}

/** The full address bare /admin forwards to (/admin/home, or Users for a linked search), keeping what came after it. */
export const bareAdminTarget = (search: string, hash: string = ''): string => `${adminTabPath(bareAdminTab(search))}${search}${hash}`;
