// Passive per-loan signals (data first, spec 6m, 2026-11-30). The database works these out for every loan
// in the public.loan_behaviour view (migration 20261130120500); these pure functions are the same rules in
// TypeScript, for tests and for the admin export (CSV), so the two cannot quietly drift. Local time is
// Asia/Manila (UTC+8 all year, no daylight saving).

const HOUR = 3_600_000;
export const BEHAVIOUR_ZONE = 'Asia/Manila';

const ms = (v: string | number | Date | null | undefined) => (v == null ? Number.NaN : new Date(v).getTime());

/** Hours from a to b, rounded to 0.1 (as the view). Null when either is missing. Pure. */
export const hoursBetween = (a: string | number | Date | null | undefined, b: string | number | Date | null | undefined): number | null => {
   const x = ms(a);
   const y = ms(b);
   if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
   return Math.round(((y - x) / HOUR) * 10) / 10;
};

/**
 * Local hour (0–23) and ISO weekday (1 = Monday … 7 = Sunday) in Manila, as the view's
 * extract(hour / isodow from (t at time zone 'Asia/Manila')). Null when missing. Pure.
 */
export const manilaHourWeekday = (at: string | number | Date | null | undefined): { hour: number; weekday: number } | null => {
   const t = ms(at);
   if (!Number.isFinite(t)) return null;
   const parts = new Intl.DateTimeFormat('en-US', { timeZone: BEHAVIOUR_ZONE, hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(
      new Date(t)
   );
   const hour = Number(parts.find((p) => p.type === 'hour')?.value);
   const day = parts.find((p) => p.type === 'weekday')?.value ?? '';
   const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(day) + 1;
   return { hour: hour === 24 ? 0 : hour, weekday };
};

/** "2026-11-30 21:05" in Manila. Empty when missing. Pure. */
export const manilaDateTime = (at: string | number | Date | null | undefined): string => {
   const t = ms(at);
   if (!Number.isFinite(t)) return '';
   const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
         timeZone: BEHAVIOUR_ZONE,
         year: 'numeric',
         month: '2-digit',
         day: '2-digit',
         hour: '2-digit',
         minute: '2-digit',
         hourCycle: 'h23'
      })
         .formatToParts(new Date(t))
         .map((x) => [x.type, x.value])
   );
   return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};

export type ContextAnswer = { created_at: string; category: string; quick_question?: string | null; quick_answer?: string | null };

/**
 * Answer changes between this request and the ones before (the view's answer_changes_vs_previous):
 * +1 when the reason differs from the previous request's, +1 when the quick answer differs from the last
 * time they answered the SAME question. Null when there is no earlier answer. `history` = their other
 * answers, any order. Pure.
 */
export const answerChanges = (current: ContextAnswer, history: ContextAnswer[]): number | null => {
   const before = history.filter((h) => ms(h.created_at) < ms(current.created_at)).sort((a, b) => ms(b.created_at) - ms(a.created_at));
   if (!before.length) return null;
   let n = before[0].category !== current.category ? 1 : 0;
   if (current.quick_question) {
      const same = before.find((h) => h.quick_question === current.quick_question);
      if (same?.quick_answer && same.quick_answer !== current.quick_answer) n++;
   }
   return n;
};

/** Distinct Manila calendar days among the timestamps that fall inside [from, to]. Pure. */
export const distinctManilaDays = (
   times: Array<string | number | Date>,
   from: string | number | Date | null | undefined,
   to: string | number | Date | null | undefined
): number => {
   const a = ms(from);
   const b = ms(to);
   if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
   const days = new Set<string>();
   for (const t of times) {
      const x = ms(t);
      if (Number.isFinite(x) && x >= a && x <= b) days.add(manilaDateTime(x).slice(0, 10));
   }
   return days.size;
};
