// check-loan-input asks here before each paid AI check for a signed-in person: a daily count per person and kind, kept
// in the database (ai_check_take, migration 20261225211010). false = over today's limit: the caller answers as it does
// when the AI is down, and the person goes on. Anything else (an error, no answer in time) lets the check run.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export type AiCheckKind = 'text' | 'tip' | 'doc' | 'clip' | 'sound' | 'hear' | 'help' | 'plan' | 'paper';
export const AI_TURN_WAIT_MS = 1500;

export const aiCheckTurn = async (svc: SupabaseClient, userId: string, kind: AiCheckKind, waitMs = AI_TURN_WAIT_MS): Promise<boolean> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      const late = new Promise<null>((resolve) => {
         timer = setTimeout(() => resolve(null), waitMs);
      });
      const res = await Promise.race([svc.rpc('ai_check_take', { p_user: userId, p_kind: kind }), late]);
      if (!res || res.error) console.warn('ai check turn: not counted', kind, res?.error?.message ?? 'no answer');
      if (res?.data !== false) return true;
      console.log(JSON.stringify({ evt: 'ai_check_over_limit', kind }));
      return false;
   } catch (err) {
      console.warn('ai check turn: not counted', kind, err instanceof Error ? err.message : err);
      return true;
   } finally {
      clearTimeout(timer);
   }
};
