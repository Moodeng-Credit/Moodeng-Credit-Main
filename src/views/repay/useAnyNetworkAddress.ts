import { useEffect, useRef, useState } from 'react';

import { type AnyNetworkAddress, anyNetworkFromResponse } from '@/lib/anyNetworkAddress';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type AnyNetworkState =
   | { status: 'loading'; address: null; networks: string[] }
   | { status: 'off'; address: null; networks: string[] }
   | { status: 'on'; address: string; networks: string[] };

const LOADING: AnyNetworkState = { status: 'loading', address: null, networks: [] };
const OFF: AnyNetworkState = { status: 'off', address: null, networks: [] };
// The first ask for an account sets it up at Stableyard (a few seconds). Past this, Repay carries on as before.
const GIVE_UP_MS = 10_000;

/**
 * The borrower's any-network pay-in address, asked once per wallet when Repay opens (long before the address
 * card). Answered once: 'on' with the address, or 'off' for everything else (switch off, error, slow). The answer
 * never changes after that, so an address already on screen is never swapped for another.
 */
export function useAnyNetworkAddress(
   wallet: string | null | undefined,
   { enabled, preview }: { enabled: boolean; preview?: AnyNetworkAddress | null }
): AnyNetworkState {
   const key = enabled && wallet ? wallet.toLowerCase() : null;
   const [answer, setAnswer] = useState<{ key: string; state: AnyNetworkState } | null>(null);
   const askedFor = useRef<string | null>(null);

   useEffect(() => {
      if (!key || askedFor.current === key) return;
      askedFor.current = key;
      let settled = false;
      const settle = (state: AnyNetworkState) => {
         if (settled) return;
         settled = true;
         setAnswer({ key, state });
      };
      const timer = window.setTimeout(() => settle(OFF), GIVE_UP_MS);
      void getSupabaseBrowserClient()
         .functions.invoke('stableyard-deposit-address', { body: { anyNetwork: true } })
         .then(({ data, error }) => {
            const picked = error ? null : anyNetworkFromResponse(data, key);
            settle(picked ? { status: 'on', address: picked.address, networks: picked.networks } : OFF);
         })
         .catch(() => settle(OFF))
         .finally(() => window.clearTimeout(timer));
   }, [key]);

   if (preview) return { status: 'on', address: preview.address, networks: preview.networks };
   if (!key) return OFF;
   return answer?.key === key ? answer.state : LOADING;
}
