import { useQuery } from '@tanstack/react-query';

import { fetchOldLoanPlan, OLD_LOAN_PLAN_KEY, type OldLoanPlan } from '@/lib/oldLoanPlan';

/** The borrower's old loan plan, or null (none, not known yet, unreadable). */
export const useOldLoanPlan = (enabled: boolean): OldLoanPlan | null => {
   const { data } = useQuery({
      queryKey: OLD_LOAN_PLAN_KEY,
      queryFn: () => fetchOldLoanPlan(),
      enabled,
      staleTime: 60_000,
      refetchOnMount: 'always'
   });
   return enabled ? (data ?? null) : null;
};
