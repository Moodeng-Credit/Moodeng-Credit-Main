// A made-up board for Admin → Agencies: made-up companies, people, amounts and links. It shows every part of the
// screen without an account (src/views/dashboard-v2/AgenciesPreview.tsx). The sums and labels are worked out the
// way the server does it (public.admin_agency_board), so the sample cannot say something the real board never says.
import type {
   AgencyBoard,
   AgencyEmployer,
   AgencyEvent,
   AgencyMove,
   AgencyPayday,
   AgencyPaydayRow,
   AgencySelfLoan,
   AgencyWorker
} from '@/lib/agency/admin';
import { addDays, daysBetween } from '@/lib/agency/company';

const iso = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/** Pay days before today (newest first) and from today on (soonest first). A day past the month's end = its last day. */
const paydaysAround = (today: string, days: number[]): { past: string[]; next: string[] } => {
   const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
   const all = new Set<string>();
   for (let offset = -4; offset <= 2; offset += 1) {
      const first = new Date(Date.UTC(year, month - 1 + offset, 1));
      const [y, m] = [first.getUTCFullYear(), first.getUTCMonth() + 1];
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (const d of days) all.add(iso(y, m, Math.min(d, last)));
   }
   const sorted = [...all].sort();
   return { past: sorted.filter((d) => d < today).reverse(), next: sorted.filter((d) => d >= today) };
};

/** A Manila clock time on a day, as the server's timestamps. */
const at = (day: string, time: string): string => `${day}T${time}:00+08:00`;
/** Due dates are kept as midnight UTC. */
const dueStamp = (day: string): string => `${day}T00:00:00+00:00`;
const cents = (n: number): number => Math.round(n * 100) / 100;

const PEOPLE = {
   kristine: { user_id: 'sample-person-1', name: 'Kristine Dizon', username: 'sample_kristine' },
   marco: { user_id: 'sample-person-2', name: 'Marco Villanueva', username: 'sample_marco' },
   joy: { user_id: 'sample-person-3', name: 'Joy Ramos', username: 'sample_joy' },
   paolo: { user_id: 'sample-person-4', name: 'Paolo Santos', username: 'sample_paolo' },
   liza: { user_id: 'sample-person-5', name: 'Liza Navarro', username: 'sample_liza' },
   ben: { user_id: 'sample-person-6', name: 'Ben Aquino', username: 'sample_ben' },
   carla: { user_id: 'sample-person-7', name: 'Carla Mendoza', username: null }
} as const;
type Person = keyof typeof PEOPLE;

const NORTHWIND = { id: 'sample-northwind', name: 'Northwind Support Co.', pay_rail: 'bank', days: [15, 30] } as const;
const HARBOR = { id: 'sample-harbor', name: 'Blue Harbor BPO', pay_rail: 'usdc', days: [5, 20] } as const;
/** Northwind's lists are in pesos, at one rate, with a limit per person. */
const RATE = 64.24;
const LIMIT = 3000;
const pesos = (usd: number): number => Math.min(Math.round(usd * RATE), LIMIT);
const SHORT_EXPECTED = pesos(27.5) + pesos(44);
const SANDBOX = { id: 'sample-sandbox', name: 'Sandbox Co', pay_rail: 'bank' } as const;

