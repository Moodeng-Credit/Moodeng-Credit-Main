// Admin → Stuck people: one read of public.admin_stuck_now for its page (public.admin_stuck_page, kept for the next look; without
// the facts behind the line of dots on an older database), and until it is here the last one kept (public.admin_stuck_saved); the same answers for only the people somebody
// asks about (public.admin_people_standing for the menu, public.admin_stuck_person for the person page); the dots of
// one person, or of who came without (public.admin_people_paths); and the update to one person (the person-update function).
import {
   type Checklist,
   isChecklistMissing,
   isListMissing,
   isNowMissing,
   isPageMissing,
   isPathsMissing,
   isPersonMissing,
   isStandingMissing,
   parseChecklist,
   type PathFacts,
   type Paths,
   type Standing,
   type StuckFacts,
   stuckRows
} from '@/app/admin/stuck/stuckModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** on = false: the database does not have the list yet. */
export type StuckLoad = { on: true; facts: StuckFacts[]; at: number } | { on: false };

/** People who joined in the last so many days, and anyone older with something open (a request, a loan form, a call). */
export const STUCK_DAYS = 45;
const KEEP_MS = 60_000;
/**
 * For screens that only borrow a few words about somebody (the menu, the paper queues, the person page). They read again on
 * every change: a copy this old is good enough for them.
 */
export const OLD_LIST_OK_MS = 10 * 60_000;

let kept: { at: number; load: Promise<StuckLoad>; here: StuckLoad | null } | null = null;

/** When we last decided on somebody here or wrote to them: an answer from before that is not new enough. */
let changedAt = 0;
/** The database gives an answer of up to 20 seconds ago to whoever does not ask for a new one. More, for a slow save. */
const CHANGED_MS = 60_000;

async function read(fresh: boolean): Promise<StuckLoad> {
   const p_fresh = fresh || Date.now() - changedAt < CHANGED_MS;
   const now = await getSupabaseBrowserClient().rpc('admin_stuck_now' as never, { p_fresh } as never);
   if (!now.error) {
      const people = (now.data as { people?: unknown } | null)?.people;
      if (!Array.isArray(people)) throw new Error('The database sent no list.');
      return { on: true, facts: people as StuckFacts[], at: Date.now() };
   }
   if (!isNowMissing(now.error)) throw now.error;
   // An older database.
   const ask = (fn: string) => getSupabaseBrowserClient().rpc(fn as never, { p_days: STUCK_DAYS } as never);
   const whole = await ask('admin_stuck_page');
   const { data, error } = whole.error && isPageMissing(whole.error) ? await ask('admin_stuck_people') : whole;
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
   const load = read(fresh);
   const mine: NonNullable<typeof kept> = { at: Date.now(), load, here: null };
   kept = mine;
   load.then(
      (list) => {
         mine.here = list;
      },
      () => {
         if (kept === mine) kept = null;
      }
   );
   return load;
}

// ── A few people, not the whole list ──

/** The list, when a good enough copy is here already. One that still loads is not waited for: asking about a few is quicker. */
const listHere = (): Extract<StuckLoad, { on: true }> | null =>
   kept?.here?.on && Date.now() - kept.at < OLD_LIST_OK_MS ? kept.here : null;

type Kept<T> = Map<string, { at: number; load: Promise<T> }>;
type Standings = ReadonlyMap<string, Standing>;
const keptStandings: Kept<Standings | null> = new Map();
const keptPersons: Kept<StuckLoad> = new Map();

/** Keeps one answer under each of these people. A failed read is never kept. */
function keep<T>(copies: Kept<T>, ids: readonly string[], load: Promise<T>): Promise<T> {
   const mine = { at: Date.now(), load };
   ids.forEach((id) => copies.set(id, mine));
   load.catch(() => ids.forEach((id) => copies.get(id) === mine && copies.delete(id)));
   return load;
}
const dropOld = <T>(copies: Kept<T>): void => copies.forEach((copy, id) => Date.now() - copy.at >= OLD_LIST_OK_MS && copies.delete(id));

/** The most people the database takes in one call. */
const STANDINGS_AT_ONCE = 400;

