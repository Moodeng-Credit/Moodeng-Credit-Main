'use client';

import { useMemo, useState } from 'react';

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import {
   axisProps,
   CHART,
   ChartCard,
   ChartLegend,
   ChartTooltip,
   gridProps,
   lineProps,
   RangeSwitch,
   useLiveSeries,
   yAxisProps
} from '@/app/admin/charts/chartKit';
import { dollars, niceTicks, plural, shortDay, usdAxis, weekStart } from '@/app/admin/charts/chartModel';
import { loadMoneyLoans } from '@/app/admin/charts/loansMoneyData';
import { moneyOut, moneyOutTakeaway } from '@/app/admin/charts/loansMoneyModel';
import { countsLate } from '@/app/admin/loanLabels';

// Admin → Home and Collect: what borrowers owed on each day, and how much of it was late that day. Late is a PART of
// what is owed, so the two are drawn over each other, never stacked. Loads itself and redraws when a loan changes.

const RANGES = [
   { id: '30', label: '30 days' },
   { id: '90', label: '90 days' },
   { id: '180', label: '180 days' }
] as const;
type Range = (typeof RANGES)[number]['id'];

export default function MoneyOutChart({ compact = false }: { /** A small version for a Home card. */ compact?: boolean }) {
   const [range, setRange] = useState<Range>('90');
   const { data, state, updatedAt, reload, stale, busy } = useLiveSeries(['loans', 'admin_audit_logs'], loadMoneyLoans);
   const points = useMemo(
      () => (data ? moneyOut(data.loans, updatedAt ?? Date.now(), Number(range), (loan) => countsLate(loan, data.labels)) : []),
      [data, updatedAt, range]
   );
   const notCounted = data ? data.loans.filter((loan) => loan.repayment_status !== 'Paid' && !countsLate(loan, data.labels)).length : 0;
   const now = points[points.length - 1];
   const ticks = niceTicks(Math.max(0, ...points.map((p) => p.out)), compact ? 2 : 4);
   const top = ticks[ticks.length - 1];
   // A row per week in the table (its Mondays) and today: 180 rows help nobody.
   const rows = points.filter((p, i) => i === points.length - 1 || weekStart(p.date) === p.date);

   return (
      <ChartCard
         busy={busy}
         controls={compact ? undefined : <RangeSwitch label="How far back" onChange={setRange} options={RANGES} value={range} />}
         emptyText="No loans given yet."
         footer={
            compact ? undefined : (
               <>
                  What borrowers still have to pay, fees included, going by today’s due dates. A part payment has no saved date, so it comes
                  off from the day of the loan. Refunded and closed loans are left out, of earlier days too.
                  {notCounted
                     ? ` ${plural(notCounted, 'loan')} marked “not counted” ${notCounted === 1 ? 'is' : 'are'} never in late.`
                     : ''}
               </>
            )
         }
         onRetry={reload}
         stale={stale}
         state={state === 'ready' && !data?.loans.length ? 'empty' : state}
         table={
            compact
               ? undefined
               : {
                    columns: ['Day', 'With borrowers', 'Late'],
                    rows: rows.map((p) => [p === now ? `${shortDay(p.date)} (now)` : shortDay(p.date), dollars(p.out), dollars(p.late)])
                 }
         }
         takeaway={moneyOutTakeaway(points)}
         title="Money with borrowers"
         updatedAt={updatedAt}
      >
         {now ? (
            <>
               <ChartLegend
                  className="mb-2"
                  items={[
                     { label: 'With borrowers', color: CHART.series[0], value: dollars(now.out) },
                     { label: 'Late', color: CHART.bad, value: dollars(now.late) }
                  ]}
               />
               <div
                  aria-label="Money with borrowers and the late part of it, per day"
                  className={`ck-chart ${compact ? 'h-32' : 'h-60'}`}
                  role="group"
               >
                  <ResponsiveContainer height="100%" width="100%">
                     <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <CartesianGrid {...gridProps} />
                        <XAxis {...axisProps} dataKey="date" interval="preserveStartEnd" minTickGap={36} tickFormatter={shortDay} />
                        <YAxis {...yAxisProps} domain={[0, top]} tickFormatter={usdAxis(top)} ticks={ticks} width={52} />
                        <Tooltip
                           content={ChartTooltip}
                           cursor={{ stroke: CHART.axis, strokeWidth: 1 }}
                           formatter={(value) => dollars(Number(value))}
                           isAnimationActive={false}
                           labelFormatter={(label) => shortDay(String(label))}
                        />
                        <Area
                           {...lineProps}
                           dataKey="out"
                           fill={CHART.series[0]}
                           fillOpacity={0.1}
                           isAnimationActive={false}
                           name="With borrowers"
                           stroke={CHART.series[0]}
                           type="linear"
                        />
                        <Area
                           {...lineProps}
                           dataKey="late"
                           fill={CHART.bad}
                           fillOpacity={0.18}
                           isAnimationActive={false}
                           name="Late"
                           stroke={CHART.bad}
                           type="linear"
                        />
                     </AreaChart>
                  </ResponsiveContainer>
               </div>
            </>
         ) : null}
      </ChartCard>
   );
}
