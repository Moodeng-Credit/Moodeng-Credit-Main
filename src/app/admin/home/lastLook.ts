// Admin → Home, "Since you last looked": from when the changes are listed. Kept in this browser only.
// Home is opened many times an hour, so a quick return is the same look: "last looked" only moves on after a break.

const KEY = 'moodeng.admin.homeLook';
export const SAME_LOOK_MS = 30 * 60_000;
const FIRST_LOOK_MS = 24 * 60 * 60_000;

export interface Look {
   /** List what changed after this moment. */
   since: number;
   /** Home was last on screen at this moment. */
   seenAt: number;
}

/** Home opens now. After a break the list starts where the last look ended; the first time ever, a day back. Pure. */
export function nextLook(last: Look | null, now: number): Look {
   if (!last) return { since: now - FIRST_LOOK_MS, seenAt: now };
   return { since: now - last.seenAt > SAME_LOOK_MS ? last.seenAt : last.since, seenAt: now };
}

export function parseLook(raw: string | null | undefined): Look | null {
   if (!raw) return null;
   try {
      const value = JSON.parse(raw) as Partial<Look> | null;
      return value && Number.isFinite(value.since) && Number.isFinite(value.seenAt) ? { since: value.since!, seenAt: value.seenAt! } : null;
   } catch {
      return null;
   }
}

const save = (look: Look) => {
   try {
      window.localStorage.setItem(KEY, JSON.stringify(look));
   } catch {
      // Blocked storage only costs "since when".
   }
};

/** Reads the last look, saves this one, and says from when to list. */
export function takeLook(now: number = Date.now()): Look {
   let last: Look | null = null;
   try {
      last = parseLook(window.localStorage.getItem(KEY));
   } catch {
      // Blocked storage: always the last day.
   }
   const look = nextLook(last, now);
   save(look);
   return look;
}

/** Home leaves the screen now: after a break, the next look lists from here. */
export function endLook(look: Look, now: number = Date.now()): void {
   save({ since: look.since, seenAt: now });
}
