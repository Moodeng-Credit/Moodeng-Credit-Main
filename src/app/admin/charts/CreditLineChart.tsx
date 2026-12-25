'use client';

import { useMemo } from 'react';

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import {
   axisProps,
   CHART,
   ChartCard,
   ChartLegend,
   ChartTooltip,
   gridProps,
   lineProps,
   useLiveSeries,
   yAxisProps
} from '@/app/admin/charts/chartKit';
import { dollars, niceTicks, plural, shortDay, usdAxis, weekStart } from '@/app/admin/charts/chartModel';
import { creditLineSeries, creditLineTakeaway, type LinePoint } from '@/app/admin/charts/creditLineChartModel';
import { loadLineLoans } from '@/app/admin/charts/loansMoneyData';

// Admin → Credit line: everything lent from the line since it started, split into what is back and what is still out
// (the two add up, so they are stacked). How much was available on a past day is not saved anywhere, so it is not
// drawn. Loads itself and redraws when a loan changes.

export default function CreditLineChart({ facilityId }: { /** The line picked on the page; without it, the first one. */ facilityId?: string }) {
   const { data, state, updatedAt, reload, stale, busy } = useLiveSeries(['loans'], () => loadLineLoans(facilityId), facilityId);
   const points = useMemo(() => (data ? creditLineSeries(data.loans, updatedAt ?? Date.now()) : []), [data, updatedAt]);
   const now = points[points.length - 1];
   const ticks = niceTicks(now?.lent ?? 0);
   const top = ticks[ticks.length - 1];
   const rows = points.filter((p, i) => i === points.length - 1 || weekStart(p.date) === p.date);
   const area = { ...lineProps, isAnimationActive: false, stackId: 'lent', type: 'linear' } as const;

   return (
      <ChartCard
         busy={busy}
         emptyText="No loans from this line yet."
         footer={
            <>
               The amounts lent, without fees: the vault and the original advance together. “Back” means the borrower paid us, not that we sent it
               on to the lender. A part payment has no saved date, so it counts from the day of the loan.
               {data?.refunded ? ` ${plural(data.refunded, 'refunded loan')} left out.` : ''}
            </>
         }
         onRetry={reload}
         stale={stale}
         state={state === 'ready' && !now ? 'empty' : state}
         table={{
            columns: ['Day', 'Lent so far', 'Back', 'Still out'],
            rows: rows.map((p) => [p === now ? `${shortDay(p.date)} (now)` : shortDay(p.date), dollars(p.lent), dollars(p.back), dollars(p.out)])
         }}
         takeaway={creditLineTakeaway(points)}
         title="Lent from the credit line"
         updatedAt={updatedAt}
      >
         {now ? (
            <>
               <ChartLegend
                  className="mb-2"
                  items={[
                     { label: 'Still out', color: CHART.series[0], shape: 'bar', value: dollars(now.out) },
                     { label: 'Back', color: CHART.ok, shape: 'bar', value: dollars(now.back) }
                  ]}
               />
               <div aria-label="Lent from the credit line, back and still out, per day" className="ck-chart h-60" role="group">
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
                           labelFormatter={(label, items) => {
                              const point = items?.[0]?.payload as LinePoint | undefined;
                              return `${shortDay(String(label))}${point ? `: ${dollars(point.lent)} lent so far` : ''}`;
                           }}
                        />
                        <Area {...area} dataKey="back" fill={CHART.ok} fillOpacity={0.22} name="Back" stroke={CHART.ok} />
                        <Area {...area} dataKey="out" fill={CHART.series[0]} fillOpacity={0.22} name="Still out" stroke={CHART.series[0]} />
                     </AreaChart>
                  </ResponsiveContainer>
               </div>
            </>
         ) : null}
      </ChartCard>
   );
}
