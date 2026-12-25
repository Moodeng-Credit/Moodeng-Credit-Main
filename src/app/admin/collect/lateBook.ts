import type { ComingDueParty } from '@/app/admin/adminSupabase';
import { isRealAccount } from '@/app/admin/charts/peopleChartsModel';
import { contactFirst } from '@/app/admin/comingDueModel';
import { daysPastDue, dueNow, isLoanLate, type LateLoan, lateOwed, nextPartOf, partText } from '@/app/admin/lateRule';
import { type LoanLabels, type MoneyKind, NO_LABELS, type NotCountedKind } from '@/app/admin/loanLabels';
import { addDays, manilaToday } from '@/lib/callQueue';
import { parseRepaymentSchedule } from '@/lib/repaymentSchedule';

// Admin: the one list of who owes money and how late they are, for every page that says "late". The rule itself is
// lateRule.ts; this file decides WHICH loans it is asked about, so Home, the menu and Collect never disagree:
//  - Out: test loans, loans we refunded or closed, paid loans.
//  - In, under their own heading and in no late or on-time total: loans the team marked "not counted" (loanLabels.ts).
//  - In, and marked: our own team's accounts.
// Money that is late is what should be in by now (the missed parts), not the whole loan. Pure: no reads, no clock.

/** The columns of an open loan this needs (collectData.ts reads them). */
export interface BookLoan extends LateLoan {
   id: string;
   tracking_id?: string | null;
   borrower_user_id: string | null;
   loan_status: string | null;
   repayment_status: string | null;
   is_test?: boolean | null;
   refunded_at?: string | null;
   offplatform_settled_at?: string | null;
   market?: string | null;
}

export type LateBand = 'today' | 'week' | '1-3' | '4-7' | '8-14' | '15-30' | '30+' | 'later';
/** What the page can show: a band, everyone late together, or the loans marked "not counted". */
export type BandKey = LateBand | 'late' | 'not-counted';

/** The bands in the order they are shown. `tone` colours the bar in the chart. */
export const BANDS: Array<{ key: BandKey; label: string; tone: 'soon' | 'warn' | 'bad' | 'muted' }> = [
   { key: 'today', label: 'Due today', tone: 'soon' },
   { key: 'week', label: 'Next 7 days', tone: 'soon' },
   { key: '1-3', label: '1–3 days late', tone: 'warn' },
   { key: '4-7', label: '4–7 days late', tone: 'warn' },
   { key: '8-14', label: '8–14 days late', tone: 'bad' },
   { key: '15-30', label: '15–30 days late', tone: 'bad' },
   { key: '30+', label: 'Over 30 days late', tone: 'bad' },
   { key: 'not-counted', label: 'Not counted', tone: 'muted' },
   { key: 'later', label: 'Due later', tone: 'muted' }
];

export const bandLabel = (key: BandKey): string => (key === 'late' ? 'All late' : (BANDS.find((band) => band.key === key)?.label ?? key));

/** A band from the address bar (?band=). "30 " is what "30+" turns into there. */
export function readBand(value: string | null | undefined): BandKey | null {
   if (!value) return null;
   if (/^30[ +]?$/.test(value)) return '30+';
   return value === 'late' ? 'late' : (BANDS.find((band) => band.key === value)?.key ?? null);
}

/** A link to one band of the Collect page. */
export const bandHref = (key: BandKey): string => `/admin/collect?band=${encodeURIComponent(key)}`;

/** The band of a loan this many days late (0 = due today, below 0 = days left; null = no due date). */
export function bandOf(daysLate: number | null): LateBand {
   if (daysLate == null || daysLate < -7) return 'later';
   if (daysLate < 0) return 'week';
   if (daysLate === 0) return 'today';
   if (daysLate <= 3) return '1-3';
   if (daysLate <= 7) return '4-7';
   if (daysLate <= 14) return '8-14';
   return daysLate <= 30 ? '15-30' : '30+';
}

