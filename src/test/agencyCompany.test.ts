import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
   activityLine,
   companyActions,
   companyInitials,
   fetchCompanyPage,
   initials,
   lateDayChoices,
   lateToast,
   limitRule,
   limitText,
   listAsText,
   listPill,
   money,
   parseCompanyPage,
   parseLimit,
   type PaydayList,
   paydaysLabel,
   prettyStaffCode,
   rateLine,
   rowLine,
   sentDayChoices,
   sortLists,
   staffPill
} from '@/lib/agency/company';
import { applyDemo, demoPage, paydaysAround } from '@/lib/agency/demo';
import { companyLink, forgetCompanyLink, onCompanyLink, readCompanyLink, stashCompanyLink } from '@/lib/agency/link';

// The company page of the agency flow: what the app does with each answer from the database, the made-up demo
// (it must follow the real page's rules), and the private link (its secret must leave the address bar).

type Reply = { data: unknown; error: { code?: string; message?: string } | null; status?: number };
const supa = vi.hoisted(() => ({ reply: { data: null, error: null } as Reply, rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: supa.rpc }),
   isSupabaseBrowserConfigured: () => true
}));

const SECRET = 'a1'.repeat(32);
const TODAY = '2026-12-22';
const SERVER_PAGE = {
   ok: true,
   today: TODAY,
   company: { name: 'Northwind Support Co.', pay_rail: 'wise', staff_code: 'NW7K4M2Q', payday_days: [15, 31], pay_note: 'One transfer.' },
   contact: { name: 'Sam' },
   rules: { move_max_days: 7, sent_days: 3 },
   staff: [
      {
         key: 'k1',
         name: 'Joy Ramos',
         status: 'confirmed',
         asked_on: '2026-12-01',
         payday_days: [15, 31],
         user_id: 'must-not-pass',
         reason: 'rent'
      },
      { key: 'k2', name: 'Marco Villanueva', status: 'asked', asked_on: '2026-12-21', payday_days: null },
      { key: 'k3', name: 'Someone', status: 'a status from the future' }
   ],
   paydays: [
      {
         key: 'p1',
         pay_on: '2026-12-31',
         new_pay_on: null,
         status: 'open',
         auto: false,
         can_move: true,
         can_send: true,
         total: 44,
         rows: [
            { key: 'r1', name: 'Joy Ramos', status: 'take', amount: 27.5, reason: null, loan_id: 'must-not-pass' },
            { key: 'r2', name: 'Paolo Santos', status: 'take', amount: '16.5' },
            { key: 'r3', name: 'Liza Navarro', status: 'not_taken', amount: 16.5, reason: 'no_pay' }
         ]
      }
   ],
   activity: [
      {
         at: '2026-12-21T02:10:00Z',
         kind: 'pay_late',
         name: null,
         by: 'You',
         info: { from: '2026-12-15', to: '2026-12-18', moved: 2, late: 0 }
      },
      { at: '2026-12-20T02:10:00Z', kind: 'link_made', by: 'Moodeng', info: {} }
   ]
};

beforeEach(() => {
   supa.reply = { data: null, error: null };
   supa.rpc.mockReset();
   supa.rpc.mockImplementation(async () => supa.reply);
   forgetCompanyLink();
   window.history.replaceState(null, '', '/');
});

