import { useCallback, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { HELP_FACTS_OFF, type HelpCardId, type HelpFacts, parseHelpFacts } from '@/lib/evidence/helpCards';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

/** public.evidence_dashboard_cards() for the signed-in person. Any error (or the function not there yet) = off. */
export async function fetchHelpFacts(): Promise<HelpFacts> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('evidence_dashboard_cards' as never);
      if (error) return HELP_FACTS_OFF;
      return parseHelpFacts(data);
   } catch {
      return HELP_FACTS_OFF;
   }
}

/** "Not now" on one card: hidden for 7 days on the server (follows them to another phone). Never throws. */
export async function saveHelpNotNow(card: HelpCardId): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('evidence_dashboard_not_now' as never, { p_card: card } as never);
      return !error && Boolean((data as { ok?: boolean } | null)?.ok);
   } catch {
      return false;
   }
}

/**
 * The facts behind "Help Moodeng say yes". Asks the server ONLY when `enabled` (the evidence_dashboard switch is on
 * for them): with the switch off there is no call at all. `facts` is null until the answer lands (the section
 * renders nothing until then: no flash, no empty box).
 */
export function useHelpCards(userId: string, enabled: boolean) {
   const queryClient = useQueryClient();
   const on = enabled && Boolean(userId) && isSupabaseBrowserConfigured();
   const queryKey = ['evidence-dashboard-cards', userId];
   // Asked again each time the dashboard opens, so a card clears soon after the document they sent is read.
   const { data } = useQuery({ queryKey, queryFn: fetchHelpFacts, enabled: on, staleTime: 60_000, refetchOnMount: 'always', retry: false });
   // Hidden at once on tap, before the server's answer comes back (and for this visit even if the save fails).
   const [hiddenNow, setHiddenNow] = useState<HelpCardId[]>([]);
   const notNow = useCallback(
      (card: HelpCardId) => {
         setHiddenNow((list) => (list.includes(card) ? list : [...list, card]));
         void saveHelpNotNow(card).then((ok) => {
            if (ok) void queryClient.invalidateQueries({ queryKey: ['evidence-dashboard-cards', userId] });
         });
      },
      [queryClient, userId]
   );
   // Sent and read from the send sheet: "Got it" at once, then the server's answer is asked for again.
   const [doneNow, setDoneNow] = useState<HelpCardId[]>([]);
   const markDone = useCallback(
      (card: HelpCardId) => {
         setDoneNow((list) => (list.includes(card) ? list : [...list, card]));
         void queryClient.invalidateQueries({ queryKey: ['evidence-dashboard-cards', userId] });
      },
      [queryClient, userId]
   );
   // GScore "Okay, in the call": the card goes at once (the server keeps it hidden from then on).
   const hideNow = useCallback(
      (card: HelpCardId) => {
         setHiddenNow((list) => (list.includes(card) ? list : [...list, card]));
         void queryClient.invalidateQueries({ queryKey: ['evidence-dashboard-cards', userId] });
      },
      [queryClient, userId]
   );
   return { facts: on ? (data ?? null) : null, hiddenNow, doneNow, notNow, markDone, hideNow };
}
