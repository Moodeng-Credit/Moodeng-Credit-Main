import { getLoanPastDueAt } from '@/utils/loanOverdue';

import { daysEarly, type DossierLoan, type LoanOutcome, loanOutcome, usd } from '@/app/admin/user/userDossierModel';
import { cleanPaydays, paydaysBetween } from '@/lib/paydayDates';
import { nextMilestone, parseRepaymentSchedule } from '@/lib/repaymentSchedule';

// "📅 How they repay" on the admin person page: what RepaymentCalendar draws, worked out here. Pure, no React.
//
// Two clocks, on purpose:
//   * on time / late / overdue and "N days early" come from loanOutcome() and daysEarly(), the app's one deadline
//     rule (end of the due day on the borrower's clock), so this card always agrees with the Loans table.
//   * the day something is drawn on is a Bangkok day for timestamps, and the plain calendar date for due dates.
// There is no date saved for each part of a split loan, only the total repaid so far, so a part is "paid",
// "missed" or "still to pay" and never gets a pay date.

export type RepayLoan = DossierLoan & {
   /** Split loans: each part's due day ('YYYY-MM-DD') and size. */
   schedule?: Array<{ due: string; amount: number }> | null;
   /** From the database: a repayment before this moment counts as "very early". Never worked out here. */
   reward_from_at?: string | null;
};

const DAY = 86_400_000;
const BANGKOK_OFFSET = 7 * 3_600_000; // no summer time in Thailand

// ---------- Days and months, always as 'YYYY-MM-DD' / 'YYYY-MM' ----------

/** The Bangkok calendar day of a moment; null when there is none or it can't be read. */
export function bkkDay(at: string | number | null | undefined): string | null {
   if (at == null || at === '') return null;
   const ms = typeof at === 'number' ? at : new Date(at).getTime();
   return Number.isFinite(ms) ? new Date(ms + BANGKOK_OFFSET).toISOString().slice(0, 10) : null;
}

/** A due date is a calendar date: its date part as it is, never moved by a time zone. */
const datePart = (value: string | null | undefined): string | null => {
   const day = value?.slice(0, 10) ?? '';
   return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
};

const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const daysBetween = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / DAY);
const monthOf = (day: string) => day.slice(0, 7);

export function addMonths(month: string, n: number): string {
   const [y, m] = month.split('-').map(Number);
   return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** "Dec 5", with the year only when it isn't this year. */
export const shortDay = (day: string, today: string) =>
   new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
      ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' })
   }).format(dayMs(day));

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const money = (n: number | null) => (n == null ? null : usd(n));

// ---------- One row per loan ----------

export interface RepayPart {
   /** 1-based. */
   n: number;
   count: number;
   due: string;
   amount: number;
   status: 'paid' | 'missed' | 'to_pay';
}

export interface RepayRow {
   id: string;
   amount: number | null;
   /** What they owe back in all. */
   total: number | null;
   repaid: number;
   outcome: LoanOutcome;
   settled: boolean;
   /** Paid, but nobody saved when. Then we don't claim on time or late. */
   paidDateMissing: boolean;
   sentDay: string | null;
   dueDay: string | null;
   paidDay: string | null;
   /** Days from getting the money to the due day. */
   termDays: number | null;
   /** Days they kept the money: until repaid, or until today while it is unpaid. */
   heldDays: number | null;
   /** Days before (+) or after (−) the deadline: of the repayment, or of today while it is unpaid. */
   early: number | null;
   veryEarly: boolean;
   parts: RepayPart[];
   /** The server marked a part of this split loan as paid late. */
   hadLatePart: boolean;
}

const settledAt = (loan: RepayLoan) => loan.repaid_at ?? (loan.repayment_status === 'Paid' ? loan.offplatform_settled_at : null);

