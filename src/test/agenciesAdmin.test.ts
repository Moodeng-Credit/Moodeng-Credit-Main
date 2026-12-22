import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
   agreementLine,
   daysFromPicks,
   eventText,
   landedButton,
   landedReplyNote,
   latePayByCompany,
   lateText,
   listActions,
   listMoney,
   listsLine,
   manilaDay,
   moveRange,
   moveReplyNote,
   parseAmount,
   rowStateText,
   rulesLine
} from '@/app/admin/agencies/agenciesModel';
import AgenciesSection from '@/app/admin/AgenciesSection';
import { AGENCY_BOARD_QUERY_KEY, type AgencyPayday } from '@/lib/agency/admin';
import { agencyBoardSample } from '@/lib/agency/adminSample';
import { addDays } from '@/lib/agency/company';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

const TODAY = '2026-12-22';
const list = (over: Partial<AgencyPayday>): AgencyPayday => ({ ...agencyBoardSample(TODAY).paydays[0], ...over });

describe('late pay by company', () => {
   it('counts late, unpaid and still-open lists apart', () => {
      const base = { employer_id: 'a', employer: 'A Co' };
      const [a, b] = latePayByCompany([
         list({ ...base, id: '4', pay_on: '2027-01-30', landed: 'not yet', days_late: null }),
         list({ ...base, id: '3', pay_on: '2027-01-15', landed: 'no', days_late: null }),
         list({ ...base, id: '2', pay_on: '2026-12-30', landed: 'yes', days_late: 2 }),
         list({ ...base, id: '1', pay_on: '2026-12-15', landed: 'paid', days_late: 0 }),
         list({ employer_id: 'b', employer: 'B Co', id: '5', pay_on: '2026-12-20', landed: 'not yet', days_late: 9 })
      ]);
      expect(a).toMatchObject({ employer: 'A Co', lists: 4, landedLate: 1, longestDelay: 2, noPay: 1 });
      expect(a.recent.map((c) => c.text)).toEqual(['15 Dec · on time', '30 Dec · 2 days late', '15 Jan · no pay', '30 Jan · not yet']);
      // Late and still not landed: a delay, but not "landed late".
      expect(b).toMatchObject({ landedLate: 0, longestDelay: 9 });
   });

   it('keeps the last 6 pay days, oldest first', () => {
      const [a] = latePayByCompany(
         Array.from({ length: 8 }, (_, i) => list({ employer_id: 'a', id: String(i), pay_on: addDays('2026-01-01', i) }))
      );
      expect(a.recent.map((c) => c.id)).toEqual(['2', '3', '4', '5', '6', '7']);
   });
});

