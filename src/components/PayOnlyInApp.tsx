import clsx from 'clsx';

import { useLocalization } from '@/i18n';

import { payOnlyInApp, payOnlyInAppShort } from '../../supabase/functions/_shared/payOnlyInApp';

/**
 * "Pay only in your own account at moodeng.app. Never pay a person…" (owner's rule, 2026-12-25). An amber box at sign-up and on
 * Repay; short = one small line on the Home pay card. The words live with the reminders', so they can't drift apart.
 */
export default function PayOnlyInApp({ short = false, className }: { short?: boolean; className?: string }) {
   const { locale } = useLocalization();
   if (short) {
      return (
         <p
            className={clsx(
               'text-balance text-center text-[13px] font-medium leading-[18px] text-[#6b4a00] dark:text-[#ffe27a]',
               className
            )}
            data-i18n-skip=""
            data-testid="pay-only-in-app"
         >
            ⚠️ {payOnlyInAppShort(locale)}
         </p>
      );
   }
   return (
      <p
         className={clsx(
            'flex gap-2 rounded-[14px] border border-[#f1d58a] bg-[#fff8e1] px-3.5 py-3 text-left text-[14px] font-semibold leading-[20px] text-[#6b4a00] dark:border-[#5a4818] dark:bg-[#2a2210] dark:text-[#ffe27a]',
            className
         )}
         data-i18n-skip=""
         data-testid="pay-only-in-app"
      >
         <span aria-hidden="true">⚠️</span>
         <span>{payOnlyInApp(locale)}</span>
      </p>
   );
}
