// Food voucher or Pandesal? The server texts that name a repayment reward (due reminders, the Messenger
// "REWARD" answer) follow the same switch as the screens: public.voucher_rewards_view (migration
// 20261130150000) = app_private.voucher_mode_for, what my_pandesal().rewards_mode tells the app. Pandesal wording
// ONLY for people the server lists; anyone else, any error, or a database without the function: food vouchers,
// exactly today's text. Amounts by streak step are the screens' (on_time = 1st, streak_3, streak_5).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { RewardUnit } from './repayReward.ts';

/** voucher_rewards_view's answer → a unit per user in Pandesal mode (missing = food vouchers). Pure. */
export const rewardUnitsFrom = (raw: unknown): Map<string, RewardUnit> => {
   const out = new Map<string, RewardUnit>();
   if (!raw || typeof raw !== 'object') return out;
   const v = raw as { pandesal?: unknown; awards?: unknown };
   const a = (v.awards && typeof v.awards === 'object' ? v.awards : {}) as Record<string, unknown>;
   const n = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : undefined);
   const byStep: Partial<Record<number, number>> = {};
   if (n(a.on_time)) byStep[1] = n(a.on_time);
   if (n(a.streak_3)) byStep[3] = n(a.streak_3);
   if (n(a.streak_5)) byStep[5] = n(a.streak_5);
   for (const id of Array.isArray(v.pandesal) ? v.pandesal : []) if (typeof id === 'string') out.set(id, { kind: 'pandesal', byStep });
   return out;
};

/** The units for these people (one call). Never throws: any failure = everyone keeps the food voucher text. */
export async function loadRewardUnits(svc: SupabaseClient, userIds: string[]): Promise<Map<string, RewardUnit>> {
   if (!userIds.length) return new Map();
   try {
      const { data, error } = await svc.rpc('voucher_rewards_view', { p_users: userIds });
      if (error) return new Map();
      return rewardUnitsFrom(data);
   } catch {
      return new Map();
   }
}
