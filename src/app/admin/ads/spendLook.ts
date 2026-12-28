import { ADS_STEPS, type AdsMoney, type AdsReport, type AdsStep, money } from '@/app/admin/ads/spendModel';

// Words and small sums the Facebook ads page and its Home card share, so both always say the same number.
// Pure: no reads, no clock.

export type AdsRange = '7' | '30' | 'all';
export const ADS_RANGES = [
   { id: '7', label: 'Last 7 days' },
   { id: '30', label: 'Last 30 days' },
   { id: 'all', label: 'Since the ads began' }
] as const satisfies ReadonlyArray<{ id: AdsRange; label: string }>;
/** The days the page opens with, and the days the Home card shows. */
export const ADS_DEFAULT_RANGE: AdsRange = '30';

const BANGKOK_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const dayOf = (at: number) => new Date(at + BANGKOK_MS).toISOString().slice(0, 10);

/** The Bangkok days to ask for, both included. Nulls = since the ads began. */
export function rangeDays(range: AdsRange, now: number): { from: string | null; to: string | null } {
   if (range === 'all') return { from: null, to: null };
   return { from: dayOf(now - (Number(range) - 1) * DAY_MS), to: dayOf(now) };
}

/** The days that are over. Today has only begun, so it would pull every "a day" down. Nothing but today = today. */
export function wholeDays<T extends { day: string }>(days: T[], now: number): T[] {
   const over = days.filter((d) => d.day.slice(0, 10) < dayOf(now));
   return over.length ? over : days;
}

export const count = (n: number): string => n.toLocaleString('en-US');
export const people = (n: number): string => `${count(n)} ${n === 1 ? 'person' : 'people'}`;

const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Mar 14" from a calendar day. */
export const dayWords = (day: string): string => SHORT.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
export const daysBetween = (from: string, to: string): number =>
   Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY_MS) + 1;

/** "just now", "12 minutes ago", "2 hours ago", "3 days ago". */
export function agoWords(iso: string, now: number): string {
   const minutes = Math.floor(Math.max(0, now - Date.parse(iso)) / 60_000);
   if (minutes < 1) return 'just now';
   if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
   const days = Math.floor(hours / 24);
   return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

/** Money for one of something. A cost too small to print never shows as "$0.00". */
export function cash(baht: number | null, unit: AdsMoney, thbPerUsd: number | null): string {
   if (baht === null || !Number.isFinite(baht) || (unit === 'usd' && !thbPerUsd)) return '–';
   const value = unit === 'usd' ? baht / thbPerUsd! : baht;
   if (value > 0 && value < 0.005) return `under ${unit === 'usd' ? '$' : '฿'}0.01`;
   return money(baht, unit, thbPerUsd);
}

export const stepOne = (step: AdsStep): string => ADS_STEPS.find((s) => s.key === step)!.one;

/** "25", "3", "1 every 2 days". A part of a person is not a person. */
export function planWords(many: number | null, everyDays: number | null): string {
   if (many === null || everyDays === null) return '–';
   if (many >= 0.75) return count(Math.max(1, Math.round(many)));
   return `1 every ${count(Math.max(2, Math.round(everyDays)))} days`;
}

/** "40 minutes", "5 hours", "2 days". */
export function hoursWords(hours: number | null): string {
   if (hours === null) return '–';
   const some = (n: number, one: string) => `${count(n)} ${one}${n === 1 ? '' : 's'}`;
   if (hours < 1) return some(Math.max(1, Math.round(hours * 60)), 'minute');
   return hours < 36 ? some(Math.round(hours), 'hour') : some(Math.round(hours / 24), 'day');
}

/** "Mar 1 to Mar 14, 14 days". */
export function daysWords(report: Pick<AdsReport, 'from' | 'to'>): string {
   const days = daysBetween(report.from, report.to);
   return report.from === report.to ? dayWords(report.from) : `${dayWords(report.from)} to ${dayWords(report.to)}, ${days} days`;
}

const unknownWords = (report: Pick<AdsReport, 'borrowers'>): string | null => {
   const unknown = report.borrowers.filter((person) => person.source === 'unknown').length;
   return unknown ? `not known for ${count(unknown)}` : null;
};

/** Short, beside the cost: "3 of 3 came from Facebook"; "1 of 3 came from Facebook, not known for 2". */
export function cameWords(report: Pick<AdsReport, 'people' | 'borrowers'>): string {
   const { all, facebook } = report.people;
   const unknown = unknownWords(report);
   return `${count(facebook.funded)} of ${count(all.funded)} came from Facebook${unknown ? `, ${unknown}` : ''}`;
}

/** Above the list: "All 3 came from Facebook. 1 surely by the ad, the others very likely." */
export function borrowersWords(report: Pick<AdsReport, 'people' | 'borrowers'>): string {
   const all = report.people.all.funded;
   const facebook = report.people.facebook.funded;
   const sure = report.people.tagged.funded;
   if (!all) return 'Nobody has a loan yet.';
   const from =
      facebook === all
         ? all === 1
            ? 'This person came from Facebook.'
            : `All ${count(all)} came from Facebook.`
         : `${cameWords(report)}.`;
   if (!facebook) return from;
   if (!sure) return `${from} Very likely the ad, but without our ad tag it is not proven.`;
   if (sure === facebook) return `${from} Our ad tag says it was surely the ad.`;
   return `${from} ${count(sure)} surely by the ad, the others very likely.`;
}
