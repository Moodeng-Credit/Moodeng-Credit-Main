// Shared by the people charts (sign-up steps, loan requests, calls): whose accounts count, which day something falls
// on, and how to say a number. Days are Bangkok days, like the rest of the admin. Pure: no I/O, no clock.

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
const BANGKOK_MS = 7 * HOUR_MS;

/** Our own team's accounts (first 8 characters of the id), the same three repaymentModel.ts leaves out. */
const TEAM_ACCOUNTS = new Set(['56c16e1c', '57c83280', '866534c9']);

/** A real borrower's account: not a test one and not ours. */
export const isRealAccount = (id: string | null | undefined, isTest: boolean | null | undefined): id is string =>
   Boolean(id) && !isTest && !TEAM_ACCOUNTS.has((id as string).slice(0, 8));

/** Milliseconds, or NaN when there is no readable date. */
export const timeOf = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : NaN);

/** The Bangkok day a moment falls on, as a whole number, so days can be counted. */
export const dayIndex = (ms: number): number => Math.floor((ms + BANGKOK_MS) / DAY_MS);

/** When that Bangkok day starts. */
export const dayStartMs = (index: number): number => index * DAY_MS - BANGKOK_MS;

/** "Dec 5" */
export const dayLabel = (index: number): string =>
   new Date(index * DAY_MS).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The middle value, or null with nothing to go by. */
export const median = (values: readonly number[]): number | null => {
   if (!values.length) return null;
   const sorted = [...values].sort((a, b) => a - b);
   const mid = Math.floor(sorted.length / 2);
   return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** "35 min" / "5 hours" / "2 days" */
export const durationText = (ms: number): string => {
   const minutes = Math.max(1, Math.round(ms / 60_000));
   if (minutes < 90) return `${minutes} min`;
   const hours = Math.round(ms / HOUR_MS);
   return hours < 48 ? `${hours} hours` : `${Math.round(ms / DAY_MS)} days`;
};

export const plural = (n: number, word: string): string => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

/** "42%", or a dash when there is nothing to divide by. */
export const percent = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–');

/** What a person's last call left behind on their account. */
export interface CallStamps {
   video_call_starts_at: string | null;
   video_call_outcome: string | null;
   video_call_joined_at: string | null;
   video_call_arrived_at: string | null;
}

/**
 * Did they come to their call? The team's mark goes first. Many calls that end in a "no" are never marked, so without a
 * mark it goes by Zoom: they were in the call or in its waiting room, no more than an hour before it started.
 */
export const cameToCall = (u: CallStamps): boolean => {
   if (u.video_call_outcome) return u.video_call_outcome === 'attended';
   const start = timeOf(u.video_call_starts_at);
   return [u.video_call_joined_at, u.video_call_arrived_at].some((stamp) => {
      const seen = timeOf(stamp);
      return Number.isFinite(seen) && Number.isFinite(start) && seen >= start - HOUR_MS;
   });
};
