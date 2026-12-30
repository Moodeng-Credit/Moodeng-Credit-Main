import { useEffect, useState } from 'react';

import { parseStillNeeded, type StillNeeded } from '@/app/admin/proof/stillNeeded';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The form waits for this read, so it never waits long.
const WAIT_MS = 5000;

async function loadStillNeeded(userId: string): Promise<StillNeeded | null> {
   let timer: number | undefined;
   try {
      const late = new Promise<never>((_, reject) => {
         timer = window.setTimeout(() => reject(new Error('no answer in time')), WAIT_MS);
      });
      const { data, error } = await Promise.race([getSupabaseBrowserClient().rpc('admin_still_needed', { p_user: userId }), late]);
      if (error) throw error;
      const needed = parseStillNeeded(data);
      if (!needed) throw new Error('unknown shape');
      return needed;
   } catch (err) {
      console.warn('admin_still_needed could not be read', err);
      return null;
   } finally {
      window.clearTimeout(timer);
   }
}

/** undefined = still looking; null = could not be read, and the form works without it. One read, no polling. */
export function useStillNeeded(userId: string): StillNeeded | null | undefined {
   const [needed, setNeeded] = useState<{ of: string; is: StillNeeded | null | undefined }>({ of: userId, is: undefined });
   useEffect(() => {
      let live = true;
      void loadStillNeeded(userId).then((is) => live && setNeeded({ of: userId, is }));
      return () => {
         live = false;
      };
   }, [userId]);
   return needed.of === userId ? needed.is : undefined;
}
