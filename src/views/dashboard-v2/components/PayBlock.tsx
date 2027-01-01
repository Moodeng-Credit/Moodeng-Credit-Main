import clsx from 'clsx';
import { Link } from 'react-router-dom';

import '@/components/nextStep.css';
import PayOnlyInApp from '@/components/PayOnlyInApp';
import { PendingPaymentLine } from '@/components/PendingPaymentLine';
import CantPayCard from '@/components/reminderAnswers/CantPayCard';

import { formatCurrency } from '@/utils/decimalHelpers';

import { devCantPayPreview } from '@/lib/reminderAnswers';
import { AddDueToCalendar } from '@/views/dashboard-v2/components/RepayStreak';
import type { HomeCopy } from '@/views/dashboard-v2/homeCopy';
import { dayWords, dueDay, orderDues } from '@/views/dashboard-v2/homeRules';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';
import { RequestHelp } from '@/views/dashboard/components/RequestStatusCard';

// "What do I pay, and by when" (design "credit line dial", 2026-12-22): one card, one gold button. The late loan or the
// soonest due is the main one; the others are rows under it. Late = the card turns red and says "Pay now".

const dueLabel = (due: DashboardV2Due, copy: HomeCopy): string =>
   due.daysRemaining < 0 ? copy.overdue(-due.daysRemaining) : due.daysRemaining === 0 ? copy.dueToday : copy.dueIn(due.daysRemaining);

function DueChip({ due, copy }: { due: DashboardV2Due; copy: HomeCopy }) {
   return (
      <span
         className={clsx(
            'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold',
            due.isOverdue ? 'bg-[#c8101f] text-white' : 'bg-[#e0dbff] text-[#5640e0] dark:bg-[#2f2560] dark:text-[#c4b8ff]'
         )}
      >
         {dueLabel(due, copy)}
      </span>
   );
}

