'use client';

import { Bar, BarChart, BarStack, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { axisProps, CHART, ChartLegend, ChartTooltip, gridProps, yAxisProps } from '@/app/admin/charts/chartKit';
import { niceTicks } from '@/app/admin/charts/chartModel';

// One thin column per day, stacked by how each thing ended. Shared by the loan requests chart and the calls chart.

export interface DailyPart {
   key: string;
   label: string;
   color: string;
   total: number;
}

export default function DailyStack({
   days,
   parts,
   words,
   today
}: {
   days: ReadonlyArray<{ label: string }>;
   parts: readonly DailyPart[];
   /** What the picture is, for a screen reader. */
   words: string;
   /** The label of today, when days after it are drawn too. */
   today?: string;
}) {
   const count = (day: object, key: string) => Number((day as Record<string, unknown>)[key] ?? 0);
   const most = Math.max(0, ...days.map((day) => parts.reduce((sum, p) => sum + count(day, p.key), 0)));
   const ticks = niceTicks(most, 4, true);
   return (
      <>
         <ChartLegend className="mb-2" items={parts.map((p) => ({ label: p.label, color: p.color, shape: 'bar', value: p.total }))} />
         <div aria-label={words} className="ck-chart h-52" role="group">
            <ResponsiveContainer height="100%" width="100%">
               <BarChart data={days as Array<{ label: string }>} margin={{ top: 16, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis {...axisProps} dataKey="label" interval="preserveStartEnd" minTickGap={28} />
                  <YAxis {...yAxisProps} allowDecimals={false} domain={[0, ticks[ticks.length - 1]]} ticks={ticks} width={28} />
                  <Tooltip content={ChartTooltip} cursor={{ fill: CHART.wash }} isAnimationActive={false} />
                  {today ? (
                     <ReferenceLine
                        label={{ value: 'Today', position: 'top', fill: CHART.ink2, fontSize: 12 }}
                        stroke={CHART.ink2}
                        strokeDasharray="6 4"
                        strokeWidth={1.5}
                        x={today}
                     />
                  ) : null}
                  <BarStack radius={[4, 4, 0, 0]}>
                     {parts.map((p) => (
                        // The thin line in the card's own colour is the gap between two parts.
                        <Bar
                           dataKey={p.key}
                           fill={p.color}
                           isAnimationActive={false}
                           key={p.key}
                           maxBarSize={24}
                           name={p.label}
                           stroke={CHART.surface}
                           strokeWidth={1}
                        />
                     ))}
                  </BarStack>
               </BarChart>
            </ResponsiveContainer>
         </div>
      </>
   );
}
