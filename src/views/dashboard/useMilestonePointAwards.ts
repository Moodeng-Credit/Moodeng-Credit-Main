import { useEffect, useMemo, useRef } from 'react';

import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import type { DashboardMilestone } from '@/views/dashboard/dashboardHelpers';

const isMissingMilestoneStorageFunction = (error: { code?: string; message?: string }) =>
   error.code === 'PGRST202' || error.message?.includes('record_milestone_completion');

// The RPC re-validates each milestone's criteria server-side and rejects with
// "Milestone criteria not met" when the persisted state doesn't yet satisfy the rule.
// That's an expected server-authoritative outcome (e.g. verification approved on the
// client but the borrower's verified flag not yet committed), not a client fault —
// logging it via console.error turns it into a captured `$exception` and, because the
// award never persists, it re-fires on every dashboard mount. Treat it as a no-op.
const isCriteriaNotMet = (error: { message?: string }) =>
   Boolean(error.message?.includes('Milestone criteria not met'));

interface UseMilestonePointAwardsArgs {
   userId?: string | null;
   milestones: DashboardMilestone[];
   enabled: boolean;
   /**
    * What the database has already recorded (useRecordedMilestonesState). Those are not sent again: the server
    * answers "already recorded" and changes nothing. Waits until that is known; when it could not be read
    * (no ids), everything is sent, as it is when this is left out.
    */
   recorded?: { ids: ReadonlySet<string>; settled: boolean };
}

export function useMilestonePointAwards({ userId, milestones, enabled, recorded }: UseMilestonePointAwardsArgs) {
   const lastSyncKeyRef = useRef<string>('');
   const recordedIds = recorded?.ids;
   const isWaiting = recorded !== undefined && !recorded.settled;
   const awardableMilestones = useMemo(
      () => milestones.filter((milestone) => milestone.status === 'unlocked' && milestone.points && milestone.points > 0),
      [milestones]
   );

   useEffect(() => {
      if (!enabled || !userId || awardableMilestones.length === 0 || !isSupabaseBrowserConfigured()) {
         return;
      }
      if (isWaiting) return;

      const syncKey = `${userId}:${awardableMilestones
         .map((milestone) => milestone.id)
         .sort()
         .join('|')}`;
      if (lastSyncKeyRef.current === syncKey) {
         return;
      }
      lastSyncKeyRef.current = syncKey;

      const toRecord = awardableMilestones.filter((milestone) => !recordedIds?.has(milestone.id));
      if (toRecord.length === 0) return;

      const syncMilestoneAwards = async () => {
         const supabase = getSupabaseBrowserClient();

         await Promise.all(
            toRecord.map(async (milestone) => {
               const metadata = {
                  milestone_id: milestone.id,
                  title: milestone.title,
                  outcome: milestone.outcome,
                  benefit: milestone.benefit
               };
               const { error } = await supabase.rpc('record_milestone_completion', {
                  user_id_input: userId,
                  milestone_id_input: milestone.id,
                  metadata_input: metadata
               });

               if (!error) {
                  return;
               }

               if (!isMissingMilestoneStorageFunction(error) && !isCriteriaNotMet(error)) {
                  console.error(`Failed to record milestone completion for ${milestone.id}:`, error.message);
               }
            })
         );
      };

      void syncMilestoneAwards();
   }, [awardableMilestones, enabled, isWaiting, recordedIds, userId]);
}
