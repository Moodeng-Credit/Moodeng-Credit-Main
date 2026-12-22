// The company page of the agency flow (George + Emma, 2026-12-20; built 2026-12-22): a company confirms its staff
// and their pay day, sees one list per pay day (name, amount, date, total to send), says when pay will be late
// and marks the transfer as sent. Moodeng lends; the company is never liable for a loan.
//
// Switch: telegram_bot_settings 'agency_flow' (off | test | on), off by default. While it is off every link is
// closed and every call answers 'closed'.
//
// Server: migrations 20261223040000_agency_flow.sql and 20261223050000_agency_limit_and_pesos.sql (the company's
// limit, and lists in pesos). A company contact opens the page with a private link
// (moodeng.app/company#SECRET, see ./link.ts); there is no sign-in. The server answers only what the page may
// show: names, statuses, amounts to take, dates. Never why someone borrows, their papers, limit or record.
//
// Words: "staff", "company", "pay day". Never "partnered with", never "credit score", never "no papers".
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type PayRail = 'bank' | 'wise' | 'payoneer' | 'usdc' | 'other';
/** The money a company's lists are in. Loans are always in dollars; a peso list has one fixed rate. */
export type ListCurrency = 'USD' | 'PHP';
export type StaffStatus = 'asked' | 'confirmed' | 'declined' | 'left' | 'withdrawn';
export type StaffRow = {
   key: string;
   name: string;
   status: StaffStatus;
   /** 'YYYY-MM-DD' */
   askedOn: string;
   /** The pay day(s) the company confirmed: days of the month, 31 = the last day. */
   paydayDays: number[] | null;
};

/** take = on the list | not_taken = the company could not take it | do_not_take = they pay Moodeng themselves | done = paid. */
export type ListRowStatus = 'take' | 'not_taken' | 'do_not_take' | 'done';
export const NOT_TAKEN_REASONS = [
   { key: 'no_pay', label: 'No pay this time' },
   { key: 'left', label: 'Left the company' },
   { key: 'other', label: 'Other' }
] as const;
export type NotTakenReason = (typeof NOT_TAKEN_REASONS)[number]['key'];
export type ListRow = {
   key: string;
   name: string;
   status: ListRowStatus;
   /** What to take, in the list's money. */
   amount: number | null;
   /** The same in dollars, on a peso list only. */
   usd: number | null;
   reason: string | null;
};

export type PaydayStatus = 'open' | 'sent' | 'landed' | 'paid' | 'closed';
export type PaydayList = {
   key: string;
   /** The planned pay day. */
   payOn: string;
   /** The new pay day, when it was moved. */
   newPayOn: string | null;
   status: PaydayStatus;
   /** The company pays in USDC: the repayment comes out by itself, nothing to send by hand. */
   auto: boolean;
   canMove: boolean;
   canSend: boolean;
   sentOn: string | null;
   sentRef: string | null;
   landedOn: string | null;
   currency: ListCurrency;
   /** Pesos to 1 dollar, fixed for this list. Null on a dollar list. */
   rate: number | null;
   /** A peso list with no rate yet: nothing to copy or send. */
   waiting: boolean;
   total: number;
   rows: ListRow[];
};

export type ActivityKind =
   | 'asked'
   | 'confirmed'
   | 'declined'
   | 'left'
   | 'withdrawn'
   | 'row_not_taken'
   | 'row_take'
   | 'pay_late'
   | 'sent'
   | 'landed'
   | 'no_pay'
   | 'limit_set';
export type ActivityItem = {
   /** ISO time. */
   at: string;
   kind: ActivityKind;
   name: string | null;
   /** 'You', another contact's name, 'Moodeng', 'Staff'. */
   by: string | null;
   from: string | null;
   to: string | null;
   moved: number | null;
   late: number | null;
   amount: number | null;
   currency: ListCurrency;
   sentOn: string | null;
   landedOn: string | null;
   reason: string | null;
};

