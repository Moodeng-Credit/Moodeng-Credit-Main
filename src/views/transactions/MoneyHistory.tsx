import { useEffect } from 'react';

import { ArrowDownLeft, ArrowUpRight, ExternalLink } from 'lucide-react';

import { MessengerGlyph, messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import { useMoneyLedger, useWrongNetworkCheck } from '@/hooks/useMoneyHistory';

import {
   basescanTx,
   findingAmount,
   formatManila,
   formatUsd,
   labelRow,
   type MoneyHistoryContext,
   type MoneyRow,
   type WrongNetworkVerdict
} from '@/lib/moneyHistory';
import { MONEY_COPY, type MoneyCopy, type MoneyLang } from '@/views/transactions/moneyHistoryCopy';

// "Money in and out" on the History page (switch money_history; lib/moneyHistory). Every USDC movement of the
// borrower's Moodeng account on Base, newest first, last 90 days, then "Show older". No purple button here (the
// page's only purple button stays "Request a loan"); fits 320×568.

function Row({ row, copy, lang, known }: { row: MoneyRow; copy: MoneyCopy; lang: MoneyLang; known: MoneyHistoryContext['known'] }) {
   const label = labelRow(row, known);
   const isIn = row.direction === 'in';
   const when = formatManila(row.at, lang);
   return (
      <li className="flex items-start gap-3 px-md-3 py-md-3" data-testid="money-row" data-direction={row.direction}>
         <span
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${isIn ? 'bg-md-green-100 text-md-green-900' : 'bg-md-neutral-300 text-md-heading'}`}
            role="img"
            aria-label={isIn ? copy.moneyIn : copy.moneyOut}
         >
            {isIn ? <ArrowDownLeft className="h-4 w-4" strokeWidth={2.5} /> : <ArrowUpRight className="h-4 w-4" strokeWidth={2.5} />}
         </span>
         <div className="min-w-0 flex-1">
            <p className="text-md-b2 font-semibold leading-5 text-md-heading break-words">{copy.label(label)}</p>
            <p className="text-md-b3 text-md-neutral-1200 break-words">
               {label.kind === 'other' && label.short ? `${label.short} · ` : ''}
               {when}
            </p>
            <a
               href={basescanTx(row.hash)}
               target="_blank"
               rel="noopener noreferrer"
               className="mt-0.5 inline-flex items-center gap-1 text-md-b3 font-medium text-md-primary-900 underline underline-offset-2"
            >
               {copy.basescan}
               <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
         </div>
         <span className={`shrink-0 text-md-b1 font-semibold ${isIn ? 'text-md-green-800' : 'text-md-heading'}`}>
            {isIn ? '+' : '−'}
            {formatUsd(row.amount)}
         </span>
      </li>
   );
}

export function WrongNetworkCard({ verdict, copy, checking }: { verdict: WrongNetworkVerdict | null; copy: MoneyCopy; checking: boolean }) {
   const link = messengerSupportLinkProps('money_history_wrong_network');
   if (checking) {
      return (
         <div className="rounded-md-lg bg-white px-md-4 py-md-3 shadow-md-card" data-testid="wrong-network-card">
            <p className="text-md-b2 text-md-neutral-1200">{copy.checking}</p>
         </div>
      );
   }
   if (!verdict) return null;
   return (
      <div
         className="rounded-md-lg border border-[#f2c94c] bg-[#fffbea] px-md-4 py-md-3"
         data-testid="wrong-network-card"
         data-verdict={verdict.kind}
      >
         {verdict.kind === 'found' ? (
            <>
               {verdict.items.map((f) => (
                  <p key={f.name} className="text-md-b2 font-semibold text-md-heading">
                     {copy.found(findingAmount(f), f.name)}
                  </p>
               ))}
               <p className="mt-1 text-md-b2 text-md-heading">{copy.foundTail}</p>
            </>
         ) : (
            <p className="text-md-b2 text-md-heading">{verdict.kind === 'none' ? copy.none : copy.unknown}</p>
         )}
         <a
            {...link}
            className="mt-md-3 flex h-12 w-full items-center justify-center gap-2 rounded-md-lg bg-[#0a7cff] text-md-b1 font-semibold text-white"
         >
            <span className="h-6 w-6 rounded-full bg-white p-[2px]">
               <MessengerGlyph />
            </span>
            {copy.messenger}
         </a>
      </div>
   );
}

export default function MoneyHistory({ context, lang }: { context: MoneyHistoryContext; lang: MoneyLang }) {
   const copy = MONEY_COPY[lang];
   const ledger = useMoneyLedger(context.address);
   const check = useWrongNetworkCheck(context.address);
   const { run } = check;

   useEffect(() => {
      if (ledger.autoCheck) run(false);
   }, [ledger.autoCheck, run]);

   if (!context.address) {
      return (
         <div className="rounded-md-lg bg-white px-md-4 py-md-5 text-center shadow-md-card" data-testid="money-history">
            <p className="text-md-b2 text-md-neutral-1200">{copy.noAccount}</p>
         </div>
      );
   }

   // On its own the check only speaks up when it found money elsewhere; after a tap it always answers.
   const showCard = check.status === 'checking' ? check.asked : check.status === 'done' && (check.asked || check.verdict?.kind === 'found');

   return (
      <div className="flex flex-col gap-md-3" data-testid="money-history">
         <p className="text-md-b2 text-md-neutral-1200">{copy.intro}</p>
         {showCard ? <WrongNetworkCard verdict={check.verdict} copy={copy} checking={check.status === 'checking'} /> : null}

         {ledger.status === 'loading' || ledger.status === 'idle' ? (
            <div className="flex justify-center py-12" aria-label={copy.loading}>
               <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-md-primary-900" />
            </div>
         ) : ledger.status === 'error' ? (
            <div className="rounded-md-lg bg-white px-md-4 py-md-5 text-center shadow-md-card">
               <p className="text-md-b2 text-md-neutral-1200">{copy.error}</p>
               <button
                  type="button"
                  onClick={ledger.retry}
                  className="mt-2 text-md-b2 font-semibold text-md-primary-900 underline underline-offset-2"
               >
                  {copy.retry}
               </button>
            </div>
         ) : ledger.rows.length ? (
            <ul className="divide-y divide-md-neutral-300 overflow-hidden rounded-md-lg bg-white shadow-md-card">
               {ledger.rows.map((row) => (
                  <Row key={`${row.id}-${row.direction}`} row={row} copy={copy} lang={lang} known={context.known} />
               ))}
            </ul>
         ) : (
            <div className="rounded-md-lg bg-white px-md-4 py-md-5 text-center shadow-md-card">
               <p className="text-md-b2 text-md-neutral-1200">{copy.empty}</p>
            </div>
         )}

         {ledger.status === 'ready' && ledger.hasOlder ? (
            <button
               type="button"
               onClick={ledger.showOlder}
               disabled={ledger.loadingOlder}
               className="h-12 w-full rounded-md-lg border border-md-neutral-600 bg-white text-md-b1 font-semibold text-md-heading disabled:opacity-60"
            >
               {ledger.loadingOlder ? copy.loadingOlder : copy.older}
            </button>
         ) : null}

         {ledger.status === 'ready' ? <p className="text-center text-md-b3 text-md-neutral-1000">{copy.timeNote}</p> : null}

         {check.status !== 'checking' ? (
            <button
               type="button"
               onClick={() => run(true)}
               className="self-center text-md-b2 font-medium text-md-primary-900 underline underline-offset-4"
               data-testid="not-here"
            >
               {copy.notHere}
            </button>
         ) : null}
      </div>
   );
}
