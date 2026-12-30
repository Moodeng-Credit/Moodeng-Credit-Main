// Loans over $20 need two months of GCash or bank history (George, 2026-12-23; the rule: 20261223200000_history_two_months).
// The pure part of how the screens explain it: which days we have, which are missing, and the words.
// Several files count together, so somebody who sent one month is asked for the missing days only, never to start over.
import { dayMonthIn, type OtherLanguage } from '@/lib/otherLanguages';
import type { PapersLanguage, SawApp } from '@/lib/papersStep';

export const TWO_MONTHS_LABEL = 'Two months of GCash or bank history';
export const isTwoMonths = (p: { id: string; label: string }): boolean => p.id === 'papers_history' && p.label === TWO_MONTHS_LABEL;

/** Days, first and last included, YYYY-MM-DD. */
export type DayRange = { from: string; to: string };
/**
 * The days that count, and the ones we have seen (my_papers_for): 62 up to today, or 30. The 30 end where their list ends when that is
 * not too long ago (history_until), so `to` can be a day before today. app = one month: where those came from,
 * as = how the newest file of them was sent.
 */
export type HistoryWindow = DayRange & { seen: DayRange[]; app?: SawApp; as?: 'photos' | 'pdf' };

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const plus = (day: string, n: number) => new Date(at(day) + n * DAY).toISOString().slice(0, 10);
const length = (r: DayRange) => Math.round((at(r.to) - at(r.from)) / DAY) + 1;
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(at(v));
const isRange = (v: unknown): v is DayRange => {
   const r = v as DayRange | null;
   return Boolean(r) && typeof r === 'object' && isDay(r!.from) && isDay(r!.to) && r!.from <= r!.to;
};

/** The server's window, or null when there is nothing to draw. Pure. */
export function parseHistoryWindow(raw: unknown): HistoryWindow | null {
   if (!isRange(raw)) return null;
   const list = (raw as { seen?: unknown }).seen;
   const seen = (Array.isArray(list) ? list : []).filter(isRange).map(({ from, to }) => ({ from, to }));
   return seen.length ? { from: raw.from, to: raw.to, seen: seen.sort((a, b) => (a.from < b.from ? -1 : 1)) } : null;
}

/** A hole of one or two days (a quiet weekend) is not worth asking for: 56 of the 62 days are enough. */
const SMALL_HOLE = 2;
/** One month: 28 of its 30 days are enough, so two days in all may stay out. More, and what we ask for would not finish it. */
export const MONTH_SPARE = 2;
/** The days still to send, oldest first. spare = how many days may be left out in all; none given = every small hole. Pure. */
export function missingDays(w: HistoryWindow, spare = Infinity): DayRange[] {
   const out: DayRange[] = [];
   let next = w.from;
   for (const s of w.seen) {
      if (s.from > next) out.push({ from: next, to: plus(s.from, -1) });
      if (s.to >= next) next = plus(s.to, 1);
   }
   if (next <= w.to) out.push({ from: next, to: w.to });
   let left = spare;
   const leaveOut = (days: number) => {
      if (days > left) return false;
      left -= days;
      return true;
   };
   const small = new Set(
      out
         .filter((r) => length(r) <= SMALL_HOLE)
         .sort((a, b) => length(a) - length(b))
         .filter((r) => leaveOut(length(r)))
   );
   return out
      .filter((r) => !small.has(r))
      .map((r) => {
         // 62 days back from 30 Nov is 30 Sep: "1 Oct to 31 Oct" is the statement they can send.
         const first = plus(r.from, 1);
         return first.endsWith('-01') && r.from === w.from && r.from < r.to && leaveOut(1) ? { ...r, from: first } : r;
      });
}

