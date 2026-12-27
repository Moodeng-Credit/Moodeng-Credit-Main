import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { type AreaPerson, isAreaTestMissing, parseAreaTest } from '@/app/admin/areaTest/areaTestModel';

/**
 * Both answers for everyone who waits for our yes or no (public.admin_area_test). It reads each person's whole checklist,
 * so it is only asked for on a tap, never by itself. null = the database does not have it yet.
 */
export async function loadAreaTest(): Promise<AreaPerson[] | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_area_test' as never, { p_limit: 40 } as never);
   if (error) {
      if (isAreaTestMissing(error)) return null;
      throw error;
   }
   return parseAreaTest(data);
}
