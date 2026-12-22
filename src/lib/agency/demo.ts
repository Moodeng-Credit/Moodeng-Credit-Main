// The public demo of the company page: moodeng.app/company/demo. A made-up company, made-up staff and made-up
// amounts. It never asks the server anything and never saves anything: every tap changes a copy in memory, and
// a reload starts again. It follows the same rules as the real page (one move per pay day, at most 7 days;
// "sent" once, for the list's total; whole pesos at one fixed rate; one limit per person per pay day), so what a company tries here is what it gets.
import {
   type ActivityItem,
   addDays,
   type CompanyPage,
   type LateReply,
   type LimitReply,
   type ListCurrency,
   listDay,
   type ListRow,
   type NotTakenReason,
   type PaydayList,
   type RowReply,
   type SentReply,
   type StaffReply
} from '@/lib/agency/company';

export const DEMO_COMPANY = 'Northwind Support Co.';
const DEMO_PAYDAYS = [15, 30];

const parts = (isoDay: string): { y: number; m: number; d: number } => ({
   y: Number(isoDay.slice(0, 4)),
   m: Number(isoDay.slice(5, 7)),
   d: Number(isoDay.slice(8, 10))
});
const iso = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const lastOfMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The company's pay days (days of the month; one past the month's end = its last day) around a day, in order. */
export const paydaysAround = (today: string, days: number[] = DEMO_PAYDAYS): { before: string; next: string[] } => {
   const { y, m } = parts(today);
   const all: string[] = [];
   for (let offset = -2; offset <= 3; offset += 1) {
      const first = new Date(Date.UTC(y, m - 1 + offset, 1));
      const [yy, mm] = [first.getUTCFullYear(), first.getUTCMonth() + 1];
      for (const d of days) all.push(iso(yy, mm, Math.min(d, lastOfMonth(yy, mm))));
   }
   const sorted = [...new Set(all)].sort();
   return { before: sorted.filter((d) => d < today).pop() ?? addDays(today, -15), next: sorted.filter((d) => d >= today) };
};

/** The sample's rate: pesos to 1 dollar. */
export const DEMO_RATE = 64.24;
const DEMO_LIMIT = 3000;
/** What each made-up repayment is, in dollars. */
const demoAmounts: Record<string, number> = { 'r-1-joy': 16.5, 'r-1-paolo': 27.5, 'r-1-liza': 16.5, 'r-2-ben': 22, 'r-2-liza': 16.5 };
const row = (key: string, name: string): ListRow => ({ key, name, status: 'take', amount: null, usd: null, reason: null });
/** What comes off pay for each row, the way the server works it out: whole pesos, never more than the limit.
 *  (One loan per person on each made-up list.) */
const withTakes = (rows: ListRow[], limit: number | null): ListRow[] =>
   rows.map((r) => {
      if (r.status !== 'take') return r;
      const owed = demoAmounts[r.key] ?? 0;
      const whole = Math.round(owed * DEMO_RATE);
      const amount = limit === null ? whole : Math.min(whole, limit);
      return { ...r, amount, usd: amount === whole ? owed : Math.round((amount / DEMO_RATE) * 100) / 100 };
   });
const sum = (rows: ListRow[]): number =>
   Math.round(rows.reduce((total, r) => total + (r.status === 'take' ? (r.amount ?? 0) : 0), 0) * 100) / 100;
const at = (day: string, time: string): string => `${day}T${time}:00+08:00`;
const blank = {
   name: null,
   by: null,
   from: null,
   to: null,
   moved: null,
   late: null,
   amount: null,
   currency: 'PHP' as ListCurrency,
   sentOn: null,
   landedOn: null,
   reason: null
};

