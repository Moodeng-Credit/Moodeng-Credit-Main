import type { ApplicationFilmName } from '@/components/waiting/applicationFilms';

// The clock beside Moodeng between booking and the call (George, 2026-12-29): the time on their own phone, and a gold
// mark where the hour hand will be when the call starts. Nothing on it is made up. The pure part.

const HOUR_MS = 3_600_000;
/** The last hour before the call: "I'll be there" is open then (ConnectStep CONFIRM_OPENS_MS). */
const SOON_MS = 65 * 60_000;

export type CallClock = {
   /** Degrees from the top. */
   hour: number;
   minute: number;
   /** Where the hour hand is when the call starts. null = more than one round away, so the clock can't show it. */
   mark: number | null;
   film: Extract<ApplicationFilmName, 'clockFar' | 'clockNear' | 'clockSoon'>;
};

const hourAngle = (at: Date) => ((at.getHours() % 12) + at.getMinutes() / 60) * 30;

/** `startsMs` NaN = the time is not known (yet). Pure. */
export function callClock(startsMs: number, now: number): CallClock {
   const at = new Date(now);
   const left = startsMs - now;
   const near = left > 0 && left < 12 * HOUR_MS;
   return {
      hour: hourAngle(at),
      minute: at.getMinutes() * 6,
      mark: near ? hourAngle(new Date(startsMs)) : null,
      film: !near ? 'clockFar' : left <= SOON_MS ? 'clockSoon' : 'clockNear'
   };
}
