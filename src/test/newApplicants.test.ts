import { act, createElement } from 'react';

import type { Applicant } from '../../supabase/functions/_shared/newApplicantsList';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dayLabel, isDay } from '@/app/admin/newApplicants';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const invoke = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke: (...a: unknown[]) => invoke(...a) } }) }));
vi.mock('@/app/admin/CallFaces', () => ({ useCallFaces: () => ({}) }));
const { default: NewApplicantsSection } = await import('@/app/admin/NewApplicantsSection');

// Made-up people. The order and the notes are tested in supabase/functions/_shared/newApplicants.test.ts.
const best: Applicant = {
   userId: 'u1',
   screenId: 's1',
   name: 'Test best',
   username: 'test.best',
   group: 'good',
   place: 1,
   standing: { tone: 'good', text: 'Good fit' },
   job: 'Cashier',
   earns: 'says ₱14–20k a month',
   loanFor: 'Bills',
   good: ['Payslip from Sample Corp'],
   bad: ['Only part of a month'],
   asked: null,
   code: null,
   messenger: true,
   signedUpAt: '2026-12-13T02:00:00Z',
   appliedAt: '2026-12-13T03:00:00Z',
   lastAt: '2026-12-13T03:00:00Z'
};
const idle: Applicant = { ...best, userId: 'u2', screenId: null, name: 'Test idle', group: 'signed_up', place: null, good: [], bad: [], job: null, appliedAt: null };

describe('the page', () => {
   let box: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      invoke.mockReset();
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });
   const open = (url: string) => act(async () => root.render(createElement(MemoryRouter, { initialEntries: [url] }, createElement(NewApplicantsSection))));
   const page = (day: string, people = [best, idle]) => ({
      data: { day, people, days: [{ day: '2026-12-13', people: 28, applied: 10 }] },
      error: null
   });

   it('opens the day in the link, best person first', async () => {
      invoke.mockResolvedValue(page('2026-12-13'));
      await open('/admin/new-applicants?day=2026-12-13');
      expect(invoke).toHaveBeenCalledWith('loan-weekly-digest', { body: { event: 'new_applicants', view: true, day: '2026-12-13' } });
      expect(box.querySelector('[data-testid="applicant"] h3')?.textContent).toBe('Test best');
      expect(box.textContent).toContain('Payslip from Sample Corp');
      expect(box.querySelector('[aria-pressed="true"]')?.textContent).toContain('28');
      expect(box.querySelector('a[href="/admin/pre-screening?screen=s1"]')).toBeTruthy();
   });

   it('a failed load says so and can be tried again', async () => {
      invoke.mockResolvedValueOnce({ data: null, error: new Error('x') }).mockResolvedValueOnce(page('2026-12-13'));
      await open('/admin/new-applicants?day=2026-12-13');
      const again = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
      await act(async () => again?.click());
      expect(box.textContent).toContain('Test best');
   });

   it('names days without guessing', () => {
      expect([dayLabel('2026-12-24', '2026-12-24'), dayLabel('2026-12-23', '2026-12-24'), dayLabel('2026-12-13', '2026-12-24')]).toEqual(['Today', 'Yesterday', 'Sun 13 Dec']);
      expect([isDay('2026-12-13'), isDay('2026-13-45'), isDay('today'), isDay(null)]).toEqual([true, false, false, false]);
   });
});
