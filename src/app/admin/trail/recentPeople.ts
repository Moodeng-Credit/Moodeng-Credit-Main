// Admin: the people this operator opened last, newest first. Most of the day is the same two dozen people, so the
// search box and Home offer them without typing. Kept in this browser only: a name and an id, nothing else. Team only.

const KEY = 'moodeng.admin.recentPeople';
export const RECENT_PEOPLE_MAX = 12;

export interface RecentPerson {
   id: string;
   name: string;
   at: number;
}

const store = (): Storage | null => {
   try {
      return typeof window === 'undefined' ? null : window.localStorage;
   } catch {
      return null;
   }
};

/** The list after opening `person`: they go first, once, and the list stays short. */
export function withRecentPerson(list: readonly RecentPerson[], person: { id: string; name: string }, now: number = Date.now()): RecentPerson[] {
   const name = person.name.trim();
   const kept = list.filter((entry) => entry.id !== person.id);
   const old = list.find((entry) => entry.id === person.id);
   return [{ id: person.id, name: name || old?.name || 'Unknown borrower', at: now }, ...kept].slice(0, RECENT_PEOPLE_MAX);
}

export function parseRecentPeople(raw: string | null | undefined): RecentPerson[] {
   if (!raw) return [];
   try {
      const value = JSON.parse(raw) as unknown;
      if (!Array.isArray(value)) return [];
      return value
         .filter((entry): entry is RecentPerson => !!entry && typeof entry.id === 'string' && typeof entry.name === 'string' && Number.isFinite(Number(entry.at)))
         .map((entry) => ({ id: entry.id, name: entry.name, at: Number(entry.at) }))
         .slice(0, RECENT_PEOPLE_MAX);
   } catch {
      return [];
   }
}

export function readRecentPeople(): RecentPerson[] {
   try {
      return parseRecentPeople(store()?.getItem(KEY));
   } catch {
      return [];
   }
}

/** The person page calls this when it knows who it is showing. */
export function noteRecentPerson(person: { id: string; name: string }, now: number = Date.now()): void {
   try {
      const storage = store();
      if (!storage || !person.id) return;
      storage.setItem(KEY, JSON.stringify(withRecentPerson(parseRecentPeople(storage.getItem(KEY)), person, now)));
   } catch {
      // A full or blocked storage only costs the "recent" list.
   }
}