/** The demo as it opens, for a given "today" ('YYYY-MM-DD'). */
export const demoPage = (today: string): CompanyPage => {
   const { before, next } = paydaysAround(today);
   const [first, second] = next;
   const paidRows: ListRow[] = [
      { key: 'r-0-joy', name: 'Joy Ramos', status: 'done', amount: null, usd: null, reason: null },
      { key: 'r-0-paolo', name: 'Paolo Santos', status: 'done', amount: null, usd: null, reason: null }
   ];
   const firstRows = withTakes(
      [row('r-1-joy', 'Joy Ramos'), row('r-1-paolo', 'Paolo Santos'), row('r-1-liza', 'Liza Navarro')],
      DEMO_LIMIT
   );
   const secondRows = withTakes([row('r-2-ben', 'Ben Aquino'), row('r-2-liza', 'Liza Navarro')], DEMO_LIMIT);
   const pesos = { currency: 'PHP' as const, rate: DEMO_RATE, waiting: false };
   const activity: ActivityItem[] = [
      { ...blank, at: at(addDays(today, -1), '09:12'), kind: 'asked', name: 'Marco Villanueva', by: 'Staff' },
      { ...blank, at: at(addDays(today, -2), '16:40'), kind: 'asked', name: 'Kristine Dizon', by: 'Staff' },
      { ...blank, at: at(addDays(before, 1), '10:05'), kind: 'landed', by: 'Moodeng', landedOn: addDays(before, 1) },
      { ...blank, at: at(before, '14:22'), kind: 'sent', by: 'You', amount: 2827, sentOn: before },
      { ...blank, at: at(addDays(before, -9), '11:30'), kind: 'confirmed', name: 'Liza Navarro', by: 'You' },
      { ...blank, at: at(addDays(before, -12), '08:47'), kind: 'confirmed', name: 'Ben Aquino', by: 'You' }
   ];
   return {
      today,
      company: {
         name: DEMO_COMPANY,
         payRail: 'bank',
         staffCode: 'NW7K4M2Q',
         paydayDays: DEMO_PAYDAYS,
         payNote: 'One transfer for the whole list. Your Moodeng contact gives you the account to send to.',
         currency: 'PHP',
         limit: DEMO_LIMIT
      },
      contactName: 'Sample',
      rules: { moveMaxDays: 7, sentDays: 3 },
      staff: [
         { key: 's-kristine', name: 'Kristine Dizon', status: 'asked', askedOn: addDays(today, -2), paydayDays: null },
         { key: 's-marco', name: 'Marco Villanueva', status: 'asked', askedOn: addDays(today, -1), paydayDays: null },
         { key: 's-joy', name: 'Joy Ramos', status: 'confirmed', askedOn: addDays(before, -40), paydayDays: DEMO_PAYDAYS },
         { key: 's-paolo', name: 'Paolo Santos', status: 'confirmed', askedOn: addDays(before, -33), paydayDays: DEMO_PAYDAYS },
         { key: 's-liza', name: 'Liza Navarro', status: 'confirmed', askedOn: addDays(before, -10), paydayDays: DEMO_PAYDAYS },
         { key: 's-ben', name: 'Ben Aquino', status: 'confirmed', askedOn: addDays(before, -13), paydayDays: DEMO_PAYDAYS }
      ],
      paydays: [
         {
            key: 'p-1',
            payOn: first,
            newPayOn: null,
            status: 'open',
            auto: false,
            canMove: true,
            canSend: true,
            sentOn: null,
            sentRef: null,
            landedOn: null,
            ...pesos,
            total: sum(firstRows),
            rows: firstRows
         },
         {
            key: 'p-2',
            payOn: second,
            newPayOn: null,
            status: 'open',
            auto: false,
            canMove: true,
            canSend: true,
            sentOn: null,
            sentRef: null,
            landedOn: null,
            ...pesos,
            total: sum(secondRows),
            rows: secondRows
         },
         {
            key: 'p-0',
            payOn: before,
            newPayOn: null,
            status: 'paid',
            auto: false,
            canMove: false,
            canSend: false,
            sentOn: before,
            sentRef: null,
            landedOn: addDays(before, 1),
            ...pesos,
            total: 2827,
            rows: paidRows
         }
      ],
      activity
   };
};

// ── What a tap does to the copy in memory ────────────────────────────────────────────────────────────────
export type DemoAction =
   | { type: 'confirm'; key: string; paydayDays: number[] | null }
   | { type: 'not_with_us'; key: string }
   | { type: 'left'; key: string }
   | { type: 'row'; key: string; take: boolean; reason: NotTakenReason | null }
   | { type: 'late'; listKey: string; newDay: string }
   | { type: 'sent'; listKey: string; sentOn: string; total: number; reference: string }
   | { type: 'limit'; limit: number | null };

export type DemoReply = StaffReply | RowReply | LateReply | SentReply | LimitReply;

const note = (page: CompanyPage, now: string, item: Partial<ActivityItem> & Pick<ActivityItem, 'kind'>): ActivityItem[] => [
   { ...blank, by: 'You', at: now, ...item },
   ...page.activity
];
const withList = (page: CompanyPage, key: string, change: (list: PaydayList) => PaydayList): PaydayList[] =>
   page.paydays.map((list) => (list.key === key ? change(list) : list));