describe('words and checks', () => {
   it('reads amounts with at most 2 decimals', () => {
      expect(parseAmount('')).toBeNull();
      expect(parseAmount('$1,049.50')).toBe(1049.5);
      expect(parseAmount('0')).toBe(0);
      for (const bad of ['1.234', 'abc', '-5']) expect(parseAmount(bad)).toBeUndefined();
   });

   it('orders pay days and drops doubles', () => {
      expect(daysFromPicks(['31', '15'])).toEqual([15, 31]);
      expect(daysFromPicks(['15', '15'])).toEqual([15]);
      expect(daysFromPicks(['', ''])).toEqual([]);
   });

   it('lets the team move a list from the day after it, up to 30 days from the plan', () => {
      expect(moveRange({ pay_on: '2026-12-15', moved_to: null })).toEqual({ from: '2026-12-16', to: '2027-01-14' });
      expect(moveRange({ pay_on: '2026-12-15', moved_to: '2026-12-18' })?.from).toBe('2026-12-19');
      expect(moveRange({ pay_on: '2026-12-15', moved_to: '2027-01-14' })).toBeNull();
   });

   it('answers a move and a landing in plain words', () => {
      expect(moveReplyNote({ status: 'moved', pay_on: '2026-12-18', moved: 3, late: 1, capped: 0 }).text).toBe(
         '3 moved, 1 already late and left alone, 0 at their limit.'
      );
      expect(moveReplyNote({ status: 'too_far', from: '2026-12-16', to: '2027-01-14' }).text).toBe('Pick a day from 16 Dec to 14 Jan.');
      const landed = { status: 'landed', currency: 'USD', expected: 71.5, received: 66, diff: -5.5, days_late: 0 } as const;
      expect(landedReplyNote({ ...landed, match: 'short' }).text).toBe('Short by $5.50. This marks no loan as paid.');
      expect(landedReplyNote({ ...landed, received: null, diff: null, match: 'none' }).text).toContain('This marks no loan as paid.');
      const inPesos = { ...landed, currency: 'PHP', expected: 4594, received: 4569, diff: -25 } as const;
      expect(landedReplyNote({ ...inPesos, match: 'short' }).text).toBe('Short by ₱25. This marks no loan as paid.');
   });

   it('says which money a list is in, and the limit', () => {
      expect(listsLine({ pay_rail: 'bank', currency: 'PHP', limit: 3000 })).toBe(
         "Philippine pesos · at most ₱3,000 from one person's pay each pay day"
      );
      expect(listsLine({ pay_rail: 'wise', currency: 'USD', limit: null })).toBe('US dollars · no limit');
      expect(listsLine({ pay_rail: 'usdc', currency: 'USD', limit: null })).toBeNull();
      expect(listMoney(2827, 44, 'PHP')).toBe('₱2,827 ($44.00)');
      expect(listMoney(44, 44, 'USD')).toBe('$44.00');
      expect(eventText({ kind: 'limit_set', detail: { from: null, to: 3000, currency: 'PHP' } })).toBe(
         "Set the limit: ₱3,000 from one person's pay each pay day"
      );
      expect(eventText({ kind: 'limit_set', detail: { from: 3000, to: null, currency: 'PHP' } })).toBe('Took the limit off');
      expect(eventText({ kind: 'sent', detail: { amount: 4767, currency: 'PHP' } })).toBe('Marked ₱4,767 as sent');
      expect(parseAmount('₱4,767')).toBe(4767);
   });

   it('says how late a list is only when that is known', () => {
      expect(lateText({ days_late: null, landed: 'not yet' })).toBeNull();
      expect(lateText({ days_late: 0, landed: 'yes' })).toBe('On time');
      expect(lateText({ days_late: 1, landed: 'yes' })).toBe('1 day late');
      expect(lateText({ days_late: 3, landed: 'not yet' })).toBe('3 days late so far');
   });

   it('names rows, rules, events and agreements', () => {
      expect(rowStateText({ state: 'listed', reason: null })).toBe('On the list');
      expect(rowStateText({ state: 'listed', reason: null }, true)).toBe('Pays themselves: pay did not come');
      // "Pay did not come" marks everyone on the list; the company's own "could not take" reads differently.
      expect(rowStateText({ state: 'not_taken', reason: 'no_pay' }, true)).toBe('Pays themselves: pay did not come');
      expect(rowStateText({ state: 'not_taken', reason: 'no_pay' })).toBe('Company could not take it: no pay this time');
      expect(rowStateText({ state: 'self', reason: 'consent_off' })).toBe('Pays themselves: turned it off');
      expect(rowStateText({ state: 'self', reason: 'before_payday' })).toBe('Pays themselves: due before the next pay day');
      expect(rowStateText({ state: 'self', reason: 'list_closed' })).toBe('Pays themselves: that list was already sent');
      expect(rulesLine({ move_max_days: 7, sent_days: null, max_total_days: 14, team_max_total_days: 30 })).toBe(
         'A company can move a pay day once, up to 7 days. What "Sent" adds: not set. The team can move up to 30 days in all.'
      );
      expect(eventText({ kind: 'something_new', detail: null })).toBe('something_new');
      expect(agreementLine({ consent_at: '2026-12-05T10:00:00+07:00', consent_off_at: '2026-12-01T10:00:00+07:00' })).toMatch(
         /^Turned off 1 Dec.* · Agreed 5 Dec/
      );
      expect(manilaDay('2026-12-15T00:00:00+00:00')).toBe('2026-12-15');
      expect(manilaDay('2026-12-14T16:00:00+00:00')).toBe('2026-12-15');
   });
});

describe('what the team can do with a list', () => {
   it('an open list: move it, mark it landed, or mark that the pay did not come', () => {
      expect(listActions({ landed: 'not yet' })).toEqual(['move', 'landed', 'no_pay']);
      expect(landedButton({ landed: 'not yet', landed_on: null })).toBe('Transfer landed');
   });

   it('a wrong mark can be put right: the pay came after all, or the day or amount was mistyped', () => {
      expect(listActions({ landed: 'no' })).toEqual(['landed']);
      expect(landedButton({ landed: 'no', landed_on: null })).toBe('It came after all');
      expect(listActions({ landed: 'yes' })).toEqual(['landed']);
      expect(landedButton({ landed: 'yes', landed_on: '2026-12-15' })).toBe('Correct what landed');
      // Every loan paid: nothing to move, but the landing day can still go on the late-pay record.
      expect(listActions({ landed: 'paid' })).toEqual(['landed']);
      expect(landedButton({ landed: 'paid', landed_on: null })).toBe('Transfer landed');
   });
});

