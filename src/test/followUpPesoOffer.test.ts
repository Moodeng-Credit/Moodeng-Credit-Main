import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FollowUpPage from '@/app/follow-up/page';

// The add-on for peso payments on /follow-up (made-up text): she can leave it, and it never locks her lists.
const rpc = vi.fn(() => {
   throw new Error('sample mode must not call the server');
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock('react-redux', () => ({ useSelector: () => undefined }));

let container: HTMLDivElement;
let root: Root;
const text = () => container.textContent ?? '';
const buttonWith = (label: string) =>
   Array.from(container.querySelectorAll<HTMLElement>('button')).find((b) => b.textContent?.includes(label));
const click = async (el: HTMLElement | null | undefined) => {
   if (!el) throw new Error('nothing to click');
   await act(async () => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
   });
};
const renderAt = async (address: string) => {
   await act(async () => {
      root.render(
         createElement(
            QueryClientProvider,
            { client: new QueryClient() },
            createElement(MemoryRouter, { initialEntries: [address] }, createElement(FollowUpPage, { sample: true }))
         )
      );
   });
};

describe('follow-up page: the add-on for peso payments', () => {
   beforeEach(() => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      container.remove();
      expect(rpc).not.toHaveBeenCalled();
   });

   it('shows nothing while no text was added', async () => {
      await renderAt('/follow-up-preview?tab=contract');
      expect(text()).not.toContain('peso payments');
   });

   it('is one card above her lists, and the lists still work', async () => {
      await renderAt('/follow-up-preview?pesos=offer');
      expect(text()).toContain('Could you take peso payments?');
      expect(container.querySelector('[data-testid="follow-up-today"]')).not.toBeNull();
      expect(text()).not.toContain('How peso payments work');
   });

   it('opens the picture and the text, and she can sign', async () => {
      await renderAt('/follow-up-preview?pesos=offer');
      await click(buttonWith('Could you take peso payments?'));
      expect(text()).toContain('How peso payments work');
      expect(text()).toContain('24 hours for steps 2 and 3');
      expect(text()).toContain('Never type your GCash or bank number in a chat');
      expect(text()).toContain('You can say no. Your work and your pay stay the same.');

      await click(buttonWith('Sign'));
      expect(text()).toContain('Tick the box first');
      await click(container.querySelector<HTMLElement>('input[type="checkbox"]'));
      const input = container.querySelector<HTMLInputElement>('#follow-up-sign-name')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Maria Sample');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await click(buttonWith('Sign'));
      expect(text()).toContain('Signed by Maria Sample');
      // The picture stays for later; the card that asked is gone.
      expect(text()).toContain('How peso payments work');
      expect(text()).not.toContain('Could you take peso payments?');
   });
});