/** Where the seen days sit on the bar, in %. Pure. */
export const seenOnBar = (w: HistoryWindow): Array<{ left: number; width: number }> => {
   const all = length(w);
   return w.seen.map((s) => {
      const from = s.from < w.from ? w.from : s.from;
      const to = s.to > w.to ? w.to : s.to;
      return { left: ((length({ from: w.from, to: from }) - 1) / all) * 100, width: (Math.max(0, length({ from, to })) / all) * 100 };
   });
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDay = (day: string): string => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
/** 61 days before today in the Philippines: the first of the 62 days (papers_check says the same). Pure. */
export const twoMonthsFrom = (now = new Date()): string => plus(new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10), -61);

/** The last 30 days in the Philippines, today included. Pure. */
export const lastMonthTo = (now = new Date()): DayRange => {
   const to = plus(twoMonthsFrom(now), 61);
   return { from: plus(to, -29), to };
};

/** The app they must send from (they signed a betting limit), from the server's hint. Pure. */
export const sameApp = (hint: string): 'GCash' | 'Maya' | null =>
   (/^From the same (GCash|Maya) as last time/.exec(hint)?.[1] as 'GCash' | 'Maya' | undefined) ?? null;

/** What to ask for now: the missing days when we know them, else all of it. `rest` = we already have some. Pure. */
export function daysToSend(
   paper: { from?: string | null; window?: HistoryWindow },
   now = new Date()
): { ranges: DayRange[]; today: string; rest: boolean } {
   const missing = paper.window ? missingDays(paper.window) : [];
   const from = paper.from ?? twoMonthsFrom(now);
   const today = plus(twoMonthsFrom(now), 61);
   return { ranges: missing.length ? missing : [{ from, to: today }], today, rest: missing.length > 0 };
}

/** "23 Oct to 22 Nov", "23 Oct to today". Pure. */
export const rangeWords = (r: DayRange, today: string, lang: PapersLanguage): string =>
   lang === 'fil'
      ? `${shortDay(r.from)} hanggang ${r.to >= today ? 'ngayon' : shortDay(r.to)}` // FIL: native check
      : `${shortDay(r.from)} to ${r.to >= today ? 'today' : shortDay(r.to)}`;

/** "Now add 23 Oct to 22 Nov, from the same GCash." in the languages the page translates: one sentence around dates and a name. */
const ADD_NOW: Record<
   OtherLanguage,
   { range: (from: string, to: string) => string; today: string; and: string; line: (what: string, app: string | null) => string }
> = {
   id: {
      range: (from, to) => `${from} sampai ${to}`,
      today: 'hari ini',
      and: ' dan ',
      line: (what, app) => `Sekarang tambahkan ${what}${app ? `, dari ${app} yang sama` : ''}.`
   },
   th: {
      range: (from, to) => `${from} ถึง${/^\d/.test(to) ? ' ' : ''}${to}`,
      today: 'วันนี้',
      and: ' และ ',
      line: (what, app) => `ตอนนี้เพิ่ม ${what}${app ? ` จาก ${app} เดิม` : ''}`
   },
   vi: {
      range: (from, to) => `từ ${from} đến ${to}`,
      today: 'hôm nay',
      and: ' và ',
      line: (what, app) => `Giờ hãy thêm ${what}${app ? `, từ cùng ${app} như trước` : ''}.`
   }
};
export const addNowIn = (ranges: DayRange[], today: string, app: string | null, lang: OtherLanguage): string => {
   const words = ADD_NOW[lang];
   const days = ranges.map((r) => words.range(dayMonthIn(r.from, lang), r.to >= today ? words.today : dayMonthIn(r.to, lang)));
   return words.line(days.join(words.and), app);
};

export type TwoMonthsWords = {
   why: (over: number) => string;
   together: string;
   have: string;
   missing: string;
   addNow: (what: string, app: string | null) => string;
   addRest: string;
   how: string;
   less: (over: number) => string;
   amount: (over: number) => string;
   sheetTitle: string;
   sheetRest: string;
   sheetHelper: string;
   easiest: string;
   gcash: string;
   gcashSteps: (range: string) => string[];
   others: string;
   othersLine: string;
   shots: string;
   shotsLine: (max: number) => string;
};

