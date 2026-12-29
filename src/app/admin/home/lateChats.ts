import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Home, the late people: when a person of the team last typed to them in the Page inbox, and when they were last
// in touch with us. Only the times: what was said stays in Messenger. A chat in the inbox is not saved in the admin by
// itself, so without this Home would ask to write to somebody Emma wrote to an hour ago.

export interface LateChat {
   /** A person of the team typed to them. Meta tells us this since 2026-12-27: null can also mean "before that day". */
   typedAt: string | null;
   /** Their own last message to us, or the last button they tapped. */
   wroteAt: string | null;
}

type Row = { user_id: string | null; team_typed_at: string | null; last_seen_at: string | null };

const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b);

/** One line a person, also for somebody with two chats: the newest time of each. Pure. */
export function readChats(rows: readonly Row[]): Map<string, LateChat> {
   const chats = new Map<string, LateChat>();
   for (const row of rows) {
      if (!row.user_id) continue;
      const known = chats.get(row.user_id);
      chats.set(row.user_id, {
         typedAt: later(known?.typedAt ?? null, row.team_typed_at),
         wroteAt: later(known?.wroteAt ?? null, row.last_seen_at)
      });
   }
   return chats;
}

/** Throws when it cannot be read: not knowing is not "nobody wrote". */
export async function loadLateChats(userIds: readonly string[]): Promise<Map<string, LateChat>> {
   if (!userIds.length) return new Map();
   const { data, error } = await getSupabaseBrowserClient()
      .from('messenger_contacts')
      .select('user_id,team_typed_at,last_seen_at')
      .in('user_id', [...userIds])
      .limit(1000);
   if (error) throw new Error(error.message);
   return readChats((data ?? []) as unknown as Row[]);
}
