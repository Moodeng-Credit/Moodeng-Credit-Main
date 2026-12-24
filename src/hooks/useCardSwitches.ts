import { useEffect } from 'react';

import { useQuery } from '@tanstack/react-query';

import {
   CARD_SWITCHES_OFF,
   type CardSwitches,
   parseCardSwitches,
   readCachedCardSwitches,
   setCardSwitches,
   writeCachedCardSwitches
} from '@/lib/cardSwitches';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { rememberAskEarlyOff } from '@/lib/supabase/earlyAnswers';

/** public.card_switches() for the signed-in person. Any error = the cards off, the amounts hidden. */
export async function fetchCardSwitches(): Promise<CardSwitches> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('card_switches' as never);
      if (error) return CARD_SWITCHES_OFF;
      rememberAskEarlyOff(data);
      return parseCardSwitches(data);
   } catch {
      return CARD_SWITCHES_OFF;
   }
}

/**
 * Mounted once (App.tsx): asks the server whether `cards_v2` / `which_loan_card` are on for this person and puts
 * the answer in the card switch store (src/lib/cardSwitches.ts). The answer is kept 5 minutes. Signed out, or a
 * different person signing in = off until their own answer lands (their last answer on this device first).
 */
export function useCardSwitchesLoader(userId: string | null | undefined): void {
   const id = userId ?? '';
   const { data } = useQuery({
      queryKey: ['card-switches', id],
      queryFn: fetchCardSwitches,
      enabled: Boolean(id) && isSupabaseBrowserConfigured(),
      staleTime: 5 * 60_000,
      retry: false
   });

   useEffect(() => {
      if (!id) {
         setCardSwitches(CARD_SWITCHES_OFF);
         return;
      }
      if (data) {
         setCardSwitches(data);
         writeCachedCardSwitches(id, data);
      } else {
         setCardSwitches(readCachedCardSwitches(id));
      }
   }, [id, data]);
}
