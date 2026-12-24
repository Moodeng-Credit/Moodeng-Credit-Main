// Admin: the list the operator was working down when they opened a person. The person page reads it to offer
// "Back to <list>", Previous and Next, so nobody has to go back to the list to open the next person. One trail,
// the latest, kept in this browser (localStorage, so a person opened in a new tab still has it). Team only.

const KEY = 'moodeng.admin.trail';
/** A trail older than this is a different sitting; the person page then offers plain "All users". */
export const TRAIL_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** The Users list loads up to 2,000 people. */
const MAX_IDS = 2500;

export interface AdminTrail {
   /** What the list is called on screen: "Overdue", "Pre-screenings", "Search: maria". */
   label: string;
   /** Where the list lives, path and query: "/admin/users?stage=late". */
   path: string;
   /** The people on the list, in the order shown. */
   ids: string[];
   savedAt: number;
   /** How far down the list they were, to put them back there. */
   scrollY?: number;
}

export interface TrailStep {
   /** 0-based place of this person on the list. */
   index: number;
   total: number;
   prevId: string | null;
   nextId: string | null;
}

const store = (): Storage | null => {
   try {
      return typeof window === 'undefined' ? null : window.localStorage;
   } catch {
      return null;
   }
};

/** The people of a list, in order, without blanks or doubles. */
export const trailIds = (ids: ReadonlyArray<string | null | undefined>): string[] => {
   const seen = new Set<string>();
   for (const id of ids) {
      if (id && !seen.has(id)) seen.add(id);
      if (seen.size >= MAX_IDS) break;
   }
   return [...seen];
};

export function saveTrail(trail: { label: string; path: string; ids: ReadonlyArray<string | null | undefined>; scrollY?: number }, now: number = Date.now()): void {
   const ids = trailIds(trail.ids);
   const value: AdminTrail = { label: trail.label, path: trail.path, ids, savedAt: now, scrollY: trail.scrollY };
   try {
      store()?.setItem(KEY, JSON.stringify(value));
   } catch {
      // A full or blocked storage only costs the Back / Next buttons.
   }
}

/** Reads what `saveTrail` wrote; null when there is none, it is too old, or it is not ours. */
export function parseTrail(raw: string | null | undefined, now: number = Date.now()): AdminTrail | null {
   if (!raw) return null;
   try {
      const value = JSON.parse(raw) as Partial<AdminTrail> | null;
      if (!value || typeof value.label !== 'string' || typeof value.path !== 'string' || !Array.isArray(value.ids)) return null;
      if (!value.path.startsWith('/admin')) return null;
      const savedAt = Number(value.savedAt);
      if (!Number.isFinite(savedAt) || now - savedAt > TRAIL_MAX_AGE_MS) return null;
      return {
         label: value.label,
         path: value.path,
         ids: trailIds(value.ids.filter((id): id is string => typeof id === 'string')),
         savedAt,
         scrollY: typeof value.scrollY === 'number' && value.scrollY > 0 ? value.scrollY : undefined
      };
   } catch {
      return null;
   }
}

export function readTrail(now: number = Date.now()): AdminTrail | null {
   try {
      return parseTrail(store()?.getItem(KEY), now);
   } catch {
      return null;
   }
}

export function clearTrail(): void {
   try {
      store()?.removeItem(KEY);
   } catch {
      // Nothing to clear.
   }
}

/** Where this person sits on the trail. Null when they are not on it: then the page shows no Previous / Next. */
export function trailStep(trail: Pick<AdminTrail, 'ids'> | null, currentId: string | null | undefined): TrailStep | null {
   if (!trail || !currentId) return null;
   const index = trail.ids.indexOf(currentId);
   if (index < 0) return null;
   return { index, total: trail.ids.length, prevId: trail.ids[index - 1] ?? null, nextId: trail.ids[index + 1] ?? null };
}

/** The list page calls this once it has drawn: the scroll place to go back to, read once and then forgotten. */
export function takeTrailScroll(path: string, now: number = Date.now()): number | null {
   const trail = readTrail(now);
   if (!trail || trail.path !== path || !trail.scrollY) return null;
   saveTrail({ ...trail, scrollY: undefined }, trail.savedAt);
   return trail.scrollY;
}
