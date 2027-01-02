// "I already have USDC" on top of Repay: one tap to the address, with the Base warning open beside it. Made-up address.
import { act, createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { filRepay } from '@/i18n/coverage/byScreen/fil/repay';
import { LOST_LINE } from '@/views/baseLessons/strings';
import HaveUsdc from '@/views/repay/HaveUsdc';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADDRESS = '0x1234aBCd5678Ef901234abcd5678ef901234ABcd';
let root: Root;
let box: HTMLElement;
const onOpen = vi.fn();
const show = async (over: Partial<Parameters<typeof HaveUsdc>[0]> = {}) => {
   await act(async () =>
      root.render(h(HaveUsdc, { address: ADDRESS, copyButton: h('button', { type: 'button' }, 'Copy'), missing: '20.00', philippineApps: true, onOpen, ...over }))
   );
};
const tap = async () => act(async () => box.querySelector<HTMLButtonElement>('[aria-expanded]')!.click());

describe('Repay: I already have USDC', () => {
   beforeEach(() => {
      window.sessionStorage.clear();
      onOpen.mockClear();
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
   });

   it('closed: only the button; one tap: the address, the amount and the Base warning', async () => {
      await show();
      expect(box.textContent).toBe('I already have USDC');
      await tap();
      for (const part of [ADDRESS, 'Send at least 20.00 USDC to your Moodeng address.', 'Send on Base only', 'USDCBASE', LOST_LINE]) expect(box.textContent).toContain(part);
      expect(onOpen).toHaveBeenCalledTimes(1);
      await tap();
      expect(box.textContent).not.toContain(ADDRESS);
   });

   it('still open when they come back from the other app', async () => {
      await show();
      await tap();
      await act(async () => root.unmount());
      root = createRoot(box);
      await show();
      expect(box.textContent).toContain(ADDRESS);
   });

   it('amount not known, or Indonesia: no number and no PDAX', async () => {
      await show({ missing: null, philippineApps: false });
      await tap();
      expect(box.textContent).toContain('Send it to your Moodeng address.');
      expect(box.textContent).not.toMatch(/at least|PDAX/);
      expect(box.textContent).toContain(LOST_LINE);
   });

   it('stands above every other way to pay, and never while a payment goes out or the money is there', () => {
      const page = readFileSync('src/views/repay/Repay.tsx', 'utf8');
      const at = page.indexOf('<HaveUsdc');
      expect(at).toBeGreaterThan(0);
      // First of all ways; right under the cash card when cash comes first (2027-01-02, GCrypto and PDAX off).
      const card = page.indexOf('<PayAbroadCard ');
      expect(page.indexOf('{cashFirst ? null : haveUsdc}')).toBeGreaterThan(at);
      expect(page.indexOf('{cashFirst ? null : haveUsdc}')).toBeLessThan(card);
      expect(page.indexOf('{cashFirst ? haveUsdc : null}')).toBeGreaterThan(card);
      const when = page.slice(at - 320, at);
      for (const part of ['!amountFunded', '!likelyFunded', '!isProcessing', '!cashRuns', 'repayWalletAddress &&']) expect(when).toContain(part);
   });

   it('has its Filipino', () => {
      for (const key of ['I already have USDC', 'Send at least', 'to your Moodeng address.', 'In PDAX and GCrypto it is called USDCBASE.', 'Then come back here to pay.'])
         expect(filRepay[key], key).toBeTruthy();
   });
});
