import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Their own sign-up answers, for "they said they earn …" (saidPay.ts). The band WE placed somebody in must never reach an AI
// as their words: it then writes "You mentioned …" with a number they never gave.

/** The newest sign-up with a pay answer in it, or null (also when it can't be read: then nothing is said, never our own band). */
export const loadSignUpPay = async (svc: Pick<SupabaseClient, 'from'>, userId: string): Promise<unknown> => {
   try {
      const { data } = await svc.from('pre_screenings').select('intake').eq('user_id', userId).order('created_at', { ascending: false }).limit(5);
      return ((data ?? []) as Array<{ intake?: { band?: unknown } | null }>).find((r) => r.intake?.band)?.intake ?? null;
   } catch (err) {
      console.warn('sign-up pay not read', err instanceof Error ? err.message : err);
      return null;
   }
};