function loanParts(loan: RepayLoan, settled: boolean, now: number): RepayPart[] {
   const schedule = parseRepaymentSchedule(loan.schedule);
   if (!schedule) return [];
   // Parts are covered in order by the total repaid so far; `next` is the first one not covered yet.
   const next = settled ? null : nextMilestone(schedule, Number(loan.repaid ?? 0));
   const covered = next ? next.index : schedule.length;
   return schedule.map((part, i) => ({
      n: i + 1,
      count: schedule.length,
      due: part.due,
      amount: part.amount,
      status: i < covered ? 'paid' : now >= getLoanPastDueAt(part.due, loan.due_timezone).getTime() ? 'missed' : 'to_pay'
   }));
}

/** Funded loans only, newest first: no requests, refunds or test loans. */
export function repayRows(loans: RepayLoan[], now = Date.now()): RepayRow[] {
   const today = bkkDay(now) as string;
   return loans
      .map((loan) => ({ loan, outcome: loanOutcome(loan, now) }))
      .filter(({ loan, outcome }) => !loan.is_test && outcome !== 'requested' && outcome !== 'refunded')
      .sort((a, b) => (b.loan.funded_at ?? b.loan.created_at).localeCompare(a.loan.funded_at ?? a.loan.created_at))
      .map(({ loan, outcome }) => {
         const paidAt = settledAt(loan);
         const settled = Boolean(paidAt) || loan.repayment_status === 'Paid';
         const sentDay = bkkDay(loan.funded_at);
         const dueDay = datePart(loan.due_date);
         const paidDay = bkkDay(paidAt);
         const endDay = settled ? paidDay : today;
         const held = sentDay && endDay ? daysBetween(sentDay, endDay) : null;
         return {
            id: loan.id,
            amount: loan.amount == null ? null : Number(loan.amount),
            total: loan.total == null ? null : Number(loan.total),
            repaid: Number(loan.repaid ?? 0),
            outcome,
            settled,
            paidDateMissing: settled && !paidDay,
            sentDay,
            dueDay,
            paidDay,
            termDays: sentDay && dueDay ? Math.max(0, daysBetween(sentDay, dueDay)) : null,
            heldDays: held != null && held >= 0 ? held : null,
            early: settled && !paidAt ? null : daysEarly({ ...loan, repaid_at: paidAt ?? new Date(now).toISOString() }),
            veryEarly: Boolean(paidAt && loan.reward_from_at) && Date.parse(paidAt as string) < Date.parse(loan.reward_from_at as string),
            parts: loanParts(loan, settled, now),
            hadLatePart: Boolean(loan.repayment_schedule_late_at)
         };
      });
}

export type RepayTone = 'on_time' | 'late' | 'overdue' | 'open' | 'unknown';

/**
 * The word, its color and the numbers at the end of a row: "On time" + "held 4 days · 34 days early".
 * The word is loanOutcome's, except that an unpaid split loan says what is going on with its parts.
 */
export function rowResult(row: RepayRow, today: string): { tone: RepayTone; label: string; detail: string } {
   if (row.paidDateMissing) return { tone: 'unknown', label: 'Paid', detail: 'date not saved' };
   const bits: string[] = [];
   if (row.heldDays != null) bits.push(`held ${plural(row.heldDays, 'day')}${row.settled ? '' : ' so far'}`);
   const missedPart = row.settled ? undefined : row.parts.find((p) => p.status === 'missed');
   if (missedPart && !(row.early != null && row.early < 0)) {
      // The part they missed, not the last due day months away.
      bits.push(`part ${missedPart.n} is ${plural(Math.max(1, daysBetween(missedPart.due, today)), 'day')} late`);
   } else if (row.early != null) {
      const n = Math.abs(row.early);
      if (row.settled) bits.push(row.early < 0 ? `${plural(n, 'day')} late` : n ? `${plural(n, 'day')} early` : 'on the due day');
      else if (row.early < 0) bits.push(`${plural(n, 'day')} overdue`);
      else bits.push(n ? `due in ${plural(n, 'day')}` : 'due today');
   }
   const detail = bits.join(' · ');
   if (row.settled) return row.outcome === 'late' ? { tone: 'late', label: 'Late', detail } : { tone: 'on_time', label: 'On time', detail };
   const pastDue = row.early != null && row.early < 0;
   if (!pastDue && row.parts.some((p) => p.status === 'missed')) return { tone: 'overdue', label: 'Part missed', detail };
   return row.outcome === 'overdue' ? { tone: 'overdue', label: 'Overdue', detail } : { tone: 'open', label: 'Open', detail };
}