async function readStandings(ids: readonly string[]): Promise<Standings | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_people_standing' as never, { p_users: ids } as never);
   if (error) {
      if (isStandingMissing(error)) return null;
      throw error;
   }
   if (!Array.isArray(data)) throw new Error('The database sent no list.');
   return new Map((data as Array<Standing & { user_id: string }>).map((row) => [row.user_id, row]));
}

/**
 * Where these people stand; who is not in the answer is not on the list. Each person is asked about once in 10 minutes.
 * null = the database has neither this nor the list yet.
 */
export async function loadStandings(userIds: readonly string[]): Promise<Standings | null> {
   const ofList = (list: StuckLoad) => (list.on ? new Map<string, Standing>(list.facts.map((f) => [f.user_id, f])) : null);
   const list = listHere();
   if (list) return ofList(list);
   dropOld(keptStandings);
   const people = new Set(userIds);
   const ask = [...people].filter((id) => !keptStandings.has(id));
   for (let i = 0; i < ask.length; i += STANDINGS_AT_ONCE) {
      const ids = ask.slice(i, i + STANDINGS_AT_ONCE);
      void keep(keptStandings, ids, readStandings(ids));
   }
   const got = await Promise.all(new Set([...people].flatMap((id) => keptStandings.get(id)?.load ?? [])));
   if (got.includes(null)) {
      // An older database: the whole list has the same answers.
      keptStandings.clear();
      return ofList(await loadStuckPeople(false, OLD_LIST_OK_MS));
   }
   return new Map(got.flatMap((part) => [...(part ?? [])]).filter(([id]) => people.has(id)));
}

async function readPerson(userId: string): Promise<StuckLoad> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_stuck_person' as never, { p_user: userId } as never);
   if (error) {
      // An older database: the whole list has them too.
      if (isPersonMissing(error)) return loadStuckPeople(false, OLD_LIST_OK_MS);
      throw error;
   }
   const row = data as StuckFacts | null;
   if (row && row.user_id !== userId) throw new Error('The database sent somebody else.');
   return { on: true, facts: row ? [row] : [], at: Date.now() };
}

/**
 * One person, in the shape of the list: no row = they are not on it. `fresh` = something was decided about them just now:
 * every copy goes, so that no other screen shows them where they were.
 */
export function loadStuckPerson(userId: string, fresh = false): Promise<StuckLoad> {
   if (fresh) forgetStuckPeople();
   const list = listHere();
   if (list) return Promise.resolve(list);
   dropOld(keptPersons);
   return keptPersons.get(userId)?.load ?? keep(keptPersons, [userId], readPerson(userId));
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

/** People asked for in one call. Few, so that the ones on top have their dots after a second or two. */
const PATHS_AT_ONCE = 15;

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

/** Calls for dots at the same moment. More at once made each of them slower, and the database serves borrowers too. */
const PATHS_CALLS = 2;

/**
 * The list, and the dots of everyone on the page as far as they are here. `waiting` = still on their way, `failed` = could
 * not be read. Both empty = everybody's dots are here: only then is there an order or a count made from them.
 */
export type StuckAll =
   | {
        on: true;
        facts: StuckFacts[];
        at: number;
        paths: Paths;
        waiting: ReadonlySet<string>;
        failed: ReadonlySet<string>;
        /** Only on the last answer the database kept: when it was made. The new one is on its way. */
        savedAt?: number;
     }
   | { on: false };
type StuckOn = Extract<StuckLoad, { on: true }>;
export type StuckWatch = {
   /** Who this list puts on the screen, the first on top: their dots are asked for first. Asked again before every call. */
   onScreen: (list: StuckOn) => readonly string[];
   /** The last answer the database kept, if it is here first; the list as soon as it is here, then again with every part of the dots. */
   onPart: (part: Extract<StuckAll, { on: true }>) => void;
};
type Part = Extract<StuckAll, { on: true }>;
type Run = { from: Promise<StuckLoad>; load: Promise<StuckAll>; part: Part | null; saved: Part | null; watch: StuckWatch | null };
let keptAll: Run | null = null;

const pathsIn = (facts: readonly StuckFacts[]): Paths => Object.fromEntries(facts.flatMap((f) => (f.path ? [[f.user_id, f.path]] : [])));

/**
 * The last answer the database kept, with who was decided on since read again there. Only for the screen while the new one is
 * on its way: it never counts as the list, so no other page, no menu count and no Refresh gets it. null = there is none.
 */
async function readSaved(): Promise<Part | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_stuck_saved' as never);
   const got = data as { age_s?: number; people?: StuckFacts[] } | null;
   if (error || !Array.isArray(got?.people) || !got.people.length || !Number.isFinite(got.age_s)) return null;
   const at = Date.now();
   const paths = pathsIn(got.people);
   const failed = new Set(stuckRows(got.people, at).flatMap((r) => (paths[r.userId] ? [] : [r.userId])));
   return { on: true, facts: got.people, at, paths, waiting: new Set(), failed, savedAt: at - Number(got.age_s) * 1000 };
}

