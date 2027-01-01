// A page that uses a wallet gets the wallet stack with it, and a connected wallet stays connected when the next such page opens.
import { act, createElement, StrictMode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useWalletSync', () => ({ useWalletSync: () => undefined }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(window, 'matchMedia', {
   value: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
});

const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('walletPage', () => {
   beforeAll(async () => void (await import('@/components/WalletStack')), 60_000);

   it('puts the stack around the page, with no extra box, and says so to the rest of the app', async () => {
      const [{ walletPage, walletStack }, { useAccount }, { useConnectModal }] = await Promise.all([
         import('@/lib/walletPage'),
         import('wagmi'),
         import('@rainbow-me/rainbowkit')
      ]);
      const { config } = await import('@/config/wagmiConfig');
      expect(walletStack.get()).toBeNull();
      let told = 0;
      walletStack.watch(() => told++);
      const Page = walletPage(async () => ({
         default: function Shows({ name }: { name: string }) {
            const { status, address } = useAccount();
            const { openConnectModal } = useConnectModal();
            return createElement('p', { id: name }, `${status} ${address ?? 'none'} ${typeof openConnectModal}`);
         }
      }));
      const box = document.createElement('div');
      document.body.append(box);
      const root = createRoot(box);
      const show = (name: string) =>
         act(async () =>
            root.render(
               createElement(
                  StrictMode,
                  null,
                  createElement(
                     QueryClientProvider,
                     { client: new QueryClient() },
                     createElement('section', null, createElement(Page, { key: name, name }))
                  )
               )
            )
         );
      await act(async () => void (await Page.preload()));
      await show('one');
      await wait();
      expect(told).toBe(1);
      expect(walletStack.get()).not.toBeNull();
      expect(box.querySelector('#one')?.textContent).toBe('disconnected none function');
      // The page is a direct child of what was around it before.
      expect(box.querySelector('#one')?.parentElement?.tagName).toBe('SECTION');

      // Connected on this page; the next page mounts a stack of its own.
      const address = '0x0000000000000000000000000000000000000001' as const;
      const connector = config.connectors[0];
      await act(async () =>
         config.setState((x) => ({
            ...x,
            current: connector.uid,
            status: 'connected',
            connections: new Map([[connector.uid, { accounts: [address], chainId: config.chains[0].id, connector }]])
         }))
      );
      await wait();
      expect(box.querySelector('#one')?.textContent).toContain(`connected ${address}`);
      await show('two');
      await wait();
      expect(box.querySelector('#two')?.textContent).toContain(`connected ${address}`);
      await act(async () => root.unmount());
   }, 60_000);
});
