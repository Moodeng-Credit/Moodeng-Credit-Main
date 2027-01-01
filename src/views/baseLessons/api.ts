// Server calls for the Base lessons. Both RPCs are optional: if they are missing, slow or failing, the
// cash-out and repay flows behave exactly as before (nothing is shown, nothing waits).
//   public.my_base_lessons()            -> progress + whether the switch is on for this account
//   public.base_lesson_event(p jsonb)   -> one attempt row (start / finish / abandon), returns attempt_id

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useSelector } from 'react-redux';

import { keepaliveRpc } from '@/lib/keepaliveRpc';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { withTimeout } from '@/lib/withTimeout';
import type { RootState } from '@/store/store';
import type { BaseEventPayload } from '@/views/baseLessons/events';
import { type BaseLessonsServerState, readServerState } from '@/views/baseLessons/placement';

export const BASE_LESSONS_TIMEOUT_MS = 4000;
export const baseLessonsKey = (userId: string) => ['base-lessons', userId] as const;

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc: Rpc = (fn, args) => getSupabaseBrowserClient().rpc(fn as never, args as never) as never;

export async function fetchMyBaseLessons(call: Rpc = rpc): Promise<BaseLessonsServerState | null> {
   const { data, error } = await withTimeout(Promise.resolve(call('my_base_lessons')), BASE_LESSONS_TIMEOUT_MS, 'base lessons timeout');
   if (error) throw error instanceof Error ? error : new Error('my_base_lessons failed');
   return readServerState(data);
}

/** Never throws, never blocks: returns the attempt id or null. */
export async function sendBaseLessonEvent(payload: BaseEventPayload, call: Rpc = rpc): Promise<string | null> {
   try {
      const { data, error } = await withTimeout(Promise.resolve(call('base_lesson_event', { p: payload })), BASE_LESSONS_TIMEOUT_MS);
      if (error || !data || typeof data !== 'object') return null;
      const id = (data as { attempt_id?: unknown }).attempt_id;
      return typeof id === 'string' ? id : null;
   } catch {
      return null;
   }
}

/** The same call for the moment the page goes away (keepaliveRpc.ts). */
export async function sendBaseLessonLeaving(payload: BaseEventPayload): Promise<string | null> {
   const data = (await keepaliveRpc('base_lesson_event', { p: payload })) as { attempt_id?: unknown } | null;
   return typeof data?.attempt_id === 'string' ? data.attempt_id : null;
}

/** Call at the top of a flow (Withdraw, Repay) so the answer is in before the address step. */
export function useBaseLessons() {
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   return useQuery({
      queryKey: baseLessonsKey(userId),
      queryFn: () => fetchMyBaseLessons(),
      enabled: Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false
   });
}

export function useRefreshBaseLessons() {
   const client = useQueryClient();
   return useCallback(() => void client.invalidateQueries({ queryKey: ['base-lessons'] }), [client]);
}
