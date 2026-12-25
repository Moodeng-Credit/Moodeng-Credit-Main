'use client';

import { useMemo } from 'react';

import { CHART, ChartCard, useLiveSeries } from '@/app/admin/charts/chartKit';
import DailyStack from '@/app/admin/charts/DailyStack';
import { loadRequestsFlow } from '@/app/admin/charts/peopleChartsData';
import { REQUEST_RESULTS, type RequestResult, requestsFlow, requestsTakeaway } from '@/app/admin/charts/requestsFlowModel';

// Admin: loan requests per day for the last 30 days, by what became of them. Loads itself and redraws when a loan changes.

const COLOR: Record<RequestResult, string> = { approved: CHART.ok, removed: CHART.muted, waiting: CHART.warn };

export default function RequestsFlowChart() {
   const { data, state, updatedAt, reload, stale, busy } = useLiveSeries(['loans'], loadRequestsFlow);
   const flow = useMemo(() => (data ? requestsFlow(data, Date.now()) : null), [data]);
   const parts = REQUEST_RESULTS.map(({ key, label }) => ({ key, label, color: COLOR[key], total: flow?.totals[key] ?? 0 }));

   return (
      <ChartCard
         busy={busy}
         emptyText="No loan requests in the last 30 days."
         footer={
            <>
               By the day they asked. Approved = funded. Removed = taken back by them, or taken down by us or a rule.
               {data?.capped ? ' Newest requests only.' : ''}
            </>
         }
         onRetry={reload}
         stale={stale}
         state={state === 'ready' && !flow?.total ? 'empty' : state}
         table={
            flow
               ? {
                    columns: ['Day', ...REQUEST_RESULTS.map((r) => r.label)],
                    rows: flow.days.map((d) => [d.label, ...REQUEST_RESULTS.map((r) => d[r.key])])
                 }
               : undefined
         }
         takeaway={flow ? requestsTakeaway(flow) : undefined}
         title="Loan requests, last 30 days"
         updatedAt={updatedAt}
      >
         {flow ? <DailyStack days={flow.days} parts={parts} words="Loan requests per day, by what became of them" /> : null}
      </ChartCard>
   );
}