export default function PayBlock({
   dues,
   copy,
   locale,
   limitLine = null,
   pesos = null,
   testAccount = false,
   language = 'en',
   onMoved,
   className
}: {
   /** Not empty. */
   dues: DashboardV2Due[];
   copy: HomeCopy;
   /** The language `copy` is in, for the date. */
   locale?: string;
   /** "Pay Dec 24–27 and your limit will probably be higher." (getLimitLine), or null: then nothing about the limit. */
   limitLine?: string | null;
   /** Dollars as pesos ("₱321"), where the borrower is likely in the Philippines. */
   pesos?: ((usd: number) => string) | null;
   /** users.is_test: "Can't pay on time?" may ask the server outside its window (test mode only). */
   testAccount?: boolean;
   /** For "Message us". */
   language?: 'en' | 'fil';
   /** "Move my due date": reload the loans after a move. */
   onMoved?: () => void;
   className?: string;
}) {
   const [main, ...others] = orderDues(dues);
   if (!main) return null;
   const late = main.isOverdue;
   const amount = `$${formatCurrency(main.amount)}`;
   const line = late ? 'border-[#f6c9cf] dark:border-[#5a1f29]' : 'border-[#e7d8ff] dark:border-[#34294a]';
   // Late too: which day it was is what they look for first.
   const payBy = dueDay(main);
   return (
      <section
         className={clsx(
            'rounded-[20px] p-4',
            late
               ? 'bg-[#fff0f2] shadow-[inset_0_0_0_1px_#f6c9cf] dark:bg-[#2c1218] dark:shadow-[inset_0_0_0_1px_#5a1f29]'
               : 'bg-dv2-card shadow-[var(--dv2-shadow)]',
            className
         )}
         aria-labelledby="dv2-pay-title"
         data-testid="pay-block"
         data-late={late || undefined}
      >
         {/* Paid, and not written down yet: said before anything that asks for money. */}
         <PendingPaymentLine className="mb-3" />
         <div data-i18n-skip="">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
               <h2
                  id="dv2-pay-title"
                  className={clsx(
                     'whitespace-nowrap text-[14px] font-semibold leading-[18px]',
                     late ? 'text-[#b60413] dark:text-[#ff8e98]' : 'text-[#4d4359] dark:text-[#c9bfd6]'
                  )}
               >
                  {late ? copy.payNow : copy.nextPayment}
               </h2>
               <DueChip due={main} copy={copy} />
            </div>
            <div className="mt-2 flex flex-wrap items-end justify-between gap-x-2.5 gap-y-1">
               <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                  <span className="text-[34px] font-bold leading-[38px] tracking-[-0.04em] text-[#040033] tabular-nums dark:text-[#f3eefc]">
                     {amount}
                  </span>
                  {pesos ? (
                     <span className="whitespace-nowrap text-[14px] font-medium text-[#70617f] dark:text-[#a99cb8]">
                        ≈ {pesos(main.amount)}
                     </span>
                  ) : null}
               </p>
               {payBy ? (
                  <p className="shrink-0 text-right" data-testid="pay-by">
                     <span className="block text-[12px] font-medium leading-[15px] text-[#70617f] dark:text-[#a99cb8]">
                        {late ? copy.wasDue : copy.payBy}
                     </span>
                     <span className="block whitespace-nowrap text-[20px] font-bold leading-6 text-[#040033] dark:text-[#f3eefc]">
                        {dayWords(payBy, locale)}
                     </span>
                  </p>
               ) : null}
            </div>
            {/* The calendar icon is 44px to tap; the row stays as low as its words. */}
            <div className="flex h-7 items-center justify-between gap-2">
               <p className="min-w-0 truncate text-[13px] leading-[17px] text-[#70617f] dark:text-[#a99cb8]">
                  {copy.lentBy(main.lenderName)}
               </p>
               {late ? null : <AddDueToCalendar due={main} label={copy.addToCalendar} />}
            </div>
            <Link
               to="/repay"
               className={clsx(
                  'flex min-h-[52px] w-full items-center justify-center rounded-full bg-[#ffce1b] px-4 py-1 text-center text-[17px] font-bold text-[#5c3608] tabular-nums shadow-[inset_0_2px_1px_rgba(255,255,255,0.35),0_2px_1px_rgba(63,89,79,0.4)] transition-transform duration-150 active:scale-[0.98]',
                  late ? 'mt-3.5' : 'mt-2.5'
               )}
            >
               {copy.pay(amount)}
            </Link>
            <PayOnlyInApp className="mt-2.5" short />
            {limitLine && !late ? (
               <p
                  className="mt-2.5 text-balance text-center text-[14px] font-medium leading-[19px] text-[#70617f] dark:text-[#a99cb8]"
                  data-testid="limit-line"
               >
                  {limitLine}
               </p>
            ) : null}
            {others.length ? (
               <ul className={clsx('mt-3.5 border-t pt-0.5', line)}>
                  {others.map((due) => (
                     <li key={due.id} className="flex items-center gap-2 pt-2">
                        <div className="min-w-0 flex-1">
                           <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-[17px] font-bold leading-6 text-[#040033] tabular-nums dark:text-[#f3eefc]">
                                 ${formatCurrency(due.amount)}
                              </span>
                              <DueChip due={due} copy={copy} />
                           </p>
                           <p className="mt-0.5 truncate text-[13px] leading-[17px] text-[#70617f] dark:text-[#a99cb8]">
                              {copy.lentBy(due.lenderName)}
                           </p>
                        </div>
                        {due.isOverdue ? null : <AddDueToCalendar due={due} label={copy.addToCalendar} />}
                     </li>
                  ))}
               </ul>
            ) : null}
         </div>
         {/* "Can't pay on time?" (switch reminder_answers): once, for the main loan, when it is due within 3 days or late.
             Hidden otherwise, and with the switch off. */}
         <CantPayCard
            className="mt-3"
            daysToDue={main.daysRemaining}
            loanId={main.id}
            preview={devCantPayPreview(main.id)}
            testAccount={testAccount}
            onMoved={onMoved}
         />
         {/* A person, right where the payment is: with a loan running it was Account, Help, chat. */}
         <div className="ns-scope">
            <RequestHelp language={language} source="pay_block" />
         </div>
      </section>
   );
}
