import { type ComponentType, lazy, type ReactElement, Suspense } from 'react';

import { Panel } from '@/app/admin/creditLineUi';

// The admin charts, each fetched only when its page opens, so the chart library never slows down the pages without one.

function later<P extends object>(title: string, load: () => Promise<{ default: ComponentType<P> }>) {
   const Chart = lazy(load) as unknown as ComponentType<P>;
   return function LazyChart(props: P): ReactElement {
      return (
         <Suspense
            fallback={
               <Panel title={title}>
                  <p className="text-sm text-[#a89bb8]">Loading…</p>
               </Panel>
            }
         >
            <Chart {...props} />
         </Suspense>
      );
   };
}

export const MoneyTodayCard = later('Money with borrowers', () => import('@/app/admin/collect/MoneyTodayCard'));
export const LoansFlowChart = later('Lent and paid back, week by week', () => import('@/app/admin/charts/LoansFlowChart'));
export const MoneyOutChart = later('Money with borrowers', () => import('@/app/admin/charts/MoneyOutChart'));
export const CreditLineChart = later('Lent from the credit line', () => import('@/app/admin/charts/CreditLineChart'));
export const ApprovalFunnelChart = later('Where do new people get stuck?', () => import('@/app/admin/charts/ApprovalFunnelChart'));
export const RequestsFlowChart = later('Loan requests, last 30 days', () => import('@/app/admin/charts/RequestsFlowChart'));
export const UsersStagesChart = later('Where everyone is now', () => import('@/app/admin/charts/UsersStagesChart'));
