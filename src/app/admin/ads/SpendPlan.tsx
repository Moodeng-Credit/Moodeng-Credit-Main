'use client';

import { useState } from 'react';

import { AdsIcon, type AdsIconName } from '@/app/admin/ads/SpendIcon';
import { cash, count, hoursWords, planWords } from '@/app/admin/ads/spendLook';
import {
   type AdsMoney,
   type AdsReport,
   type AdsScope,
   type AdsStep,
   budgetPlan,
   PLAN_DAYS,
   type PlanLength
} from '@/app/admin/ads/spendModel';
import { BentoState } from '@/app/admin/bento/Bento';
import { RangeSwitch } from '@/app/admin/charts/chartKit';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

// What the daily budget gets us at each stage, and a few more numbers worth knowing (George 2026-12-29).

type Shared = { report: AdsReport; scope: AdsScope; unit: AdsMoney };

const LENGTHS: ReadonlyArray<{ id: PlanLength; label: string }> = [
   { id: 'day', label: 'A day' },
   { id: 'week', label: 'A week' },
   { id: 'month', label: 'A month' }
];
const ICONS: Partial<Record<AdsStep, AdsIconName>> = {
   account: 'spend-account',
   finished: 'spend-form',
   booked: 'spend-booked',
   interview: 'spend-interview',
   funded: 'spend-loan'
};

/** The budget Meta may spend, and how many people it brings at each stage if it goes on like these days. */
export function AdsPlan({ report, scope, unit }: Shared) {
   const [length, setLength] = useState<PlanLength>('day');
   const rate = report.thbPerUsd;
   const rows = budgetPlan(report, scope, length);
   const total = report.dailyBudget * PLAN_DAYS[length];
   return (
      <div className="bento-tray spend-tray" role="group" aria-labelledby="spend-plan-title">
         <div className="spend-head spend-head-split">
            <div>
               <h2 id="spend-plan-title">
                  <AdsIcon name="spend-budget" size={36} />
                  What the budget gets us
               </h2>
               <p className="bento-dim">
                  {report.dailyBudget > 0 ? 'If it goes on like in these days.' : 'No ad is running now, so there is no daily budget.'}
               </p>
            </div>
            {report.dailyBudget > 0 ? <RangeSwitch label="For how long" onChange={setLength} options={LENGTHS} value={length} /> : null}
         </div>
         {report.dailyBudget > 0 ? (
            <dl className="spend-plan">
               <div className="bento-box spend-plan-budget" data-tone="nori">
                  <dt>Budget</dt>
                  <dd className="bento-num">{cash(total, unit, rate)}</dd>
               </div>
               {rows.map((row) => (
                  <div key={row.key} className="bento-box spend-plan-step" data-tone="white">
                     <dt>
                        <AdsIcon name={ICONS[row.key]!} size={32} />
                        {row.label}
                     </dt>
                     <dd className="bento-num" data-words={row.people !== null && row.people < 0.75 ? '' : undefined}>
                        {row.people === null ? 'Nobody yet' : planWords(row.people, row.everyDays)}
                     </dd>
                     {row.cost !== null ? <dd className="spend-plan-cost">{cash(row.cost, unit, rate)} each</dd> : null}
                     {row.few ? <dd className="spend-few">Too few to trust</dd> : null}
                  </div>
               ))}
            </dl>
         ) : null}
      </div>
   );
}

/** The rest: how many people the ads reach, how long people take, what we lend them. */
export function AdsMore({ report, unit }: Omit<Shared, 'scope'>) {
   const { reach, hoursTo, lentUsd, meta, thbPerUsd: rate } = report;
   const perDollar = lentUsd > 0 && rate && meta.spend > 0 ? meta.spend / lentUsd : null;
   return (
      <div className="bento-tray spend-tray" role="group" aria-labelledby="spend-more-title">
         <div className="spend-head">
            <h2 id="spend-more-title">
               <AdsIcon name="spend-know" size={36} />
               Good to know
            </h2>
         </div>
         <StatGrid className="spend-tiles spend-know">
            <Stat label="People who saw the ads" note={reach ? 'Each person counted once' : 'Meta has not told us for these days'}>
               {reach ? count(reach.people) : '–'}
            </Stat>
            <Stat label="Times each one saw it" note={reach && reach.times >= 3 ? 'Often. Time for a new ad' : undefined}>
               {reach ? reach.times.toLocaleString('en-US', { maximumFractionDigits: 1 }) : '–'}
            </Stat>
            <Stat label="Lent to these people">{`$${lentUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}`}</Stat>
            <Stat label="Ads for each $1 lent">{perDollar === null ? '–' : cash(perDollar, unit, rate)}</Stat>
            <Stat label="To finish sign-up" note="Half were faster" tone="white">
               {hoursWords(hoursTo.finished)}
            </Stat>
            <Stat label="To the interview" note={hoursTo.interview === null ? undefined : 'Half were faster'} tone="white">
               {hoursWords(hoursTo.interview)}
            </Stat>
            <Stat label="To the first loan" note={hoursTo.funded === null ? undefined : 'Half were faster'} tone="white">
               {hoursWords(hoursTo.funded)}
            </Stat>
            <Stat label="Interviews still to come" tone="white">
               {count(report.interviewsAhead)}
            </Stat>
            <Stat label="Booked, but not there" tone="white">
               {count(report.interviewsMissed)}
            </Stat>
         </StatGrid>
         {reach && reach.times >= 3 ? (
            <p className="spend-say">
               <BentoState tone="warn">The same people see the ad again and again. A new poster can help.</BentoState>
            </p>
         ) : null}
      </div>
   );
}
