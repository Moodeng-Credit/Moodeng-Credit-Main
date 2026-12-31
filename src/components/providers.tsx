import { type ReactNode, useEffect } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';

import { AuthInitializer } from '@/components/AuthInitializer';
import BasePaymentReconciler from '@/components/BasePaymentReconciler';
import { LenderFundedPopupHost } from '@/components/funding/LenderFundedPopupHost';
import Loading from '@/components/Loading';
import AccountLocaleSync from '@/components/AccountLocaleSync';
import LiveChatHost from '@/components/support/LiveChatHost';
import { SupportContactsModalHost } from '@/components/support/SupportContactsModal';
import { ThemeModeProvider } from '@/components/ThemeModeProvider';
import { ToastProvider } from '@/components/ToastSystem/contexts/ToastContext';
import ToastContainer from '@/components/ToastSystem/ToastContainer';
import { ToastInitializer } from '@/components/ToastSystem/ToastInitializer';
import { WalletSyncInitializer } from '@/components/WalletSyncInitializer';

// Not from '@/lib/web3/openfort': that one also has what needs the wallet stack.
import { OpenfortProvider } from '@/lib/web3/openfort/OpenfortContext';
import { persistor, store } from '@/store/store';

const queryClient = new QueryClient();

export function Providers({ children }: { children: ReactNode }) {
   useEffect(() => {
      const handleGlobalError = (e: ErrorEvent) => {
         console.error('[Global Error Log]', e.error || e.message);
      };

      const handleGlobalRejection = (e: PromiseRejectionEvent) => {
         console.error('[Global Promise Rejection]', e.reason);
      };

      window.addEventListener('error', handleGlobalError);
      window.addEventListener('unhandledrejection', handleGlobalRejection);

      return () => {
         window.removeEventListener('error', handleGlobalError);
         window.removeEventListener('unhandledrejection', handleGlobalRejection);
      };
   }, []);

   return (
      <Provider store={store}>
         <PersistGate loading={<Loading />} persistor={persistor}>
            {/* No wallet stack here: it comes with the pages that use one (src/lib/walletPage.tsx). */}
            <QueryClientProvider client={queryClient}>
               <ToastProvider>
                  <ThemeModeProvider>
                     {/* Openfort embedded-wallet rail (PH escape hatch). Additive and inert
                         unless configured; never touches the wagmi/Base stack above. */}
                     <OpenfortProvider>
                        <AuthInitializer />
                        <AccountLocaleSync />
                        <ToastInitializer />
                        <WalletSyncInitializer />
                        <BasePaymentReconciler />
                        {children}
                        <SupportContactsModalHost />
                        <LenderFundedPopupHost />
                        {/* Live chat owns the persistent help launcher and every "I have a
                            problem" path, including loan-reason wording — it reaches a human. */}
                        <LiveChatHost />
                        <ToastContainer />
                     </OpenfortProvider>
                  </ThemeModeProvider>
               </ToastProvider>
            </QueryClientProvider>
         </PersistGate>
      </Provider>
   );
}
