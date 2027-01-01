// The zoo gift's one read (my_zoo_gift: how far she is, and her newest gift). It also writes the gift down on the server when
// her run has just reached it, so it is read where she would see it: her place, the dashboard.
import { useContext } from 'react';

import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';

import { useBestOnTimeStreak } from '@/hooks/useFriendReferrals';

import { PANDESAL_KEYS, useEntryState, usePandesalApi } from '@/views/pandesal/apiContext';
import type { ZooGift } from '@/views/pandesal/types';

// A screen rendered without a QueryClient (static renders in tests) reads nothing.
const idleClient = new QueryClient();

export type ZooState = { zoo: ZooGift; seen: () => void };

/** null = off, failed, or not asked. */
export const useZooGift = (enabled: boolean): ZooState | null => {
   const api = usePandesalApi();
   const given = useContext(QueryClientContext);
   const client = given ?? idleClient;
   const on = enabled && Boolean(given) && Boolean(api.zooGift);
   const { data } = useQuery(
      {
         queryKey: PANDESAL_KEYS.zoo,
         queryFn: async () => (await api.zooGift?.()) ?? null,
         enabled: on,
         retry: false,
         staleTime: 30_000,
         refetchOnWindowFocus: false
      },
      client
   );
   if (!on || !data) return null;
   return {
      zoo: data,
      seen: () => {
         if (!data.newest || data.newest.seen) return;
         client.setQueryData<ZooGift | null>(PANDESAL_KEYS.zoo, (old) =>
            old?.newest ? { ...old, newest: { ...old.newest, seen: true } } : old
         );
         void api.zooGiftSeen?.();
      }
   };
};

/** On the dashboard: asked only while spending is on, and only for who has paid on time at least once. */
export const useZooOnHome = (enabled: boolean): ZooState | null => {
   const spendOn = Boolean(useEntryState(enabled)?.spendOn);
   const best = useBestOnTimeStreak();
   return useZooGift(enabled && spendOn && Boolean(best));
};
