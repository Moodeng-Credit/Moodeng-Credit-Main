import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

import RatesAnnouncement from '@/views/dashboard-v2/components/RatesAnnouncement';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('tells when the rates card opens and closes', async () => {
   const box = document.createElement('div');
   const root = createRoot(box);
   const client = new QueryClient();
   const onOpenChange = vi.fn();
   const show = (blocked: boolean) =>
      act(async () =>
         root.render(
            h(QueryClientProvider, { client }, h(RatesAnnouncement, { language: 'en', userId: '', preview: true, blocked, onOpenChange }))
         )
      );
   await show(true);
   expect(onOpenChange).not.toHaveBeenCalled();
   await show(false);
   expect(onOpenChange.mock.calls).toEqual([[true]]);
   await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
   expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
   await act(async () => root.unmount());
   expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
});
