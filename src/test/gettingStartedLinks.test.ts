// "Getting started" is a public page. A visitor must reach guides without signing in, and every line of the menu must be
// a real link, because search engines do not press buttons.
import { createElement as h } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import GettingStarted from '@/views/support/GettingStarted';

let auth: { user: { id: string; userRole: string } | null; username: string | null } = { user: null, username: null };
vi.mock('react-redux', () => ({ useSelector: (pick: (state: unknown) => unknown) => pick({ auth }) }));
vi.mock('@/hooks/usePageSeo', () => ({ usePageSeo: () => undefined }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/views/support/components/NeedMoreHelp', () => ({ default: () => null }));
vi.mock('@/views/support/components/SupportHeader', () => ({ default: () => null }));

const linksFor = (next: typeof auth) => {
   auth = next;
   const html = renderToStaticMarkup(h(MemoryRouter, null, h(GettingStarted)));
   return [...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map((match) => match[1]);
};

describe('Getting started menu', () => {
   it('gives a visitor real links to pages that need no sign-in', () => {
      const links = linksFor({ user: null, username: null });
      expect(links).toEqual(['/learn', '/benefits', '/learn/why-we-use-usdc', '/learn/how-credit-levels-work', '/academy', '/blogs']);
   });

   it('keeps the guides inside the app for someone signed in', () => {
      expect(linksFor({ user: { id: 'u1', userRole: 'borrower' }, username: 'sample' })[0]).toBe('/support/guides');
   });

   it('shows a lender the lender page', () => {
      expect(linksFor({ user: { id: 'u2', userRole: 'lender' }, username: 'sample' })).toContain('/whylend');
   });
});
