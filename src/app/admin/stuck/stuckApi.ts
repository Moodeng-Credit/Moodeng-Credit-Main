// Admin → Stuck people: one read of public.admin_stuck_people, shared by the page, the Home panel and the person page;
// the facts behind the line of dots (public.admin_people_paths); and the update to one person (the person-update function).
import {
   type Checklist,
   isChecklistMissing,
   isListMissing,
   isPathsMissing,
   LIST_DAYS,
   onList,
   parseChecklist,
   type PathFacts,
   type Paths,
   type StuckFacts
} from '@/app/admin/stuck/stuckModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** on = false: the database does not have the list yet. */
export type StuckLoad = { on: true; facts: StuckFacts[]; at: number } | { on: false };

/** People who joined in the last so many days, and anyone older with something open (a request, a loan form, a call). */
export const STUCK_DAYS = 45;
const KEEP_MS = 60_000;
/**
 * For screens that only borrow a few words from the list (the paper queues, the person page). The list takes the
 * database over 3 seconds, and those screens read again on every change: a copy this old is good enough for them.
 */
export const OLD_LIST_OK_MS = 10 * 60_000;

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
 * does not read it again. `fresh` = the Refresh button. `keepFor` = how old a copy may be. A failed read is never kept.
 */
export function loadStuckPeople(fresh = false, keepFor = KEEP_MS): Promise<StuckLoad> {
   if (!fresh && kept && Date.now() - kept.at < keepFor) return kept.load;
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

/** People asked for in one call. A few calls side by side answer sooner than one long one. */
const PATHS_AT_ONCE = 25;

/** The facts behind the dots of these people. null = the database does not have them yet. */
export async function loadPaths(userIds: readonly string[]): Promise<Paths | null> {
   const parts = Array.from({ length: Math.ceil(userIds.length / PATHS_AT_ONCE) }, (_, i) =>
      userIds.slice(i * PATHS_AT_ONCE, (i + 1) * PATHS_AT_ONCE)
   );
   const got = await Promise.all(
      parts.map(async (ids) => {
         const { data, error } = await getSupabaseBrowserClient().rpc('admin_people_paths' as never, { p_users: ids } as never);
         if (error) {
            if (isPathsMissing(error)) return null;
            throw error;
         }
         return (Array.isArray(data) ? data : []) as PathFacts[];
      })
   );
   if (got.includes(null)) return null;
   return Object.fromEntries(got.flatMap((part) => part ?? []).map((f) => [f.user_id, f]));
}

/** The list with the dots of everyone on it (the last 7 days). `paths` = null: the list is here, the dots are not. */
export type StuckAll = { on: true; facts: StuckFacts[]; at: number; paths: Paths | null } | { on: false };
let keptAll: { from: Promise<StuckLoad>; load: Promise<StuckAll> } | null = null;

/** Kept as long as the list it belongs to. The dots failing never loses the list. */
export function loadStuckAll(fresh = false): Promise<StuckAll> {
   const from = loadStuckPeople(fresh);
   if (keptAll?.from === from) return keptAll.load;
   const load = from.then(async (list): Promise<StuckAll> => {
      if (!list.on) return list;
      const ids = list.facts.filter((f) => onList(f, list.at)).map((f) => f.user_id);
      const paths = await loadPaths(ids).catch((err: unknown) => {
         console.error(`Stuck people: no dots for the last ${LIST_DAYS} days`, err);
         return null;
      });
      return { ...list, paths };
   });
   const mine = { from, load };
   keptAll = mine;
   load.then(
      // Without the dots it is not kept: the next look tries again.
      (all) => {
         if (all.on && !all.paths && keptAll === mine) keptAll = null;
      },
      () => {
         if (keptAll === mine) keptAll = null;
      }
   );
   return load;
}

// ── The update to one person ──

export type UpdateDraft =
   | { ok: true; step: string; text: string; button: string | null; ways: string[]; messenger_closed_hours: number | null }
   | { ok: false; reason: string; papers?: string[] };
export type UpdateSent = { ok: true; ways: string[] } | { ok: false; reason: string; words?: string; papers?: string[] };

async function askUpdate<T>(body: Record<string, unknown>): Promise<T> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('person-update', { body });
   if (error) {
      const said = await (error as { context?: Response }).context?.json?.().catch(() => null);
      throw new Error((said as { error?: string } | null)?.error ?? (error as Error).message);
   }
   return data as T;
}
/** The words and the ways. Nothing is sent. */
export const draftUpdate = (userId: string) => askUpdate<UpdateDraft>({ action: 'draft', userId });
/** Sends it, once in 12 hours. The dots are read again after. */
export async function sendUpdate(userId: string, step: string, text: string): Promise<UpdateSent> {
   const sent = await askUpdate<UpdateSent>({ action: 'send', userId, step, text });
   keptAll = null;
   return sent;
}

/** Somebody was just decided on here: the next look reads the list again, however new the copy is. */
export const forgetStuckPeople = () => {
   kept = null;
   keptAll = null;
};