export type CompanyPage = {
   /** Today in Manila, 'YYYY-MM-DD'. */
   today: string;
   company: {
      name: string;
      payRail: PayRail;
      staffCode: string;
      paydayDays: number[] | null;
      payNote: string | null;
      currency: ListCurrency;
      /** The most that comes out of one person's pay on one pay day, in `currency`. Null = no limit. */
      limit: number | null;
   };
   contactName: string;
   /** How far the company may move a pay day by itself, and what "Sent" adds. Null = not offered now. */
   rules: { moveMaxDays: number | null; sentDays: number | null };
   staff: StaffRow[];
   paydays: PaydayList[];
   activity: ActivityItem[];
};

// ── The fixed words ──────────────────────────────────────────────────────────────────────────────────────
export const COMPANY_COPY = {
   staff: 'Staff',
   lists: 'Payday lists',
   activity: 'Activity',
   neverSee: 'You never see why they borrow.',
   staffCode: 'Staff code',
   staffCodeHelp: 'Your staff type this in the Moodeng app to ask you.',
   copy: 'Copy',
   copied: 'Copied',
   copyList: 'Copy list',
   listCopied: 'Copied. Paste it next to each person’s pay.',
   confirm: 'Confirm',
   notWithUs: 'Not with us',
   confirmed: 'Confirmed',
   otherDays: 'Other pay days',
   whichDays: 'Which days are they paid?',
   lastDay: 'Last',
   noLongerWithUs: 'No longer with us',
   keep: 'Keep',
   noStaffTitle: 'No one has asked yet.',
   noStaffBody: 'Give your staff the code above. When they ask, they show up here.',
   allConfirmed: 'All confirmed',
   limitTitle: 'Most from one person’s pay',
   limitHelp: 'Each payday. They pay the rest themselves.',
   noLimit: 'No limit',
   setLimit: 'Set a limit',
   change: 'Change',
   save: 'Save',
   limitChanged: 'Your page changed. Check the amount and save again.',
   paydayList: 'Payday list',
   takeFromPay: 'Take from pay',
   comesOutItself: 'Comes out by itself',
   doNotTake: 'Do not take. They pay Moodeng themselves.',
   paid: 'Paid',
   couldNotTake: 'Could not take',
   undo: 'Undo',
   sendToMoodeng: 'Send to Moodeng',
   nothingToSend: 'Nothing to send',
   autoBody: 'You pay in USDC, so each repayment comes out by itself on pay day.',
   markSent: 'Mark as sent',
   whenSent: 'When did you send it?',
   reference: 'Reference (optional)',
   payLate: 'Pay will be late',
   newPayday: 'New payday',
   movePayday: 'Move payday',
   cancel: 'Cancel',
   sentThanks: 'Thank you. This page shows when it lands.',
   noListsTitle: 'No payday list yet.',
   noListsBody: 'A list shows up here when one of your confirmed staff has a repayment due on pay day.',
   noActivity: 'Nothing has happened here yet.',
   closedTitle: 'This link is not open.',
   closedBody: 'Ask your Moodeng contact for a new one.',
   failed: 'That did not work. Try again.',
   tryAgain: 'Try again',
   notReady: 'Not ready yet',
   notReadyBody: 'We are waiting for a new peso rate. The amounts show here when we have it.',
   listChanged: 'The list changed. Check the total and send again.',
   whatIs: 'What Moodeng Credit is'
} as const;

// ── Days and money ───────────────────────────────────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const dayParts = (isoDay: string | null | undefined): { y: number; m: number; d: number } | null => {
   const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDay ?? '');
   if (!match) return null;
   const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
   return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { y, m, d } : null;
};

/** '2027-01-15' → '15 January'. */
export const longDay = (isoDay: string | null | undefined): string => {
   const p = dayParts(isoDay);
   return p ? `${p.d} ${MONTHS[p.m - 1]}` : '';
};

/** '2027-01-15' → '15 Jan'. */
export const shortDay = (isoDay: string | null | undefined): string => {
   const p = dayParts(isoDay);
   return p ? `${p.d} ${MONTHS[p.m - 1].slice(0, 3)}` : '';
};

/** Whole days from one 'YYYY-MM-DD' to another (negative = before). */
export const daysBetween = (fromDay: string, toDay: string): number => {
   const [a, b] = [dayParts(fromDay), dayParts(toDay)];
   if (!a || !b) return 0;
   return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
};

/** 'YYYY-MM-DD' + n days. */
export const addDays = (isoDay: string, n: number): string => {
   const p = dayParts(isoDay);
   if (!p) return isoDay;
   return new Date(Date.UTC(p.y, p.m - 1, p.d + n)).toISOString().slice(0, 10);
};