describe('reading the page', () => {
   it('a closed link, the switch being off and rubbish all read as nothing', () => {
      for (const raw of [null, undefined, 'x', {}, { ok: false }, { ok: true }, { ok: true, today: TODAY, company: { name: 'A' } }])
         expect(parseCompanyPage(raw)).toBeNull();
   });

   it('keeps only what the page shows: names, statuses, amounts, dates', () => {
      const page = parseCompanyPage(SERVER_PAGE);
      expect(page?.company).toEqual({
         name: 'Northwind Support Co.',
         payRail: 'wise',
         staffCode: 'NW7K4M2Q',
         paydayDays: [15, 31],
         payNote: 'One transfer.',
         // A server from before the limit and the pesos: dollars, no limit.
         currency: 'USD',
         limit: null
      });
      // An unknown status is left out, and nothing the server did not mean for the page rides along.
      expect(page?.staff).toEqual([
         { key: 'k1', name: 'Joy Ramos', status: 'confirmed', askedOn: '2026-12-01', paydayDays: [15, 31] },
         { key: 'k2', name: 'Marco Villanueva', status: 'asked', askedOn: '2026-12-21', paydayDays: null }
      ]);
      expect(JSON.stringify(page)).not.toContain('must-not-pass');
      expect(JSON.stringify(page)).not.toContain('rent');
      // An amount shows only on a row that is still to take.
      expect(page?.paydays[0].rows.map((r) => r.amount)).toEqual([27.5, 16.5, null]);
      // Only the kinds the page knows how to say.
      expect(page?.activity.map((a) => a.kind)).toEqual(['pay_late']);
   });

   it('a peso list: whole pesos, their dollars, the fixed rate, and the limit', () => {
      const list = SERVER_PAGE.paydays[0];
      const page = parseCompanyPage({
         ...SERVER_PAGE,
         company: { ...SERVER_PAGE.company, currency: 'PHP', limit: 3000 },
         paydays: [
            {
               ...list,
               currency: 'PHP',
               rate: 64.24,
               waiting: false,
               total: 2827,
               rows: [
                  { key: 'r1', name: 'Joy Ramos', status: 'take', amount: 1767, usd: 27.5 },
                  { key: 'r3', name: 'Liza Navarro', status: 'not_taken', amount: 1060, usd: 16.5, reason: 'no_pay' }
               ]
            },
            {
               ...list,
               key: 'p2',
               currency: 'USD',
               waiting: true,
               total: 0,
               rows: [{ key: 'r4', name: 'Ben Aquino', status: 'take', amount: null }]
            }
         ],
         activity: [
            { at: '2026-12-21T02:10:00Z', kind: 'limit_set', by: 'You', info: { amount: 3000, currency: 'PHP' } },
            { at: '2026-12-20T02:10:00Z', kind: 'limit_set', by: 'Moodeng', info: { amount: null, currency: 'PHP' } },
            { at: '2026-12-15T02:10:00Z', kind: 'sent', by: 'You', info: { amount: 2827, currency: 'PHP', sent_on: '2026-12-15' } }
         ]
      });
      expect(page?.company).toMatchObject({ currency: 'PHP', limit: 3000 });
      expect(page?.paydays[0]).toMatchObject({ currency: 'PHP', rate: 64.24, waiting: false, total: 2827 });
      expect(page?.paydays[0].rows.map((r) => [r.amount, r.usd])).toEqual([
         [1767, 27.5],
         [null, null]
      ]);
      expect(page?.paydays[1]).toMatchObject({ waiting: true, rate: null });
      expect(page?.activity.map((a) => activityLine(a).text)).toEqual([
         'You set a limit: ₱3,000 from one person’s pay, each payday.',
         'Moodeng took the limit off.',
         expect.stringContaining('₱2,827')
      ]);
      // Whole pesos go into the company's own sheet.
      expect(listAsText(page!.paydays[0])).toBe('Joy Ramos\t1767');
   });

   it('asks the one function with the link, and nothing at all for something that cannot be a link', async () => {
      expect(await fetchCompanyPage('short')).toBeNull();
      expect(await fetchCompanyPage(`${SECRET}!`)).toBeNull();
      expect(await fetchCompanyPage(null)).toBeNull();
      expect(supa.rpc).not.toHaveBeenCalled();
      supa.reply = { data: SERVER_PAGE, error: null, status: 200 };
      expect((await fetchCompanyPage(SECRET))?.contactName).toBe('Sam');
      expect(supa.rpc).toHaveBeenCalledWith('agency_page', { p_token: SECRET });
   });

   it('a database without the functions yet looks like a closed link; a failed read does not', async () => {
      supa.reply = { data: null, error: { code: 'PGRST202' }, status: 404 };
      expect(await fetchCompanyPage(SECRET)).toBeNull();
      supa.reply = { data: null, error: { message: 'network' }, status: 500 };
      await expect(fetchCompanyPage(SECRET)).rejects.toThrow();
   });
});

