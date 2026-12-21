import { getCreditLevelNumber, getCreditTrack } from '@/config/creditTiersStaging';

/**
 * FROZEN STAGING COPY (origin/staging's ProgressHistory.tsx, the level-up event text, word for word). Shown
 * while the ladder gate is CLOSED (src/lib/ladderGate.ts), when the server still levels limits up by
 * staging's rules. Delete once the gate is open.
 */
export const stagingLevelUpDescription = (nextLimit: number, joinedAt?: string | null): string =>
   `Unlocked Level ${getCreditLevelNumber(nextLimit, getCreditTrack(joinedAt))}: a $${nextLimit} limit.`;
