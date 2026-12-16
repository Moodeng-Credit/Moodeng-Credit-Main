import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The Fund popup's first stop: info we asked for that never came. Made-up people only.
const api = vi.hoisted(() => ({ getLoanProofAsk: vi.fn(), fundWithoutProof: vi.fn() }));
vi.mock('@/lib/loanNotes/api', () => api);

const { default: ProofAskGate, useProofAsk } = await import('@/components/funding/ProofAskGate');

const open = {
   state: 'open',
   labels: ['Proof you work at your company', 'Proof of address'],
   asked_by: 'Emma',
   asked_at: '2026-12-14T07:00:00Z',
   opened_at: '2026-12-14T07:05:00Z',
   submitted_at: null,
   remove_at: '2026-12-15T07:00:00Z',
   fund_anyway: null
};

// Same shape as FundingMethodModal: the ways to pay only show when nothing blocks.
function Popup() {
   const ask = useProofAsk('loan-1');
   return createElement(
      'div',
      null,
      createElement(ProofAskGate, { ask, name: 'Ana Test', userId: 'u1' }),
      ask.blocking ? null : createElement('button', { type: 'button' }, 'Send money')
   );
}

describe('Fund popup: info we asked for', () => {
   let box: HTMLElement;
   let root: Root;
   beforeEach(() => {
      vi.resetAllMocks();
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });
   const show = async () => {
      await act(async () => root.render(createElement(Popup)));
      return box.textContent ?? '';
   };
   const button = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === text);

   it('stops and names what is missing', async () => {
      api.getLoanProofAsk.mockResolvedValue(open);
      const text = await show();
      expect(text).toContain('Ana Test has not sent the info we asked for');
      expect(text).toContain('Proof of address');
      expect(text).toContain('Asked by Emma');
      expect(text).not.toContain('Send money');
   });

   it('something came in: what our system finds, as its view, and still stopped', async () => {
      api.getLoanProofAsk.mockResolvedValue({
         ...open,
         elsewhere: true,
         remove_at: null,
         team_view: { missing: ['Payslips for the whole month'], in: ['One month of GCash or bank history'], unsure: ['Proof of address'] }
      });
      const text = await show();
      expect(text).toContain('Ana Test sent something. Please check it first.');
      expect(text).toContain('Our system can’t find: Payslips for the whole month. One upload can hold several papers, so please check.');
      expect(text).toContain('In, or waiting for you to check: One month of GCash or bank history');
      expect(text).toContain('Our system can’t tell if this came, please look: Proof of address');
      expect(text).not.toMatch(/missing|has not sent|removed on its own/i);
      expect(text).not.toContain('Send money');
   });

   it('our system asked for one more paper by itself: not told as "sent something"', async () => {
      api.getLoanProofAsk.mockResolvedValue({
         ...open,
         elsewhere: true,
         ours: true,
         remove_at: null,
         team_view: { missing: ['Where your pay arrives'], in: [], unsure: [] }
      });
      const text = await show();
      expect(text).toContain('Our system asked Ana Test for one more paper by itself. Nothing new came in yet.');
      expect(text).toContain('Our system can’t find: Where your pay arrives.');
      expect(text).not.toMatch(/sent something|One upload/);
      expect(text).not.toContain('Send money');
   });

   it('something came in and our system has no view: what we asked for, to look for', async () => {
      api.getLoanProofAsk.mockResolvedValue({ ...open, elsewhere: true, remove_at: null, team_view: null });
      const text = await show();
      expect(text).toContain('Ana Test sent something. Please check it first.');
      expect([...box.querySelectorAll('li')].map((li) => li.textContent)).toEqual(open.labels);
      expect(text).not.toContain('Send money');
   });

   it('opens up only after a real reason is saved', async () => {
      api.getLoanProofAsk.mockResolvedValue(open);
      api.fundWithoutProof.mockResolvedValue({ ...open, fund_anyway: { reason: 'Repaid two loans on time', by: 'George', at: '' } });
      await show();
      await act(async () => button('Fund it anyway')!.click());
      expect(button('Fund without the info')!.disabled).toBe(true);
      const area = box.querySelector('textarea')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'Repaid two loans on time');
         area.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => button('Fund without the info')!.click());
      expect(api.fundWithoutProof).toHaveBeenCalledWith('loan-1', 'Repaid two loans on time');
      expect(box.textContent).toContain('Send money');
   });

   it('stays shut if the reason could not be saved', async () => {
      api.getLoanProofAsk.mockResolvedValue({ ...open });
      api.fundWithoutProof.mockRejectedValue(new Error('This request is gone'));
      await show();
      await act(async () => button('Fund it anyway')!.click());
      const area = box.querySelector('textarea')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'Repaid two loans on time');
         area.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => button('Fund without the info')!.click());
      expect(box.textContent).toContain('This request is gone');
      expect(box.textContent).not.toContain('Send money');
   });

   it('stops when the check fails or the request was removed', async () => {
      api.getLoanProofAsk.mockRejectedValue(new Error('offline'));
      expect(await show()).not.toContain('Send money');
      expect(box.textContent).toContain('Couldn’t check');
      api.getLoanProofAsk.mockResolvedValue('gone');
      await act(async () => button('Try again')!.click());
      expect(box.textContent).toContain('This request is gone');
      expect(box.textContent).not.toContain('Send money');
   });

   it('does not stop when nothing was asked, or they sent it and it waits for us', async () => {
      api.getLoanProofAsk.mockResolvedValue(null);
      expect(await show()).toBe('Send money');
      act(() => root.unmount());
      root = createRoot(box);
      api.getLoanProofAsk.mockResolvedValue({ ...open, state: 'submitted', submitted_at: '2026-12-14T08:00:00Z' });
      const text = await show();
      expect(text).toContain('Nobody has reviewed it yet');
      expect(text).toContain('Send money');
   });
});