/** Split loans: "1 of 6 parts paid ($20 of $120). Part 2 missed, it was due Dec 1." Null for a normal loan. */
export function partsLine(row: RepayRow, today: string): string | null {
   if (!row.parts.length) return null;
   const paid = row.parts.filter((p) => p.status === 'paid').length;
   const missed = row.parts.filter((p) => p.status === 'missed');
   const next = row.parts.find((p) => p.status === 'to_pay');
   const line = [
      `${paid} of ${row.parts.length} parts paid${!row.settled && row.repaid > 0 && row.total != null ? ` (${usd(row.repaid)} of ${usd(row.total)})` : ''}.`
   ];
   if (missed.length === 1) line.push(`Part ${missed[0].n} missed, it was due ${shortDay(missed[0].due, today)}.`);
   if (missed.length > 1)
      line.push(`Parts ${missed.map((p) => p.n).join(', ')} missed, the first was due ${shortDay(missed[0].due, today)}.`);
   if (next) line.push(`Part ${next.n} is due ${shortDay(next.due, today)}.`);
   if (row.hadLatePart && !missed.length) line.push('One part was paid late.');
   return line.join(' ');
}

// ---------- The bars' shared scale ----------

export interface RepayScale {
   /** Days from getting the money at the right edge. */
   days: number;
   /** Some bar is longer than the scale (someone months overdue would squash every other bar). */
   cut: boolean;
   ticks: number[];
}

/** Every bar starts on the day the money was sent, so bars compare by length. */
export function repayScale(rows: RepayRow[]): RepayScale {
   const term = Math.max(0, ...rows.map((r) => r.termDays ?? 0));
   const longest = Math.max(term, ...rows.map((r) => r.heldDays ?? 0));
   const limit = Math.max(14, term * 2);
   const days = Math.max(7, Math.min(longest, limit));
   const step = [1, 2, 5, 10, 20, 30, 60, 90, 180].find((s) => days / s <= 5) ?? 365;
   const ticks: number[] = [];
   for (let d = 0; d <= days; d += step) ticks.push(d);
   return { days, cut: longest > days, ticks };
}

// ---------- The summary ----------

const mean = (list: number[]) => list.reduce((s, n) => s + n, 0) / list.length;