/** 16.5 → '$16.50'. In pesos: 1060 → '₱1,060'. */
export const money = (amount: number | null | undefined, currency: ListCurrency = 'USD'): string => {
   const n = Number.isFinite(amount) ? (amount as number) : 0;
   if (currency === 'USD') return `$${n.toFixed(2)}`;
   return `₱${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/** A limit as a company reads it: '₱3,000', '$50', '$12.50'. */
export const limitText = (limit: number, currency: ListCurrency): string => money(limit, currency).replace(/\.00$/, '');

/** Under a peso list's total: the rate its amounts were worked out with. */
export const rateLine = (rate: number | null): string | null => (rate ? `₱${rate.toFixed(2)} to $1, fixed for this list` : null);

const LIMIT_RANGE: Record<ListCurrency, [number, number]> = { USD: [1, 10_000], PHP: [50, 500_000] };
/** A typed limit, checked the way the server checks it: whole pesos, or dollars and cents. Null = it does not work. */
export const parseLimit = (text: string, currency: ListCurrency): number | null => {
   const clean = text.replace(/[₱$,\s]/g, '');
   if (!(currency === 'PHP' ? /^\d+$/ : /^\d+(\.\d{1,2})?$/).test(clean)) return null;
   const n = Number(clean);
   const [least, most] = LIMIT_RANGE[currency];
   return n >= least && n <= most ? n : null;
};
export const limitRule = (currency: ListCurrency): string => {
   const [least, most] = LIMIT_RANGE[currency].map((n) => (currency === 'PHP' ? '₱' : '$') + n.toLocaleString('en-US'));
   return `${currency === 'PHP' ? 'Whole pesos' : 'An amount'} from ${least} to ${most}.`;
};

const ordinal = (d: number): string => {
   if (d % 100 >= 11 && d % 100 <= 13) return `${d}th`;
   return `${d}${d % 10 === 1 ? 'st' : d % 10 === 2 ? 'nd' : d % 10 === 3 ? 'rd' : 'th'}`;
};

/** [15, 31] → 'the 15th and the last day'. Empty or null → ''. */
export const paydaysLabel = (days: number[] | null | undefined): string =>
   (days ?? [])
      .filter((d) => Number.isInteger(d) && d >= 1 && d <= 31)
      .sort((a, b) => a - b)
      .map((d) => (d === 31 ? 'the last day' : `the ${ordinal(d)}`))
      .join(' and ');

/** 'Kristine Dela Cruz' → 'KD' (first and last word). */
export const initials = (name: string): string => {
   const words = name.trim().split(/\s+/).filter(Boolean);
   if (!words.length) return '';
   const first = words[0][0] ?? '';
   const last = words.length > 1 ? (words[words.length - 1][0] ?? '') : '';
   return (first + last).toUpperCase();
};

/** 'Northwind Support Co.' → 'NS' (the first two words). */
export const companyInitials = (name: string): string =>
   name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0] ?? '')
      .join('')
      .toUpperCase();

/** 'K7QM2XDF' → 'K7QM-2XDF' (easier to read out; the server ignores the dash). */
export const prettyStaffCode = (code: string): string => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

/** The pay day a list is for now: the new one when it was moved. */
export const listDay = (list: Pick<PaydayList, 'payOn' | 'newPayOn'>): string => list.newPayOn ?? list.payOn;

/** Lists still to come (open, or not yet at their pay day) in date order; then the past ones, newest first.
 *  A list that was just sent keeps its place. */
export const sortLists = (lists: PaydayList[], today: string): PaydayList[] => {
   const ahead = (l: PaydayList) => l.status === 'open' || listDay(l) >= today;
   const coming = lists.filter(ahead).sort((a, b) => listDay(a).localeCompare(listDay(b)));
   const past = lists.filter((l) => !ahead(l)).sort((a, b) => listDay(b).localeCompare(listDay(a)));
   return [...coming, ...past];
};

export type Pill = { text: string; tone: 'due' | 'ok' | 'muted' };

/** The pill next to a list's date. */
export const listPill = (list: PaydayList, today: string): Pill => {
   if (list.status === 'closed') return { text: 'Closed', tone: 'muted' };
   if (list.status === 'landed') return { text: list.landedOn ? `Landed ${shortDay(list.landedOn)}` : 'Landed', tone: 'ok' };
   if (list.status === 'paid') return { text: 'All paid', tone: 'ok' };
   if (list.status === 'sent') return { text: list.sentOn ? `Sent ${shortDay(list.sentOn)}` : 'Sent', tone: 'ok' };
   const days = daysBetween(today, listDay(list));
   if (days > 1) return { text: `Due in ${days} days`, tone: 'due' };
   if (days === 1) return { text: 'Due tomorrow', tone: 'due' };
   if (days === 0) return { text: 'Due today', tone: 'due' };
   return { text: days === -1 ? '1 day ago' : `${-days} days ago`, tone: 'due' };
};

/** The pill next to "Staff". */
export const staffPill = (staff: StaffRow[]): Pill | null => {
   const waiting = staff.filter((s) => s.status === 'asked').length;
   if (waiting > 0) return { text: `${waiting} waiting for you`, tone: 'due' };
   return staff.some((s) => s.status === 'confirmed') ? { text: COMPANY_COPY.allConfirmed, tone: 'ok' } : null;
};

/** The days a company may move a list's pay day to: the next ones, up to its limit. */
export const lateDayChoices = (list: PaydayList, maxDays: number | null): string[] => {
   if (!list.canMove || !maxDays || maxDays < 1) return [];
   const from = listDay(list);
   return Array.from({ length: Math.min(maxDays, 14) }, (_, i) => addDays(from, i + 1));
};

/** The days "Sent" may name: today and the two days before it. */
export const sentDayChoices = (today: string): Array<{ day: string; label: string; sub: string }> => [
   { day: today, label: 'Today', sub: shortDay(today) },
   { day: addDays(today, -1), label: 'Yesterday', sub: shortDay(addDays(today, -1)) },
   { day: addDays(today, -2), label: shortDay(addDays(today, -2)), sub: '2 days ago' }
];

/** Under a name on a list. */
export const rowLine = (row: ListRow, auto: boolean): string => {
   if (row.status === 'done') return COMPANY_COPY.paid;
   if (row.status === 'do_not_take') return COMPANY_COPY.doNotTake;
   if (row.status === 'not_taken') {
      const why = NOT_TAKEN_REASONS.find((r) => r.key === row.reason)?.label;
      return why && row.reason !== 'other' ? `${COMPANY_COPY.couldNotTake}: ${why.toLowerCase()}` : COMPANY_COPY.couldNotTake;
   }
   return auto ? COMPANY_COPY.comesOutItself : COMPANY_COPY.takeFromPay;
};

/** The list to paste next to a company's own payroll: one line per person still to take from, name, tab, amount.
 *  A name is never pasted as a formula: one that starts like it gets the ' a sheet reads as "this is text". */
export const listAsText = (list: Pick<PaydayList, 'rows' | 'currency'>): string =>
   list.rows
      .filter((row) => row.status === 'take' && row.amount !== null)
      .map(
         (row) =>
            `${row.name
               .replace(/\s+/g, ' ')
               .trim()
               .replace(/^(?=[=+\-@])/, "'")}\t${(row.amount as number).toFixed(list.currency === 'PHP' ? 0 : 2)}`
      )
      .join('\n');

/** Under a name on the staff page. */
export const staffLine = (row: StaffRow): string => {
   const days = paydaysLabel(row.paydayDays);
   if (row.status === 'asked') return `Asked ${shortDay(row.askedOn)}`;
   if (row.status === 'confirmed') return days ? `Paid on ${days}` : COMPANY_COPY.confirmed;
   if (row.status === 'declined') return 'Not with us';
   if (row.status === 'left') return 'No longer with us';
   return 'Turned pay-day repayments off';
};

const clock = (iso: string): string => {
   const date = new Date(iso);
   if (Number.isNaN(date.getTime())) return '';
   // Manila time, the same for every reader.
   const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
   const day = shifted.toISOString().slice(0, 10);
   return `${shortDay(day)}, ${shifted.toISOString().slice(11, 16)}`;
};

/** One line of the activity list: what happened, and when (Manila time). */
export const activityLine = (item: ActivityItem): { text: string; when: string } => {
   const who = item.by ?? 'Moodeng';
   const did = who === 'You' ? 'You' : who;
   const name = item.name ?? 'A staff member';
   const text = (() => {
      switch (item.kind) {
         case 'asked':
            return `${name} asked to be confirmed.`;
         case 'confirmed':
            return `${did} confirmed ${name}.`;
         case 'declined':
            return `${did} said ${name} is not with you.`;
         case 'left':
            return `${did} said ${name} no longer works with you.`;
         case 'withdrawn':
            return `${name} turned pay-day repayments off.`;
         case 'row_not_taken':
            return `${did} could not take ${name}'s repayment.`;
         case 'row_take':
            return `${did} put ${name}'s repayment back on the list.`;
         case 'pay_late': {
            const moved = item.moved ?? 0;
            const tail = moved === 1 ? '1 date moved.' : `${moved} dates moved.`;
            return `${did} said pay is late: ${shortDay(item.from)} to ${shortDay(item.to)}. ${tail}`;
         }
         case 'sent':
            return `${did} marked ${money(item.amount, item.currency)} as sent${item.sentOn ? ` on ${shortDay(item.sentOn)}` : ''}.`;
         case 'landed':
            return `The transfer landed${item.landedOn ? ` on ${shortDay(item.landedOn)}` : ''}.`;
         case 'no_pay':
            return 'Moodeng closed a list: the pay did not come.';
         case 'limit_set':
            return item.amount === null
               ? `${did} took the limit off.`
               : `${did} set a limit: ${limitText(item.amount, item.currency)} from one person’s pay, each payday.`;
      }
   })();
   return { text, when: clock(item.at) };
};

