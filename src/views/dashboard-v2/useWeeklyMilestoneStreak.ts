import { useMemo } from 'react';

import { useSelector } from 'react-redux';

import { type RecordedMilestoneRow, useRecordedMilestoneRows } from '@/hooks/useRecordedMilestones';

import { trustPointMilestoneRuleById } from '@/shared/points';
import type { RootState } from '@/store/store';
import { getMilestoneTitle } from '@/views/dashboard-v2/dashboardV2Model';

export const STREAK_WINDOW_DAYS = 7;
/** How many milestones inside the window count as a streak worth celebrating. */
export const STREAK_MIN_MILESTONES = 2;

export interface StreakMilestone {
   id: string;
   title: string;
   points: number;
   completedAt: string;
}

/** The rows of the last 7 days, oldest first (the order they are read in). Pure. */
export const streakFromRows = (rows: RecordedMilestoneRow[], now: number): StreakMilestone[] => {
   const since = now - STREAK_WINDOW_DAYS * 24 * 60 * 60 * 1000;
   return rows
      .filter((row) => Date.parse(row.completed_at) >= since)
      .map((row) => ({
         id: row.milestone_id,
         title: getMilestoneTitle(row.milestone_id),
         points: trustPointMilestoneRuleById[row.milestone_id]?.points ?? 0,
         completedAt: row.completed_at
      }));
};

/**
 * Milestones the signed-in user completed in the last 7 days, oldest first. From the same read of
 * `user_milestone_completions` as the milestone list, so it reflects what was actually awarded.
 */
export function useWeeklyMilestoneStreak(enabled: boolean) {
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const { data, dataUpdatedAt } = useRecordedMilestoneRows(userId, enabled);
   // The 7 days count back from the moment the rows were read.
   const milestones = useMemo(() => (data ? streakFromRows(data, dataUpdatedAt) : []), [data, dataUpdatedAt]);
   return { milestones, userId };
}
