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

   it('half the papers in: names only what is still missing, and what we have', async () => {
      api.getLoanProofAsk.mockResolvedValue({
         ...open,
         labels: ['Payslips for the whole month'],
         in: ['One month of GCash or bank history']
      });
      const text = await show();
      expect(text).toContain('Ana Test has not sent everything. Still missing:');
      expect([...box.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Payslips for the whole month']);
      expect(text).toContain('Already in: One month of GCash or bank history');
      expect(text).not.toContain('Send money');
   });

   it('a question our system cannot judge is apart from what is missing', async () => {
      const mixed = { ...open, in: ['Your GScore'], unsure: ['Proof of address'], elsewhere: true };
      api.getLoanProofAsk.mockResolvedValue({ ...mixed, labels: ['Payslips for the whole month'] });
      expect(await show()).toContain('Our system can’t tell if this came, please look: Proof of address');
      expect([...box.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Payslips for the whole month']);
      act(() => root.unmount());
      root = createRoot(box);
      // Nothing of ours is missing: every label comes, and none of them is called missing.
      api.getLoanProofAsk.mockResolvedValue({ ...mixed, labels: ['Your GScore', 'Proof of address'] });
      const text = await show();
      expect(text).toContain('Ana Test sent something. Somebody has to check it first.');
      expect(text).toContain('please look: Proof of address');
      expect(text).not.toContain('Still missing');
      expect(box.querySelectorAll('li')).toHaveLength(0);
      expect(text).not.toContain('Send money');
      act(() => root.unmount());
      root = createRoot(box);
      // Only questions of the team's own.
      api.getLoanProofAsk.mockResolvedValue({
         ...open,
         labels: ['Proof of address'],
         in: [],
         unsure: ['Proof of address'],
         elsewhere: true
      });
      const own = await show();
      expect(own).toContain('Ana Test sent something. Somebody has to check it first.');
      expect(own).not.toContain('has not sent');
   });

   it('all of it came another way: still stopped until someone checks', async () => {
      api.getLoanProofAsk.mockResolvedValue({ ...open, labels: ['Your GScore'], in: ['Your GScore'], elsewhere: true });
      const text = await show();
      expect(text).toContain('Ana Test sent it another way. Nobody has checked it yet.');
      expect(box.querySelectorAll('li')).toHaveLength(0);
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