// ── Reading the server's answers (anything unreadable = left out) ────────────────────────────────────────
const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => {
   const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
   return Number.isFinite(n) ? n : null;
};
const isoDay = (v: unknown): string | null => (typeof v === 'string' && dayParts(v) ? v.slice(0, 10) : null);
const days = (v: unknown): number[] | null => {
   if (!Array.isArray(v)) return null;
   const out = v.filter((d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= 31);
   return out.length ? out : null;
};
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null => (list.includes(v as T) ? (v as T) : null);

const STAFF_STATUSES = ['asked', 'confirmed', 'declined', 'left', 'withdrawn'] as const;
const ROW_STATUSES = ['take', 'not_taken', 'do_not_take', 'done'] as const;
const LIST_STATUSES = ['open', 'sent', 'landed', 'paid', 'closed'] as const;
const RAILS = ['bank', 'wise', 'payoneer', 'usdc', 'other'] as const;
const KINDS = [
   'asked',
   'confirmed',
   'declined',
   'left',
   'withdrawn',
   'row_not_taken',
   'row_take',
   'pay_late',
   'sent',
   'landed',
   'no_pay',
   'limit_set'
] as const;
const currencyOf = (v: unknown): ListCurrency => (v === 'PHP' ? 'PHP' : 'USD');

const parseStaff = (raw: unknown): StaffRow[] =>
   (Array.isArray(raw) ? raw : []).flatMap((item) => {
      const v = obj(item);
      const [key, name, status] = [str(v.key), str(v.name), oneOf(v.status, STAFF_STATUSES)];
      return key && name && status ? [{ key, name, status, askedOn: isoDay(v.asked_on) ?? '', paydayDays: days(v.payday_days) }] : [];
   });

const parseRows = (raw: unknown): ListRow[] =>
   (Array.isArray(raw) ? raw : []).flatMap((item) => {
      const v = obj(item);
      const [key, name, status] = [str(v.key), str(v.name), oneOf(v.status, ROW_STATUSES)];
      return key && name && status
         ? [
              {
                 key,
                 name,
                 status,
                 amount: status === 'take' ? num(v.amount) : null,
                 usd: status === 'take' ? num(v.usd) : null,
                 reason: str(v.reason)
              }
           ]
         : [];
   });

const parseLists = (raw: unknown): PaydayList[] =>
   (Array.isArray(raw) ? raw : []).flatMap((item) => {
      const v = obj(item);
      const [key, payOn, status] = [str(v.key), isoDay(v.pay_on), oneOf(v.status, LIST_STATUSES)];
      if (!key || !payOn || !status) return [];
      return [
         {
            key,
            payOn,
            newPayOn: isoDay(v.new_pay_on),
            status,
            auto: v.auto === true,
            canMove: v.can_move === true,
            canSend: v.can_send === true,
            sentOn: isoDay(v.sent_on),
            sentRef: str(v.sent_ref),
            landedOn: isoDay(v.landed_on),
            currency: currencyOf(v.currency),
            rate: num(v.rate),
            waiting: v.waiting === true,
            total: num(v.total) ?? 0,
            rows: parseRows(v.rows)
         }
      ];
   });

const parseActivity = (raw: unknown): ActivityItem[] =>
   (Array.isArray(raw) ? raw : []).flatMap((item) => {
      const v = obj(item);
      const [at, kind] = [str(v.at), oneOf(v.kind, KINDS)];
      if (!at || !kind) return [];
      const info = obj(v.info);
      return [
         {
            at,
            kind,
            name: str(v.name),
            by: str(v.by),
            from: isoDay(info.from),
            to: isoDay(info.to),
            moved: num(info.moved),
            late: num(info.late),
            amount: num(info.amount),
            currency: currencyOf(info.currency),
            sentOn: isoDay(info.sent_on),
            landedOn: isoDay(info.landed_on),
            reason: str(info.reason)
         }
      ];
   });

/** agency_page() → the page, or null (a closed link: unknown, turned off, expired, or the switch off). */
export const parseCompanyPage = (raw: unknown): CompanyPage | null => {
   const v = obj(raw);
   if (v.ok !== true) return null;
   const company = obj(v.company);
   const [name, staffCode, today] = [str(company.name), str(company.staff_code), isoDay(v.today)];
   if (!name || !staffCode || !today) return null;
   const rules = obj(v.rules);
   return {
      today,
      company: {
         name,
         payRail: oneOf(company.pay_rail, RAILS) ?? 'other',
         staffCode,
         paydayDays: days(company.payday_days),
         payNote: str(company.pay_note),
         currency: currencyOf(company.currency),
         limit: num(company.limit)
      },
      contactName: str(obj(v.contact).name) ?? '',
      rules: { moveMaxDays: num(rules.move_max_days), sentDays: num(rules.sent_days) },
      staff: parseStaff(v.staff),
      paydays: parseLists(v.paydays),
      activity: parseActivity(v.activity)
   };
};

// ── What the page can do (the real page asks the server; the demo changes made-up data in memory) ────────
export type StaffReply = 'confirmed' | 'declined' | 'left' | 'already' | 'not_found' | 'closed';
export type RowReply = 'listed' | 'not_taken' | 'not_found' | 'closed';
export type LateReply =
   | { status: 'moved'; payOn: string; moved: number; late: number; capped: number }
   | { status: 'too_far' | 'used_up' | 'closed' | 'off' | 'not_found' };
export type SentReply =
   | { status: 'sent'; amount: number }
   | { status: 'changed'; total: number }
   | { status: 'already' | 'closed' | 'off' | 'auto' | 'nothing' | 'waiting' | 'not_found' };
/** changed = the team changed this company's money since the page was read: nothing was saved. */
export type LimitReply = 'saved' | 'changed' | 'auto' | 'closed';

export type CompanyActions = {
   confirmStaff: (key: string, paydayDays: number[] | null) => Promise<StaffReply>;
   notWithUs: (key: string) => Promise<StaffReply>;
   staffLeft: (key: string) => Promise<StaffReply>;
   setRow: (key: string, take: boolean, reason: NotTakenReason | null) => Promise<RowReply>;
   payLate: (listKey: string, newDay: string) => Promise<LateReply>;
   markSent: (listKey: string, sentOn: string, total: number, reference: string) => Promise<SentReply>;
   /** Null = no limit. The currency is the one on screen. */
   setLimit: (limit: number | null, currency: ListCurrency) => Promise<LimitReply>;
};

export const parseLateReply = (raw: unknown): LateReply => {
   const v = obj(raw);
   const payOn = isoDay(v.pay_on);
   if (v.status === 'moved' && payOn)
      return { status: 'moved', payOn, moved: num(v.moved) ?? 0, late: num(v.late) ?? 0, capped: num(v.capped) ?? 0 };
   return { status: oneOf(v.status, ['too_far', 'used_up', 'closed', 'off', 'not_found'] as const) ?? 'closed' };
};

export const parseSentReply = (raw: unknown): SentReply => {
   const v = obj(raw);
   if (v.status === 'sent') return { status: 'sent', amount: num(v.amount) ?? 0 };
   if (v.status === 'changed') return { status: 'changed', total: num(v.total) ?? 0 };
   return { status: oneOf(v.status, ['already', 'closed', 'off', 'auto', 'nothing', 'waiting', 'not_found'] as const) ?? 'closed' };
};

/** What the page says after a pay day was moved. */
export const lateToast = (reply: Extract<LateReply, { status: 'moved' }>): string => {
   const day = longDay(reply.payOn);
   const stuck = reply.late + reply.capped;
   if (stuck === 0) return `Moved to ${day}. Your staff are not late.`;
   const some = stuck === 1 ? '1 date could not move and stays as it was.' : `${stuck} dates could not move and stay as they were.`;
   return `Moved to ${day}. ${some}`;
};

// ── Calls ────────────────────────────────────────────────────────────────────────────────────────────────
export const COMPANY_PAGE_QUERY_KEY = ['company-page'] as const;

const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
   const { data, error } = await getSupabaseBrowserClient().rpc(name as never, args as never);
   if (error) throw new Error(`${name} failed`);
   return data;
};

