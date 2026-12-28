import { ADS_STEPS, type AdsMoney, type AdsReport, type AdsStep, costRange, FEW, money } from '@/app/admin/ads/spendModel';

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

export interface CostSpan {
   /** Counting every new account: the cost looks too low. */
   low: number | null;
   /** Counting only accounts with our ad tag: the cost looks too high. */
   high: number | null;
}

/** "$0.19 to $0.58"; "$2.56 or more" when nobody with the ad tag got there yet; "–" when nobody did. */
export function spanWords(span: CostSpan, unit: AdsMoney, thbPerUsd: number | null): string {
   const low = cash(span.low, unit, thbPerUsd);
   const high = cash(span.high, unit, thbPerUsd);
   if (span.low === null && span.high === null) return '–';
   if (span.high === null) return `${low} or more`;
   if (span.low === null || low === high) return high;
   return `${low} to ${high}`;
}

export function spanOf(report: Pick<AdsReport, 'meta' | 'people'>, step: AdsStep): CostSpan {
   const range = costRange(report, step);
   return { low: range.all, high: range.tagged };
}

export const stepLabel = (step: AdsStep): string => ADS_STEPS.find((s) => s.key === step)!.label;
export const stepOne = (step: AdsStep): string => ADS_STEPS.find((s) => s.key === step)!.one;

export interface AdsHeadline {
   spend: number;
   account: CostSpan;
   repaid: CostSpan;
   /** The last step anyone reached (all new accounts). Null = no new account yet. */
   furthest: { step: AdsStep; label: string; one: string; count: number; span: CostSpan; few: boolean } | null;
}

/** The numbers on top of the page and on the Home card. */
export function headline(report: AdsReport): AdsHeadline {
   const reached = [...ADS_STEPS].reverse().find((step) => report.people.all[step.key] > 0);
   return {
      spend: report.meta.spend,
      account: spanOf(report, 'account'),
      repaid: spanOf(report, 'repaid'),
      furthest: reached
         ? {
              step: reached.key,
              label: reached.label,
              one: reached.one,
              count: report.people.all[reached.key],
              span: spanOf(report, reached.key),
              few: report.people.all[reached.key] < FEW
           }
         : null
   };
}

/** "Mar 1 to Mar 14, 14 days". */
export function daysWords(report: Pick<AdsReport, 'from' | 'to'>): string {
   const days = daysBetween(report.from, report.to);
   return report.from === report.to ? dayWords(report.from) : `${dayWords(report.from)} to ${dayWords(report.to)}, ${days} days`;
}
