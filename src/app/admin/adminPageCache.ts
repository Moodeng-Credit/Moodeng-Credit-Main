// Admin: what the panel loaded last, kept in memory while this browser tab stays open. Opening a person leaves the
// panel (their page is its own route), and coming back used to start again from "Checking admin access" and an empty
// list. Now the lists it had are shown at once and read again quietly. Memory only: a reload or closing the tab
// forgets everything, and a different signed-in person never sees someone else's copy. Team only.

let owner: string | null = null;
const kept = new Map<string, unknown>();

/** Call first with who is signed in: a different person starts with nothing. */
export function openPageCache(userId: string | null | undefined): void {
   const next = userId ?? null;
   if (next === owner) return;
   owner = next;
   kept.clear();
}

/** What was kept under this name, or undefined. */
export function recall<T>(name: string): T | undefined {
   return kept.get(name) as T | undefined;
}

/** Keep a value for the next time the panel opens. Returns it, so it can wrap a setter's argument. */
export function remember<T>(name: string, value: T): T {
   if (owner) kept.set(name, value);
   return value;
}

export function forget(name: string): void {
   kept.delete(name);
}
