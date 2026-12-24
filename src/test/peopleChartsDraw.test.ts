import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({ funnel: vi.fn(), requests: vi.fn(), reloads: [] as Array<() => unknown> }));
vi.mock('@/app/admin/charts/peopleChartsData', () => ({
   loadApprovalFunnel: api.funnel,
   loadRequestsFlow: api.requests
}));
vi.mock('@/app/admin/useAdminLive', () => ({
   useAdminLiveReload: (_tables: string[], reload: () => unknown) => {
      api.reloads.push(reload);
   }
}));

const { default: ApprovalFunnelChart } = await import('@/app/admin/charts/ApprovalFunnelChart');
const { default: RequestsFlowChart } = await import('@/app/admin/charts/RequestsFlowChart');
const { default: UsersStagesChart } = await import('@/app/admin/charts/UsersStagesChart');

let host: HTMLDivElement;
let root: Root;
const show = async (element: ReturnType<typeof createElement>) => {
   await act(async () => root.render(element));
   await act(async () => Promise.resolve());
};
const state = () => host.querySelector('[data-testid="chart-card"]')?.getAttribute('data-state');
const text = () => host.textContent ?? '';
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   api.reloads = [];
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
   vi.restoreAllMocks();
});

const signUp = (id: string) => ({ id, created_at: ago(30), user_role: 'borrower', is_test: false, loan_access_status: 'none' });
const noFacts = { people: [], screened: [], booked: [], loans: [], capped: false };

// Drawing is slow on a busy machine: the default 5 seconds is not enough there.
vi.setConfig({ testTimeout: 60_000 });

describe('people charts on screen', () => {
   it('redraws the funnel by itself when the data changes', async () => {
      api.funnel.mockResolvedValue({ ...noFacts, people: [signUp('a'), signUp('b')], screened: ['a'] });
      await show(createElement(ApprovalFunnelChart));
      expect(state()).toBe('ready');
      expect(text()).toContain('Biggest drop: 1 of 2 (50%)');
      api.funnel.mockResolvedValue({ ...noFacts, people: [signUp('a'), signUp('b'), signUp('c')], screened: ['a'], capped: true });
      await act(async () => {
         await api.reloads.at(-1)?.();
      });
      expect(text()).toContain('Biggest drop: 2 of 3 (67%)');
      expect(text()).toContain('Newest 3 accounts only');
   });
   it('never shows a failed read as zero', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      for (const [load, chart] of [
         [api.funnel, ApprovalFunnelChart],
         [api.requests, RequestsFlowChart]
      ] as const) {
         load.mockRejectedValue(new Error('down'));
         await show(createElement(chart));
         expect(state()).toBe('failed');
         expect(host.querySelector('[data-testid="chart-takeaway"]')).toBeNull();
      }
   });
   it('says when there is nothing yet', async () => {
      api.requests.mockResolvedValue({ loans: [], removed: [], capped: false });
      await show(createElement(RequestsFlowChart));
      expect(state()).toBe('empty');
   });
   it('names every part of the daily charts in words', async () => {
      api.requests.mockResolvedValue({
         loans: [{ borrower_user_id: 'a', created_at: ago(1), funded_at: null, borrower: { is_test: false } }],
         removed: [],
         capped: false
      });
      await show(createElement(RequestsFlowChart));
      expect(host.querySelector('[data-testid="chart-legend"]')?.textContent).toBe('Approved0Removed0Still waiting1');
      expect(host.querySelectorAll('tbody tr')).toHaveLength(30);
   });
   it('picks a stage from its bar, and everyone when it is tapped again', async () => {
      const users = [
         { id: 'a', user_role: 'borrower', activeLoanCount: 1, overdueLoanCount: 0, openRequestCount: 0, borrowedLoanCount: 1 }
      ] as unknown as AdminDirectoryUser[];
      const onPick = vi.fn();
      await show(createElement(UsersStagesChart, { users, onPick, activeStage: 'overdue' }));
      const bar = (key: string) => host.querySelector<HTMLButtonElement>(`[data-stage-bar="${key}"]`);
      bar('owe')?.click();
      bar('overdue')?.click();
      expect(onPick.mock.calls).toEqual([['owe'], ['everyone']]);
   });
});