describe('the sample board', () => {
   it.each(['2026-12-22', '2026-12-31', '2027-01-15', '2027-03-01', '2028-02-29'])('fits together on %s', (today) => {
      const board = agencyBoardSample(today);
      const companies = new Map(board.employers.map((e) => [e.id, e.name]));
      for (const item of [...board.workers, ...board.paydays]) expect(companies.get(item.employer_id)).toBe(item.employer);
      const names = new Set(companies.values());
      for (const item of [...board.self_loans, ...board.moves, ...board.events]) expect(names).toContain(item.employer);
      for (const e of board.employers) {
         const mine = board.workers.filter((w) => w.employer_id === e.id);
         expect([e.asked, e.confirmed]).toEqual(['asked', 'confirmed'].map((s) => mine.filter((w) => w.status === s).length));
      }
      for (const p of board.paydays) {
         const listed = p.rows.filter((r) => r.state === 'listed' && !r.paid);
         expect(p.to_take).toBeCloseTo(
            listed.reduce((sum, r) => sum + (r.take ?? NaN), 0),
            2
         );
         expect(p.to_take_usd).toBeCloseTo(
            listed.reduce((sum, r) => sum + (r.take_usd ?? NaN), 0),
            2
         );
         // What comes out of pay plus what the person pays is all they owe; off the list nothing is taken.
         for (const r of listed) expect((r.take_usd ?? NaN) + (r.rest ?? NaN)).toBeCloseTo(r.amount, 2);
         for (const r of p.rows.filter((x) => !listed.includes(x))) expect(r.take).toBeNull();
         for (const day of [p.sent_on, p.landed_on, p.last_paid_on]) expect((day ?? today) <= today).toBe(true);
      }
      expect(new Set(board.paydays.map((p) => p.landed))).toEqual(new Set(['yes', 'paid', 'no', 'not yet']));
      // "Paying themselves" is everyone unpaid who is off a list, plus the loan that was never on one.
      const offList = board.paydays.flatMap((p) => p.rows.filter((r) => !r.paid && r.state !== 'listed').map((r) => r.loan_id));
      expect(
         board.self_loans
            .filter((l) => l.pay_on)
            .map((l) => l.loan_id)
            .sort()
      ).toEqual([...offList].sort());
      expect(board.self_loans.filter((l) => !l.pay_on).map((l) => l.reason)).toEqual(['before_payday']);
      // After "pay did not come" nobody is still "on the list".
      for (const p of board.paydays.filter((x) => x.landed === 'no'))
         expect(p.rows.every((r) => r.paid || r.state !== 'listed')).toBe(true);
      expect(board.moves).toHaveLength(5);
      // Each move ends on the due date its loan shows on the list.
      const due = new Map(board.paydays.flatMap((p) => p.rows.map((r) => [r.loan_id, r.due_on] as const)));
      for (const m of board.moves) expect(manilaDay(m.new_due_date)).toBe(due.get(m.loan_id));
      const stamps = [...board.moves, ...board.events].map((x) => x.created_at.slice(0, 10));
      for (const day of stamps) expect(day <= today).toBe(true);
   });
});

