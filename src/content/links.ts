/**
 * Link rules for article text, shared by the renderer, the registry and the article test.
 * No article data is imported here, so anything may import this file cheaply.
 */

/**
 * Landing pages that vercel.json serves as their own static HTML files. The React app does not own them, so a link
 * to one must be a plain `<a href>` (a full page load); a router `<Link>` would open the app's page for that path.
 *
 * Written by hand, because the app must not read vercel.json. scripts/seo-routes.mjs finds the same pages from
 * vercel.json, and src/test/contentArticles.test.ts fails when the two lists differ: add a new landing page here and
 * give it a title in STATIC_PAGE_TITLES (registry.ts).
 */
export const STATIC_LANDING_PATHS: readonly string[] = [
   '/',
   '/how-it-works',
   '/how-to-repay',
   '/how-to-cash-out',
   '/credit-levels',
   '/about',
   '/for-lenders',
   '/companies',
   '/gcrypto',
   '/pdax',
   '/stocks',
   '/the-loan',
   '/payday-gap',
   '/safe',
   '/credit-record',
   '/funded',
   '/stories',
   '/loan-app-check',
   '/sideline',
   '/how-we-use-ai'
];

/** An internal href without its `#anchor`, `?query` and trailing slash: '/learn/x/#late' -> '/learn/x'. */
export function normalizeInternalPath(href: string): string {
   const path = href.split('#')[0].split('?')[0].replace(/\/+$/, '');
   return path === '' ? '/' : path;
}

export type LinkKind = 'static' | 'router' | 'external' | 'anchor' | 'unsupported';

/**
 * What an href in article text is:
 *  - 'static'      an internal path served as a static landing page (plain `<a>`)
 *  - 'router'      any other internal path (react-router `<Link>`)
 *  - 'external'    a full https:// address (new tab)
 *  - 'anchor'      `#id` on the same page
 *  - 'unsupported' anything else (http:, mailto:, javascript:, a bare word): shown as plain text, never as a link
 */
export function linkKind(href: string): LinkKind {
   // A browser reads a backslash as a slash and drops tabs and line breaks: "/\\evil.example" would leave the site.
   if (/[\\\s]/.test(href)) return 'unsupported';
   if (href.startsWith('#')) return 'anchor';
   if (href.startsWith('/') && !href.startsWith('//')) {
      return STATIC_LANDING_PATHS.includes(normalizeInternalPath(href)) ? 'static' : 'router';
   }
   if (href.startsWith('https://')) return 'external';
   return 'unsupported';
}
