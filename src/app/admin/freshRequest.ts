// George 2026-12-24: a loan request nobody funded within a week is no longer someone asking for a loan. It drops off the
// "Asked for a loan" list and the request counters by itself. The request is not touched: it stays in the Requests page's
// full list. Pure.

export const REQUEST_FRESH_DAYS = 7;

/** Asked in the last 7 days. A request with no readable date is not fresh. */
export function isFreshRequest(request: { created_at?: string | null }, now: number = Date.now()): boolean {
   const asked = request.created_at ? Date.parse(request.created_at) : NaN;
   return Number.isFinite(asked) && now - asked <= REQUEST_FRESH_DAYS * 86_400_000;
}
