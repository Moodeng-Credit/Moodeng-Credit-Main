import { matchRoutes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { arePreviewParamsAllowed, isRealDashboardPath, normalizeRoutePath } from '@/views/dashboard-v2/previewParams';

// The borrower-dashboard routes as App.tsx declares them, with whether each element is wrapped in
// <PreviewParamsRoute> (opt-in). Keep in step with App.tsx.
const ROUTES = [
   { path: '/dashboard', optIn: false },
   { path: '/dashboard/milestones', optIn: false },
   { path: '/dashboard-v2-preview', optIn: true },
   { path: '/dashboard-v2-preview/milestones', optIn: true },
   // (a redirect to /affiliate since the voucher-mode follow-up: not a preview page any more)
   { path: '/dashboard-v2-preview/refer', optIn: false }
];

/** What the page would decide for a URL typed on the live site: the router picks the route, the route says opt-in. */
const allowedOnLive = (pathname: string): boolean => {
   const match = matchRoutes(ROUTES, pathname)?.[0]?.route;
   return arePreviewParamsAllowed({ optIn: match?.optIn ?? false, previewHost: false, pathname });
};

describe('sample-data query params never apply on the live dashboard', () => {
   it.each([
      ['/dashboard', true],
      ['/dashboard/', true],
      ['/dashboard/milestones', true],
      ['/Dashboard', true],
      ['/DASHBOARD/', true],
      ['/Dashboard/Milestones', true],
      ['/%64ashboard', true],
      ['/%44ASHBOARD/milestones', true],
      ['/dashboard//', true],
      ['/dashboard-v2-preview', false],
      ['/dashboard-v2-preview/milestones', false],
      ['/dashboard-v2-preview/refer', false],
      ['/dashboard-v2-preview/invite/ABC123', false],
      ['/invite/ABC123', false],
      ['/milestones', false],
      ['/borrower-demo', false],
      ['/%E0%A4%A', false],
      ['/', false]
   ])('%s is the real dashboard: %s', (path, expected) => {
      expect(isRealDashboardPath(path)).toBe(expected);
   });

   it('normalises like the router: decoded, lower case, no trailing slash; a broken escape stays as typed', () => {
      expect(normalizeRoutePath('/%64ashboard/')).toBe('/dashboard');
      expect(normalizeRoutePath('/DashBoard')).toBe('/dashboard');
      expect(normalizeRoutePath('/%E0%A4%A')).toBe('/%e0%a4%a');
      expect(normalizeRoutePath('')).toBe('/');
   });

   it.each(['/dashboard', '/Dashboard', '/DASHBOARD/', '/Dashboard/Milestones', '/%64ashboard', '/dashboard/milestones/'])(
      'live site, %s: the router lands on the real dashboard and the params are ignored',
      (path) => {
         expect(matchRoutes(ROUTES, path)?.[0]?.route.optIn).toBe(false);
         expect(allowedOnLive(path)).toBe(false);
      }
   );

   it.each([
      '/dashboard-v2-preview',
      '/dashboard-v2-preview/',
      '/Dashboard-V2-Preview',
      '/dashboard-v2-preview/milestones'
   ])('live site, %s: a dedicated preview route keeps its params', (path) => {
      expect(allowedOnLive(path)).toBe(true);
   });

   it('default = real: a page outside any preview route ignores the params on the live site', () => {
      expect(arePreviewParamsAllowed({ optIn: false, previewHost: false, pathname: '/dashboard-v2-preview' })).toBe(false);
      expect(arePreviewParamsAllowed({ optIn: false, previewHost: false, pathname: '/anything' })).toBe(false);
   });

   it('a preview opt-in can never re-enable the params on a real dashboard path', () => {
      expect(arePreviewParamsAllowed({ optIn: true, previewHost: false, pathname: '/Dashboard' })).toBe(false);
   });

   it('preview hosts (local dev, *.vercel.app): allowed everywhere, as before', () => {
      for (const pathname of ['/dashboard', '/Dashboard/', '/dashboard/milestones', '/dashboard-v2-preview']) {
         expect(arePreviewParamsAllowed({ optIn: false, previewHost: true, pathname })).toBe(true);
         expect(arePreviewParamsAllowed({ optIn: true, previewHost: true, pathname })).toBe(true);
      }
   });
});
