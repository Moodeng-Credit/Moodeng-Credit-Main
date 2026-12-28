import { CircleHelp } from 'lucide-react';

import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import { moneyText } from '@/app/admin/scorecard/incomePicture';
import { type GoesKind, goesTimes, type MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';
import { WHO_SAID, type WhoAnswer } from '@/lib/moneyGoes/whoIsThis';

// The scorecard's "Where the money goes" block: the money out on one money history as a bar split by who or what
// received it, a small box for each part of the bar, then the biggest named recipients. People and accounts only the borrower
// can explain are butter and say "Ask who this is". Drawn from moneyGoes.ts; display only.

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
   // Its name says so: "Maribank account".
   account: '',
   own: 'Their own',
   lender: 'A lender',
   betting: 'Betting',
   bills: 'Bills',
   shops: 'Shops',
   cash: 'Cash',
   transfer: 'Transfer',
   other: 'Other'
};

const ART: Record<GoesKind, BentoIconName> = {
   person: 'people',
   account: 'bank',
   own: 'piggy',
   lender: 'loan',
   betting: 'dice',
   bills: 'home',
   shops: 'basket',
   cash: 'pay',
   transfer: 'look',
   other: 'receipt'
};

const pct = (share: number) => `${share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%`;

/** What the borrower said a recipient is, or that only they can. */
function WhoIsIt({ ask, answer }: { ask: boolean; answer?: WhoAnswer }) {
   if (answer)
      return (
         <span className="ev-goes-said" data-said={answer}>
            They said: {WHO_SAID[answer]}
         </span>
      );
   if (!ask) return null;
   return (
      <span className="ev-goes-ask" data-ask="1">
         <CircleHelp aria-hidden="true" className="size-3.5" />
         Ask who this is
      </span>
   );
}

export function MoneyGoesBlock({
   goes,
   said,
   narrow = false
}: {
   goes: MoneyGoes;
   said?: ReadonlyMap<string, WhoAnswer>;
   /** Two boxes in a row; three where there is room. */
   narrow?: boolean;
}) {
   const money = (n: number) => moneyText(goes.currency, n);
   // Of two in a row, the last one alone takes the row.
   const alone = (i: number, of: readonly unknown[]) => narrow && of.length % 2 === 1 && i === of.length - 1;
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
            className="ev-bar"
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
         <StatGrid className="ev-goes mt-2" three={!narrow}>
            {goes.kinds.map((k, i) => (
               <Stat
                  aside={
                     <>
                        {pct(k.share)}
                        <BentoIcon name={ART[k.kind]} size={24} />
                     </>
                  }
                  data={{ 'data-kind-row': k.kind }}
                  fill={FILL[k.kind]}
                  key={k.kind}
                  label={k.label}
                  small
                  wide={alone(i, goes.kinds)}
               >
                  {money(k.php)}
               </Stat>
            ))}
         </StatGrid>

         {goes.recipients.length ? (
            <div className="mt-3" data-testid="goes-recipients">
               <p className="ev-title">Biggest recipients{goes.asks ? `, ${goes.asks} only they can explain` : ''}</p>
               <StatGrid className="ev-goes" three={!narrow}>
                  {goes.recipients.map((r, i) => {
                     const answer = said?.get(r.key);
                     return (
                        <Stat
                           aside={pct(r.share)}
                           data={{ 'data-recipient': r.kind }}
                           fill={FILL[r.kind]}
                           key={r.key}
                           label={r.label}
                           note={
                              <>
                                 {KIND_WORD[r.kind] ? `${KIND_WORD[r.kind]}, ` : ''}
                                 {goesTimes(r)}
                                 <WhoIsIt answer={answer} ask={r.ask} />
                              </>
                           }
                           small
                           tone={r.ask && !answer ? 'butter' : 'rice'}
                           wide={alone(i, goes.recipients)}
                        >
                           {money(r.php)}
                        </Stat>
                     );
                  })}
               </StatGrid>
            </div>
         ) : (
            <p className="ev-note mt-2 text-[13px]">No person, account, lender or betting name on the lines going out.</p>
         )}
      </div>
   );
}
