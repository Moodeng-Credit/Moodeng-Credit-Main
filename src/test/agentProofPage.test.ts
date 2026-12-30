// @vitest-environment jsdom
import { act, createElement, type FunctionComponent } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ProofRequestComposer from '@/app/admin/ProofRequestComposer';
import ProofRequestPage, { type ProofPagePreview } from '@/app/proof/page';
import { PROOF_PAGE_AGENT_SAMPLE, PROOF_PAGE_BETTING_SAMPLE } from '@/app/proof/sample';
import { guideForAsk } from '@/lib/papersGuide';
import { asksWhoseName, proofLinkMessage } from '@/lib/proofRequests';

// Proof that the casino money is their players' (George 2026-12-26). Made-up payments.
const api = vi.hoisted(() => ({
   agentProofPicks: vi.fn(),
   createProofRequest: vi.fn(),
   openProofLinks: vi.fn(),
   resendProofRequest: vi.fn()
}));
vi.mock('@/app/admin/adminSupabase', () => api);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLElement;
beforeEach(() => {
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
   vi.resetAllMocks();
   api.openProofLinks.mockResolvedValue([]);
   api.createProofRequest.mockResolvedValue({ id: 'r1', token: 'made-up-token' });
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});
const page = (preview: ProofPagePreview) =>
   act(async () =>
      root.render(
         createElement(
            MemoryRouter,
            null,
            createElement(ProofRequestPage as FunctionComponent<{ preview?: ProofPagePreview }>, { preview })
         )
      )
   );
const button = (name: string) => {
   const found = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(name));
   if (!found) throw new Error(`no button "${name}"`);
   return found;
};
const press = (name: string) => act(async () => button(name).click());
const type = (label: string, value: string) =>
   act(async () => {
      const input = document.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });

describe('the page an agent gets', () => {
   it('shows the payments we picked, and says nothing about how the application stands', async () => {
      await page(PROOF_PAGE_AGENT_SAMPLE);
      const lists = [...host.querySelectorAll('[data-testid="picked-payments"]')].map((l) => l.textContent);
      expect(lists).toHaveLength(2);
      expect(lists[0]).toContain('₱500Play Zone');
      expect(lists[0]).toMatch(/Nov 22, 2:14\sPM/);
      expect(lists[0]).toMatch(/ArionPlayDec 1$/);
      expect(host.textContent).toContain('You told us you are an agent.');
      expect(host.textContent).not.toMatch(/rejected|on the call|One last step/);
   });
   it('the older betting link has no list', async () => {
      await page(PROOF_PAGE_BETTING_SAMPLE);
      expect(host.querySelector('[data-testid="picked-payments"]')).toBeNull();
   });
   it('no payslip or history pictures, and no "whose name is on the bill"', () => {
      for (const item of PROOF_PAGE_AGENT_SAMPLE.request!.items) {
         expect(guideForAsk(item)).toBeNull();
         expect(asksWhoseName(item)).toBe(false);
      }
   });
   it('the message to paste says what it is about', () => {
      const text = proofLinkMessage('Ana', 'abc', PROOF_PAGE_AGENT_SAMPLE.request!.items);
      expect(text).toContain('the payments in your history were for them');
      expect(text).not.toMatch(/bet|casino|player/i);
      expect(text).toMatch(/https:\/\/moodeng\.app\/proof\/abc$/);
      expect(text).not.toContain('Thanks for the call');
   });
});

describe('asking by hand', () => {
   const open = () =>
      act(async () => root.render(createElement(ProofRequestComposer, { userId: 'u1', name: 'Ana', firstName: 'Ana', onClose: () => {} })));

   it('picks from their history; one is left out, one is added, and the link carries the list', async () => {
      api.agentProofPicks.mockResolvedValue({
         sites: ['Play Zone', 'ArionPlay'],
         unsure: false,
         picks: {
            paid: [
               { php: 500, who: 'Play Zone', day: '2026-11-20', at: '09:10' },
               { php: 200, who: 'ArionPlay', day: '2026-11-21', at: '13:00' }
            ],
            back: []
         }
      });
      await open();
      await press('Proof they are an agent');
      expect(host.textContent).toContain('₱500 to Play Zone, Nov 20, 9:10 AM');
      expect(host.textContent).toContain('No money back from a betting site found.');
      await press('Leave out ₱200 to ArionPlay');
      await press('Add a payment');
      expect(button('Add it').disabled).toBe(true);
      await type('Amount in pesos', '₱1,250');
      await type('Betting site', 'ArionPlay');
      await type('Date', '2026-11-18');
      await press('Add it');
      await press('Make the link for 3 things');
      const { items } = api.createProofRequest.mock.calls[0][0];
      expect(items.map((i: { id: string }) => i.id)).toEqual(['bet_business', 'agent_page', 'agent_account']);
      expect(items[0].list).toEqual([
         { php: 1250, who: 'ArionPlay', day: '2026-11-18', at: null },
         { php: 500, who: 'Play Zone', day: '2026-11-20', at: '09:10' }
      ]);
   });
   it('casino payments that nobody could read for sure: it says so, and the team adds what they see', async () => {
      api.agentProofPicks.mockResolvedValue({ sites: ['Play Zone'], unsure: true, picks: { paid: [], back: [] } });
      await open();
      await press('Proof they are an agent');
      expect(host.textContent).toContain('the print is too hard to read for us to be sure of one');
      expect(host.textContent).not.toContain('No payment to a betting site found');
      expect(button('Pick at least one thing').disabled).toBe(true);
   });
   it('nothing in their history, or it can not be read: no link without a payment', async () => {
      api.agentProofPicks.mockRejectedValue(new Error('down'));
      await open();
      await press('Proof they are an agent');
      expect(host.textContent).toContain('We could not read their history just now');
      expect(button('Pick at least one thing').disabled).toBe(true);
   });
});
