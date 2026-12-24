import { useEffect, useState } from 'react';

import {
   bkkShort,
   earnedLines,
   eventText,
   heldText,
   holdLines,
   isMissingFunction,
   type LimitHistory,
   money,
   paidMark,
   parseLimitHistory,
   whyNothingText
} from '@/app/admin/user/limitHistoryModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Limit history" on /admin/user/:id (2026-12-06): loan by loan, what each repayment earned for the credit limit
// (step, spin, grace, claims, month-cap room, sure path, pace) or why it earned nothing, then the other limit
// changes (games, daily spins, the team's own changes). public.admin_limit_history. Hidden while the function
// is not deployed (PGRST202), like the other admin rows. Times are Bangkok time.

const LOANS_SHOWN = 6;
const EVENTS_SHOWN = 8;

const TONE = { good: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-red-300', default: 'text-[#a89bb8]' } as const;
const CLOSED_MARK = { label: 'still to repay', tone: 'warn' } as const;

/** `closedIds`: old loans the Mahjid program closed (isClosedOldLoan). Not refunds: they still repay them. */
export function LimitHistoryView({ data, closedIds }: { data: LimitHistory; closedIds?: string[] }) {
   const [allLoans, setAllLoans] = useState(false);
   const [allEvents, setAllEvents] = useState(false);
   const loans = allLoans ? data.loans : data.loans.slice(0, LOANS_SHOWN);
   const events = allEvents ? data.events : data.events.slice(0, EVENTS_SHOWN);
   const now = data.now;

   return (
      <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5" data-testid="limit-history">
         <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-white">Limit history</h2>
            {now ? (
               <span className="text-xs text-[#a89bb8]">
                  Now <span className="font-bold text-white">{money(now.effective_limit)}</span>
                  {now.pending_claims ? ` · ${money(now.pending_claims)} waiting to be claimed` : ''}
                  {now.stored_limit != null && now.stored_limit !== now.effective_limit ? ` · stored ${money(now.stored_limit)}` : ''}
                  {now.paused ? ' · growth paused' : ''}
               </span>
            ) : null}
         </div>

         {data.loans.length ? (
            <div className="overflow-x-auto">
               <table className="w-full text-left text-sm">
                  <thead>
                     <tr className="border-b border-[#2a1453] text-xs text-[#a89bb8]">
                        <th className="py-1.5 pr-3 font-bold">Funded, then repaid</th>
                        <th className="py-1.5 pr-3 font-bold">Loan</th>
                        <th className="py-1.5 pr-3 font-bold">Held</th>
                        <th className="py-1.5 pr-3 font-bold">Paid</th>
                        <th className="py-1.5 font-bold">Earned</th>
                     </tr>
                  </thead>
                  <tbody>
                     {loans.map((loan) => {
                        const closed = closedIds?.includes(loan.id) ?? false;
                        const mark = closed ? CLOSED_MARK : paidMark(loan);
                        const earned = earnedLines(loan);
                        const why = earned.length ? null : closed ? 'closed: no growth' : whyNothingText(loan, now?.deployed_at);
                        const holds = holdLines(loan);
                        return (
                           <tr key={loan.id} className="border-b border-[#2a1453] align-top last:border-b-0">
                              <td className="whitespace-nowrap py-2 pr-3 text-white">
                                 {bkkShort(loan.funded_at)}
                                 <span className="block text-xs text-[#a89bb8]">
                                    {loan.refunded_at
                                       ? `${closed ? 'closed' : 'refunded'} ${bkkShort(loan.refunded_at)}`
                                       : loan.repaid_at
                                         ? bkkShort(loan.repaid_at)
                                         : 'open'}
                                 </span>
                              </td>
                              <td className="whitespace-nowrap py-2 pr-3 font-bold text-white">
                                 {money(loan.amount)}
                                 {loan.limit_when_requested != null ? (
                                    <span className="block text-xs font-normal text-[#a89bb8]">
                                       limit {money(loan.limit_when_requested)}
                                    </span>
                                 ) : null}
                              </td>
                              <td className="whitespace-nowrap py-2 pr-3 text-white">{heldText(loan.held_hours)}</td>
                              <td className={`whitespace-nowrap py-2 pr-3 font-bold ${TONE[mark.tone]}`}>
                                 <span className="inline-block first-letter:uppercase">{mark.label}</span>
                              </td>
                              <td className="py-2 text-white">
                                 {earned.length ? (
                                    <ul className="space-y-0.5">
                                       {earned.map((line) => (
                                          <li key={line} className="font-bold">
                                             {line}
                                          </li>
                                       ))}
                                    </ul>
                                 ) : (
                                    <span className="text-[#cfc6dd]">{why ?? 'nothing'}</span>
                                 )}
                                 {holds.length ? (
                                    <ul className="mt-0.5 text-xs text-amber-300">
                                       {holds.map((line) => (
                                          <li key={line}>On hold: {line}</li>
                                       ))}
                                    </ul>
                                 ) : null}
                              </td>
                           </tr>
                        );
                     })}
                  </tbody>
               </table>
            </div>
         ) : (
            <p className="text-sm text-[#a89bb8]">No funded loans yet.</p>
         )}
         {data.loans.length > LOANS_SHOWN ? (
            <button type="button" onClick={() => setAllLoans((v) => !v)} className="mt-2 text-sm font-bold text-[#c9a7ff] underline">
               {allLoans ? 'Show fewer loans' : `Show all ${data.loans.length} loans`}
            </button>
         ) : null}

         <h3 className="mb-1 mt-4 text-[13px] font-semibold text-[#a89bb8]">Other limit changes</h3>
         {data.events.length ? (
            <ul className="text-sm">
               {events.map((event) => (
                  <li
                     key={`${event.at}-${event.kind}-${eventText(event)}`}
                     className="flex gap-3 border-b border-[#2a1453] py-1.5 last:border-b-0"
                  >
                     <span className="w-28 shrink-0 whitespace-nowrap text-[#a89bb8]">{bkkShort(event.at)}</span>
                     <span className="min-w-0 flex-1 break-words text-white">{eventText(event)}</span>
                  </li>
               ))}
            </ul>
         ) : (
            <p className="text-sm text-[#a89bb8]">None saved.</p>
         )}
         {data.events.length > EVENTS_SHOWN ? (
            <button type="button" onClick={() => setAllEvents((v) => !v)} className="mt-2 text-sm font-bold text-[#c9a7ff] underline">
               {allEvents ? 'Show fewer' : `Show all ${data.events.length}`}
            </button>
         ) : null}
         <p className="mt-3 text-xs text-[#a89bb8]">
            Bangkok time. Loans repaid before the new growth code were handled by the old code, which did not save its raise per loan.
         </p>
      </section>
   );
}

export default function LimitHistoryPanel({ userId, closedIds }: { userId: string; closedIds?: string[] }) {
   const [data, setData] = useState<LimitHistory | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [hidden, setHidden] = useState(false);

   useEffect(() => {
      let live = true;
      void getSupabaseBrowserClient()
         .rpc('admin_limit_history' as never, { p_user: userId } as never)
         .then(({ data: res, error: rpcError }) => {
            if (!live) return;
            if (rpcError) {
               if (isMissingFunction(rpcError)) setHidden(true);
               else setError(rpcError.message);
               return;
            }
            setData(parseLimitHistory(res));
         });
      return () => {
         live = false;
      };
   }, [userId]);

   if (hidden) return null;
   if (error) {
      return (
         <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-sm text-red-300">
            Limit history did not load: {error}
         </section>
      );
   }
   if (!data) return null;
   return <LimitHistoryView closedIds={closedIds} data={data} />;
}
