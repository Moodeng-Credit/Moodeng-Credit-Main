'use client';

import { useEffect, useState } from 'react';

import { Panel, secondaryButton, usd } from '@/app/admin/creditLineUi';
import { loadForecast } from '@/app/admin/moneyForecastData';
import { FORECAST_LABEL, type ForecastLine, LAST_DAYS, type MoneyForecast, moneyForecast } from '@/app/admin/moneyForecastModel';
import '@/app/admin/repaymentPanel.css';

// Admin → Home, under "Are people paying us back?": what the open loans should bring back, by group of borrowers.

const loansWord = (n: number) => `${n} ${n === 1 ? 'loan' : 'loans'}`;

function GroupRow({ line, scale }: { line: ForecastLine; scale: number }) {
   const x = (n: number) => `${(n / scale) * 100}%`;
   const { past } = line.bands.early;
   const words = `about ${usd(line.expected, 0)} of ${usd(line.owed, 0)}`;
   return (
      <li className="py-3" data-testid={`forecast-${line.group}`}>
         <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span className="rv-ink text-sm font-bold">{FORECAST_LABEL[line.group]}</span>
            <span className="rv-ink text-sm font-bold tabular-nums">{line.loans ? words : 'No open loan'}</span>
         </div>
         {line.loans ? (
            <div aria-hidden className="mt-1.5" title={`Rough range ${usd(line.low, 0)} to ${usd(line.high, 0)}`}>
               <div className="h-3 rounded-r" style={{ width: x(line.owed), background: 'var(--rv-owed)' }}>
                  <div
                     className="h-full rounded-r"
                     style={{ width: `${(line.expected / line.owed) * 100}%`, background: 'var(--rv-expected)' }}
                  />
               </div>
               <div className="relative mt-1 h-2">
                  <span
                     className="absolute inset-y-0 border-x-2"
                     style={{ left: x(line.low), width: x(line.high - line.low), borderColor: 'var(--rv-ink-2)' }}
                  >
                     <span className="absolute inset-x-0 top-[3px] h-0.5" style={{ background: 'var(--rv-ink-2)' }} />
                  </span>
               </div>
            </div>
         ) : null}
         <p className="rv-ink-2 mt-1 text-xs">
            {line.loans ? `${loansWord(line.loans)} open, rough range ${usd(line.low, 0)} to ${usd(line.high, 0)}. ` : ''}
            {past.of ? `Past loans: ${past.unpaid} of ${past.of} not paid back.` : 'No finished loan yet.'}
         </p>
      </li>
   );
}

export function MoneyForecastView({ forecast, onComingDue }: { forecast: MoneyForecast; onComingDue?: () => void }) {
   const { groups, late } = forecast;
   const scale = Math.max(1, ...groups.map((g) => g.owed));
   return (
      <div className="repay-viz" data-testid="money-forecast">
         <p className="rv-ink text-3xl font-black tabular-nums">
            About {usd(forecast.expected, 0)} <span className="rv-ink-2 text-base font-bold">of {usd(forecast.owed, 0)}</span>
         </p>
         <p className="rv-ink-2 mt-1 text-sm">
            {loansWord(forecast.loans)} open and not late. Rough range {usd(forecast.low, 0)} to {usd(forecast.high, 0)}.
            {late.loans
               ? ` Not in here: ${loansWord(late.loans)} late or behind on a part (${usd(late.owed, 0)} still owed on them). What they pay comes on top.`
               : ''}
         </p>

         <div aria-hidden className="rv-ink-2 mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5">
               <span className="h-3 w-4 rounded-r" style={{ background: 'var(--rv-expected)' }} /> Should come back
            </span>
            <span className="inline-flex items-center gap-1.5">
               <span className="h-3 w-4 rounded-r" style={{ background: 'var(--rv-owed)' }} /> Still owed
            </span>
            <span className="inline-flex items-center gap-1.5">
               <span className="relative h-2 w-4 border-x-2" style={{ borderColor: 'var(--rv-ink-2)' }}>
                  <span className="absolute inset-x-0 top-[3px] h-0.5" style={{ background: 'var(--rv-ink-2)' }} />
               </span>
               Rough range
            </span>
         </div>
         <ul className="rv-line mt-1 divide-y divide-[color:var(--rv-grid)]">
            {groups.map((line) => (
               <GroupRow key={line.group} line={line} scale={scale} />
            ))}
         </ul>

         <div className="rv-line rv-ink border-t pt-3 text-sm">
            <p>
               <b>Don&apos;t use this for a yes, a no or a limit.</b> It looks at groups. It can&apos;t tell which person will pay.
            </p>
            <p className="mt-1">
               Checked on 24 December 2026, it had been too hopeful: of 26 loans due from 3 to 23 December it guessed 7 not paid, and it was
               13.
            </p>
            <details className="mt-2">
               <summary className="rv-ink-2 cursor-pointer py-1 text-sm font-bold">How it is worked out</summary>
               <ul className="rv-ink-2 mt-1 list-disc space-y-1 pl-5">
                  <li>For each group we count how many past loans were not paid back, and expect the same from the loans open now.</li>
                  <li>
                     A loan still open in its last {LAST_DAYS} days does worse than one with more time left, so those are counted apart.
                  </li>
                  <li>New borrowers signed up from 1 November. A group with few past loans also looks at all new borrowers.</li>
                  <li>An old loan we closed after its due day (Mahjid program) counts as not paid back.</li>
                  <li>Left out: our own team, one loan George pays himself, and refunded loans.</li>
               </ul>
            </details>
            {onComingDue ? (
               <button className={`${secondaryButton} mt-3`} onClick={onComingDue} type="button">
                  See who to contact first
               </button>
            ) : null}
         </div>
      </div>
   );
}

export default function MoneyForecastPanel({ onComingDue }: { onComingDue?: () => void }) {
   const [forecast, setForecast] = useState<MoneyForecast | null>(null);
   const [failed, setFailed] = useState(false);
   useEffect(() => {
      let alive = true;
      loadForecast()
         .then((input) => moneyForecast(input, Date.now()))
         .then((next) => alive && setForecast(next))
         .catch((error) => {
            console.error('Money forecast failed to load', error);
            if (alive) setFailed(true);
         });
      return () => {
         alive = false;
      };
   }, []);
   return (
      <Panel title="Money we can expect back">
         {forecast ? (
            <MoneyForecastView forecast={forecast} onComingDue={onComingDue} />
         ) : (
            <p className="text-sm text-[#a89bb8]">{failed ? "Couldn't load the loans. Reload the page to try again." : 'Loading…'}</p>
         )}
      </Panel>
   );
}
