'use client';

import { useMemo, useState } from 'react';

import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import {
   axisProps,
   barProps,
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
import { dollars, niceTicks, usdAxis } from '@/app/admin/charts/chartModel';
import { loadMoneyLoans } from '@/app/admin/charts/loansMoneyData';
import { type FlowUnit, type FlowWeek, loansFlow, loansFlowTakeaway } from '@/app/admin/charts/loansMoneyModel';
import { countsLate } from '@/app/admin/loanLabels';

// Admin → All loans: per week, money lent, money paid back, and money that came due and is still not paid. Loads
// itself and redraws when a loan changes.

const RANGES = [
   { id: '12', label: '12 weeks' },
   { id: '26', label: '26 weeks' }
] as const;
const UNITS = [
   { id: 'dollars', label: 'Dollars' },
   { id: 'loans', label: 'Loans' }
] as const;

const weekWords = (week: FlowWeek) => `Week of ${week.label}${week.soFar ? ', so far' : ''}`;

export default function LoansFlowChart() {
   const [range, setRange] = useState<'12' | '26'>('12');
   const [unit, setUnit] = useState<FlowUnit>('dollars');
   const { data, state, updatedAt, reload, stale, busy } = useLiveSeries(['loans', 'admin_audit_logs'], loadMoneyLoans);
   const flow = useMemo(
      () => (data ? loansFlow(data.loans, updatedAt ?? Date.now(), Number(range), unit, (loan) => countsLate(loan, data.labels)) : null),
      [data, updatedAt, range, unit]
   );
   const say = (value: number) => (unit === 'dollars' ? dollars(value) : value);
   const ticks = niceTicks(Math.max(0, ...(flow?.weeks ?? []).flatMap((w) => [w.lent, w.back, w.unpaid])), 4, unit === 'loans');
   const top = ticks[ticks.length - 1];
   const names = { lent: 'Lent', back: 'Paid back', unpaid: 'Came due, still not paid' };

   return (
      <ChartCard
         busy={busy}
         controls={
            <>
               <RangeSwitch label="Count in" onChange={setUnit} options={UNITS} value={unit} />
               <RangeSwitch label="How far back" onChange={setRange} options={RANGES} value={range} />
            </>
         }
         emptyText="No loans given yet."
         footer={
            <>
               Weeks start on Monday; this week is not over. Red is by the day it was due, and goes away once they pay. Loans marked “not
               counted” are never red.
               {unit === 'dollars' ? ' Paid back includes fees.' : ''}
               {flow?.undated ? ` ${dollars(flow.undated)} of part payments has no saved date, so it is in no week.` : ''}
            </>
         }
         onRetry={reload}
         stale={stale}
         state={state === 'ready' && !data?.loans.length ? 'empty' : state}
         table={
            flow
               ? {
                    columns: ['Week of', names.lent, names.back, names.unpaid],
                    rows: flow.weeks.map((w) => [w.soFar ? `${w.label} (so far)` : w.label, say(w.lent), say(w.back), say(w.unpaid)])
                 }
               : undefined
         }
         takeaway={flow ? loansFlowTakeaway(flow, unit) : undefined}
         title="Lent and paid back, week by week"
         updatedAt={updatedAt}
      >
         {flow ? (
            <>
               <ChartLegend
                  className="mb-2"
                  items={[
                     { label: names.lent, color: CHART.series[0], value: say(flow.totals.lent) },
                     { label: names.back, color: CHART.ok, value: say(flow.totals.back) },
                     { label: names.unpaid, color: CHART.bad, shape: 'bar', value: say(flow.totals.unpaid) }
                  ]}
               />
               <div aria-label="Lent, paid back and not paid, per week" className="ck-chart h-60" role="group">
                  <ResponsiveContainer height="100%" width="100%">
                     <ComposedChart data={flow.weeks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <CartesianGrid {...gridProps} />
                        <XAxis {...axisProps} dataKey="label" interval="preserveStartEnd" minTickGap={24} />
                        <YAxis
                           {...yAxisProps}
                           domain={[0, top]}
                           tickFormatter={unit === 'dollars' ? usdAxis(top) : undefined}
                           ticks={ticks}
                           width={unit === 'dollars' ? 52 : 28}
                        />
                        <Tooltip
                           content={ChartTooltip}
                           cursor={{ stroke: CHART.axis, strokeWidth: 1 }}
                           formatter={(value) => say(Number(value))}
                           isAnimationActive={false}
                           labelFormatter={(label, items) => (items?.[0]?.payload ? weekWords(items[0].payload as FlowWeek) : label)}
                        />
                        <Bar {...barProps} dataKey="unpaid" fill={CHART.bad} isAnimationActive={false} name={names.unpaid} />
                        <Line
                           {...lineProps}
                           dataKey="lent"
                           isAnimationActive={false}
                           name={names.lent}
                           stroke={CHART.series[0]}
                           type="linear"
                        />
                        <Line {...lineProps} dataKey="back" isAnimationActive={false} name={names.back} stroke={CHART.ok} type="linear" />
                     </ComposedChart>
                  </ResponsiveContainer>
               </div>
            </>
         ) : null}
      </ChartCard>
   );
}
