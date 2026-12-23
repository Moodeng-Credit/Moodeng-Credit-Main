import { replaceEqualDeep } from '@tanstack/react-query';

// A fetch that brings back exactly what we already have keeps the old object, so screens don't redraw for nothing
// (start-up reads the profile several times, the pay page polls the loans). Only for a minute: "late", "due soon"
// and the like are worked out when a screen gets a new object, so after that the new one goes in even if equal.
export const KEEP_EQUAL_MS = 60_000;

const acceptedAt = new WeakMap<object, number>();

/** `previous` when `next` is deep-equal to it and it came in under a minute ago; `next` otherwise. */
export function keepRecentEqual<T extends object>(previous: T | null | undefined, next: T): T {
   const now = Date.now();
   if (previous) {
      const at = acceptedAt.get(previous);
      const isRecent = at !== undefined && now >= at && now - at < KEEP_EQUAL_MS;
      if (isRecent && replaceEqualDeep(previous, next) === previous) return previous;
   }
   acceptedAt.set(next, now);
   return next;
}
