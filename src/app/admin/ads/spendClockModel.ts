import { type AdsReport, type AdsScope, type AdsSource, type ClockMark, type ClockRow, FEW } from '@/app/admin/ads/spendModel';

// "Time of day" on the Facebook ads page: the hour people first opened our site (Philippine time), and how far those
// people got. Pure: no reads, no clock. An older report has no `clock`: that counts as nobody.

type WithClock = Pick<AdsReport, 'clock'>;

/** The parts of the day, in order. `to` is the last hour that still belongs to it. */
export const CLOCK_PARTS = [
   { label: 'Midnight to 6 am', from: 0, to: 5 },
   { label: '6 to 10 am', from: 6, to: 9 },
   { label: '10 am to 2 pm', from: 10, to: 13 },
   { label: '2 to 6 pm', from: 14, to: 17 },
   { label: '6 to 9 pm', from: 18, to: 20 },
   { label: '9 pm to midnight', from: 21, to: 23 }
] as const;

/** All days, or one side of a mark: `since` holds the mark's own day, `before` does not. */
export type ClockDays = 'all' | { since: string } | { before: string };

export interface ClockPart {
   label: string;
   people: number;
   finished: number;
   yes: number;
   funded: number;
   repaid: number;
   saidNo: number;
   /** Of the people, how many got our yes, 0 to 1. Null when nobody came. */
   yesShare: number | null;
}

/** The same three ways of counting as the rest of the page. */
const counts = (source: AdsSource, scope: AdsScope): boolean =>
   scope === 'all' || source === 'ad' || (scope === 'facebook' && source === 'facebook');

const inDays = (day: string, days: ClockDays): boolean => {
   if (days === 'all') return true;
   return 'since' in days ? day >= days.since : day < days.before;
};

const rowsOf = (report: WithClock, scope: AdsScope, days: ClockDays): ClockRow[] =>
   (report.clock ?? []).filter(([, day, source]) => counts(source, scope) && inDays(day, days));

const reached = (rows: ClockRow[], step: number): number => rows.filter((row) => row[3] >= step).length;

export function clockParts(report: WithClock, scope: AdsScope, days: ClockDays): ClockPart[] {
   const rows = rowsOf(report, scope, days);
   return CLOCK_PARTS.map(({ label, from, to }) => {
      const mine = rows.filter(([hour]) => hour >= from && hour <= to);
      const yes = reached(mine, 4);
      return {
         label,
         people: mine.length,
         finished: reached(mine, 3),
         yes,
         funded: reached(mine, 6),
         repaid: reached(mine, 7),
         saidNo: mine.filter((row) => row[4]).length,
         yesShare: mine.length ? yes / mine.length : null
      };
   });
}

export interface ClockHour {
   hour: number;
   people: number;
   yes: number;
}

export function clockHours(report: WithClock, scope: AdsScope, days: ClockDays): ClockHour[] {
   const hours = Array.from({ length: 24 }, (_, hour): ClockHour => ({ hour, people: 0, yes: 0 }));
   for (const [hour, , , step] of rowsOf(report, scope, days)) {
      hours[hour].people += 1;
      if (step >= 4) hours[hour].yes += 1;
   }
   return hours;
}

/** The part where the largest share got our yes. Parts with too few people do not count, and no yes at all is no best. */
export function clockBest(parts: ClockPart[]): ClockPart | null {
   let best: ClockPart | null = null;
   for (const part of parts) {
      if (part.people < FEW || !part.yesShare) continue;
      if (!best || part.yesShare > best.yesShare!) best = part;
   }
   return best;
}

type ClockSide = Pick<ClockHour, 'people' | 'yes'>;

/** The people from the mark's day on, and the ones before it. */
export function clockCompare(report: WithClock, scope: AdsScope, mark: ClockMark): { since: ClockSide; before: ClockSide } {
   const side = (days: ClockDays): ClockSide => {
      const rows = rowsOf(report, scope, days);
      return { people: rows.length, yes: reached(rows, 4) };
   };
   return { since: side({ since: mark.day }), before: side({ before: mark.day }) };
}

/** "12 am", "6 pm". */
export const hourWords = (hour: number): string => `${hour % 12 || 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;
