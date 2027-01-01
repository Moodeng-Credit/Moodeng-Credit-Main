// The balance on the wallet card is read after the page is there (useWalletUsdc): "not read yet" first, then the number, and never another wallet's.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wagmi = vi.hoisted(() => ({ answers: {} as Record<string, { data?: bigint; isLoading: boolean }>, fail: 0 }));
vi.mock('wagmi', () => ({ useReadContract: ({ args }: { args: [string] }) => wagmi.answers[args[0]] ?? { isLoading: true } }));
vi.mock('@/config/wagmiConfig', () => ({ ALLOWED_CHAIN_ID: 8453, BASE_USDC_ADDRESS: '0x0' }));
vi.mock('@/lib/lazyPage', () => ({
   loadWithRetry: (load: () => Promise<unknown>) => (wagmi.fail-- > 0 ? Promise.reject(new Error('offline')) : load())
}));
vi.mock('@/lib/walletPage', () => ({ withWalletStack: (load: () => Promise<unknown>) => load() }));

let root: Root;
let box: HTMLElement;
const seen: string[] = [];
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const becomes = async (text: string) => {
   for (let n = 0; n < 60 && box.textContent !== text; n++) await settle();
   expect(box.textContent).toBe(text);
};
const open = async (address: string | null) => {
   const { useWalletUsdc } = await import('@/views/account/useWalletUsdc');
   const Card = ({ of }: { of: string | null }) => {
      const { balance, isLoading, reader } = useWalletUsdc(of);
      seen.push(`${balance} ${isLoading}`);
      return createElement('div', null, reader, `${balance} ${isLoading}`);
   };
   await act(async () => root.render(createElement(Card, { of: address })));
};

describe('useWalletUsdc', () => {
   beforeEach(() => {
      vi.resetModules();
      wagmi.answers = {};
      wagmi.fail = 0;
      seen.length = 0;
      box = document.createElement('div');
      root = createRoot(box);
   });
   afterEach(async () => {
      vi.useRealTimers();
      await act(async () => root.unmount());
   });

   it('says "not read yet", then the balance', async () => {
      wagmi.answers['0xa'] = { data: 12_500_000n, isLoading: false };
      await open('0xa');
      await becomes('12.5 false');
      expect(seen[0]).toBe('null true');
   });

   it('a read that failed is no balance, and no longer loading', async () => {
      wagmi.answers['0xa'] = { isLoading: false };
      await open('0xa');
      await becomes('null false');
   });

   it('another wallet never shows the number of the one before', async () => {
      wagmi.answers['0xa'] = { data: 12_500_000n, isLoading: false };
      await open('0xa');
      await becomes('12.5 false');
      seen.length = 0;
      await open('0xb');
      await settle();
      expect(seen.some((line) => line.startsWith('12.5'))).toBe(false);
      expect(box.textContent).toBe('null true');
   });

   it('no wallet: nothing is loaded and nothing is waited for', async () => {
      await open(null);
      await becomes('null false');
   });

   it('its file did not load: tries again by itself', async () => {
      wagmi.answers['0xa'] = { data: 1_000_000n, isLoading: false };
      wagmi.fail = 1;
      vi.useFakeTimers();
      await open('0xa');
      expect(box.textContent).toBe('null true');
      await act(() => vi.advanceTimersByTimeAsync(5000));
      vi.useRealTimers();
      await becomes('1 false');
   });
});