describe('what the buttons send', () => {
   it('one tap confirms with the company\'s own pay days; "Other pay days" sends the picked ones', async () => {
      const act = companyActions(SECRET);
      supa.reply = { data: { status: 'confirmed' }, error: null };
      expect(await act.confirmStaff('k2', null)).toBe('confirmed');
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_confirm_staff', {
         p_token: SECRET,
         p_key: 'k2',
         p_works: true,
         p_payday_days: null
      });
      await act.confirmStaff('k2', [5, 20]);
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_confirm_staff', {
         p_token: SECRET,
         p_key: 'k2',
         p_works: true,
         p_payday_days: [5, 20]
      });
      supa.reply = { data: { status: 'declined' }, error: null };
      expect(await act.notWithUs('k2')).toBe('declined');
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_confirm_staff', {
         p_token: SECRET,
         p_key: 'k2',
         p_works: false,
         p_payday_days: null
      });
   });

   it('"sent" carries the total the company saw, so a list that changed is not marked', async () => {
      const act = companyActions(SECRET);
      supa.reply = { data: { status: 'changed', total: 27.5 }, error: null };
      expect(await act.markSent('p1', TODAY, 44, '  REF 1 ')).toEqual({ status: 'changed', total: 27.5 });
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_mark_sent', {
         p_token: SECRET,
         p_key: 'p1',
         p_sent_on: TODAY,
         p_total: 44,
         p_ref: 'REF 1'
      });
      supa.reply = { data: { status: 'moved', pay_on: '2027-01-02', moved: 3, late: 1, capped: 0 }, error: null };
      const late = await act.payLate('p1', '2027-01-02');
      expect(late).toEqual({ status: 'moved', payOn: '2027-01-02', moved: 3, late: 1, capped: 0 });
      // It never says "your staff are not late" when a date could not move.
      expect(late.status === 'moved' ? lateToast(late) : '').toBe('Moved to 2 January. 1 date could not move and stays as it was.');
      expect(lateToast({ status: 'moved', payOn: '2027-01-02', moved: 3, late: 0, capped: 0 })).toBe(
         'Moved to 2 January. Your staff are not late.'
      );
   });

   it('the limit goes out with the money on screen, and "no limit" as null', async () => {
      const act = companyActions(SECRET);
      supa.reply = { data: { status: 'saved', limit: 3000 }, error: null };
      expect(await act.setLimit(3000, 'PHP')).toBe('saved');
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_set_limit', { p_token: SECRET, p_limit: 3000, p_currency: 'PHP' });
      await act.setLimit(null, 'USD');
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_set_limit', { p_token: SECRET, p_limit: null, p_currency: 'USD' });
      supa.reply = { data: { status: 'changed' }, error: null };
      expect(await act.setLimit(50, 'USD')).toBe('changed');
      supa.reply = { data: { status: 'waiting' }, error: null };
      expect(await act.markSent('p1', TODAY, 0, '')).toEqual({ status: 'waiting' });
   });

   it('an answer it cannot read is never taken as a yes, and a failed call throws', async () => {
      const act = companyActions(SECRET);
      supa.reply = { data: { status: 'something new' }, error: null };
      expect(await act.confirmStaff('k2', null)).toBe('closed');
      expect(await act.setRow('r1', false, 'no_pay')).toBe('closed');
      expect(await act.setLimit(50, 'USD')).toBe('closed');
      expect(await act.payLate('p1', '2027-01-02')).toEqual({ status: 'closed' });
      expect(await act.markSent('p1', TODAY, 44, '')).toEqual({ status: 'closed' });
      supa.reply = { data: null, error: { message: 'down' } };
      await expect(act.staffLeft('k1')).rejects.toThrow();
   });
});

