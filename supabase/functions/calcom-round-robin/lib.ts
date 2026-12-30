// Pure helpers for the free round-robin booking service, split out so they're unit-testable
// without the network/edge-runtime. The edge function reads each host's open slots from the
// Cal.com API and uses these to present ONE combined, anonymous "Moodeng team" time list and to
// decide which host to book — no paid Teams round-robin, no host shown to the borrower.

// Union of every host's available start times: unique, sorted ascending. Slots are ISO strings
// with an offset (e.g. 2026-09-22T19:00:00.000+07:00); we de-dupe by the actual instant so two
// hosts free at the same moment collapse to one entry regardless of string formatting.
export const mergeSlots = (perHost: string[][]): string[] => {
   const byInstant = new Map<number, string>();
   for (const slots of perHost) {
      for (const s of slots) {
         const t = Date.parse(s);
         if (!Number.isNaN(t) && !byInstant.has(t)) byInstant.set(t, s);
      }
   }
   return [...byInstant.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s);
};

// Which hosts have `start` open, compared by instant (not string) so a re-fetch's formatting can't
// cause a false miss.
export const hostsFreeAt = (start: string, perHost: Record<string, string[]>): string[] => {
   const t = Date.parse(start);
   return Object.entries(perHost)
      .filter(([, slots]) => slots.some((s) => Date.parse(s) === t))
      .map(([id]) => id);
};

// Deterministic pick from the free hosts, seeded by borrower + slot so the spread is even across
// borrowers but stable for a given borrower/slot (no flip-flop on retry). Returns the hosts in the
// order to try — preferred first, then the rest as fallbacks if the first booking races and loses.
export const orderHostsToTry = (freeHosts: string[], seed: string): string[] => {
   if (freeHosts.length <= 1) return [...freeHosts];
   let hash = 0;
   for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
   const start = hash % freeHosts.length;
   return freeHosts.map((_, i) => freeHosts[(start + i) % freeHosts.length]);
};

// Everyone on the team who isn't hosting joins as a Cal.com guest, so the invite (with the join
// link) lands on every cofounder's calendar — not just the round-robin host's. Case-insensitive
// de-dupe; never the host themself or the borrower.
export const teamGuests = (hostId: string, emailsByHost: Record<string, string | null>, attendeeEmail: string): string[] => {
   const skip = new Set([attendeeEmail.toLowerCase(), (emailsByHost[hostId] ?? '').toLowerCase()]);
   const out: string[] = [];
   for (const [id, email] of Object.entries(emailsByHost)) {
      const e = email?.trim().toLowerCase();
      if (id === hostId || !e || skip.has(e)) continue;
      skip.add(e);
      out.push(e);
   }
   return out;
};

// Soonest-first slot offer. Only times in the next 23 hours (George 2026-11-16; was 48h): Messenger
// allows free messages for 24h after the borrower's last message, which is the verify code just
// before booking, so the 1h ✅ ask always reaches a call booked inside that window. A call booked
// 34h ahead on 2026-11-16 got no ✅ ask and nobody came. Fewer than `minCount` times in 23h → the
// next 48h; still too few → the full list, so a quiet stretch never leaves a borrower with nothing.
export const SOON_WINDOW_HOURS = 23;

// A host pinned for a borrower (referred borrowers → Emma) but away most of the next 2 days
// (call_blocks) would push them days out: on 2026-11-20 every referred borrower got Tuesday while
// Emma was off Sat–Mon and George was free. Away ≥ 24h of the next 48h → offer every host instead.
// Also away ≥ 12h of the next 24h: only times in the next 23h are offered, so at 00:00 BKK on
// 2026-11-23 (Emma back 24h later) the Emma page showed no times at all while George was free.
export const pinnedHostAway = (blocks: Array<{ start: string; end: string }>, now: number): boolean =>
   awayFor(blocks, now, 48) >= 24 * 3600000 || awayFor(blocks, now, 24) >= 12 * 3600000;
