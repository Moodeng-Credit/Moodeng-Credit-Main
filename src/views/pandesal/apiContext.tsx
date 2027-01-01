// Which PandesalApi the screens talk to (the real adapter unless a provider gives another: the tests and the
// harness give the mock), the shared reads, and the guards that keep a tap from firing twice.
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react';

import { QueryClient, QueryClientContext, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactReduxContext } from 'react-redux';

import { LIMIT_CEILING_QUERY_KEY } from '@/hooks/useLimitCeiling';
import { LIMIT_CLAIMS_QUERY_KEY } from '@/hooks/useLimitClaims';
import { PACE_QUERY_KEY } from '@/hooks/usePace';

import { fetchUser } from '@/store/slices/authSlice';
import { createPandesalApi } from '@/views/pandesal/api';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import type { EntryState, PandesalApi } from '@/views/pandesal/types';

const PandesalApiContext = createContext<PandesalApi | null>(null);
let realApi: PandesalApi | null = null;

export function PandesalApiProvider({ api, children }: { api: PandesalApi; children?: ReactNode }) {
   return <PandesalApiContext.Provider value={api}>{children}</PandesalApiContext.Provider>;
}

export const usePandesalApi = (): PandesalApi => {
   const given = useContext(PandesalApiContext);
   if (given) return given;
   realApi ??= createPandesalApi();
   return realApi;
};

export const PANDESAL_KEYS = {
   entry: ['pandesal', 'entry'] as const,
   summary: ['pandesal', 'summary'] as const,
   shelf: ['pandesal', 'shelf'] as const,
   hub: ['pandesal', 'hub'] as const,
   today: ['pandesal', 'today'] as const,
   /** my_wardrobe: its own read, never part of `entry` (a failing or missing RPC must not hide the entry points). */
   wardrobe: ['pandesal', 'wardrobe'] as const,
   /** my_play_prizes: the shelf "Earned by playing". */
   prizes: ['pandesal', 'prizes'] as const,
   /** my_dress: the dressing room. */
   dress: ['pandesal', 'dress'] as const,
   /** my_dress_look: what she wears, for the dashboard and the tile. */
   dressLook: ['pandesal', 'dress-look'] as const,
   /** my_zoo_gift: the way to the next zoo gift, and her newest. */
   zoo: ['pandesal', 'zoo'] as const
};

/**
 * The entry points' one read: my_pandesal (switches + balance + rewards), then bakery_shelf only when the bakery
 * is on (for "+$1 ready"). Never retried, never blocks: loading, failure and "off" all render nothing.
 */
// A screen rendered without a QueryClient (static renders in tests): the entry points read nothing and stay hidden.
const idleClient = new QueryClient();

export const useEntryState = (enabled = true): EntryState | null => {
   const api = usePandesalApi();
   const client = useContext(QueryClientContext);
   const on = enabled && Boolean(client);
   const { data } = useQuery(
      {
         queryKey: PANDESAL_KEYS.entry,
         queryFn: async () => {
            const summary = await api.summary();
            const shelf = summary && summary.on.spend && summary.on.bakery ? await api.bakery() : null;
            return entryFrom(summary, shelf);
         },
         enabled: on,
         retry: false,
         staleTime: 30_000,
         refetchOnWindowFocus: false
      },
      client ?? idleClient
   );
   return on ? (data ?? null) : null;
};

/** After the limit moved (a +$1 trade, a claimed raise): everything that shows the limit reads it again. */
export const useAfterLimitChange = () => {
   const queryClient = useQueryClient();
   const redux = useContext(ReactReduxContext);
   return useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: LIMIT_CLAIMS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: PACE_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
      // The app always has the store; the harness page has none (nothing to refresh there).
      if (redux?.store) void redux.store.dispatch(fetchUser() as never);
   }, [queryClient, redux]);
};

/**
 * One action at a time: a synchronous ref lock held until the promise settles, so a double tap (or a tap during
 * the hold animation's finish) can never send the RPC twice. `busy` is the same lock as state, for the button.
 */
export const useOnce = () => {
   const lock = useRef(false);
   const [busy, setBusy] = useState(false);
   const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      if (lock.current) return undefined;
      lock.current = true;
      setBusy(true);
      try {
         return await fn();
      } finally {
         lock.current = false;
         setBusy(false);
      }
   }, []);
   return { run, busy, locked: () => lock.current };
};

/** prefers-reduced-motion, read once per mount (the prototypes' `still`). */
export const useStill = (): boolean => {
   const [still] = useState(
      () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
   );
   return still;
};
