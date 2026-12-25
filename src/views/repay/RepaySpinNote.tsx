import { useQuery } from '@tanstack/react-query';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { repaySpinUnlockDate, spinUnlockLabel } from '@/views/dashboard-v2/limitSpinDisplay';

// "🎡 Paying earns a spin. It unlocks Thu, Dec 4" before a payment that earns a Limit Spin. The date comes
// from the server (public.my_spin_opens_if_paid): spins open 3 days after funding AND at least 3 days after
// the borrower's previous spin, so a date worked out here from the funding time alone could be too early.
// Until it answers, or if it can't (not deployed yet), the note shows without a date. The date is on Manila's
// calendar, like every other spin date in the app.

const spinOpensIfPaidKey = (loanId: string) => ['my-spin-opens-if-paid', loanId] as const;

export default function RepaySpinNote({ loanId, enabled = true }: { loanId: string; enabled?: boolean }) {
   const locale = useOptionalLocalization()?.locale;
   const { data, isError } = useQuery({
      queryKey: spinOpensIfPaidKey(loanId),
      queryFn: async (): Promise<string | null> => {
         const { data: opensAt, error } = await getSupabaseBrowserClient().rpc('my_spin_opens_if_paid', { p_loan: loanId });
         if (error) throw error;
         return typeof opensAt === 'string' && opensAt ? opensAt : null;
      },
      enabled,
      // A missing function is an answer too: no date, no retries.
      retry: false,
      staleTime: 60_000
   });
   const unlock = repaySpinUnlockDate(data, isError, Date.now());
   return (
      <span className="text-[13px] font-medium leading-[17px] text-[#7a6a4f] dark:text-[#bfb29a]" data-testid="repay-spin-note">
         🎡 <span>Paying earns a spin.</span>
         {unlock ? (
            <>
               {' '}
               <span>It unlocks</span> {spinUnlockLabel(unlock, locale)}
            </>
         ) : null}
      </span>
   );
}
