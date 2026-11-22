// Harness: /onboarding/connect at the call page (straight to call: pre-screened, Facebook on, income on file), or
// with ?page=hub the "While you wait" hub on the mock Pandesal API (the call lesson tile from the mock Supabase).
import '@/globals.css';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { LocalizationProvider } from '@/i18n';
import ConnectBeforeKyc from '@/views/onboarding/ConnectBeforeKyc';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import WaitHubPage from '@/views/pandesal/WaitHubPage';

const user = {
   id: '00000000-0000-4000-8000-0000000ca11e',
   userRole: 'borrower',
   displayName: 'Harness Ana',
   username: 'harness_ana',
   email: 'harness@example.com',
   loanAccessStatus: 'none',
   hasVerifiedContact: true,
   incomeType: 'employed',
   walletAddress: '0x000000000000000000000000000000000000ca11',
   hasReferral: false,
   missedLastCall: false
};
const hub = new URLSearchParams(location.search).get('page') === 'hub';
const store = configureStore({ reducer: { auth: (s = { user, isAuthChecked: true }) => s } });
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const api = createMockPandesalApi(makeWorld('base'), { delayMs: 50 });
createRoot(document.getElementById('root')!).render(
   h(
      Provider,
      { store },
      h(
         QueryClientProvider,
         { client },
         h(
            LocalizationProvider,
            null,
            h(
               PandesalApiProvider,
               { api },
               h(
                  MemoryRouter,
                  { initialEntries: [hub ? '/while-you-wait' : '/onboarding/connect'] },
                  h(
                     Routes,
                     null,
                     h(Route, { path: '/onboarding/connect', element: h(ConnectBeforeKyc) }),
                     h(Route, { path: '/while-you-wait', element: h(WaitHubPage) }),
                     h(Route, { path: '*', element: h('div', { id: 'elsewhere' }, 'navigated away') })
                  )
               )
            )
         )
      )
   )
);
