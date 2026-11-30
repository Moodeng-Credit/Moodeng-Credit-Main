import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type IncomeCheckRow, toDetail, toListRows } from '@/app/admin/incomeCheck/incomeCheckModel';
import {
   DETAIL_BETTING,
   DETAIL_FUTURE,
   DETAIL_HALF,
   DETAIL_MISMATCH,
   DETAIL_NOT_YET,
   DETAIL_PASSED,
   DETAIL_STANDARD_APP,
   DETAIL_UNREADABLE,
   FIX_IDS,
   FIX_USERS,
   LIST_ROWS,
   NOW,
   PEOPLE,
   PEOPLE_PASSED
} from '@/test/incomeCheckFixtures';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
   list: vi.fn<() => Promise<unknown>>(),
   one: vi.fn<(id: string) => Promise<unknown>>(),
   user: vi.fn<(id: string) => Promise<unknown>>(),
   url: vi.fn<(path: string) => Promise<string>>(),
   admin: vi.fn<() => Promise<boolean>>()
}));
vi.mock('@/app/admin/incomeCheck/incomeCheckApi', () => ({
   fetchIncomeChecks: api.list,
   fetchIncomeCheck: api.one,
   fetchUserIncomeChecks: api.user,
   intakeFileUrl: api.url
}));
vi.mock('@/lib/isCurrentUserAdmin', () => ({ isCurrentUserAdmin: api.admin }));

const { default: IncomeCheckList, IncomeCheckRows } = await import('@/app/admin/incomeCheck/IncomeCheckList');
const { default: IncomeCheckDetailPage, IncomeCheckView } = await import('@/app/admin/incomeCheck/IncomeCheckDetailPage');
const { default: IncomeCheckUserRow } = await import('@/app/admin/incomeCheck/IncomeCheckUserRow');

let host: HTMLDivElement;
let root: Root;
const flush = async () => {
   for (let i = 0; i < 4; i++) {
      await act(async () => {
         await Promise.resolve();
      });
   }
};
const mount = async (el: ReturnType<typeof createElement>, path = '/') => {
   await act(async () => {
      root.render(createElement(MemoryRouter, { initialEntries: [path] }, el));
   });
   await flush();
};
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
const text = (sel: string) => q(sel)?.textContent ?? '';
const click = async (el: Element | null) => {
   await act(async () => {
      (el as HTMLElement).click();
   });
};

beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   api.url.mockImplementation(async (p) => `https://example.test/signed/${encodeURIComponent(p)}`);
   api.admin.mockResolvedValue(true);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.clearAllMocks();
});

describe('Income check list', () => {
   const rows: IncomeCheckRow[] = toListRows(LIST_ROWS, PEOPLE);

   it('shows every row in the server order with handle, said → shown, left over, flag count, group and status', async () => {
      api.list.mockResolvedValue(rows);
      await mount(createElement(IncomeCheckList));
      const all = Array.from(host.querySelectorAll('[data-testid^="row-"]'));
      expect(all.map((r) => r.getAttribute('data-status'))).toEqual(['needs', 'held', 'passed', 'notyet', 'other']);
      const half = q(`[data-testid="row-${FIX_IDS.half}"]`)!;
      expect(half.getAttribute('href')).toBe(`/admin/income-checks/${FIX_IDS.half}`);
      expect(half.textContent).toContain('@test_half');
      expect(half.textContent).toContain('₱20–25k→₱12,000 ≠');
      expect(half.querySelector('.ic-mis')).not.toBeNull();
      expect(half.textContent).toContain('−₱6,500');
      expect(half.textContent).toContain('1 hold');
      expect(half.textContent).toContain('2 flags');
      expect(half.textContent).toContain('Tier 2 · STARTER');
      expect(half.querySelector('[data-testid="status"]')?.textContent).toBe('Needs a person');
      const passed = q(`[data-testid="row-${FIX_IDS.passed}"]`)!;
      expect(passed.querySelector('.ic-mis')).toBeNull();
      expect(passed.querySelector('[data-testid="status"]')?.className).not.toMatch(/warn|bad/);
      expect(q(`[data-testid="row-${FIX_IDS.notYet}"]`)?.textContent).toContain('No income');
      // URLs carry the row id only
      for (const a of all) expect(a.getAttribute('href')).toMatch(/^\/admin\/income-checks\/[0-9a-f-]+$/);
   });

   it('filters with counts: needs a person, held, passed, not yet', async () => {
      api.list.mockResolvedValue(rows);
      await mount(createElement(IncomeCheckList));
      expect(text('[data-testid="chip-all"]')).toBe('All5');
      expect(text('[data-testid="chip-needs"]')).toBe('Needs a person1');
      expect(text('[data-testid="chip-held"]')).toBe('Held2');
      await click(q('[data-testid="chip-held"]'));
      expect(host.querySelectorAll('[data-testid^="row-"]')).toHaveLength(2);
      expect(q('[data-testid="chip-held"]')?.getAttribute('aria-pressed')).toBe('true');
      await click(q('[data-testid="chip-passed"]'));
      expect(host.querySelectorAll('[data-testid^="row-"]')).toHaveLength(1);
      await click(q('[data-testid="chip-notyet"]'));
      expect(q(`[data-testid="row-${FIX_IDS.notYet}"]`)).not.toBeNull();
   });

   it('empty under a filter, all caught up, loading and error', async () => {
      api.list.mockResolvedValue(rows.filter((r) => r.outcome === 'result'));
      await mount(createElement(IncomeCheckList));
      await click(q('[data-testid="chip-needs"]'));
      expect(text('[data-testid="empty"]')).toContain('Nothing here');

      api.list.mockResolvedValue([]);
      await mount(createElement('div', { key: 'b' }, createElement(IncomeCheckList)));
      expect(text('[data-testid="empty"]')).toContain('All caught up');

      api.list.mockReturnValue(new Promise(() => undefined));
      await mount(createElement('div', { key: 'c' }, createElement(IncomeCheckList)));
      expect(q('[data-testid="loading"]')).not.toBeNull();

      api.list.mockRejectedValue(new Error('Admins only'));
      await mount(createElement('div', { key: 'd' }, createElement(IncomeCheckList)));
      expect(text('[data-testid="error"]')).toContain('Admins only');
      api.list.mockResolvedValue(rows);
      await click(q('[data-testid="error"] button'));
      await flush();
      expect(host.querySelectorAll('[data-testid^="row-"]')).toHaveLength(5);
   });

   it('rows render alone too (no crash on odd rows)', async () => {
      await mount(createElement(IncomeCheckRows, { rows: toListRows([{ id: 'x1', outcome: null, holds: 3 }], []), now: NOW }));
      expect(text('[data-testid="row-x1"] [data-testid="status"]')).toBe('No result');
   });
});