export interface BookRow {
   loanId: string;
   trackingId: string | null;
   userId: string;
   person: ComingDueParty | null;
   /** What they must pay now: the missed parts, the next part, or all that is left when it is one payment. */
   dueDollars: number;
   /** All that is still open on the loan. */
   leftDollars: number;
   /** The day that counts now (yyyy-mm-dd), and days late (below 0 = days left). Null without a due date. */
   dueOn: string | null;
   daysLate: number | null;
   band: LateBand;
   /** What should still come in, by day (yyyy-mm-dd), from today on: every coming part, or the one payment. */
   coming: Array<{ day: string; dollars: number }>;
   /** "Part 2 of 6: $20" for a loan paid back in parts. */
   part: string | null;
   notCounted: NotCountedKind | null;
   money: MoneyKind | null;
   team: boolean;
   indonesia: boolean;
   /** A new borrower in the last week of the loan: those most often were not paid back (comingDueModel.ts). */
   first: boolean;
}

export interface LateBook {
   rows: BookRow[];
   /** Today in Manila, yyyy-mm-dd. */
   today: string;
   /** True when there are loans but no labels at all: the marks could not be read, so every loan counts. */
   labelsMissing: boolean;
}

const num = (value: number | string | null | undefined) => Number(value ?? 0) || 0;
const cents = (value: number) => Math.round(value * 100) / 100;

/** Does this loan still owe us money? Test, refunded, closed and paid loans do not. */
export const isOpenLoan = (loan: BookLoan): boolean =>
   loan.loan_status === 'Lent' &&
   loan.repayment_status !== 'Paid' &&
   !loan.is_test &&
   !loan.refunded_at &&
   !loan.offplatform_settled_at &&
   Boolean(loan.borrower_user_id) &&
   num(loan.total_repayment_amount) - num(loan.repaid_amount) > 0;

/** The days from today on when money of this loan should come in. What was paid covers the earliest parts first. */
function comingDays(loan: BookLoan, left: number, now: number): BookRow['coming'] {
   const parts = parseRepaymentSchedule(loan.repayment_schedule);
   const day = (daysLate: number) => addDays(manilaToday(new Date(now)), 0 - daysLate);
   if (!parts) {
      const late = daysPastDue(loan.due_date, loan.due_timezone, now);
      return late == null || late > 0 || left <= 0 ? [] : [{ day: day(late), dollars: left }];
   }
   let paid = num(loan.repaid_amount);
   return parts.flatMap((part) => {
      const open = cents(Math.max(0, part.amount - paid));
      paid = Math.max(0, paid - part.amount);
      const late = daysPastDue(part.due, loan.due_timezone, now);
      return late == null || late > 0 || open <= 0 ? [] : [{ day: day(late), dollars: open }];
   });
}

export function buildLateBook(
   loans: readonly BookLoan[],
   { labels = NO_LABELS, people = new Map(), now }: { labels?: LoanLabels; people?: ReadonlyMap<string, ComingDueParty>; now: number }
): LateBook {
   const rows = loans.filter(isOpenLoan).map((loan): BookRow => {
      const userId = loan.borrower_user_id as string;
      const person = people.get(userId) ?? null;
      const left = cents(Math.max(0, num(loan.total_repayment_amount) - num(loan.repaid_amount)));
      const due = dueNow(loan);
      const daysLate = daysPastDue(due, loan.due_timezone, now);
      const label = labels.get(loan.id);
      return {
         loanId: loan.id,
         trackingId: loan.tracking_id ?? null,
         userId,
         person,
         dueDollars: isLoanLate(loan, now) ? lateOwed(loan, now) : cents(Math.min(left, nextPartOf(loan)?.amountLeft ?? left)),
         leftDollars: left,
         dueOn: daysLate == null || !due ? null : new Date(due).toISOString().slice(0, 10),
         daysLate,
         band: bandOf(daysLate),
         coming: comingDays(loan, left, now),
         part: partText(loan),
         notCounted: label?.notCounted ?? null,
         money: label?.money ?? null,
         team: !isRealAccount(userId, false),
         indonesia: loan.market === 'ID',
         first: !label?.notCounted && daysLate != null && contactFirst({ days_until_due: 0 - daysLate, borrower: person })
      };
   });
   return { rows, today: manilaToday(new Date(now)), labelsMissing: rows.length > 0 && labels.size === 0 };
}

