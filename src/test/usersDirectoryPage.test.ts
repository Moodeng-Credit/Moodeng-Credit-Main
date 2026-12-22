import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MoneyLoan } from '@/app/admin/adminHomeModel';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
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
const loan = (who: string, days: number, owed: number): MoneyLoan => ({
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
      expect(row('u1')?.hasAttribute('data-late')).toBe(true);
      expect(row('u1')?.textContent).toMatch(/[45] days late/);
      expect(row('u2')?.hasAttribute('data-late')).toBe(false);
      expect(row('u3')).toBeNull();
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

   it('stage chips say which is chosen and how many are in each', () => {
      draw();
      const chips = [...box.querySelectorAll('[data-stage]')].map((c) => [
         c.getAttribute('data-stage'),
         c.getAttribute('aria-pressed'),
         c.querySelector('[data-count]')?.textContent
      ]);
      expect(chips.slice(0, 2)).toEqual([
         ['owe', 'true', '2'],
         ['overdue', 'false', '1']
      ]);
   });
});