describe('Income check detail', () => {
   const view = async (raw: unknown, people: unknown = []) => {
      const d = toDetail(raw, people, NOW)!;
      await mount(createElement(IncomeCheckView, { d, now: NOW }));
   };

   it('passed: verdict, call lines, numbers, every answer with its card title, the document, placement and account link', async () => {
      await view(DETAIL_PASSED, [PEOPLE_PASSED]);
      expect(text('h1')).toBe('@test_passed');
      expect(text('[data-testid="status"]')).toBe('Passed');
      expect(text('[data-testid="verdict"]')).toBe('Rules placed them in Tier 4 · GROWTH (band ₱20–25k), first loan $15.');
      expect(host.querySelectorAll('[data-testid="for-the-call"] li')).toHaveLength(2);
      expect(text('[data-testid="money-in"]')).toBe('₱22,000');
      expect(text('[data-testid="left"]')).toBe('—');
      const answers = Array.from(host.querySelectorAll('[data-testid="answers"] [data-card]'));
      expect(answers.map((a) => a.getAttribute('data-card'))).toEqual([
         'work',
         'payday',
         'worktime',
         'band',
         'proof',
         'debts',
         'appdebt',
         'purpose',
         'payback'
      ]);
      expect(text('[data-card="appdebt"]')).toContain('Other lending apps');
      expect(text('[data-card="appdebt"]')).toContain('Asked the ₱20k+ version');
      expect(q('[data-testid="doc-proof"] img')?.getAttribute('src')).toBe(
         `https://example.test/signed/${encodeURIComponent(DETAIL_PASSED.files[0].path)}`
      );
      expect(text('[data-testid="doc-proof"]')).toContain('→ ₱22,000 a month');
      expect(text('[data-testid="name-line"]')).toContain('matches the name they gave');
      expect(text('[data-testid="story"]')).toBe('The payslip fits what they said.');
      expect(text('[data-testid="placement"]')).toContain('Tier 4 · GROWTH');
      expect(q('[data-testid="user-link"]')?.getAttribute('href')).toBe(`/admin/user/${FIX_USERS.passed}`);
      expect(q('[data-testid="gambling"]')).toBeNull();
   });

   it('half-month payslip and a late bill PDF (open-only, no thumbnail); holds and flags listed', async () => {
      await view(DETAIL_HALF);
      expect(text('[data-testid="status"]')).toBe('Needs a person');
      expect(text('[data-testid="doc-proof"]')).toContain('Half a month (15 days) → about ₱12,000 a month (doubled)');
      expect(text('[data-testid="doc-proof"]')).toContain('Half-month payslip');
      expect(q('[data-testid="doc-bill"] img')).toBeNull();
      expect(text('[data-testid="doc-bill"]')).toContain('PDF');
      expect(text('[data-testid="doc-bill"]')).toContain('Open');
      expect(api.url).toHaveBeenCalledTimes(1);
      expect(text('[data-testid="holds"]')).toBe('Nothing left after rent, bills and debts');
      expect(host.querySelectorAll('[data-testid="flags"] li')).toHaveLength(2);
      expect(q('[data-testid="mismatch"]')).not.toBeNull();
      expect(q('.ic-stat.bad [data-testid="left"]')?.textContent).toBe('−₱6,500');
   });

   it('mismatch: said vs shown, the help-us-understand line, the other account, team decision', async () => {
      await view(DETAIL_MISMATCH, [{ id: FIX_IDS.mismatch, display_name: 'Test Mismatch', team_decided_by: 'Admin A' }]);
      expect(text('[data-testid="said-vs-shown"]')).toContain('Said ₱20–25k → proof shows ₱9,000 ≠ mismatch');
      expect(text('[data-testid="help-card"]')).toContain('“It’s in another account”');
      expect(text('[data-testid="history"]')).toContain('Admin A');
      expect(text('[data-testid="history"]')).toContain('Checked on the call');
   });

   it('standard lending-app card, no documents, no account', async () => {
      await view(DETAIL_STANDARD_APP);
      expect(text('[data-card="appdebt"]')).toContain('About the lending app');
      expect(text('[data-card="appdebt"]')).toContain('Asked the standard version');
      expect(text('[data-testid="no-docs"]')).toContain('No documents sent.');
      expect(q('[data-testid="user-link"]')).toBeNull();
   });

   it('unreadable document, not yet, betting', async () => {
      await view(DETAIL_UNREADABLE);
      expect(text('[data-testid="doc-proof"]')).toContain('Could not read it');
      expect(text('[data-testid="doc-proof"]')).toContain('Other currency');

      await view(DETAIL_NOT_YET);
      expect(text('[data-testid="verdict"]')).toBe('Not yet: student, no income of their own.');
      expect(text('[data-testid="no-docs"]')).toContain('None were asked for.');
      expect(q('[data-testid="for-the-call"]')).toBeNull();

      await view(DETAIL_BETTING);
      expect(text('[data-testid="gam-share"]')).toBe('29%');
      expect(text('[data-testid="gambling"]')).toContain('₱2,600 · 14 payments');
   });

   it('unknown future keys render as plain text', async () => {
      await view(DETAIL_FUTURE);
      expect(text('[data-testid="status"]')).toBe('interview');
      expect(text('[data-card="interview"]')).toContain('{"clip":"v1","minutes":3}');
      expect(text('[data-testid="placement"]')).toContain('interviewScore');
      expect(text('[data-testid="holds"]')).toBe('interview_needed');
   });

   it('the page: admin check, loading, not found, error, then the applicant', async () => {
      const at = `/admin/income-checks/${FIX_IDS.passed}`;
      const page = createElement(
         Routes,
         null,
         createElement(Route, { path: '/admin/income-checks/:id', element: createElement(IncomeCheckDetailPage) })
      );

      api.admin.mockResolvedValue(false);
      await mount(page, at);
      expect(q('[data-testid="denied"]')).not.toBeNull();
      expect(api.one).not.toHaveBeenCalled();

      api.admin.mockResolvedValue(true);
      api.one.mockReturnValue(new Promise(() => undefined));
      await mount(createElement('div', { key: 'l' }, page), at);
      expect(q('[data-testid="loading"]')).not.toBeNull();
      expect(api.one).toHaveBeenCalledWith(FIX_IDS.passed);

      api.one.mockResolvedValue(null);
      await mount(createElement('div', { key: 'n' }, page), at);
      expect(text('[data-testid="not-found"]')).toContain('Not found');

      api.one.mockRejectedValue(new Error('boom'));
      await mount(createElement('div', { key: 'e' }, page), at);
      expect(text('[data-testid="error"]')).toContain('boom');

      api.one.mockResolvedValue(toDetail(DETAIL_PASSED, [PEOPLE_PASSED], NOW));
      await click(q('[data-testid="error"] button'));
      await flush();
      expect(text('h1')).toBe('@test_passed');
   });
});

