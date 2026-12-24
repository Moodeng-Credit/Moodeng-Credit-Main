import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MoneyLoan } from '@/app/admin/adminHomeModel';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { readLoanLabels } from '@/app/admin/loanLabels';
import type { OldLoanPlanRow } from '@/app/admin/oldLoanPlans';
import UsersDirectory from '@/app/admin/usersDirectory/UsersDirectory';

// The People page as it is drawn: the "Late right now" box, one row per person, and Manage. Every person is invented.

vi.mock('@/app/admin/AdminHistory', () => ({ BorrowerTimeline: () => null, RecentChangesFeed: () => null }));
vi.mock('@/app/admin/ProofHistory', () => ({ default: () => null }));
vi.mock('@/app/admin/DirectoryApprovalControl', () => ({ default: () => null }));
vi.mock('@/app/admin/DirectoryCreditLevelControl', () => ({ default: () => null }));
vi.mock('@/app/admin/useAdminLive', () => ({ AdminLiveRow: ({ children }: { children: unknown }) => children }));
vi.mock('@/app/admin/usersDirectory/useNearFaces', () => ({ useNearFaces: () => ({ faces: new Map(), loader: null }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;
const person = (id: string, name: string, over: Partial<AdminDirectoryUser> = {}) =>
   ({
      id,
      display_name: name,
      username: id,
      email: `${id}@example.com`,
      user_role: 'borrower',
      account_status: 'active',
      loan_access_status: 'approved',
      activeLoanCount: 1,
      overdueLoanCount: 0,
      openRequestCount: 0,
      borrowedLoanCount: 1,
      paidLoanCount: 0,
      lentLoanCount: 0,
      outstandingDue: 20,
      totalBorrowedAmount: 18,
      totalPaidAmount: 0,
      lastLoanAt: null,
      created_at: '2026-12-01T00:00:00Z',
      ...over
   }) as unknown as AdminDirectoryUser;
const loan = (who: string, days: number, owed: number, id?: string): MoneyLoan => ({
   id,
   borrower_user_id: who,
   total_repayment_amount: owed,
   repaid_amount: 0,
   repayment_status: 'Unpaid',
   funded_at: '2026-12-01T00:00:00Z',
   due_date: `${new Date(Date.now() + days * DAY).toISOString().slice(0, 10)}T00:00:00+00:00`
});

const jomar = person('u1', 'Jomar Bituin', { overdueLoanCount: 1, outstandingDue: 66.5 });
const lovely = person('u2', 'Lovely Sampaguita', { outstandingDue: 80 });
const newbie = person('u3', 'Joy Bangus', { activeLoanCount: 0, borrowedLoanCount: 0, loan_access_status: 'pending', outstandingDue: 0 });

describe('Admin → Users, as drawn', () => {
   let box: HTMLDivElement;
   let root: Root;
   const onSelectUser = vi.fn();
   const draw = (over: Partial<Parameters<typeof UsersDirectory>[0]> = {}) =>
      act(() =>
         root.render(
            h(
               MemoryRouter,
               null,
               h(UsersDirectory, {
                  ages: new Map(),
                  aiReads: new Map(),
                  handlers: {} as never,
                  loaded: true,
                  loans: [loan('u1', -4, 66.5), loan('u2', 9, 80)],
                  needsYou: [],
                  onClearSearch: () => undefined,
                  onOpenTab: () => undefined,
                  onSelectUser,
                  scores: {
                     ready: true,
                     failed: false,
                     stored: new Map(),
                     due: new Map(),
                     sortKey: 'newest',
                     direction: 'high',
                     sort: (list: unknown[]) => list,
                     sortText: '',
                     fill: { status: 'idle' }
                  } as never,
                  search: '',
                  selectedUserId: '',
                  users: [jomar, lovely, newbie],
                  ...over
               })
            )
         )
      );
   const late = () => box.querySelector('[data-testid="late-now"]');
   const row = (id: string) => box.querySelector(`#admin-user-${id}[data-person="${id}"]`);

   beforeEach(() => {
      onSelectUser.mockClear();
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });

   it('says who is late, how much, and marks only their row', () => {
      draw();
      expect(late()?.textContent).toContain('$66.50');
      expect(late()?.textContent).toMatch(/1 person: ?Jomar, [45] days/);
      // Late is under Overdue only; Owe now holds who is not late.
      expect(row('u1')).toBeNull();
      expect(row('u2')?.hasAttribute('data-late')).toBe(false);
      expect(row('u3')).toBeNull();
      act(() => box.querySelector<HTMLButtonElement>('[data-stage="overdue"]')?.click());
      expect(row('u1')?.hasAttribute('data-late')).toBe(true);
      expect(row('u1')?.textContent).toMatch(/[45] days late/);
      expect(row('u2')).toBeNull();
   });

   it('the late box stays on the other tabs, and is gone when nobody is late', () => {
      draw();
      act(() => box.querySelector<HTMLButtonElement>('[data-stage="signing_up"]')?.click());
      expect(row('u3')).not.toBeNull();
      expect(row('u1')).toBeNull();
      expect(late()).not.toBeNull();
      draw({ users: [lovely], loans: [loan('u2', 9, 80)] });
      expect(late()).toBeNull();
   });

   it('the late box counts everyone, whatever the filters hide', () => {
      draw();
      act(() => [...box.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Filters'))?.click());
      const role = [...box.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'lender'));
      act(() => {
         role!.value = 'lender';
         role!.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(row('u1')).toBeNull();
      expect(late()?.textContent).toContain('$66.50');
   });

   it('a late row says so in words on a tab with no Due column', () => {
      draw({ users: [{ ...jomar, openRequestCount: 1 }, lovely] });
      act(() => box.querySelector<HTMLButtonElement>('[data-stage="asked"]')?.click());
      expect(row('u1')?.textContent).toMatch(/[45] days late/);
   });

   it('no late box while loading or in a linked search', () => {
      draw({ loaded: false });
      expect(late()).toBeNull();
      draw({ search: 'jomar' });
      expect(late()).toBeNull();
      expect(row('u1')).not.toBeNull();
   });

   it('Open goes to their page, Manage opens their panel with the checks in it', () => {
      draw();
      expect(row('u2')?.querySelector('[aria-label="Open Lovely Sampaguita"]')?.getAttribute('href')).toBe('/admin/user/u2');
      const manage = () => row('u2')?.querySelector<HTMLButtonElement>('[aria-label="Manage Lovely Sampaguita"]');
      expect(manage()?.getAttribute('aria-expanded')).toBe('false');
      act(() => manage()?.click());
      expect(onSelectUser).toHaveBeenCalledWith('u2');
      draw({ selectedUserId: 'u2' });
      expect(manage()?.getAttribute('aria-expanded')).toBe('true');
      expect(row('u2')?.textContent).toContain('Numbers not worked out yet');
   });

   it('marks who is in the Mahjid program, and keeps the late ones late', () => {
      const plan = (user_id: string, over: Partial<OldLoanPlanRow>) =>
         [
            user_id,
            { user_id, status: 'offered', owed: 66.5, paid: 0, left: 66.5, per_loan: 1, offered_at: '2026-12-24T03:00:00Z', ...over }
         ] as const;
      const closed = person('u4', 'Tala Mangga', { activeLoanCount: 0, outstandingDue: 0, totalBorrowedAmount: 15 });
      const plans = new Map([plan('u1', {}), plan('u4', { status: 'active', left: 15.5, owed: 16.5 })]) as unknown as ReadonlyMap<
         string,
         OldLoanPlanRow
      >;
      const mark = (id: string) => row(id)?.querySelector('[data-testid="row-plan"]')?.textContent;
      draw({ plans, users: [jomar, lovely, closed] });
      expect(late()?.textContent).toContain('$66.50');
      expect(late()?.querySelector('[data-testid="late-program"]')?.textContent).toBe('$66.50 of it: 1 person offered the Mahjid program');
      expect(mark('u2')).toBeUndefined();
      act(() => box.querySelector<HTMLButtonElement>('[data-stage="overdue"]')?.click());
      expect(row('u1')?.hasAttribute('data-late')).toBe(true);
      expect(mark('u1')).toBe('Mahjid program, no yes yet');
      act(() => box.querySelector<HTMLButtonElement>('[data-stage="can_borrow"]')?.click());
      expect(mark('u4')).toBe('Mahjid program, $15.50 left');
      expect(row('u4')?.textContent).toContain('1 time');
      draw({ plans, selectedUserId: 'u4', users: [jomar, lovely, closed] });
      const manage = row('u4')?.querySelector('[data-testid="manage-plan"]');
      expect(manage?.textContent).toContain('$15.50 of $16.50 left, $1 a loan');
      expect(manage?.querySelector('a')?.getAttribute('href')).toBe('/admin/old-loan-plans');
   });

   it('a loan the team left out is not in the late number: named under it, its row quiet and labelled', async () => {
      const tala = person('u4', 'Tala Mangga', { overdueLoanCount: 1, outstandingDue: 100 });
      const loans = [loan('u1', -4, 66.5, 'l1'), loan('u2', 9, 80, 'l2'), loan('u4', -22, 100, 'l4')];
      const loanLabels = readLoanLabels([
         { loan_id: 'l1', money: 'bitrepo' },
         { loan_id: 'l2', money: 'lender' },
         { loan_id: 'l4', money: 'own', not_counted: 'written_down' }
      ]);
      const onMarkLoan = vi.fn(() => Promise.resolve());
      draw({ loanLabels, loans, onMarkLoan, users: [jomar, lovely, tala] });
      // Without the labels both would be late: $166.50.
      expect(late()?.querySelector('.bento-num')?.textContent).toBe('$66.50');
      expect(late()?.textContent).toMatch(/1 person: ?Jomar/);
      expect(late()?.querySelector('[data-testid="late-by-money"]')?.textContent).toBe('BitRepo $66.50');
      expect(late()?.querySelector('[data-testid="late-not-counted"]')?.textContent).toBe('1 not counted, $100: Tala, written down');
      // Overdue holds and counts only the loans that count.
      const people = () => [...box.querySelectorAll('[data-person]')].map((r) => r.getAttribute('data-person'));
      const count = (stage: string) => box.querySelector(`[data-stage="${stage}"]`)?.textContent?.replace(/\D/g, '');
      expect([count('overdue'), count('owe')]).toEqual(['1', '2']);
      act(() => box.querySelector<HTMLButtonElement>('[data-stage="overdue"]')?.click());
      expect(people()).toEqual(['u1']);
      expect(row('u1')?.hasAttribute('data-late')).toBe(true);
      // The left-out loan's person is under Owe now, after the others (she owes the most), without the pink, labelled.
      act(() => box.querySelector<HTMLButtonElement>('[data-stage="owe"]')?.click());
      expect(people()).toEqual(['u2', 'u4']);
      expect(row('u4')?.hasAttribute('data-late')).toBe(false);
      expect(row('u4')?.textContent).toMatch(/2[123] days late/);
      expect(row('u4')?.textContent).toContain('not counted');
      expect([...row('u4')!.querySelectorAll('[data-testid="row-tags"] span')].map((t) => t.textContent)).toEqual([
         'Written down, not counted',
         'Own money'
      ]);
      expect(box.querySelector('[data-testid="directory-count-line"]')?.textContent).toContain('not counted last');
      // Manage: the loan, and the switch that counts it again.
      const handleWatchlistUser = vi.fn();
      draw({
         handlers: { handleWatchlistUser } as never,
         loanLabels,
         loans,
         onMarkLoan,
         selectedUserId: 'u4',
         users: [jomar, lovely, tala]
      });
      expect(people()).toEqual(['u2', 'u4']);
      // What we write down about her stays true: she has a late loan, whatever the tabs count.
      act(() => [...row('u4')!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Watchlist')?.click());
      expect(handleWatchlistUser).toHaveBeenCalledWith(expect.objectContaining({ id: 'u4', overdueLoanCount: 1 }), 'watchlist');
      const part = row('u4')?.querySelector('[data-testid="manage-loans"]');
      expect(part?.textContent).toContain('$100 left');
      const pick = part?.querySelector('select') as HTMLSelectElement;
      expect(pick.value).toBe('written_down');
      await act(async () => {
         pick.value = '';
         pick.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(onMarkLoan).toHaveBeenCalledWith('l4', null);
   });

   it('when the only late loans are left out, the box says $0 and names them', () => {
      const tala = person('u4', 'Tala Mangga', { overdueLoanCount: 1, outstandingDue: 100 });
      const loans = [loan('u2', 9, 80, 'l2'), loan('u4', -22, 100, 'l4')];
      draw({ loanLabels: readLoanLabels([{ loan_id: 'l4', money: 'own', not_counted: 'scam' }]), loans, users: [lovely, tala] });
      expect(late()?.querySelector('.bento-num')?.textContent).toBe('$0');
      expect(late()?.querySelector('[data-testid="late-not-counted"]')?.textContent).toBe('1 not counted, $100: Tala, scam');
   });

   it('stage chips say which is chosen and how many are in each', () => {
      draw();
      const chips = [...box.querySelectorAll('[data-stage]')].map((c) => [
         c.getAttribute('data-stage'),
         c.getAttribute('aria-pressed'),
         c.querySelector('[data-count]')?.textContent
      ]);
      expect(chips.slice(0, 2)).toEqual([
         ['owe', 'true', '1'],
         ['overdue', 'false', '1']
      ]);
   });
});
