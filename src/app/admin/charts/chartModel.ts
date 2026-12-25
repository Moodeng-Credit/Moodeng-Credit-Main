// Small pure helpers every admin chart shares: the words under a chart ("Updated 2 min ago"), money on an axis,
// round axis steps, and the Manila calendar the team works by. No React, no database.
import { usd } from '@/app/admin/creditLineUi';

export const DAY_MS = 86_400_000;
const MANILA_OFFSET_MS = 8 * 3_600_000;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const peopleWords = (n: number) => plural(n, 'person', 'people');

/** "Updated just now", "Updated 4 min ago", "Updated 2 hours ago". */
export function updatedWords(at: number, now: number): string {
   const minutes = Math.floor(Math.max(0, now - at) / 60_000);
   if (minutes < 1) return 'Updated just now';
   if (minutes < 60) return `Updated ${minutes} min ago`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `Updated ${plural(hours, 'hour')} ago`;
   return `Updated ${plural(Math.floor(hours / 24), 'day')} ago`;
}

/** Whole dollars, the way every chart label says money: $1,240. */
export const dollars = (n: number): string => usd(Math.round(n), 0);

/** Money where there is no room for it in full (a bar's cap, a crowded axis): $950, $1.2K, $12K, $1.5M. */
export function usdCompact(n: number): string {
   const abs = Math.abs(n);
   const sign = n < 0 ? '-' : '';
   const cut = (value: number, unit: string) => `${sign}$${value.toFixed(value < 10 ? 1 : 0).replace(/\.0$/, '')}${unit}`;
   if (abs >= 999_500) return cut(abs / 1_000_000, 'M');
   if (abs >= 1000) return cut(abs / 1000, 'K');
   return `${sign}$${Math.round(abs)}`;
}

/** One style for a whole money axis: in full while the axis stays under $10,000, short above. */
export const usdAxis =
   (axisMax: number) =>
   (value: number): string =>
      axisMax >= 10_000 ? usdCompact(value) : dollars(value);

/**
 * Round steps from 0 up to a round number at or above `max`: 0, 50, 100, 150. Always at least [0, 1].
 * `whole` keeps the steps to whole numbers, for an axis that counts loans or people.
 */
export function niceTicks(max: number, target = 4, whole = false): number[] {
   if (!Number.isFinite(max) || max <= 0) return [0, 1];
   const rough = max / Math.max(1, target);
   const power = 10 ** Math.floor(Math.log10(rough));
   const steps = [1, 2, 2.5, 5, 10].map((m) => m * power).filter((s) => !whole || Number.isInteger(s));
   const step = steps.find((s) => s >= rough) ?? (whole ? Math.max(1, Math.ceil(rough)) : 10 * power);
   const ticks: number[] = [];
   for (let i = 0; i * step < max + step - 1e-9; i += 1) ticks.push(Math.round(i * step * 1e6) / 1e6);
   return ticks;
}

/** The Manila calendar day of a moment: "2026-12-25". The team's day, whatever clock the browser is on. */
export const manilaDay = (at: number | string): string =>
   new Date((typeof at === 'number' ? at : Date.parse(at)) + MANILA_OFFSET_MS).toISOString().slice(0, 10);

/** Day number of a calendar day (days since 1970), to count and step days without time zones. */
export const dayNumber = (day: string): number => Math.round(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / DAY_MS);
export const dayOfNumber = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day: string, days: number): string => dayOfNumber(dayNumber(day) + days);

/** The Monday that starts the week of a calendar day. */
export function weekStart(day: string): string {
   const n = dayNumber(day);
   // 1970-01-01 was a Thursday, so day 4 was the first Monday.
   return dayOfNumber(n - ((((n - 4) % 7) + 7) % 7));
}

const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const WEEK_DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
/** "Dec 15" from a calendar day. */
export const shortDay = (day: string): string => SHORT_DAY.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
/** "Mon" from a calendar day. */
export const weekDay = (day: string): string => WEEK_DAY.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
