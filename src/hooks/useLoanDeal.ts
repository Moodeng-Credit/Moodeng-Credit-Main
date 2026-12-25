import { useQuery } from '@tanstack/react-query';

import { fetchLoanDeal, LOAN_DEAL_KEY, type LoanDeal } from '@/lib/loanDeal';

/** The extra this borrower agreed to on their next loan, or null (none, not known yet, unreadable). */
export const useLoanDeal = (enabled: boolean): LoanDeal | null => {
   const { data } = useQuery({
      queryKey: LOAN_DEAL_KEY,
      queryFn: () => fetchLoanDeal(),
      enabled,
      staleTime: 60_000,
      refetchOnMount: 'always'
   });
   return enabled ? (data ?? null) : null;
};