/** A few plain sentences: trouble first, then how they repaid, then what is still open. */
export function repaySummary(rows: RepayRow[], today: string): string {
   if (!rows.length) return 'No loans yet.';
   const out: string[] = [];
   const unpaid = rows.filter((r) => !r.settled);
   const repaid = rows.filter((r) => r.settled);

   const overdue = unpaid.filter((r) => r.early != null && r.early < 0);
   if (overdue.length) {
      const worst = Math.max(...overdue.map((r) => -(r.early as number)));
      out.push(
         overdue.length === 1
            ? `1 loan is overdue by ${plural(worst, 'day')}.`
            : `${overdue.length} loans are overdue, the longest by ${plural(worst, 'day')}.`
      );
   }
   const missed = unpaid.filter((r) => !overdue.includes(r) && r.parts.some((p) => p.status === 'missed'));
   if (missed.length === 1) {
      const parts = missed[0].parts.filter((p) => p.status === 'missed');
      out.push(
         parts.length === 1
            ? `Part ${parts[0].n} of ${parts[0].count} is missed, it was due ${shortDay(parts[0].due, today)}.`
            : `${parts.length} of ${parts[0].count} parts are missed, the first was due ${shortDay(parts[0].due, today)}.`
      );
   } else if (missed.length) out.push(`${missed.length} open loans have a missed part.`);
   // Marked overdue by the server's late stamp alone: an older answer without the parts, so we can't name the part.
   const stamped = unpaid.filter((r) => r.outcome === 'overdue' && !overdue.includes(r) && !missed.includes(r));
   if (stamped.length) out.push(`${plural(stamped.length, 'open loan')} had a part paid late.`);

   const dated = repaid.filter((r) => !r.paidDateMissing);
   const onTime = dated.filter((r) => r.outcome === 'on_time');
   const noDate = repaid.length - dated.length;
   const only = rows.length === 1;
   if (!repaid.length) out.push(unpaid.length === 1 ? 'Nothing repaid in full yet.' : 'No loan repaid in full yet.');
   else if (!dated.length) {
      out.push(
         noDate === 1
            ? 'Repaid 1 loan, but the date was not saved, so we cannot say if it was on time.'
            : `Repaid ${noDate} loans, but the dates were not saved, so we cannot say if they were on time.`
      );
   } else {
      out.push(
         only ? `Repaid their only loan ${onTime.length ? 'on time' : 'late'}.` : `Repaid ${onTime.length} of ${dated.length} on time.`
      );
      if (noDate) out.push(`${noDate} more ${noDate === 1 ? 'is' : 'are'} paid, but the date was not saved.`);
   }

   // Averages: only loans where we know both days, and we say how many when that is not all of them.
   const timed = dated.filter((r) => r.heldDays != null && r.early != null);
   if (timed.length) {
      const one = timed.length === 1;
      const about = one ? '' : 'about ';
      const held = Math.round(mean(timed.map((r) => r.heldDays as number)));
      const kept = held === 0 ? 'less than a day' : `${about}${plural(held, 'day')}`;
      const before = (list: RepayRow[]) => Math.round(mean(list.map((r) => Math.abs(r.early as number))));
      const early = timed.filter((r) => r.outcome === 'on_time');
      const slow = timed.filter((r) => r.outcome === 'late');
      const earlyText = early.length
         ? before(early) === 0
            ? 'on the due day'
            : `${about}${plural(before(early), 'day')} before it ${one ? 'was' : 'is'} due`
         : '';
      const lateText = slow.length ? `${about}${plural(before(slow), 'day')} after it ${one ? 'was' : 'is'} due` : '';
      const from = timed.length < repaid.length ? ` (from ${timed.length} of ${repaid.length} repaid loans)` : '';
      if (earlyText && lateText) {
         const fine = before(early) === 0 ? 'on the due day' : `about ${plural(before(early), 'day')} early`;
         out.push(`Keeps the money ${kept}${from}. Pays ${fine} when on time, about ${plural(before(slow), 'day')} late when not.`);
      } else {
         out.push(`${one ? 'Kept' : 'Keeps'} the money ${kept} and ${one ? 'paid' : 'pays'} ${earlyText || lateText}${from}.`);
      }
   }
   const fast = repaid.filter((r) => r.veryEarly).length;
   if (fast) {
      out.push(
         only
            ? 'It was repaid very early.'
            : fast === repaid.length && fast === 2
              ? 'Both repaid very early.'
              : fast === repaid.length && fast > 2
                ? `All ${fast} repaid very early.`
                : `${fast} repaid very early.`
      );
   }
   const latePart = repaid.filter((r) => r.hadLatePart && r.outcome === 'on_time').length;
   if (latePart) out.push(`${plural(latePart, 'repaid loan')} had a part paid late.`);

   const open = unpaid.filter((r) => !overdue.includes(r) && !missed.includes(r));
   const nextDues = open
      .map((r) => r.parts.find((p) => p.status === 'to_pay')?.due ?? r.dueDay)
      .filter((d): d is string => Boolean(d))
      .sort();
   if (open.length) {
      const due = nextDues[0] ? shortDay(nextDues[0], today) : null;
      out.push(
         open.length === 1
            ? `1 loan is open${due ? `, ${open[0].parts.length ? 'next part ' : ''}due ${due}` : ''}.`
            : `${open.length} loans are open${due ? `, next due ${due}` : ''}.`
      );
   }
   return out.join(' ');
}

