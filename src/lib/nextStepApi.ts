import { type MyNextStep, parseMyNextStep } from '@/lib/nextStepModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * One read of the signed-in borrower's next step. Null = couldn't be read (keep what is on the screen): also the
 * answer while the function is not on the server yet, so the app can go out before the database. Never throws.
 */
export async function fetchMyNextStep(): Promise<MyNextStep | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_next_step' as never);
      return error ? null : parseMyNextStep(data);
   } catch {
      return null;
   }
}
