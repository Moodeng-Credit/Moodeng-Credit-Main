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
      <div data-testid="scorecard-goes">
         <p className="mb-1.5 text-[13px] text-[#a89bb8]">
            <span className="font-bold tabular-nums text-white">{money(goes.outPhp)}</span> went out in {goes.lines} payment
            {goes.lines === 1 ? '' : 's'}
            {goes.days ? `, ${goes.days} day${goes.days === 1 ? '' : 's'}` : ''}
            {goes.paper ? ` of ${goes.paper}` : ''}
         </p>
         <div
            aria-label={`Money out split: ${goes.kinds.map((k) => `${k.label} ${pct(k.share)}`).join(', ')}`}
            className="flex h-3 w-full gap-px overflow-hidden rounded"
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
               <li className="flex items-baseline gap-2 text-[13px]" data-kind-row={k.kind} key={k.kind}>
                  <span aria-hidden="true" className={`${FILL[k.kind]} size-2.5 shrink-0 translate-y-px rounded-sm`} />
                  <span className="min-w-0 flex-1 text-white">{k.label}</span>
                  <span className="shrink-0 tabular-nums text-white">{money(k.php)}</span>
                  <span className="w-10 shrink-0 text-right tabular-nums text-[#a89bb8]">{pct(k.share)}</span>
               </li>
            ))}
         </ul>

         {goes.recipients.length ? (
            <div className="mt-3" data-testid="goes-recipients">
               <p className="text-[13px] font-bold text-white">
                  Biggest recipients{goes.asks ? `, ${goes.asks} only they can explain` : ''}
               </p>
               <ul className="mt-1.5 space-y-1">
                  {goes.recipients.map((r) => (
                     <li className="flex items-baseline gap-2 text-[13px]" data-recipient={r.kind} key={r.key}>
                        <span aria-hidden="true" className={`${FILL[r.kind]} size-2 shrink-0 rounded-full`} />
                        <span className="min-w-0 flex-1 break-words">
                           <span className="text-white">{r.label}</span>
                           <span className="text-[#a89bb8]"> ({KIND_WORD[r.kind].toLowerCase()})</span>
                           {said?.get(r.key) ? (
                              <span className="ml-1.5 font-semibold text-emerald-300" data-said={said.get(r.key)}>
                                 They said: {WHO_SAID[said.get(r.key) as WhoAnswer]}
                              </span>
                           ) : r.ask ? (
                              <span className="ml-1.5 inline-flex items-center gap-1 font-semibold text-amber-300" data-ask="1">
                                 <CircleHelp aria-hidden="true" className="size-3" />
                                 Ask who this is
                              </span>
                           ) : null}
                        </span>
                        <span className="shrink-0 tabular-nums text-white">{goesAmount(r, goes.currency)}</span>
                        <span className="w-10 shrink-0 text-right tabular-nums text-[#a89bb8]">{pct(r.share)}</span>
                     </li>
                  ))}
               </ul>
            </div>
         ) : (
            <p className="mt-2 text-[13px] text-[#a89bb8]">No person, account, lender or betting name on the lines going out.</p>
         )}
      </div>
   );
}