const awayFor = (blocks: Array<{ start: string; end: string }>, now: number, windowHours: number): number => {
   const until = now + windowHours * 3600000;
   const ranges = blocks
      .map((b) => [Math.max(Date.parse(b.start), now), Math.min(Date.parse(b.end), until)] as const)
      .filter(([a, b]) => !Number.isNaN(a) && !Number.isNaN(b) && b > a)
      .sort((x, y) => x[0] - y[0]);
   let away = 0;
   let reach = now;
   for (const [a, b] of ranges) {
      const from = Math.max(a, reach);
      if (b > from) away += b - from;
      reach = Math.max(reach, b);
   }
   return away;
};
export const preferSoonSlots = (slots: string[], now: number, windowHours = SOON_WINDOW_HOURS, minCount = 3): string[] => {
   const upcoming = slots.filter((s) => {
      const t = Date.parse(s);
      return !Number.isNaN(t) && t > now;
   });
   for (const hours of [windowHours, 48]) {
      const cutoff = now + hours * 60 * 60 * 1000;
      const soon = upcoming.filter((s) => Date.parse(s) <= cutoff);
      if (soon.length >= minCount) return soon;
   }
   return slots;
};

/** The borrower's wall-clock hour (0–23) and weekday (0 = Sunday) at an instant. */
const localClock = (ms: number, timeZone: string): { hour: number; weekday: number } => {
   const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])
   );
   return { hour: Number(p.hour) % 24, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
};
const safeClock = (ms: number, timeZone: string) => {
   try {
      return localClock(ms, timeZone);
   } catch {
      return localClock(ms, 'Asia/Manila');
   }
};

// The times people actually turn up for (Oct 2026: weekend-evening calls 3 of 3, weekday 10 AM–1 PM
// 0 of 5): evenings, 5–10 PM their time, and weekend days from 10 AM. These lead as "⭐ Best times".
export const isGoodCallTime = (iso: string, timeZone: string): boolean => {
   const t = Date.parse(iso);
   if (Number.isNaN(t)) return false;
   const { hour, weekday } = safeClock(t, timeZone);
   if (hour >= 17 && hour < 22) return true;
   return (weekday === 0 || weekday === 6) && hour >= 10 && hour < 22;
};

// Someone booking late at night (10 PM–6 AM their time) tends to grab the first time on the list,
// the next morning, and then sleep through it or be at work (Oct 2026: four of those, all missed).
// So for them, nothing before noon the coming day.
export const dropMorningAfterLateNight = (slots: string[], now: number, timeZone: string): string[] => {
   const { hour } = safeClock(now, timeZone);
   if (hour >= 6 && hour < 22) return slots;
   // The next local noon: today's after midnight, else tomorrow's (whole-hour zones).
   const noon = now - (now % 3600000) + (hour < 6 ? 12 - hour : 36 - hour) * 3600000;
   return slots.filter((s) => Date.parse(s) >= noon);
};

// Date range for re-checking one slot right before booking. Cal.com reads date-only bounds in the
// borrower's time zone, so the slot's UTC date alone can miss it (7:00 AM Manila is the previous
// day in UTC). A day either side covers every zone on Earth (±14h).
export const recheckRange = (start: string): { from: string; to: string } => {
   const t = Date.parse(start);
   const day = 86400000;
   return { from: new Date(t - day).toISOString().slice(0, 10), to: new Date(t + 2 * day).toISOString().slice(0, 10) };
};

// Two strikes: after NO_SHOW_STRIKES recorded no-shows, a borrower can't book again until
// COOLDOWN_DAYS after the latest one (each further no-show restarts the wait). Returns the ISO time
// they can book again, or null when they can book now.
export const NO_SHOW_STRIKES = 2;
export const COOLDOWN_DAYS = 7;
// One missed call is logged in both loan_access_requests and video_call_no_shows (gated flows), a
// split second apart — records this close together are the same call, one strike.
const SAME_CALL_MS = 2 * 60 * 60 * 1000;
export const bookingCooldownUntil = (noShowAtIsos: Array<string | null>, now: number): string | null => {
   const sorted = noShowAtIsos
      .map((iso) => (iso ? Date.parse(iso) : NaN))
      .filter((t) => !Number.isNaN(t))
      .sort((x, y) => x - y);
   const times = sorted.filter((t, i) => i === 0 || t - sorted[i - 1] > SAME_CALL_MS);
   if (times.length < NO_SHOW_STRIKES) return null;
   const until = Math.max(...times) + COOLDOWN_DAYS * 86400000;
   return until > now ? new Date(until).toISOString() : null;
};