/** The database does not have the functions yet (the app shipped before the migration): the same as a closed link. */
const isNotThere = (error: unknown, status?: number): boolean =>
   status === 404 || (error as { code?: unknown } | null)?.code === 'PGRST202';

/** A secret can only be 32 to 128 letters and digits; anything else never reaches the server. */
export const isLinkSecret = (secret: string | null | undefined): secret is string =>
   typeof secret === 'string' && /^[A-Za-z0-9]{32,128}$/.test(secret);

/** The page behind a private link, or null (closed). Throws when the read itself failed, so the page can say "try again". */
export const fetchCompanyPage = async (secret: string | null | undefined): Promise<CompanyPage | null> => {
   if (!isLinkSecret(secret)) return null;
   const { data, error, status } = await getSupabaseBrowserClient().rpc('agency_page' as never, { p_token: secret } as never);
   if (error && isNotThere(error, status)) return null;
   if (error) throw new Error('agency_page failed');
   return parseCompanyPage(data);
};

const staffReply = (raw: unknown): StaffReply =>
   oneOf(obj(raw).status, ['confirmed', 'declined', 'left', 'already', 'not_found', 'closed'] as const) ?? 'closed';
const rowReply = (raw: unknown): RowReply => oneOf(obj(raw).status, ['listed', 'not_taken', 'not_found', 'closed'] as const) ?? 'closed';

