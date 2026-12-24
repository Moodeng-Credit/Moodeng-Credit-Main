import { useEffect } from 'react';

import { useSearchParams } from 'react-router-dom';

/** The address with these values in it; an empty value is taken out, everything else is left alone. Pure. */
export function withValues(params: URLSearchParams, values: Record<string, string>): URLSearchParams {
   const next = new URLSearchParams(params);
   for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
   }
   return next;
}

/**
 * Keeps a list's filter and search in the address, so Back from a person, a reload or a shared link opens the same
 * list. Give '' for the usual value. The page reads them once, when it opens, with `useSearchParams`.
 */
export function useKeepInAddress(values: Record<string, string>): void {
   const [params, setParams] = useSearchParams();
   const wanted = JSON.stringify(values);
   useEffect(() => {
      const next = withValues(params, JSON.parse(wanted) as Record<string, string>);
      if (next.toString() !== params.toString()) setParams(next, { replace: true });
      // Only a new filter writes the address, never the address itself.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [wanted]);
}
