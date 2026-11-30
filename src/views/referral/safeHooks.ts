import { useContext, useSyncExternalStore } from 'react';

import { QueryClient, QueryClientContext } from '@tanstack/react-query';
import { ReactReduxContext } from 'react-redux';

import type { RootState } from '@/store/store';

// For the small hooks this branch adds to EXISTING screens (the invite reward line, "Share my win"): a host
// rendered without the Redux store or a QueryClient (static renders, older tests, harnesses) must render
// exactly as before, never throw. Missing store = signed out; missing QueryClient = nothing is asked.

const noStore = () => () => undefined;

/** The signed-in user's id, or '' (also when there is no store). */
export const useUserIdSafe = (): string => {
   const redux = useContext(ReactReduxContext);
   const store = redux?.store;
   return useSyncExternalStore(
      store ? store.subscribe : noStore,
      () => (store?.getState() as RootState | undefined)?.auth?.user?.id ?? '',
      () => ''
   );
};

const idleClient = new QueryClient();

/** The app's QueryClient, or an idle one (with `present: false`) so useQuery can be called and kept disabled. */
export const useQueryClientSafe = (): { client: QueryClient; present: boolean } => {
   const client = useContext(QueryClientContext);
   return { client: client ?? idleClient, present: Boolean(client) };
};