// Emma's Calendly is where she keeps her hours; Cal.com (which actually takes the bookings) gets a
// copy every day. Calendly's default availability schedule is a list of rules — 'wday' rules are the
// weekly hours, 'date' rules are one-off days (no intervals = off that day) — and this turns them
// into the body for Cal.com's PATCH /v2/schedules/{id}. Past one-off days are dropped.
export type CalendlyRule = { type: string; wday?: string; date?: string; intervals?: Array<{ from: string; to: string }> };
export type CalSchedule = {
   timeZone: string;
   availability: Array<{ days: string[]; startTime: string; endTime: string }>;
   overrides: Array<{ date: string; startTime: string; endTime: string }>;
};
const calTime = (hhmm: string) => (hhmm === '24:00' ? '23:59' : hhmm);
const capitalize = (day: string) => day.charAt(0).toUpperCase() + day.slice(1).toLowerCase();

// Calls only between 11 AM and 11 PM (the hosts' time, Bangkok): whatever the Calendly hours say, a
// window is cut to fit and dropped if nothing is left. George 2026-11-14: a borrower moved her call
// to 1:45 AM because his Calendly had 00:00–02:00 open. The last call starts at 22:45 and ends by 11.
// George 2026-11-15: nothing before 11 AM Bangkok either (was 8 AM).
export const CALL_DAY_START = '11:00';
export const CALL_DAY_END = '23:00';
// Emma's day ends at 19:00 (George 2026-12-29), even while her Calendly still has evening hours.
export const HOST_DAY_END: Record<string, string> = { emma: '19:00' };
export const clipToCallDay = (from: string, to: string, dayEnd = CALL_DAY_END): { startTime: string; endTime: string } | null => {
   // A window that runs to midnight ends at "00:00" (or "24:00") in Calendly.
   const end = to === '00:00' || to === '24:00' ? '23:59' : to;
   const startTime = from < CALL_DAY_START ? CALL_DAY_START : from;
   const endTime = end > dayEnd ? dayEnd : end;
   return startTime < endTime ? { startTime, endTime } : null;
};

export const calendlyToCalSchedule = (rules: CalendlyRule[], timeZone: string, today: string, dayEnd = CALL_DAY_END): CalSchedule => {
   const daysByWindow = new Map<string, string[]>();
   const overrides: CalSchedule['overrides'] = [];
   for (const rule of rules) {
      const intervals = rule.intervals ?? [];
      if (rule.type === 'wday' && rule.wday) {
         for (const iv of intervals) {
            const window = clipToCallDay(iv.from, iv.to, dayEnd);
            if (!window) continue;
            const key = `${window.startTime}-${window.endTime}`;
            daysByWindow.set(key, [...(daysByWindow.get(key) ?? []), capitalize(rule.wday)]);
         }
      } else if (rule.type === 'date' && rule.date && rule.date >= today) {
         const windows = intervals.map((iv) => clipToCallDay(iv.from, iv.to, dayEnd)).filter((w) => w !== null);
         // No hours that day (or none left inside the call day): the day is closed.
         if (windows.length === 0) overrides.push({ date: rule.date, startTime: '00:00', endTime: '00:00' });
         for (const w of windows) overrides.push({ date: rule.date, ...w });
      }
   }
   const availability = [...daysByWindow.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, days]) => {
         const [startTime, endTime] = key.split('-');
         return { days, startTime, endTime };
      });
   return { timeZone, availability, overrides };
};

// George is invited to every call, so a slot that overlaps anything on his Google Calendar isn't offered.
export const dropBusySlots = (slots: string[], busy: Array<{ start: string; end: string }>, callMinutes: number): string[] =>
   slots.filter((s) => {
      const from = Date.parse(s);
      const to = from + callMinutes * 60000;
      return !busy.some((b) => from < Date.parse(b.end) && to > Date.parse(b.start));
   });

