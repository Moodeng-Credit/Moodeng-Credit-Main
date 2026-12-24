'use client';

import { useMemo } from 'react';

import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { CHART, ChartCard } from '@/app/admin/charts/chartKit';
import { stageBars, stagesTakeaway } from '@/app/admin/charts/usersStagesModel';

// Admin → Users: how many people are at each stage right now. It draws the list the page already has, so it changes
// with it. Tap a bar to open that stage, tap it again for everyone.

export default function UsersStagesChart({
   users,
   activeStage = null,
   onPick
}: {
   /** The same list the stage chips count, so a bar and its chip always agree. */
   users: AdminDirectoryUser[];
   activeStage?: string | null;
   onPick?: (stage: string) => void;
}) {
   const bars = useMemo(() => stageBars(users), [users]);
   const most = Math.max(1, ...bars.map((b) => b.count));
   const picked = bars.some((b) => b.key === activeStage);
   const Row = onPick ? 'button' : 'div';

   return (
      <ChartCard
         emptyText="Nobody in this list."
         footer="Someone can be at two stages, so the bars do not add up to everyone."
         state={users.length ? 'ready' : 'empty'}
         takeaway={stagesTakeaway(users)}
         title="Where everyone is now"
      >
         {bars.map((bar) => {
            const active = bar.key === activeStage;
            return (
               <Row
                  className="ck-row"
                  data-compact="true"
                  data-dim={picked && !active}
                  data-stage-bar={bar.key}
                  key={bar.key}
                  {...(onPick
                     ? { type: 'button' as const, 'aria-pressed': active, onClick: () => onPick(active ? 'everyone' : bar.key) }
                     : {})}
               >
                  <span className="ck-ink text-sm font-bold">{bar.label}</span>
                  <span className="ck-row-value ck-ink text-right text-sm font-bold tabular-nums">{bar.count.toLocaleString('en-US')}</span>
                  <span aria-hidden className="ck-track">
                     <span
                        className="ck-fill"
                        data-some={bar.count > 0}
                        style={{ width: `${(bar.count / most) * 100}%`, background: bar.danger ? CHART.bad : CHART.series[0] }}
                     />
                  </span>
               </Row>
            );
         })}
      </ChartCard>
   );
}
