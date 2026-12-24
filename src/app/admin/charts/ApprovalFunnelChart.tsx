'use client';

import { useMemo, useState } from 'react';

import { approvalFunnel, type FunnelRange, type FunnelRow, funnelTakeaway } from '@/app/admin/charts/approvalFunnelModel';
import { CHART, ChartCard, RangeSwitch, useLiveSeries } from '@/app/admin/charts/chartKit';
import { loadApprovalFunnel } from '@/app/admin/charts/peopleChartsData';
import { percent, plural } from '@/app/admin/charts/peopleChartsModel';

// Admin: "Where do new people get stuck?" One bar per step from signing up to paying back the first loan, for the people
// who signed up in the last 30 or 90 days. Loads itself and redraws when accounts, loans or call requests change.

const RANGES: ReadonlyArray<{ id: FunnelRange; label: string }> = [
   { id: '30', label: '30 days' },
   { id: '90', label: '90 days' }
];

const share = (row: FunnelRow) => (row.fromBefore == null ? '–' : percent(row.fromBefore, 1));

export default function ApprovalFunnelChart() {
   const [range, setRange] = useState<FunnelRange>('30');
   const { data, state, updatedAt, reload, stale, busy } = useLiveSeries(['users', 'loans', 'loan_access_requests'], loadApprovalFunnel);
   const funnel = useMemo(() => (data ? approvalFunnel(data, Number(range), Date.now()) : null), [data, range]);
   const signedUp = funnel?.rows[0].count ?? 0;

   return (
      <ChartCard
         busy={busy}
         controls={<RangeSwitch label="Signed up in the last" onChange={setRange} options={RANGES} value={range} />}
         emptyText={`Nobody signed up in the last ${range} days.`}
         footer={
            <>
               % = made it from the step before. Someone who skipped a step counts as past it.
               {funnel?.stillPaying ? ` ${plural(funnel.stillPaying, 'first loan')} not due yet.` : ''}
               {data?.capped ? ` Newest ${data.people.length.toLocaleString('en-US')} accounts only.` : ''}
            </>
         }
         onRetry={reload}
         stale={stale}
         state={state === 'ready' && !signedUp ? 'empty' : state}
         table={
            funnel
               ? {
                    columns: ['Step', 'People', 'From the step before', 'Of all sign-ups'],
                    rows: funnel.rows.map((r) => [r.label, r.count, share(r), percent(r.ofAll, 1)])
                 }
               : undefined
         }
         takeaway={funnel ? funnelTakeaway(funnel) : undefined}
         title="Where do new people get stuck?"
         updatedAt={updatedAt}
      >
         {funnel ? (
            <ul>
               {funnel.rows.map((row) => {
                  const worst = row.key === funnel.biggestDrop?.key;
                  return (
                     <li className="ck-row" data-compact="true" data-step={row.key} key={row.key}>
                        <span className="ck-ink text-sm font-bold">{row.label}</span>
                        <span className="ck-row-value ck-ink text-right text-sm font-bold tabular-nums">
                           {row.count.toLocaleString('en-US')}
                           {row.fromBefore == null ? null : (
                              <span className={worst ? 'ml-2 font-black' : 'ck-ink2 ml-2 font-normal'}>{share(row)}</span>
                           )}
                        </span>
                        <span aria-hidden className="ck-track">
                           <span
                              className="ck-fill"
                              data-some={row.count > 0}
                              style={{ width: `${row.ofAll * 100}%`, background: worst ? CHART.bad : CHART.series[0] }}
                           />
                        </span>
                     </li>
                  );
               })}
            </ul>
         ) : null}
      </ChartCard>
   );
}
