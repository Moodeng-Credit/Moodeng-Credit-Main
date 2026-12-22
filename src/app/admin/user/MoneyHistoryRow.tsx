import { useState } from 'react';

import { ChevronDown } from 'lucide-react';
import { useSelector } from 'react-redux';

import { useMoneyHistoryContext, useMoneyLedger, useWrongNetworkCheck } from '@/hooks/useMoneyHistory';

import { basescanTx, findingAmount, formatManila, formatUsd, labelRow, type MoneyHistoryContext, shortAddress } from '@/lib/moneyHistory';
import type { RootState } from '@/store/store';
import { MONEY_COPY } from '@/views/transactions/moneyHistoryCopy';

// Team view of "Money in and out" (lib/moneyHistory): the same list the borrower sees on History, for this person.
// Admin-only on the server (money_history_context answers someone else's list only to admins) and shown whatever
// the money_history switch says. Closed until opened, so the page makes no chain reads by itself. Manila time.

function MoneyList({ context }: { context: MoneyHistoryContext }) {
   const copy = MONEY_COPY.en;
   const ledger = useMoneyLedger(context.address);
   const check = useWrongNetworkCheck(context.address);

   if (!context.address) return <p className="text-sm text-[#a89bb8]">No Moodeng account address on this user.</p>;

   return (
      <div className="space-y-3">
         <p className="text-xs text-[#a89bb8]">
            USDC on Base · {shortAddress(context.address)} ·{' '}
            <a
               href={`https://basescan.org/address/${context.address}#tokentxns`}
               target="_blank"
               rel="noopener noreferrer"
               className="underline"
            >
               Basescan
            </a>{' '}
            · Manila time
         </p>
         {ledger.status === 'loading' || ledger.status === 'idle' ? (
            <p className="text-sm text-[#a89bb8]">Loading…</p>
         ) : ledger.status === 'error' ? (
            <p className="text-sm text-red-200">
               Could not read the chain.{' '}
               <button type="button" onClick={ledger.retry} className="font-bold underline">
                  Try again
               </button>
            </p>
         ) : ledger.rows.length ? (
            <ul className="divide-y divide-[#2a1453]">
               {ledger.rows.map((row) => {
                  const label = labelRow(row, context.known);
                  const isIn = row.direction === 'in';
                  return (
                     <li
                        key={`${row.id}-${row.direction}`}
                        className="flex items-start justify-between gap-3 py-2 text-sm"
                        data-testid="admin-money-row"
                     >
                        <div className="min-w-0">
                           <p className="font-bold text-white">
                              {copy.label(label)}
                              {label.kind !== 'other' ? (
                                 <span className="font-normal text-[#a89bb8]"> · {shortAddress(row.other)}</span>
                              ) : null}
                           </p>
                           <p className="text-xs text-[#a89bb8]">
                              {label.kind === 'other' ? `${label.short} · ` : ''}
                              {formatManila(row.at)} ·{' '}
                              <a href={basescanTx(row.hash)} target="_blank" rel="noopener noreferrer" className="text-[#c9a7ff] underline">
                                 Basescan
                              </a>
                           </p>
                        </div>
                        <span className={`shrink-0 font-bold ${isIn ? 'text-emerald-300' : 'text-white'}`}>
                           {isIn ? '+' : '−'}
                           {formatUsd(row.amount)}
                        </span>
                     </li>
                  );
               })}
            </ul>
         ) : (
            <p className="text-sm text-[#a89bb8]">No USDC in or out in the last 90 days.</p>
         )}
         <div className="flex flex-wrap gap-2">
            {ledger.status === 'ready' && ledger.hasOlder ? (
               <button
                  type="button"
                  onClick={ledger.showOlder}
                  disabled={ledger.loadingOlder}
                  className="rounded-xl border border-[#3a2366] px-3 py-1.5 text-xs font-bold text-[#c9a7ff] disabled:opacity-60"
               >
                  {ledger.loadingOlder ? 'Loading…' : 'Show older'}
               </button>
            ) : null}
            <button
               type="button"
               onClick={() => check.run(true)}
               disabled={check.status === 'checking'}
               className="rounded-xl border border-[#3a2366] px-3 py-1.5 text-xs font-bold text-[#c9a7ff] disabled:opacity-60"
            >
               {check.status === 'checking'
                  ? 'Checking other networks…'
                  : 'Check other networks (Ethereum, Arbitrum, Optimism, Polygon, BNB)'}
            </button>
         </div>
         {check.status === 'done' && check.verdict ? (
            <div className="rounded-xl bg-[#2a1453] px-3 py-2 text-sm text-[#e6dcf5]" data-testid="admin-wrong-network">
               {check.verdict.kind === 'found'
                  ? check.verdict.items.map((f) => (
                       <p key={f.name}>
                          {findingAmount(f)} arrived on {f.name} ({formatManila(f.at)}), not Base. Tx {shortAddress(f.hash)}
                       </p>
                    ))
                  : check.verdict.kind === 'none'
                    ? 'Nothing received on the other networks in the last 90 days.'
                    : 'Could not check every network (one or more did not answer). Try again.'}
            </div>
         ) : null}
      </div>
   );
}

export function MoneyHistoryRow({ userId }: { userId: string }) {
   const [open, setOpen] = useState(false);
   const adminId = useSelector((state: RootState) => state.auth.user?.id);
   const { context, isLoading } = useMoneyHistoryContext(open ? (adminId ?? 'admin') : null, userId);

   return (
      <section className="min-w-0 border-b border-[#3d1f6e] pb-2" data-testid="admin-money-history">
         <button
            aria-expanded={open}
            className="flex w-full items-center justify-between gap-2 rounded text-left text-lg font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6b55f7]"
            onClick={() => setOpen((v) => !v)}
            type="button"
         >
            Money in and out
            <ChevronDown
               aria-hidden="true"
               className={`size-4 text-[#a89bb8] transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
            />
         </button>
         {open ? (
            <div className="mt-3">
               {isLoading ? (
                  <p className="text-sm text-[#a89bb8]">Loading…</p>
               ) : context.on ? (
                  <MoneyList context={context} />
               ) : (
                  <p className="text-sm text-[#a89bb8]">Not available (admins only).</p>
               )}
            </div>
         ) : null}
      </section>
   );
}
