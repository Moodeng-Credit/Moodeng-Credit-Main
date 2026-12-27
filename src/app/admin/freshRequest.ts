// George 2026-12-24: a loan request nobody funded within a week is no longer someone asking for a loan. It drops off the
// "Asked for a loan" list and the request counters by itself. The request is not touched: it stays in the Requests page's
// full list. Pure.

export const REQUEST_FRESH_DAYS = 7;

/** Asked in the last 7 days. A request with no readable date is not fresh. */
export function isFreshRequest(request: { created_at?: string | null }, now: number = Date.now()): boolean {
   const asked = request.created_at ? Date.parse(request.created_at) : NaN;
   return Number.isFinite(asked) && now - asked <= REQUEST_FRESH_DAYS * 86_400_000;
}

/**
 * George 2026-12-27: Home and its counts are about now. Work that came in more than this many days ago is still waiting
 * for a yes or no from us, so it is never dropped: it moves from the count to the "older than a week" line, on Home and
 * on its own page alike.
 */
export const WORK_FRESH_DAYS = 7;

/** Came in during the last 7 days. Without a readable time it counts as new: something we cannot date is never put away. Pure. */
export function isFreshWork(since: string | null | undefined, now: number = Date.now()): boolean {
   const at = Date.parse(since ?? '');
   return Number.isNaN(at) || now - at <= WORK_FRESH_DAYS * 86_400_000;
}

/**
 * Splits what waits for us into this week's and older, keeping the order. A person goes by the newest thing they sent: one
 * who sent something this week is not old work, and never stands in both. Pure.
 */
export function splitByAge<T extends { id: string; userId?: string | null; waitingSince?: string | null }>(
   items: readonly T[],
   now: number = Date.now()
): { recent: T[]; older: T[] } {
   const whose = (item: T) => item.userId ?? item.id;
   const fresh = new Set(items.filter((item) => isFreshWork(item.waitingSince, now)).map(whose));
   return { recent: items.filter((item) => fresh.has(whose(item))), older: items.filter((item) => !fresh.has(whose(item))) };
}
