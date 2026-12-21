import type { Loan } from '@/types/loanTypes';

/**
 * Whether a borrower can edit their own pending request (public.edit_loan_request, 20261203090000): still
 * 'Requested', not Indonesia (priced in rupiah, paid out by the team) and not mid-payout. The server checks again.
 */
export const canEditLoanRequest = (loan: Pick<Loan, 'loanStatus' | 'market' | 'onHoldReason'>) =>
   loan.loanStatus === 'Requested' && loan.market !== 'ID' && loan.onHoldReason !== 'id_payout_in_progress';