// ---------- The calendar ----------

export type RepayMark = 'sent' | 'due' | 'due_missed' | 'due_done' | 'paid_on_time' | 'paid_late';

export interface RepayEvent {
   key: string;
   day: string;
   mark: RepayMark;
   /** The word in the cell. */
   label: string;
   /** The whole story: tooltip and screen readers. */
   detail: string;
}

export interface RepaySpan {
   from: string;
   to: string;
   /** Days after this one are past the due day. */
   due: string | null;
}

export interface RepayCalendar {
   today: string;
   events: RepayEvent[];
   /** When they were holding a loan. A paid loan with no pay date has no span: we don't know. */
   spans: RepaySpan[];
   /** First and last month with something in it. */
   range: { min: string; max: string } | null;
   /** The month to open on: the latest event up to today. */
   focus: string | null;
   /** They still owe and today is after the focus month: open on that month and the next one. */
   lookAhead: boolean;
   paydays: number[];
}

const MARK_ORDER: RepayMark[] = ['paid_on_time', 'paid_late', 'due_missed', 'due', 'due_done', 'sent'];

export function repayCalendar(rows: RepayRow[], paydayDays: number[] | null | undefined, now = Date.now()): RepayCalendar {
   const today = bkkDay(now) as string;
   const events: RepayEvent[] = [];
   const spans: RepaySpan[] = [];
   for (const r of rows) {
      const loan = `${money(r.amount) ? `${money(r.amount)} ` : ''}loan`;
      const owed = money(r.total ?? r.amount);
      if (r.sentDay) {
         events.push({
            key: `${r.id}-sent`,
            day: r.sentDay,
            mark: 'sent',
            label: 'Sent',
            detail: `${money(r.amount) ?? 'Money'} sent to them`
         });
         const to = r.settled ? r.paidDay : today;
         if (to && to >= r.sentDay)
            spans.push({ from: r.sentDay, to, due: (r.settled ? undefined : r.parts.find((p) => p.status === 'missed')?.due) ?? r.dueDay });
      }
      for (const p of r.parts) {
         const name = `Part ${p.n} of ${p.count}, ${usd(p.amount)}, on the ${loan}`;
         events.push({
            key: `${r.id}-part-${p.n}`,
            day: p.due,
            mark: p.status === 'missed' ? 'due_missed' : p.status === 'paid' ? 'due_done' : 'due',
            label: p.status === 'missed' ? `Part\u00a0${p.n} missed` : `Part\u00a0${p.n}`,
            detail: p.status === 'missed' ? `${name}: was due, not paid` : p.status === 'paid' ? `${name}: due day, paid` : `${name}: due`
         });
      }
      if (r.dueDay && !r.parts.some((p) => p.due === r.dueDay)) {
         const missed = !r.settled && r.early != null && r.early < 0;
         events.push({
            key: `${r.id}-due`,
            day: r.dueDay,
            mark: missed ? 'due_missed' : r.settled ? 'due_done' : 'due',
            label: missed ? 'Due, unpaid' : 'Due',
            detail: `${owed ? `${owed} ` : ''}due on the ${loan}${missed ? ', not paid' : r.settled ? ', now paid' : ''}`
         });
      }
      if (r.paidDay) {
         const late = r.outcome === 'late';
         const n = Math.abs(r.early ?? 0);
         const when = r.early == null ? '' : late ? `, ${plural(n, 'day')} late` : n ? `, ${plural(n, 'day')} early` : ', on the due day';
         // 11:30 PM in Bangkok is already the next day in Manila.
         const clock = late && r.dueDay && r.paidDay <= r.dueDay ? '. The due day had already ended on their clock' : '';
         events.push({
            key: `${r.id}-paid`,
            day: r.paidDay,
            mark: late ? 'paid_late' : 'paid_on_time',
            label: late ? 'Paid late' : 'Paid',
            detail: `${owed ? `${owed} repaid` : 'Repaid'} on the ${loan}${when}${clock}`
         });
      }
   }
   events.sort((a, b) => a.day.localeCompare(b.day) || MARK_ORDER.indexOf(a.mark) - MARK_ORDER.indexOf(b.mark));

   const owing = rows.some((r) => !r.settled);
   let range: RepayCalendar['range'] = null;
   let focus: string | null = null;
   if (events.length) {
      const last = monthOf(events[events.length - 1].day);
      range = { min: monthOf(events[0].day), max: owing && monthOf(today) > last ? monthOf(today) : last };
      const past = events.filter((e) => e.day <= today);
      focus = past.length ? monthOf(past[past.length - 1].day) : range.min;
   }
   return {
      today,
      events,
      spans,
      range,
      focus,
      lookAhead: owing && focus != null && monthOf(today) > focus,
      paydays: cleanPaydays(paydayDays)
   };
}

