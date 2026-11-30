import { useContext } from 'react';

import { useQuery } from '@tanstack/react-query';
import { ReactReduxContext } from 'react-redux';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * THE LADDER GATE, as the website can see it (release fix 2026-11-30, switches-off review V1/V3/V4/V5).
 *
 * The database keeps every tier rule off until a person runs app_private.ladder_mark_functions_deployed()
 * (DEPLOY_NOTES step 5). While that gate is closed the server answers exactly as staging does and the edge
 * functions run staging's growth code, so the website must show staging's numbers and copy too
 * (src/config/creditTiersStaging.ts and the *Staging components).
 *
 * public.my_limit_ceiling does NOT say which side of the gate we are on: borrower_ceiling_view drops the
 * tier ("group"), and a closed gate answers the same shape as a legacy joiner, an exempt Indonesian borrower
 * or tier 1. public.my_limit_notice does: it is literally
 *    case when app_private.ladder_live() then my_limit_notice_ladder() else my_limit_notice_staging() end
 * and the ladder body ALWAYS carries a boolean "late" key (both branches), the staging body NEVER does
 * (migration 20261129100000, section 10b). So: "late" is a boolean = the gate is open.
 *
 * Anything else (signed out, loading, an error, the RPC missing, an unexpected shape) = CLOSED: staging's
 * rules are the safe side, never the reverse. The query is the same one LimitStaysCard shows its notice
 * from (one call, one cache entry).
 */
export type LimitNoticeAnswer = {
   show: boolean;
   limit?: number;
   since?: string | null;
   late?: boolean;
   late_since?: string | null;
   /** Gate open, since 2026-12-01: their latest repayment was within the 48-hour grace (half step). */
   grace?: boolean;
   grace_since?: string | null;
};

export const LIMIT_NOTICE_QUERY_KEY = ['my-limit-notice'] as const;

/** The shared my_limit_notice read. An error or anything unreadable reads as "no notice" (and a closed gate). */
export const limitNoticeQuery = (enabled: boolean) => ({
   queryKey: LIMIT_NOTICE_QUERY_KEY,
   queryFn: async (): Promise<LimitNoticeAnswer> => {
      const { data: res, error } = await getSupabaseBrowserClient().rpc('my_limit_notice');
      if (error || !res || typeof res !== 'object') return { show: false };
      return res as LimitNoticeAnswer;
   },
   enabled,
   staleTime: 5 * 60_000
});

/** Pure: is the ladder gate open, judged from my_limit_notice's answer? Only a boolean "late" key says yes. */
export const isLadderLiveAnswer = (answer: unknown): boolean =>
   Boolean(answer) && typeof answer === 'object' && typeof (answer as { late?: unknown }).late === 'boolean';

/** Signed in, as the app's store says (no store mounted, as in some tests = not signed in). Never throws. */
const useSignedIn = (): boolean => {
   const store = useContext(ReactReduxContext)?.store as { getState?: () => { auth?: { user?: { id?: string } } } } | undefined;
   try {
      return Boolean(store?.getState?.()?.auth?.user?.id);
   } catch {
      return false;
   }
};

/**
 * True only once the server has said the gate is open. `enabled` false (sample previews that pass false) =
 * closed. Signed out = closed and NO call (my_limit_notice is not granted to anon, and prerendered public
 * pages must not fire it).
 */
export const useLadderLive = (enabled = true): boolean => {
   const signedIn = useSignedIn();
   const on = enabled && signedIn;
   const { data } = useQuery(limitNoticeQuery(on));
   return on && isLadderLiveAnswer(data);
};
