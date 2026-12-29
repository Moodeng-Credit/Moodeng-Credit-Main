// For the tests that ask one thing: is a loan the team marked "not counted" (loanLabels.ts) in no late number?
// Fifteen loans are late and three of those are marked, so every number the team sees must say 12. Every person here is
// invented. Only the database is a stand-in: `scene()` fills it, `fail` names the tables and functions it cannot read.
//
//    vi.mock('@/lib/supabase/client', async () => (await import('./lateLoansScene')).client);
import { act, createElement, type ReactNode } from 'react';

import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

type Row = Record<string, unknown>;
type Answer = (args?: Row) => unknown;

/** Noon in Manila, Friday 25 December 2026. */
export const NOW = Date.parse('2026-12-25T04:00:00Z');
export const day = (n: number): string => new Date(Date.parse('2026-12-25T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

const person = (id: string, name: string, over: Row = {}): Row => ({
   id,
   username: name.toLowerCase().replace(/\s+/g, '_'),
   display_name: name,
   user_role: 'borrower',
   account_status: 'active',
   loan_access_status: 'approved',
   created_at: '2026-10-10T02:00:00Z',
   is_test: false,
   ...over
});
/** `due` = days from today, below 0 = late. */
export const loan = (id: string, who: string, dollars: number, due: number, over: Row = {}): Row => ({
   id,
   tracking_id: `LN-${id.toUpperCase()}`,
   borrower_user_id: who,
   lender_user_id: null,
   loan_amount: dollars,
   total_repayment_amount: dollars,
   repaid_amount: 0,
   due_date: `${day(due)}T00:00:00+00:00`,
   due_timezone: 'Asia/Manila',
   repayment_schedule: null,
   loan_status: 'Lent',
   repayment_status: 'Unpaid',
   is_test: false,
   created_at: `${day(due - 26)}T02:00:00Z`,
   funded_at: `${day(due - 26)}T02:00:00Z`,
   repaid_at: null,
   refunded_at: null,
   offplatform_settled_at: null,
   market: 'PH',
   ...over
});

/** The 12 that count: days late, dollars. */
const LATE = [
   [1, 10],
   [2, 11],
   [3, 12],
   [4, 13],
   [7, 14],
   [8, 15],
   [14, 16],
   [15, 17],
   [20, 18],
   [30, 19],
   [31, 20],
   [45, 21]
] as const;
export const COUNTED_DOLLARS = LATE.reduce((sum, [, dollars]) => sum + dollars, 0);

export const USERS: Row[] = [
   ...LATE.map((_, i) => person(`u${i + 1}`, `Late Number${i + 1}`)),
   person('u-separate', 'Zelda Mangga'),
   person('u-written', 'Wigan Santol'),
   person('u-scam', 'Xander Bayabas'),
   person('u-today', 'Tala Rambutan'),
   person('u-soon', 'Marikit Duhat'),
   person('u-paid', 'Pilar Kalamansi'),
   person('u-test', 'Testy Test', { is_test: true })
];
export const LOANS: Row[] = [
   ...LATE.map(([late, dollars], i) => loan(`l${i + 1}`, `u${i + 1}`, dollars, 0 - late)),
   // Paid back in parts: the first part is paid, the second was missed 10 days ago, the third is still to come.
   loan('l-separate', 'u-separate', 120, 6, {
      repaid_amount: 20,
      repayment_status: 'Partial',
      created_at: '2026-11-03T02:00:00Z',
      funded_at: '2026-11-03T02:00:00Z',
      repayment_schedule: [
         { due: '2026-11-25', amount: 20 },
         { due: '2026-12-15', amount: 20 },
         { due: '2026-12-31', amount: 80 }
      ]
   }),
   loan('l-written', 'u-written', 16.5, -22),
   loan('l-scam', 'u-scam', 16.5, -40),
   loan('l-today', 'u-today', 25, 0),
   // Marked too, and not late yet.
   loan('l-soon', 'u-soon', 40, 2),
   loan('l-paid', 'u-paid', 22, -6, { repayment_status: 'Paid', repaid_amount: 22, repaid_at: `${day(-8)}T03:00:00Z` }),
   loan('l-test', 'u-test', 500, -9, { is_test: true })
];
export const MARKS: Row = { 'l-separate': 'separate', 'l-written': 'written_down', 'l-scam': 'scam', 'l-soon': 'separate' };

export const db = {
   tables: {} as Record<string, Row[]>,
   /** Database functions, and the server's own by "function action" ("admin-messenger wa_chats"). */
   rpc: {} as Record<string, Answer>,
   fail: new Set<string>()
};

/** Everything readable again, with these loans and marks. */
export function scene({ loans = LOANS, marks = MARKS, fail = [] }: { loans?: Row[]; marks?: Row; fail?: string[] } = {}): void {
   db.tables = {
      loans: loans.map((row) => ({ ...row })),
      users: USERS.map((row) => ({ ...row })),
      borrower_categories: [],
      loan_not_counted: Object.entries(marks).map(([loan_id, kind]) => ({ loan_id, kind })),
      referral_codes: [{ id: 'code-1', code: 'MAHJID' }]
   };
   db.fail = new Set(fail);
   db.rpc = {
      // As the database answers: one row for every open, real loan.
      admin_loan_labels: () =>
         db.tables.loans
            .filter((l) => l.repayment_status !== 'Paid' && !l.is_test)
            .map((l) => ({
               loan_id: l.id,
               money: 'own',
               not_counted: db.tables.loan_not_counted.find((m) => m.loan_id === l.id)?.kind ?? null
            })),
      // As the database does: the mark changes, `loans` does not.
      admin_set_loan_not_counted: (args) => {
         const rest = db.tables.loan_not_counted.filter((m) => m.loan_id !== args?.p_loan);
         db.tables.loan_not_counted = args?.p_kind ? [...rest, { loan_id: args.p_loan, kind: args.p_kind }] : rest;
         return null;
      },
      admin_old_loan_plans: () => [],
      admin_reminder_reach: () => [],
      admin_messenger_read_states: () => [],
      // A chat with everyone who has a loan out, each with the loan the server puts on the chat.
      'admin-messenger wa_chats': () => ({
         ok: true,
         chats: db.tables.loans.filter((l) => l.repayment_status !== 'Paid' && !l.is_test).map((l) => chat(l))
      })
   };
}

const chat = (l: Row): Row => ({
   contactId: `chat-${l.id}`,
   name: db.tables.users.find((u) => u.id === l.borrower_user_id)?.display_name,
   phone: null,
   lastActivityAt: null,
   unread: 0,
   lastText: 'Hello po',
   lastDirection: 1,
   lastAt: null,
   user: null,
   person: {
      userId: l.borrower_user_id,
      loans: { repaid: 0, repaidLate: 0, totalBorrowed: 1, requested: 1, lastLoanAt: null },
      activeLoan: {
         amount: l.loan_amount,
         owed: Number(l.total_repayment_amount) - Number(l.repaid_amount),
         dueDate: l.due_date,
         dueTimezone: l.due_timezone,
         repaidAmount: l.repaid_amount,
         schedule: l.repayment_schedule,
         fundedAt: l.funded_at,
         status: l.repayment_status
      }
   },
   matchedBy: 'whatsapp'
});

const unreadable = (what: string) => ({ data: null, count: null, error: { message: `${what} could not be read` } });
const same = (a: unknown, b: unknown): boolean => (a ?? null) === (b ?? null);

function from(table: string) {
   const tests: Array<(row: Row) => boolean> = [];
   let max = Infinity;
   let one = false;
   const answer = () => {
      if (db.fail.has(table)) return unreadable(table);
      const rows = (db.tables[table] ?? []).filter((row) => tests.every((test) => test(row)));
      const data = rows.slice(0, max).map((row) => {
         if (table !== 'loans') return { ...row };
         return { ...row, borrower: db.tables.users.find((u) => u.id === row.borrower_user_id) ?? null };
      });
      return { data: one ? (data[0] ?? null) : data, count: rows.length, error: null };
   };
   const query: Record<string, unknown> = {
      then: (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) => Promise.resolve(answer()).then(ok, bad),
      limit: (n: number) => {
         max = n;
         return query;
      }
   };
   const keep =
      (test: (value: unknown, arg: unknown) => boolean) =>
      (column: string, ...args: unknown[]) => {
         tests.push((row) => test(row[column], args[args.length - 1]));
         return query;
      };
   query.eq = query.is = keep(same);
   query.not = keep((value, arg) => !same(value, arg));
   query.in = keep((value, arg) => (arg as unknown[]).includes(value));
   query.single = query.maybeSingle = () => {
      one = true;
      return query;
   };
   for (const step of ['select', 'order', 'or', 'neq', 'gt', 'gte', 'lt', 'lte', 'range']) query[step] = () => query;
   return query;
}

const ask = async (name: string, args?: Row) =>
   db.fail.has(name) || !db.rpc[name] ? unreadable(name) : { data: await db.rpc[name](args), error: null };
const supabase = {
   from,
   rpc: ask,
   functions: { invoke: (name: string, { body }: { body?: Row } = {}) => ask(`${name} ${body?.action}`, body) },
   auth: { getUser: async () => ({ data: { user: null }, error: null }) }
};
export const client = { getSupabaseBrowserClient: () => supabase, isSupabaseBrowserConfigured: () => true };

/** A page as the team sees it. `end()` takes it off the screen again. */
export async function draw(node: ReactNode, at = '/admin') {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   const box = document.body.appendChild(document.createElement('div'));
   const root = createRoot(box);
   await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [at] }, node)));
   const text = () => (box.textContent ?? '').replace(/\s+/g, ' ').trim();
   /** Waits until this is on the screen; true when it is. */
   const shows = async (words: string | RegExp): Promise<boolean> => {
      const there = () => (typeof words === 'string' ? text().includes(words) : words.test(text()));
      for (let i = 0; i < 200 && !there(); i += 1) await act(async () => new Promise<void>((done) => setTimeout(done, 5)));
      return there();
   };
   const end = async () => {
      await act(async () => root.unmount());
      box.remove();
   };
   return { box, text, shows, end };
}