// Onboarding calls per Bangkok day, across both hosts. Once a day has this many, it's full.
// Per host per Bangkok day (George 2026-11-30): Emma takes every call she's free for until she has
// 10, then her times drop out and new calls go to George (up to 10; was 6 for an hour on 2026-11-30
// until bookings showed ~21 new people a day), alongside hers in the evening.
export const HOST_DAILY_CAP: Record<string, number> = { emma: 10, george: 10 };
// Whole team per Bangkok day = the hosts' limits added up (was 12 earlier on 2026-11-30, 8 before).
export const DAILY_CALL_CAP = Object.values(HOST_DAILY_CAP).reduce((a, b) => a + b, 0);
// Clustering, as a nudge only (George 2026-11-15: "remove the bunching rule, but try to push them
// into a cluster"): on a day that already has calls, every free time is still offered, and the ones
// within CLUSTER_NEAR_MINUTES of a call are "⭐ Recommended" so most people pick a time next to one.
export const CLUSTER_NEAR_MINUTES = 45;
// If no free time that day is that close to a call, the closest few are recommended instead.
const CLUSTER_FALLBACK_COUNT = 3;

const BANGKOK_OFFSET_MS = 7 * 3600000;
/** The Bangkok calendar day (YYYY-MM-DD) an instant falls on. */
export const bangkokDay = (iso: string): string => new Date(Date.parse(iso) + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);

export type BookedCall = { start: string; host: string };
/** True when `host` already has their HOST_DAILY_CAP calls on the Bangkok day of `start`. */
export const hostDayIsFull = (host: string, start: string, booked: BookedCall[]): boolean =>
   booked.filter((b) => b.host === host && bangkokDay(b.start) === bangkokDay(start)).length >= (HOST_DAILY_CAP[host] ?? DAILY_CALL_CAP);
/** `host`'s free times minus the days on which that host is already full. */
export const dropFullHostDays = (host: string, slots: string[], booked: BookedCall[]): string[] =>
   slots.filter((s) => !hostDayIsFull(host, s, booked));

/** True when the Bangkok day of `start` already holds DAILY_CALL_CAP calls (the borrower's own excluded by the caller). */
export const dayIsFull = (start: string, bookedStarts: string[]): boolean =>
   bookedStarts.filter((b) => bangkokDay(b) === bangkokDay(start)).length >= DAILY_CALL_CAP;

/**
 * Applies the daily cap and the clustering to the free times. `bookedStarts` are the calls already
 * booked (never returned — only the free times next to them). `preferredSlots` are the preferred
 * host's (Emma's) own free times: on a day with no calls yet they're the recommended ones, unless
 * every time that day is hers (then a star on everything means nothing, so none is starred).
 * With `isGood` (isGoodCallTime in the borrower's zone), a day with no calls yet recommends only its
 * good times: Emma's, when only some are hers and she has good ones, else anyone's.
 * Returns the slots to offer (chronological) and the recommended subset.
 */