describe('the words on the page', () => {
   it('pay days, names, codes and money', () => {
      expect(paydaysLabel([31, 15])).toBe('the 15th and the last day');
      expect(paydaysLabel([1, 22])).toBe('the 1st and the 22nd');
      expect(paydaysLabel([3])).toBe('the 3rd');
      expect(paydaysLabel(null)).toBe('');
      expect(initials('Kristine Dela Cruz')).toBe('KC');
      expect(companyInitials('Northwind Support Co.')).toBe('NS');
      expect(prettyStaffCode('NW7K4M2Q')).toBe('NW7K-4M2Q');
      expect(money(16.5)).toBe('$16.50');
      expect(money(null)).toBe('$0.00');
      expect(money(1060, 'PHP')).toBe('₱1,060');
      expect(money(4568.5, 'PHP')).toBe('₱4,568.50');
      expect([limitText(3000, 'PHP'), limitText(50, 'USD'), limitText(12.5, 'USD')]).toEqual(['₱3,000', '$50', '$12.50']);
      expect(rateLine(64.2)).toBe('₱64.20 to $1, fixed for this list');
      expect(rateLine(null)).toBeNull();
   });

   it('a typed limit: whole pesos, or dollars and cents, inside the range the server takes', () => {
      expect(parseLimit('₱3,000', 'PHP')).toBe(3000);
      expect(parseLimit(' 50 ', 'PHP')).toBe(50);
      expect(parseLimit('$12.50', 'USD')).toBe(12.5);
      for (const bad of ['', '49', '500001', '1500.5', '-60', 'abc']) expect(parseLimit(bad, 'PHP')).toBeNull();
      for (const bad of ['0.5', '10001', '1.234', '1e3']) expect(parseLimit(bad, 'USD')).toBeNull();
      expect(limitRule('PHP')).toBe('Whole pesos from ₱50 to ₱500,000.');
      expect(limitRule('USD')).toBe('An amount from $1 to $10,000.');
   });

   it('a list says how far its pay day is, and what happened to it', () => {
      const list = parseCompanyPage(SERVER_PAGE)?.paydays[0] as PaydayList;
      expect(listPill(list, '2026-12-22')).toEqual({ text: 'Due in 9 days', tone: 'due' });
      expect(listPill(list, '2026-12-30').text).toBe('Due tomorrow');
      expect(listPill(list, '2026-12-31').text).toBe('Due today');
      expect(listPill(list, '2027-01-02').text).toBe('2 days ago');
      expect(listPill({ ...list, newPayOn: '2027-01-03' }, '2026-12-31').text).toBe('Due in 3 days');
      expect(listPill({ ...list, status: 'sent', sentOn: '2026-12-31' }, TODAY)).toEqual({ text: 'Sent 31 Dec', tone: 'ok' });
      expect(listPill({ ...list, status: 'landed', landedOn: '2027-01-01' }, TODAY).text).toBe('Landed 1 Jan');
      expect(listPill({ ...list, status: 'paid' }, TODAY).text).toBe('All paid');
      expect(rowLine(list.rows[0], false)).toBe('Take from pay');
      expect(rowLine(list.rows[0], true)).toBe('Comes out by itself');
      expect(rowLine(list.rows[2], false)).toBe('Could not take: no pay this time');
   });

   it('the days a company may pick', () => {
      const list = parseCompanyPage(SERVER_PAGE)?.paydays[0] as PaydayList;
      expect(lateDayChoices(list, 7)).toEqual([
         '2027-01-01',
         '2027-01-02',
         '2027-01-03',
         '2027-01-04',
         '2027-01-05',
         '2027-01-06',
         '2027-01-07'
      ]);
      expect(lateDayChoices({ ...list, canMove: false }, 7)).toEqual([]);
      expect(lateDayChoices(list, null)).toEqual([]);
      expect(sentDayChoices(TODAY).map((c) => c.day)).toEqual(['2026-12-22', '2026-12-21', '2026-12-20']);
   });

   it('the staff pill and the activity lines', () => {
      const page = parseCompanyPage(SERVER_PAGE);
      expect(staffPill(page?.staff ?? [])).toEqual({ text: '1 waiting for you', tone: 'due' });
      expect(staffPill((page?.staff ?? []).filter((s) => s.status !== 'asked'))?.text).toBe('All confirmed');
      expect(staffPill([])).toBeNull();
      expect(activityLine(page!.activity[0])).toEqual({
         text: 'You said pay is late: 15 Dec to 18 Dec. 2 dates moved.',
         when: '21 Dec, 10:10'
      });
   });

   it('lists still to come stay in date order; a list that was just sent keeps its place', () => {
      const list = parseCompanyPage(SERVER_PAGE)?.paydays[0] as PaydayList;
      const lists = [
         { ...list, key: 'past', payOn: '2026-12-15', status: 'paid' as const },
         { ...list, key: 'later', payOn: '2027-01-15' },
         { ...list, key: 'next', payOn: '2026-12-31', status: 'sent' as const },
         { ...list, key: 'older', payOn: '2026-11-30', status: 'landed' as const }
      ];
      expect(sortLists(lists, TODAY).map((l) => l.key)).toEqual(['next', 'later', 'past', 'older']);
   });
});

