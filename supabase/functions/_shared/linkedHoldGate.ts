// The "one new borrower per home" hold, as the booking paths see it (linkedHold.ts puts people on hold
// and lets them go). Kept apart, with no imports, so callBooking / loanAccess can use it without cycles.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

/** What the Messenger / WhatsApp booking bots say to someone on hold. Never names who holds them. */
export const HOLD_TEXT = "Not yet 🦛 We start with one borrower per home. Once the first one has repaid on time, we'll message you to book your call.";

/**
 * On hold because someone in their home was turned down for sending no papers (George 2026-12-15): there is no loan to
 * wait for, so nothing about repaying. Never names anyone and never says they were turned down.
 */
export const HOME_HOLD_TITLE = 'Not yet 🦛';
export const HOME_HOLD_BODY = 'We start with one borrower per home, and someone in your home already applied. Our team will check and message you.';
export const HOME_HOLD_TEXT = `${HOME_HOLD_TITLE} ${HOME_HOLD_BODY}`;

/** 'new' = a borrower in their home is still new (also when both reasons hold them); 'home' = only the one above. */
export type HoldKind = 'new' | 'home';

/** Which hold it is, from linked_account_alerts.hold_detail (linkedHold.ts marks the no-papers links). Pure. */
export const holdKindOf = (detail: unknown): HoldKind => {
   const links = Array.isArray(detail) ? (detail as Array<{ no_papers?: unknown } | null>) : [];
   return links.length && links.every((l) => l?.no_papers === true) ? 'home' : 'new';
};

/** The words for that hold. Pure. */
export const holdTextOf = (kind: unknown): string => (kind === 'home' ? HOME_HOLD_TEXT : HOLD_TEXT);

/** The hold they are on right now (held and not let go), or null. Fails open: a lookup error never blocks booking. */
export async function linkedHoldKind(svc: SupabaseClient, userId: string): Promise<HoldKind | null> {
   const { data, error } = await svc.from('linked_account_alerts').select('hold_at, hold_released_at, hold_detail').eq('user_id', userId).maybeSingle();
   if (error) {
      console.error('linked hold: lookup failed', userId, error.message);
      return null;
   }
   const row = data as { hold_at?: string | null; hold_released_at?: string | null; hold_detail?: unknown } | null;
   return row?.hold_at && !row.hold_released_at ? holdKindOf(row.hold_detail) : null;
}

/** On hold right now, whatever the reason. */
export const isOnLinkedHold = async (svc: SupabaseClient, userId: string): Promise<boolean> => (await linkedHoldKind(svc, userId)) !== null;
