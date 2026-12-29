'use client';

import { useState } from 'react';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { cash, count, dayWords, wholeDays } from '@/app/admin/ads/spendLook';
import type { AdsDay, AdsMoney, AdsScope } from '@/app/admin/ads/spendModel';
import { axisProps, barProps, CHART, ChartCard, ChartTooltip, gridProps, RangeSwitch, yAxisProps } from '@/app/admin/charts/chartKit';
import { niceTicks } from '@/app/admin/charts/chartModel';

// Facebook ads, day by day. Spend, new accounts and the cost of one new account are three different scales, so the
// chart shows one of them at a time, never two axes. A day without a new account has no cost: a gap, not a zero.

const SHOWS = [
   { id: 'spend', label: 'Spent' },
   { id: 'accounts', label: 'New accounts' },
   { id: 'cost', label: 'Cost of one' }
] as const;
type Show = (typeof SHOWS)[number]['id'];

type Props = { days: AdsDay[]; now: number; unit: AdsMoney; thbPerUsd: number | null; scope: AdsScope; updatedAt?: number | null };

export default function AdsDaysChart({ days, now, unit, thbPerUsd, scope, updatedAt }: Props) {
   const [show, setShow] = useState<Show>('spend');
   const sign = unit === 'usd' ? '$' : '฿';
   const inUnit = (baht: number) => (unit === 'usd' && thbPerUsd ? baht / thbPerUsd : baht);
   const accountsOf = (day: AdsDay) => (scope === 'tagged' ? day.tagged : scope === 'facebook' ? day.facebook : day.accounts);
   const points = days.map((day) => {
      const accounts = accountsOf(day);
      const cost = accounts > 0 && day.spend > 0 ? day.spend / accounts : null;
      return {
         day: day.day,
         spendBaht: day.spend,
         costBaht: cost,
         accounts,
         spend: inUnit(day.spend),
         cost: cost === null ? null : inUnit(cost)
      };
   });
   const values = points.map((p) => p[show] ?? 0);
   const ticks = niceTicks(Math.max(0, ...values), 4, show === 'accounts');
   const top = ticks[ticks.length - 1];
   const whole = ticks.every(Number.isInteger);
   const axisMoney = (value: number) => `${sign}${value.toLocaleString('en-US', { maximumFractionDigits: whole ? 0 : 2 })}`;
   const who = scope === 'tagged' ? 'new accounts with our ad tag' : scope === 'facebook' ? 'new accounts from Facebook' : 'new accounts';

   const spent = days.reduce((sum, day) => sum + day.spend, 0);
   const accounts = days.reduce((sum, day) => sum + accountsOf(day), 0);
   const over = wholeDays(days, now);
   const perDay = (of: (day: AdsDay) => number) => over.reduce((sum, day) => sum + of(day), 0) / over.length;
   const most = points.reduce<(typeof points)[number] | null>(
      (best, p) => (!best || (p[show] ?? -1) > (best[show] ?? -1) ? p : best),
      null
   );
   const takeaway = !most
      ? null
      : show === 'spend'
        ? `About ${cash(
             perDay((day) => day.spend),
             unit,
             thbPerUsd
          )} a day. The most on ${dayWords(most.day)}: ${cash(most.spendBaht, unit, thbPerUsd)}.`
        : show === 'accounts'
          ? `About ${count(Math.round(perDay(accountsOf)))} ${who} a day. The most on ${dayWords(most.day)}: ${count(most.accounts)}.`
          : `One of the ${who} cost ${cash(accounts > 0 && spent > 0 ? spent / accounts : null, unit, thbPerUsd)} over these days. The dearest day was ${dayWords(most.day)}: ${cash(most.costBaht, unit, thbPerUsd)}.`;

   return (
      <ChartCard
         className="spend-days"
         controls={<RangeSwitch label="What the chart shows" onChange={setShow} options={SHOWS} value={show} />}
         emptyText="No day with ads yet."
         footer={
            show === 'cost'
               ? 'Spent that day, shared by the new accounts of that day. A day with no new account has no bar.'
               : show === 'accounts'
                 ? scope === 'tagged'
                    ? 'Only accounts that carry our ad tag.'
                    : scope === 'facebook'
                      ? 'New accounts that Facebook or Instagram sent us.'
                      : 'Every new account of the day, also those that came another way.'
                 : 'What Meta charged that day.'
         }
         state={days.length ? 'ready' : 'empty'}
         table={{
            columns: ['Day', 'Spent', 'New accounts', 'From Facebook', 'With our ad tag', 'Cost of one'],
            rows: days.map((day, i) => [
               dayWords(day.day),
               cash(day.spend, unit, thbPerUsd),
               count(day.accounts),
               count(day.facebook),
               count(day.tagged),
               cash(points[i].costBaht, unit, thbPerUsd)
            ])
         }}
         takeaway={takeaway}
         title="Day by day"
         updatedAt={updatedAt}
      >
         <div aria-label={`${SHOWS.find((s) => s.id === show)!.label}, per day`} className="ck-chart h-56" role="group">
            <ResponsiveContainer height="100%" width="100%">
               <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis {...axisProps} dataKey="day" interval="preserveStartEnd" minTickGap={28} tickFormatter={dayWords} />
                  <YAxis
                     {...yAxisProps}
                     allowDecimals={show !== 'accounts'}
                     domain={[0, top]}
                     tickFormatter={show === 'accounts' ? count : axisMoney}
                     ticks={ticks}
                     width={52}
                  />
                  <Tooltip
                     content={ChartTooltip}
                     cursor={{ fill: CHART.wash }}
                     formatter={(value, _name, item) => {
                        const p = (item as { payload?: (typeof points)[number] }).payload;
                        if (show === 'accounts') return [count(Number(value)), who];
                        return [
                           cash(p ? (show === 'spend' ? p.spendBaht : p.costBaht) : null, unit, thbPerUsd),
                           show === 'spend' ? 'spent' : 'for one new account'
                        ];
                     }}
                     isAnimationActive={false}
                     labelFormatter={(label) => dayWords(String(label))}
                  />
                  <Bar {...barProps} dataKey={show} fill={CHART.series[0]} isAnimationActive={false} />
               </BarChart>
            </ResponsiveContainer>
         </div>
      </ChartCard>
   );
}