describe('the private link', () => {
   it('moves the secret out of the address before anything can record it', () => {
      window.history.replaceState(null, '', `/company#${SECRET}`);
      stashCompanyLink();
      expect(window.location.pathname + window.location.hash).toBe('/company');
      expect(readCompanyLink()).toBe(SECRET);
      expect(companyLink(SECRET)).toBe(`https://moodeng.app/company#${SECRET}`);
   });

   it('strips anything else after the #, and keeps nothing', () => {
      window.history.replaceState(null, '', '/company#not-a-link');
      stashCompanyLink();
      expect(window.location.hash).toBe('');
      expect(readCompanyLink()).toBeNull();
   });

   it('a link pasted into a tab that already shows the page is taken out too, and the page is told', () => {
      window.history.replaceState(null, '', '/company');
      stashCompanyLink();
      const heard = vi.fn();
      const stop = onCompanyLink(heard);
      // Only the part after "#" changes: the page does not load again.
      window.history.replaceState(null, '', `/company#${SECRET}`);
      window.dispatchEvent(new Event('hashchange'));
      expect(window.location.pathname + window.location.hash).toBe('/company');
      expect(readCompanyLink()).toBe(SECRET);
      expect(heard).toHaveBeenCalledTimes(1);
      // Rubbish after the "#" is cleaned away without waking the page.
      window.history.replaceState(null, '', '/company#nope');
      window.dispatchEvent(new Event('hashchange'));
      expect(window.location.hash).toBe('');
      expect(heard).toHaveBeenCalledTimes(1);
      stop();
   });

   it('leaves every other page alone, the demo included', () => {
      window.history.replaceState(null, '', `/company/demo#${SECRET}`);
      stashCompanyLink();
      expect(window.location.hash).toBe(`#${SECRET}`);
      expect(readCompanyLink()).toBeNull();
   });
});

