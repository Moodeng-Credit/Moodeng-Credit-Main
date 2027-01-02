import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { RootState } from '@/store/store';

// Apart from the card that shows it (ContactLinesCard): the start of the app asks this on every page, and must not bring the card.

// Which of the two lines a loan request needs is still missing on this account. WhatsApp only counts
// while WhatsApp reminders are switched on (the same switch the database check reads).
// `known`: the WhatsApp switch has answered (or isn't needed), so `any` can be acted on (the /connect gate waits for it).
export const useMissingContactLines = (): { messenger: boolean; whatsapp: boolean; any: boolean; known: boolean } => {
   const user = useSelector((state: RootState) => state.auth?.user);
   // One question for every card and gate that needs it (each used to ask on its own, on every page).
   const { data: whatsappSwitch, isFetching } = useQuery({
      queryKey: ['whatsapp-reminders-switch', user?.id ?? ''],
      queryFn: async (): Promise<{ on: boolean; failed: boolean }> => {
         try {
            const { data, error } = await getSupabaseBrowserClient().rpc('get_whatsapp_reminders_enabled');
            return { on: data === true, failed: Boolean(error) };
         } catch {
            // Can't tell: don't ask for WhatsApp here; the loan form still checks.
            return { on: false, failed: true };
         }
      },
      enabled: Boolean(user?.id) && !user?.whatsappVerified,
      // A failed look counts as an answer ("off") for now, and the next screen asks again.
      staleTime: (query) => (query.state.data?.failed ? 0 : 5 * 60_000),
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      networkMode: 'always'
   });
   const whatsappOn = whatsappSwitch?.on === true;
   // After a failed look, the next screen waits for its own answer, as it always did.
   const isAnswered = whatsappSwitch !== undefined && !(whatsappSwitch.failed && isFetching);
   const messenger = Boolean(user) && !user?.hasMessengerLink;
   const whatsapp = Boolean(user) && !user?.whatsappVerified && whatsappOn;
   const known = Boolean(user) && (Boolean(user?.whatsappVerified) || isAnswered);
   return { messenger, whatsapp, any: messenger || whatsapp, known };
};
