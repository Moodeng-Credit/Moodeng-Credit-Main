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

/**
 * The link that asks for every paper they still owe (moodeng.app/papers): the same one on a second try. Null = nothing to
 * send. Undefined = couldn't be read. Never throws.
 */
export async function openMyPapers(): Promise<string | null | undefined> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('open_my_papers' as never);
      if (error || !data || typeof data !== 'object') return undefined;
      const { token } = data as { token?: unknown };
      return typeof token === 'string' && /^[A-Za-z0-9]{20,}$/.test(token) ? token : null;
   } catch {
      return undefined;
   }
}
