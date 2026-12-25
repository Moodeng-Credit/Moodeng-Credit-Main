import { useMemo } from 'react';

import { useQuery } from '@tanstack/react-query';

import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

const EMPTY: ReadonlySet<string> = new Set();

export type RecordedMilestoneRow = { milestone_id: string; completed_at: string };

/** One read of the user's recorded milestones, oldest first, shared by every screen part that needs them. */
export const useRecordedMilestoneRows = (userId: string | undefined, enabled = true) =>
   useQuery({
      queryKey: ['recorded-milestones', userId],
      enabled: enabled && Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: 60_000,
      queryFn: async (): Promise<RecordedMilestoneRow[]> => {
         const { data, error } = await getSupabaseBrowserClient()
            .from('user_milestone_completions')
            .select('milestone_id, completed_at')
            .eq('user_id', userId as string)
            .order('completed_at', { ascending: true });
         if (error) throw error;
         return (data ?? []) as RecordedMilestoneRow[];
      }
   });

/**
 * The recorded ids, plus `settled`: the read has answered or given up. Until then an empty set means
 * "not known yet", not "nothing recorded".
 */
export function useRecordedMilestonesState(
   userId: string | undefined,
   enabled = true
): { ids: ReadonlySet<string>; settled: boolean } {
   const { data, isError } = useRecordedMilestoneRows(userId, enabled);
   const ids = useMemo(() => (data ? new Set(data.map((row) => row.milestone_id)) : EMPTY), [data]);
   return { ids, settled: data !== undefined || isError };
}

/**
 * Milestone ids the database has recorded as completed for this user (user_milestone_completions;
 * users can read their own rows). A milestone, once earned, stays earned: the loan that earned it
 * may since have been deleted or expired, and the dashboard must not show it as "Get" again.
 */
export const useRecordedMilestones = (userId: string | undefined, enabled = true): ReadonlySet<string> =>
   useRecordedMilestonesState(userId, enabled).ids;
