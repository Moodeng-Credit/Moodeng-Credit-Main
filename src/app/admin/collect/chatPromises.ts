import { shortDay } from '@/app/admin/charts/chartModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Home and Collect: what somebody with an open loan wrote to us on Messenger about paying it back. A reader on the
// server finds it by itself (supabase/functions/_shared/chatPromises.ts). It is only what they said: no loan is paid by it.

export type SaidKind = 'will_pay' | 'cant_yet' | 'says_paid';
const KINDS: readonly SaidKind[] = ['will_pay', 'cant_yet', 'says_paid'];

export interface ChatPromise {
   kind: SaidKind;
   /** The day they will pay, yyyy-mm-dd. Null = they did not say one. */
   day: string | null;
   /** Their own words. */
   words: string;
   saidAt: string;
}

/** Rows as a list by loan. A row that is not understood is left out. Pure. */
export function readChatPromises(rows: unknown): Map<string, ChatPromise> {
   const said = new Map<string, ChatPromise>();
   for (const row of (Array.isArray(rows) ? rows : []) as Array<Record<string, unknown> | null>) {
      const kind = KINDS.find((option) => option === row?.kind);
      if (!row || !kind || typeof row.loan_id !== 'string' || typeof row.said_at !== 'string' || Number.isNaN(Date.parse(row.said_at)))
         continue;
      const day = typeof row.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.day) ? row.day : null;
      said.set(row.loan_id, {
         kind,
         day: kind === 'will_pay' ? day : null,
         words: typeof row.words === 'string' ? row.words : '',
         saidAt: row.said_at
      });
   }
   return said;
}

/** By loan. Throws when it cannot be read: not knowing is not "they said nothing". */
export async function loadChatPromises(): Promise<Map<string, ChatPromise>> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_chat_promises');
   // The database does not have it yet: nothing was ever saved.
   if (error?.code === 'PGRST202') return new Map();
   if (error) throw new Error(error.message);
   return readChatPromises(data);
}

/** "Said on Messenger: will pay today", and when that day is over: "Promised 28 Dec, not paid". `day` = the day that counts. */
export function saidWords(said: Pick<ChatPromise, 'kind'>, day: string | null, today: string): string {
   if (said.kind === 'says_paid') return 'Says on Messenger: already paid. Check it';
   if (said.kind === 'cant_yet') return 'Said on Messenger: can’t pay yet';
   if (!day) return 'Said on Messenger: will pay, no day';
   if (day < today) return `Promised ${shortDay(day)}, not paid`;
   return `Said on Messenger: will pay ${day === today ? 'today' : shortDay(day)}`;
}
