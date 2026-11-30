// Renders the three screens the Pandesal entry points hook into, with every Pandesal switch OFF, as plain
// HTML. src/test/fixtures/pandesal-entry/*.html were written from the base branch (release/tiers-data-games,
// 557c63aac) before any hook was added; pandesalEntryFixtures.test.ts checks the markup is still identical.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';

export const claimCardHtml = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LimitClaimCard, {})));

export const claimedCardHtml = async () => {
   const host = document.createElement('div');
   document.body.appendChild(host);
   const root = createRoot(host);
   await act(async () => {
      root.render(createElement(MemoryRouter, null, createElement(LimitClaimCard, {})));
   });
   const button = host.querySelector('button');
   await act(async () => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
   });
   const html = host.innerHTML;
   act(() => root.unmount());
   host.remove();
   return html;
};

export const lostWheelHtml = () =>
   renderToStaticMarkup(
      createElement(
         MemoryRouter,
         null,
         createElement(LimitSpinWheel, {
            amount: 0,
            toLimit: 12,
            lost: { title: 'Try again next time', body: 'No raise this time. Thank you for paying.', bar: { have: 3, need: 5, line: '2 more and you get +$1 for sure' } }
         })
      )
   );
