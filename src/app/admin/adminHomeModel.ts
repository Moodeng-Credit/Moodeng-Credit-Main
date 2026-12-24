// Admin → Home: what needs a decision today, the money out with borrowers, and the daily data check.
// Pure helpers, built only from numbers the admin page has already loaded (plus two small counts).
import type { AdminTab } from '@/app/admin/adminNav';
import type { AdminDirectoryUser, AdminIntegrityRun } from '@/app/admin/adminSupabase';
import { isLoanLate, lateOwed } from '@/app/admin/lateRule';

export interface HomeCounts {
   overdueLoans: number;
   callDecisions: number;
   openRequests: number;
   preScreenings: number;
   incomeDocs: number;
   recoveryCases: number;
}

export interface HomeTask {
   id: string;
   title: string;
   detail: string;
   tab: AdminTab;
   tone: 'bad' | 'warn' | 'info';
   /** How many are waiting, and a one- or two-word name for the Key decisions bar at the top. */
   count: number;
   short: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The "Key decisions" list (Home and the bar atop every page), most urgent first. Anything at zero is left out. */
export function homeTasks(c: HomeCounts): HomeTask[] {
   const tasks: HomeTask[] = [
      {
         id: 'overdue',
         short: 'Overdue',
         count: c.overdueLoans,
         title: `${plural(c.overdueLoans, 'loan')} overdue`,
         detail: c.recoveryCases > 0 ? `${plural(c.recoveryCases, 'recovery case')} to review` : 'Chase or set a recovery plan',
         tab: 'defaults',
         tone: 'bad'
      },
      {
         id: 'calls',
         short: 'Call decisions',
         count: c.callDecisions,
         title: `${plural(c.callDecisions, 'call decision')} waiting`,
         detail: 'Had their call, not approved or rejected yet',
         tab: 'calls',
         tone: 'warn'
      },
      {
         id: 'requests',
         short: 'Loan requests',
         count: c.openRequests,
         title: `${plural(c.openRequests, 'loan request')} open`,
         detail: 'Asked in the last 7 days, not funded yet',
         tab: 'requests',
         tone: 'warn'
      },
      {
         id: 'pre-screening',
         short: 'Pre-screenings',
         count: c.preScreenings,
         title: `${plural(c.preScreenings, 'pre-screening')} to check`,
         detail: 'Nobody pressed ✅ or ❌ yet',
         tab: 'pre-screening',
         tone: 'info'
      },
      {
         id: 'income-docs',
         short: 'Income docs',
         count: c.incomeDocs,
         title: `${plural(c.incomeDocs, 'income document')} to review`,
         detail: 'Proof of income waiting for a decision',
         tab: 'income-docs',
         tone: 'info'
      }
   ];
   return tasks.filter((task) => task.count > 0);
}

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
   overdue_loan_missing_recovery_case: { label: 'Overdue loan with no recovery plan', tab: 'defaults' },
   restriction_account_status_mismatch: { label: 'Ban or watchlist does not match the account status', tab: 'users' },
   open_request_missing_borrower_profile: { label: 'Open request with no borrower account', tab: 'requests' },
   flagged_request_still_open: { label: 'Flagged request still open', tab: 'requests' },
   borrower_over_active_loan_limit: { label: 'Borrower with too many active loans', tab: 'loans' },
   verified_borrower_missing_wallet: { label: 'Verified borrower with no wallet', tab: 'users' }
};

export interface DailyCheckLine {
   code: string;
   label: string;
   count: number;
   tab: AdminTab | null;
}

/** What the latest daily data check found, one line per rule, biggest first. Empty when it passed. */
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
      .filter((line) => line.count > 0)
      .sort((a, b) => b.count - a.count);
}

/** Where bare /admin lands: legacy ?tab= links first, then the directory for ?q= / ?user= deep links, else Home. */
export function bareAdminTab(search: string): AdminTab {
   const params = new URLSearchParams(search);
   const tab = params.get('tab');
   if (tab === 'iou' || tab === 'points') return 'points';
   if (tab === 'trust' || tab === 'trust-points') return 'trust-points';
   if (params.get('q') || params.get('user')) return 'users';
   return 'home';
}

/** The tools opened most (60 days of admin page views, 2026-12-07), for the Home shortcuts. */
export const HOME_SHORTCUTS: AdminTab[] = ['calls', 'loans', 'pre-screening', 'income-docs', 'users', 'credit-line'];
