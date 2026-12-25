// Admin → Stuck people: one read of public.admin_stuck_people, shared by the page, the Home panel and the person page.
import { type Checklist, isChecklistMissing, isListMissing, parseChecklist, type StuckFacts } from '@/app/admin/stuck/stuckModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** on = false: the database does not have the list yet. */
export type StuckLoad = { on: true; facts: StuckFacts[]; at: number } | { on: false };

/** People who joined in the last so many days, and anyone older with something open (a request, a loan form, a call). */
export const STUCK_DAYS = 45;
const KEEP_MS = 60_000;

let kept: { at: number; load: Promise<StuckLoad> } | null = null;

async function read(): Promise<StuckLoad> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_stuck_people' as never, { p_days: STUCK_DAYS } as never);
   if (error) {
      if (isListMissing(error)) return { on: false };
      throw error;
   }
   // Anything but a list is a fault: it must not read as "nobody is stuck".
   if (!Array.isArray(data)) throw new Error('The database sent no list.');
   return { on: true, facts: data as StuckFacts[], at: Date.now() };
}

/**
 * The list. Three places on the admin show it, so one answer is kept for a minute: opening a person from the page
 * does not read it again. `fresh` = the Refresh button. A failed read is never kept.
 */
export function loadStuckPeople(fresh = false): Promise<StuckLoad> {
   if (!fresh && kept && Date.now() - kept.at < KEEP_MS) return kept.load;
   const load = read();
   const mine = { at: Date.now(), load };
   kept = mine;
   load.catch(() => {
      if (kept === mine) kept = null;
   });
   return load;
}

/** One person's checklist (public.admin_person_checklist). null = the database does not have it yet, or there is nothing to list. */
export async function loadChecklist(userId: string): Promise<Checklist | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_person_checklist' as never, { p_user: userId } as never);
   if (error) {
      if (isChecklistMissing(error)) return null;
      throw error;
   }
   return parseChecklist(data);
}

/** Tests only. */
export const forgetStuckPeople = () => {
   kept = null;
};