/** One tap on the demo: the new page and what the real server would have answered. `now` is an ISO time. */
export const applyDemo = (page: CompanyPage, action: DemoAction, now: string): { page: CompanyPage; reply: DemoReply } => {
   switch (action.type) {
      case 'confirm':
      case 'not_with_us': {
         const person = page.staff.find((s) => s.key === action.key);
         if (!person) return { page, reply: 'not_found' };
         if (person.status !== 'asked') return { page, reply: 'already' };
         const works = action.type === 'confirm';
         const days = works ? (action.paydayDays?.length ? action.paydayDays : page.company.paydayDays) : null;
         if (works && !days) return { page, reply: 'closed' };
         return {
            page: {
               ...page,
               staff: page.staff.map((s) =>
                  s.key === action.key ? { ...s, status: works ? 'confirmed' : 'declined', paydayDays: days } : s
               ),
               activity: note(page, now, { kind: works ? 'confirmed' : 'declined', name: person.name })
            },
            reply: works ? 'confirmed' : 'declined'
         };
      }
      case 'left': {
         const person = page.staff.find((s) => s.key === action.key);
         if (!person) return { page, reply: 'not_found' };
         if (person.status !== 'confirmed') return { page, reply: 'already' };
         return {
            page: {
               ...page,
               staff: page.staff.map((s) => (s.key === action.key ? { ...s, status: 'left' } : s)),
               // Their repayments leave the open lists: they pay Moodeng themselves.
               paydays: page.paydays.map((list) => {
                  if (list.status !== 'open') return list;
                  const rows = list.rows.map((r) =>
                     r.name === person.name && r.status !== 'done'
                        ? { ...r, status: 'do_not_take' as const, amount: null, usd: null, reason: null }
                        : r
                  );
                  return { ...list, rows, total: sum(rows) };
               }),
               activity: note(page, now, { kind: 'left', name: person.name })
            },
            reply: 'left'
         };
      }
      case 'row': {
         const list = page.paydays.find((p) => p.rows.some((r) => r.key === action.key));
         const found = list?.rows.find((r) => r.key === action.key);
         if (!list || !found) return { page, reply: 'not_found' };
         if (list.status !== 'open' || (found.status !== 'take' && found.status !== 'not_taken')) return { page, reply: 'closed' };
         const rows = withTakes(
            list.rows.map((r) =>
               r.key === action.key
                  ? action.take
                     ? { ...r, status: 'take' as const, reason: null }
                     : { ...r, status: 'not_taken' as const, amount: null, usd: null, reason: action.reason ?? 'other' }
                  : r
            ),
            page.company.limit
         );
         return {
            page: {
               ...page,
               paydays: withList(page, list.key, (l) => ({ ...l, rows, total: sum(rows) })),
               activity: note(page, now, {
                  kind: action.take ? 'row_take' : 'row_not_taken',
                  name: found.name,
                  reason: action.take ? null : action.reason
               })
            },
            reply: action.take ? 'listed' : 'not_taken'
         };
      }
      case 'late': {
         const list = page.paydays.find((p) => p.key === action.listKey);
         if (!list) return { page, reply: { status: 'not_found' } };
         if (list.status !== 'open') return { page, reply: { status: 'closed' } };
         if (!list.canMove) return { page, reply: { status: 'used_up' } };
         const from = listDay(list);
         const max = page.rules.moveMaxDays ?? 0;
         if (action.newDay <= from || action.newDay > addDays(from, max)) return { page, reply: { status: 'too_far' } };
         const moved = list.rows.filter((r) => r.status === 'take').length;
         return {
            page: {
               ...page,
               paydays: withList(page, list.key, (l) => ({ ...l, newPayOn: action.newDay, canMove: false })),
               activity: note(page, now, { kind: 'pay_late', from, to: action.newDay, moved, late: 0 })
            },
            reply: { status: 'moved', payOn: action.newDay, moved, late: 0, capped: 0 }
         };
      }
      case 'sent': {
         const list = page.paydays.find((p) => p.key === action.listKey);
         if (!list) return { page, reply: { status: 'not_found' } };
         if (list.status === 'sent') return { page, reply: { status: 'already' } };
         if (list.status !== 'open' || !list.canSend) return { page, reply: { status: 'closed' } };
         if (list.total <= 0) return { page, reply: { status: 'nothing' } };
         if (Math.abs(action.total - list.total) > 0.004) return { page, reply: { status: 'changed', total: list.total } };
         return {
            page: {
               ...page,
               paydays: withList(page, list.key, (l) => ({
                  ...l,
                  status: 'sent',
                  canSend: false,
                  canMove: false,
                  sentOn: action.sentOn,
                  sentRef: action.reference.trim() || null
               })),
               activity: note(page, now, { kind: 'sent', amount: list.total, sentOn: action.sentOn })
            },
            reply: { status: 'sent', amount: list.total }
         };
      }
      case 'limit': {
         if (action.limit === page.company.limit) return { page, reply: 'saved' };
         return {
            page: {
               ...page,
               company: { ...page.company, limit: action.limit },
               // It counts on every list that was not sent yet.
               paydays: page.paydays.map((list) => {
                  if (list.status !== 'open') return list;
                  const rows = withTakes(list.rows, action.limit);
                  return { ...list, rows, total: sum(rows) };
               }),
               activity: note(page, now, { kind: 'limit_set', amount: action.limit })
            },
            reply: 'saved'
         };
      }
   }
};
