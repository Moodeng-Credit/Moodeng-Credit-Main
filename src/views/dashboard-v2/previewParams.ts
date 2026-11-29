import { createContext, createElement, type ReactNode, useContext } from 'react';

// The dashboard's sample-data switches (?state=, ?ceiling=, ?fast=1, ?limit, ?rates=1) are for the team and
// for the public demo pages. On the real, signed-in dashboard on the live site they must do nothing
// (review 2026-11-28): a borrower who opens /dashboard?state=verified has to see their own loans.
//
// Review 2026-11-29: deciding from the typed path was not enough. The router matches case-insensitively and
// decodes %xx, so /Dashboard, /DASHBOARD/ or /%64ashboard reached the real dashboard with sample data. Now the
// ROUTE decides: only the dedicated preview routes in App.tsx opt in (<PreviewParamsRoute>). Nothing passed =
// the real dashboard = params ignored (except on preview hosts). The normalised path check stays as a second guard.

const PreviewParamsContext = createContext(false);

/** Wrap a dedicated preview route's element (App.tsx) so its page may read the sample-data params. */
export const PreviewParamsRoute = ({ children }: { children: ReactNode }) =>
   createElement(PreviewParamsContext.Provider, { value: true }, children);

/** True only inside a <PreviewParamsRoute>. */
export const usePreviewParamsOptIn = (): boolean => useContext(PreviewParamsContext);

/** The path as the router compares it: %xx decoded, lower case, no trailing slash. */
export const normalizeRoutePath = (pathname: string): string => {
   let path = pathname;
   try {
      path = decodeURIComponent(pathname);
   } catch {
      /* a broken %-escape: keep it as typed */
   }
   return path.toLowerCase().replace(/\/+$/, '') || '/';
};

/** The real borrower dashboard and its sub-pages (not /dashboard-v2-preview, which is the demo), however typed. */
export const isRealDashboardPath = (pathname: string): boolean => {
   const path = normalizeRoutePath(pathname);
   return path === '/dashboard' || path.startsWith('/dashboard/');
};

/**
 * Do the sample-data query params apply here? Always on preview hosts (local dev, *.vercel.app). On the live
 * site only on a route that opted in (a dedicated preview route), and never on a real dashboard path.
 */
export const arePreviewParamsAllowed = ({
   optIn,
   previewHost,
   pathname
}: {
   optIn: boolean;
   previewHost: boolean;
   pathname: string;
}): boolean => previewHost || (optIn && !isRealDashboardPath(pathname));