describe('the public demo follows the real rules', () => {
   const now = '2026-12-22T03:00:00Z';
   const start = () => demoPage(TODAY);

   it('opens on pay days around today, with made-up people only', () => {
      expect(paydaysAround(TODAY)).toMatchObject({ before: '2026-12-15', next: expect.arrayContaining(['2026-12-30', '2027-01-15']) });
      expect(paydaysAround('2027-02-20').next[0]).toBe('2027-02-28');
      const page = start();
      expect(page.paydays.map((p) => [p.payOn, p.total])).toEqual([
         ['2026-12-30', 3887],
         ['2027-01-15', 2473],
         ['2026-12-15', 2827]
      ]);
      expect(page.staff.filter((s) => s.status === 'asked')).toHaveLength(2);
      // The total is what the rows add up to, in whole pesos.
      for (const list of page.paydays.filter((p) => p.status === 'open'))
         expect(list.rows.reduce((sum, r) => sum + (r.amount ?? 0), 0)).toBe(list.total);
   });

   it('a limit lowers every open list, never a sent one, and "no limit" puts the full amounts back', () => {
      const sent = applyDemo(start(), { type: 'sent', listKey: 'p-1', sentOn: TODAY, total: 3887, reference: '' }, now).page;
      const low = applyDemo(sent, { type: 'limit', limit: 1200 }, now);
      expect(low.reply).toBe('saved');
      expect(low.page.company.limit).toBe(1200);
      expect(low.page.paydays.map((p) => p.total)).toEqual([3887, 1200 + 1060, 2827]);
      expect(low.page.paydays[1].rows[0]).toMatchObject({ name: 'Ben Aquino', amount: 1200, usd: 18.68 });
      expect(low.page.activity[0]).toMatchObject({ kind: 'limit_set', amount: 1200, currency: 'PHP' });
      expect(applyDemo(low.page, { type: 'limit', limit: 1200 }, now).page).toBe(low.page);
      expect(applyDemo(low.page, { type: 'limit', limit: null }, now).page.paydays[1].total).toBe(2473);
   });

   it('the total is what is still to take: "could not take" lowers it, "undo" puts it back', () => {
      const off = applyDemo(start(), { type: 'row', key: 'r-1-paolo', take: false, reason: 'no_pay' }, now);
      expect(off.reply).toBe('not_taken');
      expect(off.page.paydays[0].total).toBe(2120);
      const back = applyDemo(off.page, { type: 'row', key: 'r-1-paolo', take: true, reason: null }, now);
      expect(back.page.paydays[0].total).toBe(3887);
      expect(back.page.activity.slice(0, 2).map((a) => a.kind)).toEqual(['row_take', 'row_not_taken']);
   });

   it('a pay day moves once, and not past the limit', () => {
      const far = applyDemo(start(), { type: 'late', listKey: 'p-1', newDay: '2027-01-07' }, now);
      expect(far.reply).toEqual({ status: 'too_far' });
      const moved = applyDemo(start(), { type: 'late', listKey: 'p-1', newDay: '2027-01-02' }, now);
      expect(moved.reply).toEqual({ status: 'moved', payOn: '2027-01-02', moved: 3, late: 0, capped: 0 });
      expect(moved.page.paydays[0]).toMatchObject({ newPayOn: '2027-01-02', canMove: false });
      expect(applyDemo(moved.page, { type: 'late', listKey: 'p-1', newDay: '2027-01-03' }, now).reply).toEqual({ status: 'used_up' });
   });

   it('"sent" needs the total on screen, works once, and closes the list', () => {
      const wrong = applyDemo(start(), { type: 'sent', listKey: 'p-1', sentOn: TODAY, total: 2827, reference: '' }, now);
      expect(wrong.reply).toEqual({ status: 'changed', total: 3887 });
      const sent = applyDemo(start(), { type: 'sent', listKey: 'p-1', sentOn: TODAY, total: 3887, reference: ' REF ' }, now);
      expect(sent.reply).toEqual({ status: 'sent', amount: 3887 });
      expect(sent.page.paydays[0]).toMatchObject({ status: 'sent', sentOn: TODAY, sentRef: 'REF', canSend: false, canMove: false });
      expect(applyDemo(sent.page, { type: 'sent', listKey: 'p-1', sentOn: TODAY, total: 3887, reference: '' }, now).reply).toEqual({
         status: 'already'
      });
      expect(applyDemo(sent.page, { type: 'row', key: 'r-1-joy', take: false, reason: 'other' }, now).reply).toBe('closed');
   });

   it("confirming uses the company's pay days; someone who left comes off the open lists", () => {
      const yes = applyDemo(start(), { type: 'confirm', key: 's-kristine', paydayDays: null }, now);
      expect(yes.reply).toBe('confirmed');
      expect(yes.page.staff[0]).toMatchObject({ status: 'confirmed', paydayDays: [15, 30] });
      expect(applyDemo(yes.page, { type: 'not_with_us', key: 's-kristine' }, now).reply).toBe('already');
      const gone = applyDemo(start(), { type: 'left', key: 's-liza' }, now);
      expect(gone.reply).toBe('left');
      expect(gone.page.paydays.map((p) => p.total)).toEqual([2827, 1413, 2827]);
      expect(gone.page.paydays[0].rows.find((r) => r.name === 'Liza Navarro')).toMatchObject({ status: 'do_not_take', amount: null });
   });

   it('Copy list: a line per person still to take from, name and amount, and never a formula', () => {
      const [first, second] = parseCompanyPage(SERVER_PAGE)!.paydays[0].rows;
      const row = (over: object) => ({ ...first, ...over });
      expect(listAsText(parseCompanyPage(SERVER_PAGE)!.paydays[0])).toBe('Joy Ramos\t27.50\nPaolo Santos\t16.50');
      const usd = 'USD' as const;
      const none = [row({ status: 'not_taken' }), row({ status: 'done' }), row({ status: 'do_not_take', amount: null })];
      expect(listAsText({ currency: usd, rows: none })).toBe('');
      expect(
         listAsText({ currency: usd, rows: [row({ name: '=HYPERLINK("x")' }), row({ name: '+1' }), row({ name: ' @a\tb\nc ' }), second] })
      ).toBe("'=HYPERLINK(\"x\")\t27.50\n'+1\t27.50\n'@a b c\t27.50\nPaolo Santos\t16.50");
   });

   it('a tap never changes the page it was given', () => {
      const page = start();
      const copy = JSON.stringify(page);
      applyDemo(page, { type: 'sent', listKey: 'p-1', sentOn: TODAY, total: 3887, reference: '' }, now);
      applyDemo(page, { type: 'left', key: 's-joy' }, now);
      expect(JSON.stringify(page)).toBe(copy);
   });
});