describe('Income check row on the account page', () => {
   it('links the latest check; says nothing for someone who never did it', async () => {
      api.user.mockResolvedValue({
         rows: [
            { id: FIX_IDS.half, outcome: 'held', team_status: 'pending', group: 'g3', tier: 'b14', finished_at: '2026-11-30T04:30:00Z' },
            { id: 'old' }
         ],
         missing: false
      });
      await mount(createElement(IncomeCheckUserRow, { userId: FIX_USERS.half }));
      expect(text('[data-testid="income-check-row"]')).toContain('Needs a person · Tier 3 · CORE · band ₱14–20k');
      expect(text('[data-testid="income-check-row"]')).toContain('1 earlier');
      expect(q('[data-testid="income-check-row"] a')?.getAttribute('href')).toBe(`/admin/income-checks/${FIX_IDS.half}`);

      api.user.mockResolvedValue({ rows: [], missing: false });
      await mount(createElement('div', { key: 'b' }, createElement(IncomeCheckUserRow, { userId: 'u2' })));
      expect(q('[data-testid="income-check-row"]')).toBeNull();

      api.user.mockResolvedValue({ rows: [], missing: true });
      await mount(createElement('div', { key: 'c' }, createElement(IncomeCheckUserRow, { userId: 'u3' })));
      expect(text('[data-testid="income-check-row"]')).toContain('not deployed yet');
   });
});