function inBand(row: BookRow, key: BandKey): boolean {
   if (key === 'not-counted') return row.notCounted != null;
   if (row.notCounted != null) return false;
   return key === 'late' ? (row.daysLate ?? 0) > 0 : row.band === key;
}

/** Late: the longest wait on top. Not late: "contact first" people, then the nearest due day. Then the most money. */
const byUrgency = (a: BookRow, b: BookRow): number => {
   const late = Number((b.daysLate ?? -9999) > 0) - Number((a.daysLate ?? -9999) > 0);
   if (late) return late;
   return (
      Number(b.first) - Number(a.first) ||
      (b.daysLate ?? -9999) - (a.daysLate ?? -9999) ||
      b.dueDollars - a.dueDollars ||
      a.loanId.localeCompare(b.loanId)
   );
};

/** People who are late only on loans marked "not counted". A page with a late list of its own leaves them out of it. */
export function lateOnlyMarked(book: LateBook): ReadonlySet<string> {
   const late = book.rows.filter((row) => (row.daysLate ?? 0) > 0);
   const counted = new Set(late.filter((row) => row.notCounted == null).map((row) => row.userId));
   return new Set(late.map((row) => row.userId).filter((id) => !counted.has(id)));
}

/** One band's loans, most urgent first. */
export const rowsInBand = (book: LateBook, key: BandKey): BookRow[] => book.rows.filter((row) => inBand(row, key)).sort(byUrgency);

/** Loans with money to come in on one day of the calendar, a later part of a late loan included. */
export const rowsOnDay = (book: LateBook, date: string): BookRow[] =>
   book.rows.filter((row) => row.notCounted == null && row.coming.some((part) => part.day === date)).sort(byUrgency);

/** Loans whose person, loan number, phone or name has these words, in every band. */
export function searchBook(book: LateBook, words: string): BookRow[] {
   const q = words.trim().replace(/^@/, '').toLowerCase();
   if (!q) return [];
   return book.rows
      .filter((row) =>
         [
            row.trackingId,
            row.person?.username,
            row.person?.display_name,
            row.person?.facebook_name,
            row.person?.whatsapp_number,
            row.person?.email
         ].some((field) => (field ?? '').toLowerCase().includes(q))
      )
      .sort(byUrgency);
}

export interface Sum {
   people: number;
   loans: number;
   dollars: number;
}
/** People are counted once, however many loans they have. */
export const sumRows = (rows: readonly BookRow[]): Sum => ({
   people: new Set(rows.map((row) => row.userId)).size,
   loans: rows.length,
   dollars: cents(rows.reduce((sum, row) => sum + row.dueDollars, 0))
});

/** One group's people and dollars. "Not counted" is about the whole loan, the same dollars as Home's card (owedSplit). */
export const sumBand = (book: LateBook, key: BandKey): Sum => {
   const rows = rowsInBand(book, key);
   const sum = sumRows(rows);
   return key === 'not-counted' ? { ...sum, dollars: cents(rows.reduce((total, row) => total + row.leftDollars, 0)) } : sum;
};

export type BandTotal = Sum & (typeof BANDS)[number];
export const bandTotals = (book: LateBook): BandTotal[] => BANDS.map((band) => ({ ...band, ...sumBand(book, band.key) }));

