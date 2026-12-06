import { useEffect, useSyncExternalStore } from 'react';

import { useQuery } from '@tanstack/react-query';

import {
   EVIDENCE_SWITCHES_OFF,
   type EvidenceSwitches,
   getEvidenceSwitches,
   parseEvidenceSwitches,
   readCachedEvidenceSwitches,
   setEvidenceSwitches,
   subscribeEvidenceSwitches,
   writeCachedEvidenceSwitches
} from '@/lib/evidenceSwitches';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

/** public.evidence_switches() for the signed-in person. Any error (or the function not there yet) = all off. */
export async function fetchEvidenceSwitches(): Promise<EvidenceSwitches> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('evidence_switches' as never);
      if (error) return EVIDENCE_SWITCHES_OFF;
      return parseEvidenceSwitches(data);
   } catch {
      return EVIDENCE_SWITCHES_OFF;
   }
}

/**
 * Mounted once (App.tsx): asks the server which evidence switches are on for this person and puts the answer in
 * the evidence switch store (src/lib/evidenceSwitches.ts). The answer is kept 5 minutes. Signed out, or a different
 * person signing in = off until their own answer lands (their last answer on this device first).
 */
export function useEvidenceSwitchesLoader(userId: string | null | undefined): void {
   const id = userId ?? '';
   const { data } = useQuery({
      queryKey: ['evidence-switches', id],
      queryFn: fetchEvidenceSwitches,
      enabled: Boolean(id) && isSupabaseBrowserConfigured(),
      staleTime: 5 * 60_000,
      retry: false
   });

   useEffect(() => {
      if (!id) {
         setEvidenceSwitches(EVIDENCE_SWITCHES_OFF);
         return;
      }
      if (data) {
         setEvidenceSwitches(data);
         writeCachedEvidenceSwitches(id, data);
      } else {
         setEvidenceSwitches(readCachedEvidenceSwitches(id));
      }
   }, [id, data]);
}

/** The evidence switches for the signed-in person; re-renders when the server's answer lands. All off by default. */
export function useEvidenceSwitches(): EvidenceSwitches {
   return useSyncExternalStore(subscribeEvidenceSwitches, getEvidenceSwitches, getEvidenceSwitches);
}
