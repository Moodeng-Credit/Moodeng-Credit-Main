import type { RepaymentMilestone } from '@/lib/repaymentSchedule';

// What the request board needs before the Fund window opens. Its own file, so the window itself (team only) is not
// downloaded by every borrower who opens the board.

export interface FundLoanTarget {
   loanId: string; // loans.id (UUID)
   borrowerUserId?: string | null;
   borrowerWallet: string | null;
   borrowerName: string;
   principal: number; // USDC
   totalOwed: number; // USDC
   dueDate: string; // ISO
   /** 'ID' = Indonesia track: paid to the borrower's Walt on BNB Chain, never to a Base wallet. */
   market?: 'ID' | null;
   /**
    * Paid back in 2 parts (src/lib/repaymentSchedule.ts). The loan is still ONE draw: dueDate is the
    * last payment and totalOwed the full total, so both are locked to match the schedule (the
    * database refuses a funding record that would pull them apart).
    */
   repaymentSchedule?: RepaymentMilestone[] | null;
}

export type FundMethod = 'choose' | 'smart' | 'vault';

// Connecting a wallet can remount the request board (and drop this modal). Remember which loan's
// modal was open, and on which tab, so the card can reopen it right where the admin left off.
const FUND_RESUME_KEY = 'moodeng:fund-modal-resume';
const FUND_RESUME_TTL_MS = 5 * 60 * 1000;

export function readFundResume(loanId: string): FundMethod | null {
   try {
      const raw = window.sessionStorage.getItem(FUND_RESUME_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as { loanId?: string; method?: FundMethod; at?: number };
      if (saved.loanId !== loanId || !saved.method || Date.now() - (saved.at ?? 0) > FUND_RESUME_TTL_MS) return null;
      return saved.method;
   } catch {
      return null;
   }
}

export function saveFundResume(loanId: string, method: FundMethod) {
   try {
      window.sessionStorage.setItem(FUND_RESUME_KEY, JSON.stringify({ loanId, method, at: Date.now() }));
   } catch {
      /* storage blocked: the modal just won't reopen on its own */
   }
}

export function clearFundResume() {
   try {
      window.sessionStorage.removeItem(FUND_RESUME_KEY);
   } catch {
      /* ignore */
   }
}