/** The months on screen, `count` side by side, never outside the months with something in them. */
export function visibleMonths(
   cal: RepayCalendar,
   start: string | null,
   count: number
): { months: string[]; hasPrev: boolean; hasNext: boolean } {
   if (!cal.range || !cal.focus) return { months: [], hasPrev: false, hasNext: false };
   const { min, max } = cal.range;
   const wanted = start ?? addMonths(cal.focus, cal.lookAhead ? 0 : 1 - count);
   const lastStart = addMonths(max, 1 - count);
   const first = [min, wanted > lastStart ? lastStart : wanted].sort()[1];
   const months = Array.from({ length: count }, (_, i) => addMonths(first, i)).filter((m) => m <= max);
   return { months, hasPrev: first > min, hasNext: months[months.length - 1] < max };
}

export interface RepayCell {
   day: string;
   n: number;
   events: RepayEvent[];
   holding: 'no' | 'holding' | 'past_due';
   payday: boolean;
   today: boolean;
   /** Screen readers: "December 5, holding a loan, payday". */
   name: string;
}

export interface RepayMonth {
   month: string;
   title: string;
   /** Monday to Sunday; null outside the month. */
   weeks: Array<Array<RepayCell | null>>;
}

export function repayMonth(cal: RepayCalendar, month: string): RepayMonth {
   const first = `${month}-01`;
   const length = daysBetween(first, `${addMonths(month, 1)}-01`);
   const dayAt = (n: number) => `${month}-${String(n).padStart(2, '0')}`;
   const paydays = new Set(paydaysBetween(cal.paydays, first, dayAt(length)));
   const cells: Array<RepayCell | null> = Array.from({ length: (new Date(dayMs(first)).getUTCDay() + 6) % 7 }, () => null);
   for (let n = 1; n <= length; n++) {
      const day = dayAt(n);
      const on = cal.spans.filter((s) => s.from <= day && day <= s.to);
      const holding = on.some((s) => s.due != null && day > s.due) ? 'past_due' : on.length ? 'holding' : 'no';
      const payday = paydays.has(day);
      const today = day === cal.today;
      const name = [
         new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(dayMs(day)),
         today ? 'today' : null,
         holding === 'past_due' ? 'holding a loan past its due day' : holding === 'holding' ? 'holding a loan' : null,
         payday ? 'payday' : null
      ]
         .filter(Boolean)
         .join(', ');
      cells.push({ day, n, events: cal.events.filter((e) => e.day === day), holding, payday, today, name });
   }
   while (cells.length % 7) cells.push(null);
   return {
      month,
      title: new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dayMs(first)),
      weeks: Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
   };
}
