import type { Loan } from '@/types/loanTypes';

/** Same value as PAID_SCAMMER_HOLD in supabase/functions/_shared/paidScammerHold.ts (what it means is written there). */
export const PAID_SCAMMER_HOLD = 'paid_scammer';

/** A funded loan its borrower already paid to someone who pretended to be us: we don't ask them to pay it again. */
export const isPaidToScammer = (loan: Pick<Loan, 'loanStatus' | 'repaymentStatus' | 'onHoldReason'>): boolean =>
   loan.loanStatus === 'Lent' && loan.repaymentStatus !== 'Paid' && loan.onHoldReason === PAID_SCAMMER_HOLD;