describe('the screen', () => {
   let host: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      rpc.mockReset();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
   });

   const button = (text: string, inside: ParentNode = host) => {
      const found = [...inside.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
      if (!found) throw new Error(`no button "${text}"`);
      return found;
   };
   const tap = (text: string) => act(async () => button(text).click());
   const settle = (check: () => void) => act(async () => vi.waitFor(check));
   const showPreview = () =>
      act(async () =>
         root.render(createElement(MemoryRouter, null, createElement(AgenciesSection, { preview: agencyBoardSample(TODAY) })))
      );
   const showLive = async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
         root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(AgenciesSection))))
      );
      return client;
   };

   it('shows the whole preview, unrecorded, and saves nothing', async () => {
      await showPreview();
      const section = host.querySelector('[data-testid="agencies"]');
      expect(section?.classList.contains('ph-no-capture')).toBe(true);
      expect(section?.getAttribute('data-clarity-mask')).toBe('true');
      expect(host.textContent).toContain('Company says the 15th and the 30th. They told us the 10th and the 25th.');
      expect(host.textContent).not.toMatch(/undefined|NaN|Invalid Date|null/);

      await tap('Left the company');
      await tap('They left');
      expect(host.textContent).toContain('Preview: nothing is saved.');
      expect(rpc).not.toHaveBeenCalled();
   });

   it('shows a new private link once, and keeps it out of the query cache', async () => {
      const token = 'a'.repeat(40);
      rpc.mockImplementation(async (name: string) => ({
         data: name === 'admin_agency_board' ? agencyBoardSample(TODAY) : { contact_id: 'sample-contact-dana', token },
         error: null
      }));
      const client = await showLive();
      await settle(() => button('New link'));
      await tap('New link');
      expect(host.textContent).toContain('The old link stops working.');
      await tap('Make new link');
      await settle(() => expect(host.textContent).toContain(`https://moodeng.app/company#${token}`));
      expect(host.textContent).toContain('Copy it now. It is not shown again.');
      expect(rpc).toHaveBeenCalledWith('admin_agency_new_link', {
         p_employer: 'sample-harbor',
         p_contact: 'sample-contact-dana',
         p_name: 'Dana Lim',
         p_email: 'dana@example.com'
      });
      // The board was read again, and the secret is in neither cache.
      await settle(() => expect(rpc.mock.calls.filter(([name]) => name === 'admin_agency_board')).toHaveLength(2));
      expect(JSON.stringify(client.getQueryData(AGENCY_BOARD_QUERY_KEY))).not.toContain(token);
      expect(client.getMutationCache().getAll()).toHaveLength(0);
   });

   it("saves a company's money and limit, empties the limit when the money changes, and sends none for USDC", async () => {
      rpc.mockImplementation(async (name: string) => ({
         data: name === 'admin_agency_board' ? agencyBoardSample(TODAY) : { id: 'sample-northwind', staff_code: 'SAMP3NWS' },
         error: null
      }));
      await showLive();
      await settle(() => button('Edit'));
      const card = () => [...host.querySelectorAll('article')].find((a) => a.textContent?.includes('Northwind Support Co.'))!;
      expect(card().textContent).toContain("Philippine pesos · at most ₱3,000 from one person's pay each pay day");
      await act(async () => button('Edit', card()).click());
      const form = () => [...host.querySelectorAll('article')].find((a) => a.textContent?.includes('Money on its lists'))!;
      const field = (label: string) =>
         [...form().querySelectorAll('label')]
            .find((l) => l.textContent?.startsWith(label))!
            .querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!;
      const type = (label: string, value: string) =>
         act(async () => {
            const el = field(label);
            const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
            el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
         });
      const LIMIT = 'Most from one person';
      expect(field(LIMIT).value).toBe('3000');
      await type(LIMIT, '12');
      expect(form().textContent).toContain('Whole pesos from ₱50 to ₱500,000.');
      expect(button('Save', form()).disabled).toBe(true);
      await type('Money on its lists', 'USD');
      expect(field(LIMIT).value).toBe('');
      await type(LIMIT, '40.50');
      await act(async () => button('Save', form()).click());
      const saves = () => rpc.mock.calls.filter(([name]) => name === 'admin_agency_save_employer').map(([, args]) => args);
      await settle(() => expect(saves()).toHaveLength(1));
      expect(saves()[0]).toMatchObject({ p_id: 'sample-northwind', p_pay_rail: 'bank', p_currency: 'USD', p_limit: 40.5 });
      await settle(() => button('Edit', card()));
      await act(async () => button('Edit', card()).click());
      await type('How it pays', 'usdc');
      expect(form()).toBeUndefined();
      await act(async () => button('Save', card()).click());
      await settle(() => expect(saves()).toHaveLength(2));
      expect(saves()[1]).toMatchObject({ p_pay_rail: 'usdc', p_currency: 'USD', p_limit: null });
   });

   it("shows the server's words when an action or the read fails", async () => {
      rpc.mockImplementation(async (name: string) =>
         name === 'admin_agency_board' ? { data: agencyBoardSample(TODAY), error: null } : { data: null, error: { message: 'not found' } }
      );
      await showLive();
      await settle(() => button('Left the company'));
      await tap('Left the company');
      await tap('They left');
      await settle(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe('not found'));
      expect(button('They left').disabled).toBe(false);
   });

   it('offers "Try again" when the board cannot be read', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'admins only' } });
      await showLive();
      await settle(() => expect(host.textContent).toContain('admins only'));
      rpc.mockResolvedValue({ data: agencyBoardSample(TODAY), error: null });
      await tap('Try again');
      await settle(() => expect(host.textContent).toContain('Northwind Support Co.'));
   });
});
