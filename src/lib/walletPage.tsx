import type { ComponentProps, ComponentType } from 'react';

import { type LazyPage, lazyPage } from '@/lib/lazyPage';

// Pages and windows that use a wallet: the wallet stack (src/components/WalletStack.tsx) comes with them, not with the app.
// Anything that uses a wagmi or RainbowKit hook, or '@/config/wagmiConfig', must be loaded with walletPage. src/test/firstLoad.test.ts checks it.

type Stack = typeof import('@/components/WalletStack');

let stack: Stack | null = null;
const waiting = new Set<() => void>();

/** Asks for the wallet stack; from then on providers.tsx also keeps the connected wallet and their account the same (WalletSync). */
export const loadWalletStack = async (): Promise<Stack> => {
   const loaded = await import('@/components/WalletStack');
   if (!stack) {
      stack = loaded;
      waiting.forEach((tell) => tell());
   }
   return loaded;
};
/** For useSyncExternalStore: the stack once it is here, else null. */
export const walletStack = {
   get: () => stack,
   watch: (tell: () => void) => {
      waiting.add(tell);
      return () => void waiting.delete(tell);
   }
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- pages take any props; each caller keeps its own type
type AnyPage = ComponentType<any>;

/** The page and the wallet stack, asked for at the same time; the page comes out with the stack around it. */
export const withWalletStack = async <T extends AnyPage>(load: () => Promise<{ default: T }>): Promise<{ default: T }> => {
   const [{ WalletStack }, module] = await Promise.all([loadWalletStack(), load()]);
   const Page = module.default as AnyPage;
   const WithWallet = (props: ComponentProps<T>) => (
      <WalletStack>
         <Page {...props} />
      </WalletStack>
   );
   return { default: WithWallet as unknown as T };
};

/** lazyPage for a page or window that uses a wallet. */
export const walletPage = <T extends AnyPage>(load: () => Promise<{ default: T }>): LazyPage<T> => lazyPage(() => withWalletStack(load));
