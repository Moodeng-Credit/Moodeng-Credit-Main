// The "one new borrower per home" hold, as the booking paths see it (linkedHold.ts puts people on hold
// and lets them go). Kept apart, with no imports, so callBooking / loanAccess can use it without cycles.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

/** What the Messenger / WhatsApp booking bots say to someone on hold. Never names who holds them. */
export const HOLD_TEXT =
   "Not yet 🦛 We start with one borrower per home. Once the first one has repaid on time, we'll message you to book your call.";

/** On hold right now (held and not let go). Fails open: a lookup error never blocks booking. */
export async function isOnLinkedHold(svc: SupabaseClient, userId: string): Promise<boolean> {
   const { data, error } = await svc.from('linked_account_alerts').select('hold_at, hold_released_at').eq('user_id', userId).maybeSingle();
   if (error) {
      console.error('linked hold: lookup failed', userId, error.message);
      return false;
   }
   const row = data as { hold_at?: string | null; hold_released_at?: string | null } | null;
   return !!row?.hold_at && !row.hold_released_at;
}
