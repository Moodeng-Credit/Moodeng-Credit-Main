// Static markup of the bakery page for one mock-server world, with its reads already ANSWERED (no network).
// Used by bakeryClarity.test.ts; the bakery-off fixture (src/test/fixtures/bakery-clarity/) was captured with
// this same helper on origin/staging's bakery code, before the clarity change.
import { createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import BakeryPage from '@/views/pandesal/BakeryPage';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';

export const bakeryPageHtml = async (...presets: string[]) => {
   const api = createMockPandesalApi(makeWorld(...presets));
   const client = new QueryClient();
   client.setQueryData(PANDESAL_KEYS.summary, await api.summary());
   client.setQueryData(PANDESAL_KEYS.shelf, await api.bakery());
   // my_wardrobe answered too (since 2027-01-02 the page waits for it, and is the old one when it says "off")
   client.setQueryData(PANDESAL_KEYS.wardrobe, await api.wardrobe());
   return renderToStaticMarkup(
      createElement(
         QueryClientProvider,
         { client },
         createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(BakeryPage)))
      )
   );
};
