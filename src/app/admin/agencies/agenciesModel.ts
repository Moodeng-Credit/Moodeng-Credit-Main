// The words and sums of Admin → Agencies, with no React in them, so they can be tested
// (src/test/agenciesAdmin.test.ts).
import type {
   AgencyBoard,
   AgencyEvent,
   AgencyMove,
   AgencyPayday,
   AgencyPaydayRow,
   AgencyWorker,
   LandedReply,
   MoveReply
} from '@/lib/agency/admin';
import { addDays, limitText, type ListCurrency, money, paydaysLabel, type PayRail, shortDay, type StaffStatus } from '@/lib/agency/company';

export type NoteTone = 'good' | 'warn' | 'bad';
export type Note = { tone: NoteTone; text: string };
type PillTone = 'default' | 'good' | 'warn' | 'bad';

export const RAILS: Array<{ id: PayRail; label: string }> = [
   { id: 'bank', label: 'Bank transfer' },
   { id: 'wise', label: 'Wise' },
   { id: 'payoneer', label: 'Payoneer' },
   { id: 'usdc', label: 'USDC' },
   { id: 'other', label: 'Other' }
];
export const railLabel = (rail: PayRail): string => RAILS.find((r) => r.id === rail)?.label ?? rail;

export const CURRENCIES: Array<{ id: ListCurrency; label: string }> = [
   { id: 'USD', label: 'US dollars' },
   { id: 'PHP', label: 'Philippine pesos' }
];
/** "Philippine pesos · at most ₱3,000 from one person's pay each pay day". USDC: nothing to say. */
export const listsLine = (e: { pay_rail: PayRail; currency: ListCurrency; limit: number | null }): string | null =>
   e.pay_rail === 'usdc'
      ? null
      : `${CURRENCIES.find((c) => c.id === e.currency)?.label} · ${
           e.limit === null ? 'no limit' : `at most ${limitText(e.limit, e.currency)} from one person's pay each pay day`
        }`;

/** An amount on a list: "$44.00", or on a peso list "₱2,827 ($44.00)". */
export const listMoney = (amount: number | null, usd: number | null, currency: ListCurrency): string =>
   currency === 'PHP' && usd !== null ? `${money(amount, 'PHP')} (${money(usd)})` : money(amount, currency);

export const MODE_LINE: Record<AgencyBoard['mode'], string> = {
   off: 'Nobody sees any of this.',
   test: 'Only test people and test companies.',
   on: 'Live for everyone.'
};

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export const rulesLine = (rules: AgencyBoard['rules']): string => {
   const days = (n: number | null) => (n == null ? 'not set' : plural(n, 'day'));
   return [
      rules.move_max_days == null
         ? 'How far a company can move a pay day: not set.'
         : `A company can move a pay day once, up to ${days(rules.move_max_days)}.`,
      rules.sent_days == null ? 'What "Sent" adds: not set.' : `"Sent" adds ${days(rules.sent_days)} once.`,
      rules.team_max_total_days == null
         ? 'How far the team can move it: not set.'
         : `The team can move up to ${days(rules.team_max_total_days)} in all.`
   ].join(' ');
};

/** A moment, in Bangkok time like the other admin pages: "15 Dec, 14:30". */
export const when = (iso: string | null | undefined): string => {
   const date = new Date(iso ?? '');
   if (!iso || Number.isNaN(date.getTime())) return '';
   return date.toLocaleString('en-GB', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
   });
};

/** A due date as a Manila calendar day. The moved-due-dates list gives full timestamps, everything else plain days. */
export const manilaDay = (value: string | null | undefined): string => {
   if (!value || value.length <= 10) return value ?? '';
   const time = Date.parse(value);
   return Number.isNaN(time) ? '' : new Date(time + 8 * 3_600_000).toISOString().slice(0, 10);
};

/** Two picks ('' = none) → the pay days in order, without doubles. */
export const daysFromPicks = (picks: readonly string[]): number[] =>
   [...new Set(picks.filter(Boolean).map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 31).sort((a, b) => a - b);

/** '' = not given (null). Text that is not an amount with at most 2 decimals = undefined. */
export const parseAmount = (text: string): number | null | undefined => {
   const clean = text.replace(/[$₱,\s]/g, '');
   if (!clean) return null;
   return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean) : undefined;
};

export const STATUS_PILL: Record<StaffStatus, { text: string; tone: PillTone }> = {
   asked: { text: 'Waiting', tone: 'warn' },
   confirmed: { text: 'Confirmed', tone: 'good' },
   declined: { text: 'Not with them', tone: 'default' },
   left: { text: 'Left', tone: 'default' },
   withdrawn: { text: 'Turned it off', tone: 'default' }
};

export type WorkerFilter = 'all' | 'asked' | 'confirmed' | 'differs';
export const WORKER_FILTERS: Array<{ id: WorkerFilter; label: string }> = [
   { id: 'all', label: 'All' },
   { id: 'asked', label: 'Waiting' },
   { id: 'confirmed', label: 'Confirmed' },
   { id: 'differs', label: 'Pay days differ' }
];
export const inFilter = (worker: AgencyWorker, filter: WorkerFilter): boolean =>
   filter === 'all' || (filter === 'differs' ? worker.payday_differs : worker.status === filter);

/** "Agreed 1 Dec, 09:00 · Turned off 5 Dec, 10:00", in the order it happened (someone can agree again later). */
export const agreementLine = (worker: Pick<AgencyWorker, 'consent_at' | 'consent_off_at'>): string => {
   const steps = [
      { at: worker.consent_at, word: 'Agreed' },
      { at: worker.consent_off_at, word: 'Turned off' }
   ].filter((s): s is { at: string; word: string } => Boolean(s.at));
   return steps
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .map((s) => `${s.word} ${when(s.at)}`)
      .join(' · ');
};

const REASONS: Record<string, string> = {
   // No pay day falls between the day the loan was funded and its due day, so it was never on a list.
   before_payday: 'due before the next pay day',
   // Its pay day's list was already sent, landed or closed when the loan was funded.
   list_closed: 'that list was already sent',
   consent_off: 'turned it off',
   left: 'left the company',
   no_pay: 'no pay this time',
   other: 'other'
};
export const reasonText = (reason: string | null | undefined): string => (reason ? (REASONS[reason] ?? reason) : '');

/** Where a repayment stands on its list. When the team marks that the pay did not come, everyone still on the
 *  list pays by themselves (the server marks their rows not_taken / no_pay), so the row says that. */
export const rowStateText = (row: Pick<AgencyPaydayRow, 'state' | 'reason'>, payDidNotCome = false): string => {
   if (payDidNotCome && (row.state === 'listed' || (row.state === 'not_taken' && row.reason === 'no_pay')))
      return 'Pays themselves: pay did not come';
   if (row.state === 'listed') return 'On the list';
   const why = reasonText(row.reason);
   const what = row.state === 'not_taken' ? 'Company could not take it' : 'Pays themselves';
   return why ? `${what}: ${why}` : what;
};

export const LANDED_PILL: Record<AgencyPayday['landed'], { text: string; tone: PillTone }> = {
   yes: { text: 'Landed', tone: 'good' },
   paid: { text: 'All paid', tone: 'good' },
   no: { text: 'Pay did not come', tone: 'bad' },
   'not yet': { text: 'Not landed yet', tone: 'default' }
};

/** "2 days late" | "2 days late so far" (still not landed) | "On time" | null = nothing to say yet. */
export const lateText = (payday: Pick<AgencyPayday, 'days_late' | 'landed'>): string | null => {
   if (payday.days_late == null || payday.landed === 'no') return null;
   if (payday.days_late <= 0) return 'On time';
   return `${plural(payday.days_late, 'day')} late${payday.landed === 'not yet' ? ' so far' : ''}`;
};

export type ListAction = 'move' | 'landed' | 'no_pay';
/** What the team can still do with a list. An open one: all three. After "pay did not come": only "Transfer
 *  landed" (it came after all). A landed one: the same form again, to correct the day or the amount. When every
 *  loan on it is paid: the landing day can still be written down for the late-pay record. */
export const listActions = (payday: Pick<AgencyPayday, 'landed'>): ListAction[] =>
   payday.landed === 'not yet' ? ['move', 'landed', 'no_pay'] : ['landed'];
export const landedButton = (payday: Pick<AgencyPayday, 'landed' | 'landed_on'>): string =>
   payday.landed_on ? 'Correct what landed' : payday.landed === 'no' ? 'It came after all' : 'Transfer landed';

/** The days the team may move this pay day to: after the day it is on now, at most 30 days after the planned one
 *  (admin_agency_move_payday). Null = it cannot move further. */
export const moveRange = (payday: Pick<AgencyPayday, 'pay_on' | 'moved_to'>): { from: string; to: string } | null => {
   const from = addDays(payday.moved_to ?? payday.pay_on, 1);
   const to = addDays(payday.pay_on, 30);
   return from <= to ? { from, to } : null;
};

export const moveReplyNote = (reply: MoveReply): Note => {
   if (reply.status === 'moved')
      return { tone: 'good', text: `${reply.moved} moved, ${reply.late} already late and left alone, ${reply.capped} at their limit.` };
   if (reply.status === 'too_far') return { tone: 'warn', text: `Pick a day from ${shortDay(reply.from)} to ${shortDay(reply.to)}.` };
   if (reply.status === 'off') return { tone: 'warn', text: 'Moving pay days is off: its rule is not set.' };
   return { tone: 'warn', text: 'This list is already closed. Nothing moved.' };
};

export const MARKS_NOTHING_PAID = 'This marks no loan as paid.';
export const landedReplyNote = (reply: LandedReply): Note => {
   const gap = money(Math.abs(reply.diff ?? 0), reply.currency);
   const text = {
      matched: 'Matched.',
      short: `Short by ${gap}.`,
      over: `Over by ${gap}.`,
      none: `Saved without an amount. We expected ${money(reply.expected, reply.currency)}.`
   }[reply.match];
   return { tone: reply.match === 'matched' || reply.match === 'none' ? 'good' : 'warn', text: `${text} ${MARKS_NOTHING_PAID}` };
};

export const MOVE_WHY: Record<AgencyMove['kind'], string> = {
   pay_late: 'Company said pay is late',
   in_transit: 'Company marked sent',
   team: 'Team moved it'
};

export type LatePayChip = { id: string; text: string; tone: PillTone };
export type LatePaySummary = {
   employerId: string;
   employer: string;
   lists: number;
   landedLate: number;
   /** In days. Counts a list that is late and still not landed. */
   longestDelay: number;
   noPay: number;
   /** The last 6 pay days, oldest first. */
   recent: LatePayChip[];
};

const chip = (p: AgencyPayday): LatePayChip => {
   const day = shortDay(p.pay_on);
   if (p.landed === 'no') return { id: p.id, text: `${day} · no pay`, tone: 'bad' };
   if (p.landed === 'not yet') return { id: p.id, text: `${day} · not yet`, tone: 'default' };
   const late = p.days_late ?? 0;
   return late > 0
      ? { id: p.id, text: `${day} · ${plural(late, 'day')} late`, tone: 'warn' }
      : { id: p.id, text: `${day} · on time`, tone: 'good' };
};

/** How each company has paid so far, by company name. A list that is late but has not landed yet is not "landed late". */
export const latePayByCompany = (paydays: AgencyPayday[]): LatePaySummary[] => {
   const groups = new Map<string, AgencyPayday[]>();
   for (const p of paydays) groups.set(p.employer_id, [...(groups.get(p.employer_id) ?? []), p]);
   return [...groups.entries()]
      .map(([employerId, lists]) => ({
         employerId,
         employer: lists[0].employer,
         lists: lists.length,
         landedLate: lists.filter((p) => (p.landed === 'yes' || p.landed === 'paid') && (p.days_late ?? 0) > 0).length,
         longestDelay: Math.max(0, ...lists.map((p) => p.days_late ?? 0)),
         noPay: lists.filter((p) => p.landed === 'no').length,
         recent: [...lists]
            .sort((a, b) => a.pay_on.localeCompare(b.pay_on))
            .slice(-6)
            .map(chip)
      }))
      .sort((a, b) => a.employer.localeCompare(b.employer));
};

/** What happened, in plain words. A kind we do not know shows as it is. */
export const eventText = (event: Pick<AgencyEvent, 'kind' | 'detail'>): string => {
   const detail = event.detail ?? {};
   const day = (key: string) => (typeof detail[key] === 'string' ? shortDay(detail[key] as string) : '');
   const num = (key: string) => (typeof detail[key] === 'number' ? (detail[key] as number) : null);
   const currency: ListCurrency = detail.currency === 'PHP' ? 'PHP' : 'USD';
   switch (event.kind) {
      case 'asked':
         return 'Asked the company to confirm them';
      case 'confirmed': {
         const days = Array.isArray(detail.payday_days) ? paydaysLabel(detail.payday_days as number[]) : '';
         return days ? `Confirmed they work there, paid on ${days}` : 'Confirmed they work there';
      }
      case 'declined':
         return 'Said they are not with the company';
      case 'left':
         return 'Said they left the company';
      case 'withdrawn':
         return 'Turned it off';
      case 'row_take':
         return 'Put a repayment back on the list';
      case 'row_not_taken': {
         const why = typeof detail.reason === 'string' ? reasonText(detail.reason) : '';
         return `Could not take a repayment${why ? `: ${why}` : ''}`;
      }
      case 'pay_late': {
         const moved = num('moved');
         const days = day('from') && day('to') ? `: ${day('from')} to ${day('to')}` : '';
         return `Moved the pay day${days}${moved == null ? '' : `, ${plural(moved, 'due date')} moved`}`;
      }
      case 'sent':
         return `Marked ${num('amount') == null ? 'the total' : money(num('amount'), currency)} as sent${day('sent_on') ? ` on ${day('sent_on')}` : ''}`;
      case 'landed': {
         const [received, expected] = [num('received'), num('expected')];
         const sum = received == null ? '' : `: ${money(received, currency)}${expected == null ? '' : ` of ${money(expected, currency)}`}`;
         return `Marked the transfer as landed${day('landed_on') ? ` on ${day('landed_on')}` : ''}${sum}`;
      }
      case 'no_pay':
         return 'Marked that the pay did not come';
      case 'limit_set': {
         const limit = num('to');
         return limit == null ? 'Took the limit off' : `Set the limit: ${limitText(limit, currency)} from one person's pay each pay day`;
      }
      case 'employer_added':
         return 'Added the company';
      case 'employer_changed':
         return "Changed the company's details";
      case 'link_made':
         return 'Made a new private link';
      case 'link_off':
         return 'Turned a private link off';
      default:
         return event.kind;
   }
};