async function readDots(list: StuckOn, run: Run): Promise<StuckAll> {
   // Only who is on the page: somebody named apart (looks like a no, no answer for a day) has no dots there.
   let paths = pathsIn(list.facts);
   // The list brought most of them along, or all.
   const waiting = new Set(stuckRows(list.facts, list.at).flatMap((r) => (paths[r.userId] ? [] : [r.userId])));
   const notAsked = new Set(waiting);
   const failed = new Set<string>();
   const tell = () => {
      run.part = { ...list, paths, waiting: new Set(waiting), failed: new Set(failed) };
      run.watch?.onPart(run.part);
      return run.part;
   };
   const readOn = async () => {
      while (notAsked.size) {
         const first = (run.watch?.onScreen(list) ?? []).filter((id) => notAsked.has(id));
         const ids = [...new Set([...first, ...notAsked])].slice(0, PATHS_AT_ONCE);
         ids.forEach((id) => notAsked.delete(id));
         const got = await loadPaths(ids).catch((err: unknown) => {
            console.error('Stuck people: some dots could not be read', err);
            return null;
         });
         if (got) paths = { ...paths, ...got };
         else ids.forEach((id) => failed.add(id));
         ids.forEach((id) => waiting.delete(id));
         tell();
      }
   };
   tell();
   await Promise.all(Array.from({ length: PATHS_CALLS }, readOn));
   return tell();
}

/**
 * The list with everybody's dots, kept as long as the list it belongs to. Dots that did not come with the list are asked for
 * after it, and `watch` hears of both on the way. The dots failing never loses the list.
 */
export function loadStuckAll(fresh = false, watch: StuckWatch | null = null): Promise<StuckAll> {
   const from = loadStuckPeople(fresh);
   if (keptAll?.from === from) {
      // Back on the page while it still loads: what is here already, and then the rest.
      if (watch) {
         keptAll.watch = watch;
         const here = keptAll.part ?? keptAll.saved;
         if (here) watch.onPart(here);
      }
      return keptAll.load;
   }
   const run: Run = { from, load: from.then((list) => (list.on ? readDots(list, run) : list)), part: null, saved: null, watch };
   keptAll = run;
   // Refresh keeps what is on the screen, which is newer.
   if (watch && !fresh)
      readSaved().then(
         (saved) => {
            if (!saved || run.part) return;
            run.saved = saved;
            run.watch?.onPart(saved);
         },
         () => undefined
      );
   run.load.then(
      // With dots missing it is not kept: the next look tries again.
      (all) => {
         if (all.on && all.failed.size && keptAll === run) keptAll = null;
      },
      () => {
         if (keptAll === run) keptAll = null;
      }
   );
   return run.load;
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
/** Sends it, once in 12 hours. Their dots are read again after: they say when we told them last. */
export async function sendUpdate(userId: string, step: string, text: string): Promise<UpdateSent> {
   const sent = await askUpdate<UpdateSent>({ action: 'send', userId, step, text });
   changedAt = Date.now();
   keptAll = null;
   const list = kept?.here;
   if (kept && list?.on) {
      const here = { ...list, facts: list.facts.map((f) => (f.user_id === userId ? { ...f, path: null } : f)) };
      kept = { ...kept, load: Promise.resolve(here), here };
   }
   return sent;
}

/** Somebody was just decided on here: the next look reads again, however new the copy is. */
export const forgetStuckPeople = () => {
   changedAt = Date.now();
   kept = null;
   keptAll = null;
   keptStandings.clear();
   keptPersons.clear();
};
