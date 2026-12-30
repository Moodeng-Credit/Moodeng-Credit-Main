import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { type WebPayPapers, webPayRead, type WebPayRead } from '../../../../supabase/functions/_shared/webPayRead';

// What each "Web Pay" payment in somebody's GCash history was (webPayRead.ts): traced to a name in another paper of theirs, or
// not. Worked out when the page asks, from everything they sent. For the team only; it decides nothing.

/** Null = no Web Pay in anything they sent. Throws when it can't be read: that is "not checked", never "nothing found". */
export async function loadWebPay(userId: string): Promise<WebPayRead | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_web_pay_papers' as never, { p_user: userId } as never);
   if (error) throw new Error((error as { message: string }).message);
   const got = data as unknown as Partial<WebPayPapers> | null;
   if (!Array.isArray(got?.papers)) throw new Error('admin_web_pay_papers: no answer');
   return webPayRead({
      papers: got.papers,
      merchants: got.merchants ?? [],
      name: got.name ?? null,
      betting: got.betting === true
   });
}
