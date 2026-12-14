import { useCallback, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { parseWhoFacts, WHO_OFF, type WhoAnswer, type WhoFacts } from '@/lib/moneyGoes/whoIsThis';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

/** public.money_goes_asks() for the signed-in person. Any error (or the switch off, or the function not there) = off. */
export async function fetchWhoFacts(): Promise<WhoFacts> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('money_goes_asks' as never);
      if (error) return WHO_OFF;
      return parseWhoFacts(data);
   } catch {
      return WHO_OFF;
   }
}

/** One answer (or 'not_now': put off 7 days). Never throws. */
export async function saveWhoAnswer(key: string, answer: WhoAnswer | 'not_now'): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('money_goes_answer' as never, { p_key: key, p_answer: answer } as never);
      return !error && Boolean((data as { ok?: boolean } | null)?.ok);
   } catch {
      return false;
   }
}

/**
 * The "Who is this?" questions. One call when the dashboard opens; the server answers "off" unless the
 * money_goes_ask switch is on for them. `facts` is null until the answer lands (nothing renders until then).
 */
export function useWhoIsThis(userId: string) {
   const queryClient = useQueryClient();
   const on = Boolean(userId) && isSupabaseBrowserConfigured();
   const queryKey = ['money-goes-asks', userId];
   const { data } = useQuery({ queryKey, queryFn: fetchWhoFacts, enabled: on, staleTime: 5 * 60_000, retry: false });
   // Gone at once on tap (answered or "Not now"), before the server's answer comes back.
   const [gone, setGone] = useState<string[]>([]);
   const [answered, setAnswered] = useState(0);
   const answer = useCallback(
      (key: string, value: WhoAnswer | 'not_now') => {
         setGone((list) => (list.includes(key) ? list : [...list, key]));
         if (value !== 'not_now') setAnswered((n) => n + 1);
         void saveWhoAnswer(key, value).then((ok) => {
            if (ok) void queryClient.invalidateQueries({ queryKey: ['money-goes-asks', userId] });
         });
      },
      [queryClient, userId]
   );
   return { facts: on ? (data ?? null) : null, gone, answered, answer };
}