export const TWO_MONTHS_COPY: Record<PapersLanguage, TwoMonthsWords> = {
   en: {
      why: (over) => `Loans over $${over} need two months.`,
      together: 'One file or more. We add them up.',
      have: 'We have this',
      missing: 'Missing',
      addNow: (what, app) => `Now add ${what}${app ? `, from the same ${app}` : ''}.`,
      addRest: 'Add the missing days',
      how: 'How to get it',
      less: (over) => `Only have one month? Ask for $${over} or less`,
      amount: (over) => `Over $${over} needs two months of GCash or bank history.`,
      sheetTitle: 'Send two months',
      sheetRest: 'Send the missing days',
      sheetHelper: 'One file or more. We add them up.',
      easiest: 'Easiest',
      gcash: 'GCash: one PDF',
      gcashSteps: (range) => [
         'Tap Transactions, then “Request transaction history”',
         `Pick ${range}. Tap “Submit Request”`,
         'Open the email. Save the PDF, then add it here'
      ],
      others: 'Maya or a bank',
      othersLine: 'Send your last two monthly statements.',
      shots: 'Screenshots',
      shotsLine: (max) => `Every page, dates showing. Up to ${max} at a time.`
   },
   // FIL: native check (all of it)
   fil: {
      why: (over) => `Kapag lampas $${over} ang loan, dalawang buwan ang kailangan.`,
      together: 'Isang file o higit pa. Pagsasamahin namin.',
      have: 'Meron na kami',
      missing: 'Kulang pa',
      addNow: (what, app) => `I-add ngayon ang ${what}${app ? `, mula sa parehong ${app}` : ''}.`,
      addRest: 'I-add ang kulang na araw',
      how: 'Paano kunin ito',
      less: (over) => `Isang buwan lang ang meron ka? Humiram ng $${over} o mas mababa`,
      amount: (over) => `Kapag lampas $${over}, kailangan ng dalawang buwan ng GCash o bank history.`,
      sheetTitle: 'I-send ang dalawang buwan',
      sheetRest: 'I-send ang kulang na araw',
      sheetHelper: 'Isang file o higit pa. Pagsasamahin namin.',
      easiest: 'Pinakamadali',
      gcash: 'GCash: isang PDF',
      gcashSteps: (range) => [
         'I-tap ang Transactions, tapos “Request transaction history”',
         `Piliin ang ${range}. I-tap ang “Submit Request”`,
         'Buksan ang email. I-save ang PDF, tapos i-add dito'
      ],
      others: 'Maya o bangko',
      othersLine: 'I-send ang huling dalawang monthly statement.',
      shots: 'Screenshots',
      shotsLine: (max) => `Bawat page, kita ang petsa. Hanggang ${max} bawat send.`
   }
};

/** The tray for a history: they add photos, add more, and say when that is all. */
export const TRAY_COPY: Record<
   PapersLanguage,
   {
      added: (n: number) => string;
      more: string;
      done: string;
      full: (max: number) => string;
      remove: (n: number) => string;
      showAll: string;
      both: string;
   }
> = {
   en: {
      added: (n) => `${n} added`,
      more: 'Add more',
      done: 'Done, check them',
      full: (max) => `That’s ${max}, the most at one time. Check these first, then add the rest.`,
      remove: (n) => `Remove file ${n}`,
      showAll: 'Show all files',
      both: 'We have both months'
   },
   // FIL: native check (all of it)
   fil: {
      added: (n) => `${n} na ang na-add`,
      more: 'Mag-add pa',
      done: 'Tapos na, i-check na',
      full: (max) => `Hanggang ${max} lang sa isang send. I-check muna ito, tapos i-add ang iba.`,
      remove: (n) => `Alisin ang file ${n}`,
      showAll: 'Ipakita lahat ng file',
      both: 'Kumpleto na ang dalawang buwan'
   }
};
