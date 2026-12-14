import { CircleHelp } from 'lucide-react';

import { moneyText } from '@/app/admin/scorecard/incomePicture';
import { goesAmount, type GoesKind, type MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { WHO_SAID, type WhoAnswer } from '@/lib/moneyGoes/whoIsThis';

// The scorecard's "Where the money goes" block: the money out on one money history as a bar split by who or what
// received it, then the biggest named recipients. People and accounts only the borrower can explain are marked
// "Ask who this is". Drawn from moneyGoes.ts; display only.

const FILL: Record<GoesKind, string> = {
   person: 'bg-violet-500',
   account: 'bg-indigo-400',
   own: 'bg-emerald-500',
   lender: 'bg-red-500',
   betting: 'bg-rose-700',
   bills: 'bg-sky-400',
   shops: 'bg-amber-400',
   cash: 'bg-orange-500',
   transfer: 'bg-[repeating-linear-gradient(135deg,#8c7fa3_0_4px,#c9c0d8_4px_8px)]',
   other: 'bg-slate-400'
};

const KIND_WORD: Record<GoesKind, string> = {
   person: 'A person',
   account: 'A bank account',
   own: 'Their own',
   lender: 'A lender',
   betting: 'Betting',
   bills: 'Bills',
   shops: 'Shops',
   cash: 'Cash',
   transfer: 'Transfer',
   other: 'Other'
};

const pct = (share: number) => `${share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%`;

export function MoneyGoesBlock({ goes, said }: { goes: MoneyGoes; said?: ReadonlyMap<string, WhoAnswer> }) {
   const money = (n: number) => moneyText(goes.currency, n);
   return (
      <div className="mt-3 border-t border-[#2a1453] pt-3" data-testid="scorecard-goes">
         <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">Where the money goes</p>
            <p className="text-[11px] text-[#8c7fa3]">
               {[goes.paper, goes.days ? `${goes.days} day${goes.days === 1 ? '' : 's'}` : null, `${goes.lines} payments out`]
                  .filter(Boolean)
                  .join(' · ')}
            </p>
         </div>
         <p className="mb-1.5 mt-2 text-sm">
            <span className="font-black tabular-nums">{money(goes.outPhp)}</span>
            <span className="text-[#a89bb8]"> went out</span>
         </p>
         <div
            aria-label={`Money out split: ${goes.kinds.map((k) => `${k.label} ${pct(k.share)}`).join(', ')}`}
            className="flex h-5 w-full gap-px overflow-hidden rounded-md"
            data-testid="goes-bar"
            role="img"
         >
            {goes.kinds.map((k) => (
               <span
                  className={`${FILL[k.kind]} h-full`}
                  data-part={k.kind}
                  key={k.kind}
                  style={{ width: `${Math.max(k.share * 100, 1.5)}%` }}
                  title={`${k.label}: ${money(k.php)} (${pct(k.share)} of the money out)`}
               />
            ))}
         </div>
         <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {goes.kinds.map((k) => (
               <li className="flex items-baseline gap-2 text-xs" data-kind-row={k.kind} key={k.kind}>
                  <span aria-hidden="true" className={`${FILL[k.kind]} size-2.5 shrink-0 translate-y-px rounded-sm`} />
                  <span className="min-w-0 flex-1 font-black">{k.label}</span>
                  <span className="shrink-0 tabular-nums text-[#cfc6dd]">{money(k.php)}</span>
                  <span className="w-9 shrink-0 text-right font-black tabular-nums">{pct(k.share)}</span>
               </li>
            ))}
         </ul>

         {goes.recipients.length ? (
            <div className="mt-3" data-testid="goes-recipients">
               <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">
                  Biggest recipients{goes.asks ? ` · ${goes.asks} only they can explain` : ''}
               </p>
               <ul className="mt-1.5 space-y-1">
                  {goes.recipients.map((r) => (
                     <li className="flex items-baseline gap-2 text-xs" data-recipient={r.kind} key={r.key}>
                        <span aria-hidden="true" className={`${FILL[r.kind]} size-2 shrink-0 rounded-full`} />
                        <span className="min-w-0 flex-1 break-words">
                           <span className="font-black">{r.label}</span>
                           <span className="text-[#a89bb8]"> · {KIND_WORD[r.kind]}</span>
                           {said?.get(r.key) ? (
                              <span className="ml-1.5 font-bold text-emerald-500" data-said={said.get(r.key)}>
                                 They said: {WHO_SAID[said.get(r.key) as WhoAnswer]}
                              </span>
                           ) : r.ask ? (
                              <span className="ml-1.5 inline-flex items-center gap-1 font-bold text-amber-500" data-ask="1">
                                 <CircleHelp aria-hidden="true" className="size-3" />
                                 Ask who this is
                              </span>
                           ) : null}
                        </span>
                        <span className="shrink-0 tabular-nums text-[#cfc6dd]">{goesAmount(r, goes.currency)}</span>
                        <span className="w-9 shrink-0 text-right font-black tabular-nums">{pct(r.share)}</span>
                     </li>
                  ))}
               </ul>
            </div>
         ) : (
            <p className="mt-2 text-xs text-[#a89bb8]">No person, account, lender or betting name on the lines going out.</p>
         )}
      </div>
   );
}