export interface CollectCounts {
   latePeople: number;
   lateLoans: number;
   lateDollars: number;
   dueTodayPeople: number;
   dueTodayDollars: number;
   /** Tomorrow to 7 days ahead: today is not in it, the same as the "Next 7 days" band. */
   dueWeekPeople: number;
   dueWeekDollars: number;
}
/** "Late", "due today" and "due this week" for the menu badge, Home and everywhere else. */
export function collectCounts(book: LateBook): CollectCounts {
   const late = sumRows(rowsInBand(book, 'late'));
   const today = sumRows(rowsInBand(book, 'today'));
   const week = sumRows(rowsInBand(book, 'week'));
   return {
      latePeople: late.people,
      lateLoans: late.loans,
      lateDollars: late.dollars,
      dueTodayPeople: today.people,
      dueTodayDollars: today.dollars,
      dueWeekPeople: week.people,
      dueWeekDollars: week.dollars
   };
}

export interface OwedSplit {
   /** Everything still open. `onTime` + `late` + `notCounted` always add up to it. */
   total: number;
   /** Not due yet, the coming parts of a late loan included. */
   onTime: number;
   late: number;
   notCounted: number;
   people: number;
   /** The same total by whose money it is; `null` = the database did not say. Zero kinds are left out. */
   byMoney: Array<{ money: MoneyKind | null; dollars: number }>;
}
export function owedSplit(book: LateBook): OwedSplit {
   const add = (rows: readonly BookRow[], amount: (row: BookRow) => number) => cents(rows.reduce((sum, row) => sum + amount(row), 0));
   const counted = book.rows.filter((row) => row.notCounted == null);
   const total = add(book.rows, (row) => row.leftDollars);
   const late = add(counted, (row) => ((row.daysLate ?? 0) > 0 ? row.dueDollars : 0));
   const notCounted = add(book.rows, (row) => (row.notCounted ? row.leftDollars : 0));
   const kinds: Array<MoneyKind | null> = ['bitrepo', 'own', 'lender', null];
   return {
      total,
      onTime: cents(total - late - notCounted),
      late,
      notCounted,
      people: sumRows(book.rows).people,
      byMoney: kinds
         .map((money) => ({ money, dollars: add(book.rows, (row) => (row.money === money ? row.leftDollars : 0)) }))
         .filter((part) => part.dollars > 0)
   };
}

/** The bars of LateAgingChart. "Due later" is not something to chase, so it is not a bar. */
export const agingBands = (book: LateBook) =>
   bandTotals(book)
      .filter((band) => band.key !== 'later')
      .map(({ key, label, people, dollars, tone }) => ({ key: key as string, label, people, dollars, tone }));

/** The next days of DueCalendarChart, today first. Days with nothing due stay in, at zero. */
export function dueDays(book: LateBook, count = 14) {
   return Array.from({ length: count }, (_, ahead) => {
      const date = addDays(book.today, ahead);
      const rows = rowsOnDay(book, date);
      const { people } = sumRows(rows);
      const dollars = cents(rows.flatMap((row) => row.coming).reduce((sum, part) => sum + (part.day === date ? part.dollars : 0), 0));
      const weekday = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
      return { date, label: `${weekday} ${Number(date.slice(8))}`, people, dollars, isToday: ahead === 0 };
   });
}

/** The band to open with: due today, else everyone late, else the first with anybody in it. */
export function firstBand(book: LateBook): BandKey {
   const order: BandKey[] = ['today', 'late', 'week', 'later', 'not-counted'];
   return order.find((key) => rowsInBand(book, key).length > 0) ?? 'today';
}

/** The band "Not late" opens with: the nearest due day with anybody in it, never the late people. */
export function firstOnTimeBand(book: LateBook): BandKey {
   const order: BandKey[] = ['today', 'week', 'later'];
   return order.find((key) => rowsInBand(book, key).length > 0) ?? 'today';
}

/** "due today" / "4 days late" / "due tomorrow" / "due in 5 days". */
export function whenWords(daysLate: number | null): string {
   if (daysLate == null) return 'no due date';
   if (daysLate > 0) return `${daysLate} day${daysLate === 1 ? '' : 's'} late`;
   if (daysLate === 0) return 'due today';
   return daysLate === -1 ? 'due tomorrow' : `due in ${0 - daysLate} days`;
}
