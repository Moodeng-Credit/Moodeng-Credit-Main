import clsx from 'clsx';
import { ShieldAlert } from 'lucide-react';

import { useLocalization } from '@/i18n';

import { payOnlyCash, payOnlyInApp, payOnlyInAppShort } from '../../supabase/functions/_shared/payOnlyInApp';

/**
 * "Pay only in your own account at moodeng.app. Never pay a person…" (owner's rule, 2026-12-25). An amber box on Repay; band =
 * a light strip from edge to edge on "Just you"; short = one small line on the Home pay card. The words live with the reminders', so they can't drift apart.
 */
export default function PayOnlyInApp({
   short = false,
   band = false,
   cash = false,
   className
}: {
   short?: boolean;
   band?: boolean;
   /** They pay in their own money on this page: to the name it shows, never to one from a chat. */
   cash?: boolean;
   className?: string;
}) {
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
   if (band) {
      return (
         <p
            className={clsx(
               'flex items-start gap-3 bg-[#fff9e8] text-left text-[14px] font-medium leading-[20px] text-[#6b4a00] dark:bg-[#241d10] dark:text-[#f3dc92]',
               className
            )}
            data-i18n-skip=""
            data-testid="pay-only-in-app"
         >
            <ShieldAlert aria-hidden="true" className="mt-px size-5 shrink-0" strokeWidth={2.25} />
            <span className="min-w-0 text-pretty">{payOnlyInApp(locale)}</span>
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
         <span>{cash ? payOnlyCash(locale) : payOnlyInApp(locale)}</span>
      </p>
   );
}