export const agencyBoardSample = (today: string): AgencyBoard => {
   const north = paydaysAround(today, [...NORTHWIND.days]);
   const harbor = paydaysAround(today, [...HARBOR.days]);
   const [sentDay, shortPaidDay, lateDay, noPayDay] = north.past;
   const start = addDays(noPayDay, -25);
   const movedInTimeAt = addDays(today, -1);

   const row = (loan: number, who: Person, amount: number, due: string, more: Partial<AgencyPaydayRow> = {}): AgencyPaydayRow => {
      const paid = more.paid ?? false;
      return {
         loan_id: `sample-loan-${loan}`,
         tracking_id: `SAMPLE-${loan}`,
         user_id: PEOPLE[who].user_id,
         name: PEOPLE[who].name,
         state: 'listed',
         reason: null,
         // What is left to pay: nothing, once it is paid.
         amount: paid ? 0 : amount,
         take: null,
         take_usd: null,
         rest: null,
         paid,
         paid_on: null,
         due_on: due,
         late: !paid && due < today,
         vault: false,
         ...more
      };
   };

   const payday = (
      id: string,
      company: typeof NORTHWIND | typeof HARBOR,
      payOn: string,
      loans: AgencyPaydayRow[],
      more: Partial<AgencyPayday> = {}
   ): AgencyPayday => {
      const inPesos = company.id === NORTHWIND.id;
      const rows = loans.map((r) => {
         if (r.paid || r.state !== 'listed') return r;
         const take = inPesos ? pesos(r.amount) : r.amount;
         const takeUsd = inPesos && take === LIMIT ? cents(take / RATE) : r.amount;
         return { ...r, take, take_usd: takeUsd, rest: cents(r.amount - takeUsd) };
      });
      const onList = rows.filter((r) => r.state !== 'self');
      const open = onList.filter((r) => !r.paid);
      const paid = onList.filter((r) => r.paid);
      const lastPaid =
         paid
            .map((r) => r.paid_on ?? '')
            .sort()
            .pop() || null;
      const allPaid = !open.length && paid.length > 0;
      const daysLate = more.landed_on
         ? Math.max(0, daysBetween(payOn, more.landed_on))
         : more.no_pay_at
           ? null
           : allPaid && lastPaid
             ? Math.max(0, daysBetween(payOn, lastPaid))
             : open.length && today > payOn
               ? daysBetween(payOn, today)
               : null;
      return {
         id,
         employer_id: company.id,
         employer: company.name,
         pay_rail: company.pay_rail,
         pay_on: payOn,
         moved_to: null,
         moved_at: null,
         moved_in_time: null,
         moved_by: null,
         sent_at: null,
         sent_on: null,
         sent_ref: null,
         currency: inPesos ? 'PHP' : 'USD',
         rate: inPesos ? RATE : null,
         rate_on: inPesos ? addDays(payOn < today ? payOn : today, -2) : null,
         waiting: false,
         sent_amount: null,
         landed_on: null,
         landed_amount: null,
         expected_amount: null,
         landed_note: null,
         no_pay_at: null,
         no_pay_note: null,
         to_take: cents(open.reduce((sum, r) => sum + (r.take ?? 0), 0)),
         to_take_usd: cents(open.reduce((sum, r) => sum + (r.take_usd ?? 0), 0)),
         open_count: open.length,
         paid_count: paid.length,
         last_paid_on: lastPaid,
         days_late: daysLate,
         landed: more.no_pay_at ? 'no' : more.landed_on ? 'yes' : allPaid ? 'paid' : 'not yet',
         rows,
         ...more
      };
   };

   const open = north.next[0];
   const moved = harbor.next[0];
   const allPaid = harbor.past[0];
   const paydays: AgencyPayday[] = [
      payday('sample-list-open', NORTHWIND, open, [
         row(1, 'kristine', 33, addDays(open, 1)),
         row(2, 'liza', 22, addDays(open, 2), { state: 'self', reason: 'left' }),
         row(3, 'marco', 22, addDays(open, 1))
      ]),
      payday(
         'sample-list-moved',
         HARBOR,
         moved,
         [
            row(4, 'ben', 27.5, addDays(moved, 1), { state: 'self', reason: 'consent_off' }),
            row(5, 'paolo', 38.5, addDays(moved, 4), { vault: true })
         ],
         { moved_to: addDays(moved, 3), moved_at: at(movedInTimeAt, '10:20'), moved_in_time: true, moved_by: 'Dana Lim' }
      ),
      payday(
         'sample-list-sent',
         NORTHWIND,
         sentDay,
         [row(6, 'kristine', 27.5, addDays(sentDay, 4)), row(7, 'marco', 49.5, addDays(sentDay, 4))],
         { sent_at: at(sentDay, '16:05'), sent_on: sentDay, sent_ref: 'SAMPLE-REF-3', sent_amount: pesos(27.5) + pesos(49.5) }
      ),
      payday('sample-list-paid', HARBOR, allPaid, [
         row(8, 'ben', 22, addDays(allPaid, 1), { paid: true, paid_on: allPaid }),
         row(9, 'paolo', 33, addDays(allPaid, 1), { paid: true, paid_on: allPaid })
      ]),
      payday(
         'sample-list-short',
         NORTHWIND,
         shortPaidDay,
         [
            row(10, 'kristine', 22, addDays(shortPaidDay, 1), { state: 'not_taken', reason: 'no_pay' }),
            row(11, 'liza', 27.5, addDays(shortPaidDay, 1), { paid: true, paid_on: shortPaidDay }),
            row(12, 'marco', 44, addDays(shortPaidDay, 1), { paid: true, paid_on: shortPaidDay })
         ],
         {
            sent_at: at(shortPaidDay, '09:30'),
            sent_on: shortPaidDay,
            sent_ref: 'SAMPLE-REF-2',
            sent_amount: SHORT_EXPECTED,
            landed_on: shortPaidDay,
            landed_amount: SHORT_EXPECTED - 25,
            expected_amount: SHORT_EXPECTED,
            landed_note: 'The transfer fee came off the total. They will add it next time.'
         }
      ),
      payday(
         'sample-list-late',
         NORTHWIND,
         lateDay,
         [
            row(13, 'kristine', 16.5, addDays(lateDay, 5), { paid: true, paid_on: addDays(lateDay, 2) }),
            row(14, 'liza', 27.5, addDays(lateDay, 5), { paid: true, paid_on: addDays(lateDay, 2) })
         ],
         {
            moved_to: addDays(lateDay, 2),
            moved_at: at(addDays(lateDay, 1), '11:00'),
            moved_in_time: false,
            moved_by: 'team',
            sent_at: at(addDays(lateDay, 2), '08:40'),
            sent_on: addDays(lateDay, 2),
            sent_ref: 'SAMPLE-REF-1',
            sent_amount: pesos(16.5) + pesos(27.5),
            landed_on: addDays(lateDay, 2),
            landed_amount: pesos(16.5) + pesos(27.5),
            expected_amount: pesos(16.5) + pesos(27.5)
         }
      ),
      payday(
         'sample-list-no-pay',
         NORTHWIND,
         noPayDay,
         [
            row(15, 'kristine', 16.5, addDays(noPayDay, 1), { paid: true, paid_on: addDays(noPayDay, 1) }),
            // "Pay did not come" takes everyone still on the list off it: they pay by themselves.
            row(16, 'marco', 11, addDays(noPayDay, 1), { state: 'not_taken', reason: 'no_pay' })
         ],
         { no_pay_at: at(addDays(noPayDay, 3), '15:00'), no_pay_note: 'Their client paid late. Sam told us by phone.' }
      )
   ].sort((a, b) => b.pay_on.localeCompare(a.pay_on) || a.employer.localeCompare(b.employer));

   const worker = (
      who: Person,
      company: typeof NORTHWIND | typeof HARBOR,
      askedAt: string,
      more: Partial<AgencyWorker> = {}
   ): AgencyWorker => ({
      id: `sample-worker-${who}`,
      employer_id: company.id,
      employer: company.name,
      ...PEOPLE[who],
      status: 'asked',
      asked_at: askedAt,
      decided_at: null,
      decided_by: null,
      payday_days: null,
      said_before: null,
      payday_differs: false,
      // They agree in the same tap that asks the company.
      consent_at: askedAt,
      consent_off_at: null,
      ...more
   });
   const leftAt = at(addDays(today, -2), '14:10');
   const turnedOffAt = at(addDays(today, -3), '19:45');
   const workers: AgencyWorker[] = [
      worker('carla', HARBOR, at(addDays(today, -1), '09:15')),
      worker('joy', NORTHWIND, at(addDays(today, -2), '20:30')),
      worker('paolo', HARBOR, at(addDays(start, 4), '12:00'), {
         status: 'confirmed',
         decided_at: at(addDays(start, 5), '09:10'),
         decided_by: 'Dana Lim',
         payday_days: [5, 20],
         said_before: [5, 20]
      }),
      worker('ben', HARBOR, at(addDays(start, 3), '18:20'), {
         status: 'withdrawn',
         decided_at: at(addDays(start, 5), '09:12'),
         decided_by: 'Dana Lim',
         payday_days: [5, 20],
         consent_off_at: turnedOffAt
      }),
      worker('liza', NORTHWIND, at(addDays(start, 2), '08:05'), {
         status: 'left',
         decided_at: leftAt,
         decided_by: 'Sam Rivera',
         payday_days: [15, 30],
         said_before: [15, 30],
         consent_off_at: leftAt
      }),
      worker('marco', NORTHWIND, at(addDays(start, 1), '21:40'), {
         status: 'confirmed',
         decided_at: at(addDays(start, 2), '10:00'),
         decided_by: 'Sam Rivera',
         payday_days: [15, 30],
         said_before: [10, 25],
         payday_differs: true
      }),
      worker('kristine', NORTHWIND, at(start, '13:25'), {
         status: 'confirmed',
         decided_at: at(addDays(start, 1), '10:30'),
         decided_by: 'team',
         payday_days: [15, 30],
         said_before: [15, 30]
      })
   ];

   const employer = (
      company: { id: string; name: string; pay_rail: AgencyEmployer['pay_rail'] },
      more: Omit<AgencyEmployer, 'id' | 'name' | 'pay_rail' | 'created_at' | 'asked' | 'confirmed'>
   ): AgencyEmployer => ({
      id: company.id,
      name: company.name,
      pay_rail: company.pay_rail,
      created_at: at(addDays(start, -3), '11:00'),
      asked: workers.filter((w) => w.employer_id === company.id && w.status === 'asked').length,
      confirmed: workers.filter((w) => w.employer_id === company.id && w.status === 'confirmed').length,
      ...more
   });
   const employers: AgencyEmployer[] = [
      employer(HARBOR, {
         staff_code: 'SAMP2BHB',
         payday_days: [...HARBOR.days],
         is_test: false,
         active: true,
         note: null,
         pay_note: null,
         currency: 'USD',
         limit: null,
         contacts: [
            {
               id: 'sample-contact-dana',
               name: 'Dana Lim',
               email: 'dana@example.com',
               link: 'live',
               link_made_at: at(addDays(start, -2), '10:00'),
               expires_at: at(addDays(start, 178), '10:00'),
               last_seen_at: at(movedInTimeAt, '10:18')
            }
         ]
      }),
      employer(NORTHWIND, {
         staff_code: 'SAMP3NWS',
         payday_days: [...NORTHWIND.days],
         is_test: false,
         active: true,
         note: 'Sam answers fastest by email, before noon.',
         pay_note: 'Send the total to the Moodeng account Sam already has.',
         currency: 'PHP',
         limit: LIMIT,
         contacts: [
            {
               id: 'sample-contact-sam',
               name: 'Sam Rivera',
               email: 'sam@example.com',
               link: 'live',
               link_made_at: at(addDays(start, -2), '10:30'),
               expires_at: at(addDays(start, 178), '10:30'),
               last_seen_at: at(addDays(today, -2), '14:08')
            },
            {
               id: 'sample-contact-alex',
               name: 'Alex Reyes',
               email: 'alex@example.com',
               link: 'expired',
               link_made_at: at(addDays(today, -200), '10:30'),
               expires_at: at(addDays(today, -20), '10:30'),
               last_seen_at: null
            }
         ]
      }),
      employer(SANDBOX, {
         staff_code: 'SAMP4SBX',
         payday_days: null,
         is_test: true,
         active: false,
         note: 'Only for trying things out.',
         pay_note: null,
         currency: 'USD',
         limit: null,
         contacts: [
            {
               id: 'sample-contact-test',
               name: 'Test Contact',
               email: null,
               link: 'off',
               link_made_at: at(addDays(start, -2), '12:00'),
               expires_at: at(addDays(start, 178), '12:00'),
               last_seen_at: null
            }
         ]
      })
   ];

   const move = (
      loan: number,
      who: Person,
      company: typeof NORTHWIND | typeof HARBOR,
      kind: AgencyMove['kind'],
      from: string,
      days: number,
      createdAt: string,
      by: string
   ): AgencyMove => ({
      created_at: createdAt,
      kind,
      days,
      previous_due_date: dueStamp(from),
      new_due_date: dueStamp(addDays(from, days)),
      loan_id: `sample-loan-${loan}`,
      tracking_id: `SAMPLE-${loan}`,
      user_id: PEOPLE[who].user_id,
      name: PEOPLE[who].name,
      employer: company.name,
      moved_by: by
   });
   const newestFirst = <T extends { created_at: string }>(list: T[]): T[] =>
      [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
   const moves = newestFirst([
      move(5, 'paolo', HARBOR, 'pay_late', addDays(moved, 1), 3, at(movedInTimeAt, '10:20'), 'Dana Lim'),
      move(7, 'marco', NORTHWIND, 'in_transit', addDays(sentDay, 1), 3, at(sentDay, '16:05'), 'Sam Rivera'),
      move(6, 'kristine', NORTHWIND, 'in_transit', addDays(sentDay, 1), 3, at(sentDay, '16:05'), 'Sam Rivera'),
      move(14, 'liza', NORTHWIND, 'team', addDays(lateDay, 3), 2, at(addDays(lateDay, 1), '11:00'), 'team'),
      move(13, 'kristine', NORTHWIND, 'team', addDays(lateDay, 3), 2, at(addDays(lateDay, 1), '11:00'), 'team')
   ]);

   const event = (
      createdAt: string,
      kind: string,
      company: { name: string },
      actor: string,
      who: Person | null = null,
      detail: AgencyEvent['detail'] = null
   ): AgencyEvent => ({ created_at: createdAt, kind, detail, employer: company.name, name: who ? PEOPLE[who].name : null, actor });
   const events = newestFirst([
      event(at(movedInTimeAt, '10:20'), 'pay_late', HARBOR, 'Dana Lim', null, {
         moved: 1,
         late: 0,
         capped: 0,
         from: moved,
         to: addDays(moved, 3),
         in_time: true
      }),
      event(at(addDays(today, -1), '09:15'), 'asked', HARBOR, 'the person', 'carla'),
      event(at(addDays(today, -2), '20:30'), 'asked', NORTHWIND, 'the person', 'joy'),
      event(leftAt, 'left', NORTHWIND, 'Sam Rivera', 'liza', { open_loans: 1 }),
      event(turnedOffAt, 'withdrawn', HARBOR, 'the person', 'ben'),
      event(at(sentDay, '16:05'), 'sent', NORTHWIND, 'Sam Rivera', null, {
         moved: 2,
         late: 0,
         capped: 0,
         amount: pesos(27.5) + pesos(49.5),
         currency: 'PHP',
         sent_on: sentDay,
         ref: 'SAMPLE-REF-3'
      }),
      event(at(shortPaidDay, '17:00'), 'landed', NORTHWIND, 'team', null, {
         landed_on: shortPaidDay,
         received: SHORT_EXPECTED - 25,
         expected: SHORT_EXPECTED,
         currency: 'PHP',
         days_late: 0
      }),
      event(at(shortPaidDay, '09:20'), 'row_not_taken', NORTHWIND, 'Sam Rivera', 'kristine', { reason: 'no_pay' }),
      event(at(addDays(lateDay, 1), '11:00'), 'pay_late', NORTHWIND, 'team', null, {
         moved: 2,
         late: 0,
         capped: 0,
         from: lateDay,
         to: addDays(lateDay, 2),
         in_time: false
      }),
      event(at(addDays(noPayDay, 3), '15:00'), 'no_pay', NORTHWIND, 'team'),
      event(at(addDays(start, 2), '10:00'), 'confirmed', NORTHWIND, 'Sam Rivera', 'marco', {
         payday_days: [15, 30],
         said_before: [10, 25]
      }),
      event(at(addDays(start, -1), '09:00'), 'limit_set', NORTHWIND, 'Sam Rivera', null, { from: null, to: LIMIT, currency: 'PHP' }),
      event(at(addDays(start, -2), '10:30'), 'link_made', NORTHWIND, 'team'),
      event(at(addDays(start, -3), '11:00'), 'employer_added', NORTHWIND, 'team', null, { name: NORTHWIND.name })
   ]);

   // Everyone who pays by themselves, as the server lists them: a loan that was never on a list (due before the
   // next pay day), and every unpaid row that is off its list.
   const selfLoans: AgencySelfLoan[] = [
      {
         loan_id: 'sample-loan-17',
         tracking_id: 'SAMPLE-17',
         user_id: PEOPLE.paolo.user_id,
         name: PEOPLE.paolo.name,
         employer: HARBOR.name,
         state: 'self' as const,
         reason: 'before_payday',
         pay_on: null,
         amount: 16.5,
         due_on: addDays(today, 2)
      },
      ...paydays.flatMap((p) =>
         p.rows
            .filter((r) => !r.paid && r.state !== 'listed')
            .map((r) => ({
               loan_id: r.loan_id,
               tracking_id: r.tracking_id,
               user_id: r.user_id,
               name: r.name,
               employer: p.employer,
               state: r.state as 'self' | 'not_taken',
               reason: r.reason,
               pay_on: p.pay_on,
               amount: r.amount,
               due_on: r.due_on
            }))
      )
   ].sort((a, b) => (a.due_on ?? '').localeCompare(b.due_on ?? ''));

   return {
      mode: 'test',
      today,
      rules: { move_max_days: 7, sent_days: 3, max_total_days: 14, team_max_total_days: 30 },
      employers,
      workers,
      paydays,
      self_loans: selfLoans,
      moves,
      events
   };
};
