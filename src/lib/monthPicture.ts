// Which month a card asks days of, as a picture (George, 2026-12-31: "if it's December missing, have a Christmas one with the
// hippo"): a festival or the season of that month in the Philippines, with one spot empty. The files: public/papers-faults/month-01.webp … month-12.webp. Pure.
import type { PapersLanguage } from '@/lib/papersStep';
import type { DayRange } from '@/lib/twoMonths';

/** The months that have a picture (a test compares them with the folder). Any other month keeps the card's own picture. */
export const MONTH_PICTURES: ReadonlySet<number> = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

const DAY = 86_400_000;
/** The month (1–12) that holds most of these days; as many in two = the first of them. Null = no days. */
export function monthOfDays(ranges: readonly DayRange[]): number | null {
   const count = new Map<string, number>();
   for (const { from, to } of ranges) {
      const last = Date.parse(`${to}T00:00:00Z`);
      for (let at = Date.parse(`${from}T00:00:00Z`); at <= last; at += DAY) {
         const month = new Date(at).toISOString().slice(0, 7);
         count.set(month, (count.get(month) ?? 0) + 1);
      }
   }
   const [best] = [...count].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1));
   return best ? Number(best[0].slice(5)) : null;
}

/** The same month when it has a picture, else null: the card keeps its own. */
export const pictureMonth = (ranges: readonly DayRange[], have: ReadonlySet<number> = MONTH_PICTURES): number | null => {
   const month = monthOfDays(ranges);
   return month && have.has(month) ? month : null;
};

export const monthPicture = (month: number): string => `/papers-faults/month-${String(month).padStart(2, '0')}.webp`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// FIL: native check
const MONTHS_FIL = [
   'Enero',
   'Pebrero',
   'Marso',
   'Abril',
   'Mayo',
   'Hunyo',
   'Hulyo',
   'Agosto',
   'Setyembre',
   'Oktubre',
   'Nobyembre',
   'Disyembre'
];
/** What the picture says, for a screen reader. */
export const monthAlt = (month: number, lang: PapersLanguage): string =>
   lang === 'fil' ? `May kulang na araw sa ${MONTHS_FIL[month - 1]}` : `${MONTHS[month - 1]} is missing days`; // FIL: native check