/** The real page's actions for one private link. */
export const companyActions = (secret: string): CompanyActions => ({
   confirmStaff: async (key, paydayDays) =>
      staffReply(
         await rpc('agency_confirm_staff', {
            p_token: secret,
            p_key: key,
            p_works: true,
            p_payday_days: paydayDays?.length ? paydayDays : null
         })
      ),
   notWithUs: async (key) =>
      staffReply(await rpc('agency_confirm_staff', { p_token: secret, p_key: key, p_works: false, p_payday_days: null })),
   staffLeft: async (key) => staffReply(await rpc('agency_staff_left', { p_token: secret, p_key: key })),
   setRow: async (key, take, reason) =>
      rowReply(await rpc('agency_row_state', { p_token: secret, p_key: key, p_take: take, p_reason: take ? null : reason })),
   payLate: async (listKey, newDay) =>
      parseLateReply(await rpc('agency_pay_late', { p_token: secret, p_key: listKey, p_new_date: newDay })),
   markSent: async (listKey, sentOn, total, reference) =>
      parseSentReply(
         await rpc('agency_mark_sent', {
            p_token: secret,
            p_key: listKey,
            p_sent_on: sentOn,
            p_total: total,
            p_ref: reference.trim() || null
         })
      ),
   setLimit: async (limit, currency) =>
      oneOf(obj(await rpc('agency_set_limit', { p_token: secret, p_limit: limit, p_currency: currency })).status, [
         'saved',
         'changed',
         'auto',
         'closed'
      ] as const) ?? 'closed'
});