export const clusterSlots = (
   slots: string[],
   bookedStarts: string[],
   preferredSlots: string[] = [],
   isGood?: (s: string) => boolean
): { slots: string[]; recommended: string[] } => {
   const bookedByDay = new Map<string, number[]>();
   for (const b of bookedStarts) {
      const t = Date.parse(b);
      if (Number.isNaN(t)) continue;
      const day = bangkokDay(b);
      bookedByDay.set(day, [...(bookedByDay.get(day) ?? []), t]);
   }
   const preferred = new Set(preferredSlots.map((s) => Date.parse(s)));

   const slotsByDay = new Map<string, string[]>();
   for (const s of slots) {
      if (Number.isNaN(Date.parse(s))) continue;
      const day = bangkokDay(s);
      slotsByDay.set(day, [...(slotsByDay.get(day) ?? []), s]);
   }

   const offered: string[] = [];
   const recommended: string[] = [];
   for (const [day, daySlots] of slotsByDay) {
      const booked = bookedByDay.get(day) ?? [];
      if (booked.length >= DAILY_CALL_CAP) continue;
      if (booked.length === 0) {
         offered.push(...daySlots);
         const hers = daySlots.filter((s) => preferred.has(Date.parse(s)));
         // Emma's good times first; a day where she has none stars anyone's good times.
         const herGood = (hers.length < daySlots.length ? hers : daySlots).filter((s) => isGood?.(s));
         if (isGood) recommended.push(...(herGood.length ? herGood : daySlots.filter(isGood)));
         else if (hers.length < daySlots.length) recommended.push(...hers);
         continue;
      }
      const gap = (s: string) => Math.min(...booked.map((b) => Math.abs(Date.parse(s) - b))) / 60000;
      const near = daySlots.filter((s) => gap(s) <= CLUSTER_NEAR_MINUTES);
      offered.push(...daySlots);
      recommended.push(...(near.length ? near : [...daySlots].sort((a, b) => gap(a) - gap(b)).slice(0, CLUSTER_FALLBACK_COUNT)));
   }
   const byTime = (a: string, b: string) => Date.parse(a) - Date.parse(b);
   return { slots: offered.sort(byTime), recommended: recommended.sort(byTime) };
};

/** Emma first: when she's free she's tried before anyone else; the others keep their seeded order. */
export const PREFERRED_HOST = 'emma';
export const preferHost = (order: string[], preferred = PREFERRED_HOST): string[] =>
   order.includes(preferred) ? [preferred, ...order.filter((h) => h !== preferred)] : order;

// No Cal Video, ever (George, 2026-11-14). A booking that comes back without a Zoom link is cancelled and the
// next free host tried; the host whose Zoom failed is hidden from the times for ZOOM_PAUSE_MS, then tried again
// (one booking) — so once they reconnect Zoom in Cal.com their times come back on their own.
export const isZoomJoinUrl = (joinUrl: string | null | undefined) => Boolean(joinUrl && /^https:\/\/([\w-]+\.)*zoom\.us\//i.test(joinUrl));
export const ZOOM_PAUSE_MS = 3 * 3600 * 1000;
/** Whether a host's Zoom pause (telegram_bot_settings `zoom_broken_<host>` = ISO time it failed) still holds. */
export const zoomPaused = (failedAt: string | null | undefined, nowMs: number) => {
   const t = failedAt ? Date.parse(failedAt) : NaN;
   return !Number.isNaN(t) && nowMs - t < ZOOM_PAUSE_MS;
};

// Every booking asks Cal.com for Zoom (callBooking ZOOM_LOCATION). When Cal.com can't create the Zoom meeting it
// still books, quietly on Cal Video — so the booking alert says so, and the host can fix their Zoom connection
// before the call (Emma's kept dropping since 2026-10-30).
export const zoomFallbackWarning = (joinUrl: string | null, hostId: string) =>
   joinUrl && /cal\.com\/video|cal\.video/i.test(joinUrl)
      ? `\n⚠️ Cal Video link, not Zoom: Cal.com couldn't create the Zoom meeting on ${hostId === 'george' ? 'George' : 'Emma'}'s account. Reconnect Zoom in their Cal.com (Settings → Apps → Zoom) before the call.`
      : '';


/**
 * Dates (YYYY-MM-DD in `timeZone`) that call_blocks cover from 00:00 to 24:00 for `host`. Partly blocked
 * days are left alone (our slot list handles those). Pure.
 */
export const blockedDays = (blocks: Array<{ host: string; from: string; to: string }>, host: string, timeZone: string): string[] => {
   const out = new Set<string>();
   const dayOf = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone });
   for (const b of blocks.filter((x) => x.host === 'all' || x.host === host)) {
      const from = Date.parse(b.from);
      const to = Date.parse(b.to);
      if (Number.isNaN(from) || Number.isNaN(to)) continue;
      // Walk each hour; a date counts when all 24 of its hours are inside the block.
      const hours = new Map<string, number>();
      for (let t = from; t < to; t += 3_600_000) hours.set(dayOf(t), (hours.get(dayOf(t)) ?? 0) + 1);
      for (const [date, n] of hours) if (n >= 24) out.add(date);
   }
   return [...out].sort();
};
