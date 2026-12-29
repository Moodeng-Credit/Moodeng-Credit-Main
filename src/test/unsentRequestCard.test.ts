import { act, type ComponentType, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import UnsentLoanRequestsSection from '@/app/admin/UnsentLoanRequestsSection';
import type { UnsentWhy } from '@/app/admin/unsentWhy';

const adminUnsentWhy = vi.fn();
const giveRequestPass = vi.fn();
const adminPaperChecks = vi.fn();
vi.mock('@/app/admin/adminSupabase', () => ({
   adminPaperChecks: (...args: unknown[]) => adminPaperChecks(...args),
   adminUnsentWhy: (...args: unknown[]) => adminUnsentWhy(...args),
   giveRequestPass: (...args: unknown[]) => giveRequestPass(...args),
   listUnsentLoanRequestDrafts: vi.fn().mockResolvedValue([]),
   turnDownRequest: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Ana Reyes is made up: a sent request, off the board for a payslip, and seven history photos nobody read for betting.
const why: UnsentWhy = {
   access: 'approved',
   limit: 25,
   rule_on: true,
   park: true,
   pass: null,
   papers: [{ id: 'papers_payslips', label: 'Payslips for the whole month', state: 'waiting_team' }],
   sent: { id: 'L-ana', amount: 15, hold: 'awaiting_proof', hold_since: '2026-01-22T03:00:00Z', created_at: '2026-01-22T03:00:00Z' },
   out: null
};
const not_checked = [
   { paper: 'statement' as const, app: 'maya', sent_at: '2026-01-09T03:00:00Z', gambling_photos: 7, gambling_unchecked: 7, auto: true }
];

// Its props are optional as a whole, which createElement's types do not take.
const Card = UnsentLoanRequestsSection as ComponentType<{ userId: string }>;

let host: HTMLDivElement;
let root: Root;
const show = async (w: UnsentWhy) => {
   adminUnsentWhy.mockResolvedValue({ 'u-ana': w });
   await act(async () => root.render(createElement(MemoryRouter, null, createElement(Card, { userId: 'u-ana' }))));
};
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

beforeEach(() => {
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
   giveRequestPass.mockReset().mockResolvedValue(undefined);
   adminPaperChecks.mockReset().mockResolvedValue({ people: {}, not_checked: {}, at: '2026-01-22T03:00:00Z' });
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('the request card on a person’s page', () => {
   it('says which photos nobody checked, says it again before the yes, and still lets the team approve', async () => {
      adminPaperChecks.mockResolvedValue({ people: {}, not_checked: { 'u-ana': not_checked }, at: '2026-01-22T03:00:00Z' });
      await show({ ...why, not_checked });
      expect(host.textContent).toContain('What our checks found');
      expect(host.textContent).toContain(
         'Maya history, Jan 9: 7 of 7 photos not checked for betting yet. Open the photos and look, or wait'
      );
      expect(host.textContent).not.toContain('Approve anyway?');
      await act(async () => button('Approve').click());
      expect(host.textContent).toContain('Maya history, Jan 9: 7 of 7 photos not checked for betting yetApprove anyway?');
      const input = host.querySelector('input')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'looked at all seven');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => button('Approve').click());
      expect(giveRequestPass).toHaveBeenCalledWith('u-ana', 'looked at all seven', '2026-01-22T03:00:00Z');
   });

   it('no yes before the warnings are read again; a read that failed says so, lets them go on, and sends no time', async () => {
      let answer: (v: unknown) => void = () => undefined;
      adminPaperChecks.mockReturnValue(new Promise((done) => (answer = done)));
      await show(why);
      await act(async () => button('Approve').click());
      const input = host.querySelector('input')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'looked at all seven');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(host.textContent).toContain('Checking what nobody looked at…');
      expect(button('Approve').disabled).toBe(true);
      await act(async () => answer({ people: {}, not_checked: {}, failed: true }));
      expect(host.textContent).toContain('Our checks: could not be loadedApprove anyway?');
      await act(async () => button('Approve').click());
      expect(giveRequestPass).toHaveBeenCalledWith('u-ana', 'looked at all seven', null);
   });

   it('everything checked: Approve asks nothing more', async () => {
      await show(why);
      await act(async () => button('Approve').click());
      expect(host.textContent).not.toContain('Approve anyway?');
      expect(host.textContent).not.toContain('What our checks found');
   });
});
