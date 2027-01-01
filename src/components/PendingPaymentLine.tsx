import { useEffect, useState } from 'react';

import { useSelector } from 'react-redux';

import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import { listPendingBasePayments, type PendingBasePayment } from '@/lib/basePayReconciliation';
import { PAID_NOT_SHOWN_TOPIC } from '@/lib/paidNotShown';
import type { RootState } from '@/store/store';
import type { Loan } from '@/types/loanTypes';

const LOOK_EVERY_MS = 4000;
/** A payment this young is still followed by the page it was sent from. */
const QUIET_FOR_MS = 60_000;

type Repay = Extract<PendingBasePayment, { kind: 'repay' }>;

/** Their own repayments that were sent and are not written down yet. Only reads what the phone kept; Base said "failed" = left out. Pure. */
export const waitingRepayments = (entries: PendingBasePayment[], userId: string | undefined, now: number): Repay[] =>
   entries.filter(
      (e): e is Repay =>
         e.kind === 'repay' && Boolean(userId) && (!e.userId || e.userId === userId) && !e.failedSince && now - e.createdAt >= QUIET_FOR_MS
   );

/** What was sent: the total the entry will write, less what the loan says was paid before. null = not known. Pure. */
export const sentAmount = (entry: Repay, loans: Pick<Loan, 'id' | 'repaidAmount'>[]): number | null => {
   const loan = loans.find((l) => l.id === entry.loanId);
   const sent = loan ? entry.repaidAmount - (Number(loan.repaidAmount) || 0) : Number.NaN;
   return Number.isFinite(sent) && sent >= 0.01 ? sent : null;
};

/** "Your payment of $X was sent…": one quiet line on Repay and on Home while it waits. Nothing otherwise. */
export function PendingPaymentLine({ className = '', loanId }: { className?: string; loanId?: string }) {
   const [entries, setEntries] = useState<PendingBasePayment[]>(() => listPendingBasePayments());
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
      const look = () => {
         setNow(Date.now());
         setEntries((old) => {
            const next = listPendingBasePayments();
            return JSON.stringify(next) === JSON.stringify(old) ? old : next;
         });
      };
      const timer = window.setInterval(look, LOOK_EVERY_MS);
      window.addEventListener('storage', look);
      return () => {
         window.clearInterval(timer);
         window.removeEventListener('storage', look);
      };
   }, []);
   // Almost always empty: then nothing else is asked for.
   return entries.length ? <Waiting className={className} entries={entries} loanId={loanId} now={now} /> : null;
}

function Waiting({ className, entries, loanId, now }: { className: string; entries: PendingBasePayment[]; loanId?: string; now: number }) {
   const userId = useSelector((state: RootState) => state.auth?.user?.id);
   const loans = useSelector((state: RootState) => state.loans?.loans?.gloans);
   const mine = waitingRepayments(entries, userId, now).filter((e) => !loanId || e.loanId === loanId);
   if (!mine.length) return null;
   const [entry] = mine;
   const amount = mine.length === 1 ? sentAmount(entry, loans ?? []) : null;
   return (
      <div
         className={`rounded-[16px] border border-[#cfe8d4] bg-[#f3fbf5] px-4 py-3 text-[15px] font-semibold leading-[20px] text-[#245c31] dark:border-[#24502f] dark:bg-[#12261a] dark:text-[#a9e6b8] ${className}`}
         data-testid="pending-payment"
         role="status"
      >
         <p>
            <span>Your payment was sent.</span>{' '}
            {amount !== null ? (
               <>
                  <b className="tabular-nums" data-i18n-skip="">
                     ${amount.toFixed(2)}
                  </b>{' '}
               </>
            ) : null}
            <span>{entry.held ? 'Our team is checking it. Do not pay again.' : 'We are writing it down. Do not pay again.'}</span>
         </p>
         <a
            {...messengerSupportLinkProps('payment_not_shown', PAID_NOT_SHOWN_TOPIC)}
            className="-mb-2 inline-flex min-h-[44px] items-center font-bold underline underline-offset-4"
         >
            Message us
         </a>
      </div>
   );
}
