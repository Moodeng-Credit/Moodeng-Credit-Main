import { useCallback, useEffect, useRef, useState } from 'react';

import { useQuery } from '@tanstack/react-query';

import {
   checkOtherNetworks,
   fetchMoneyHistoryContext,
   hasOlder,
   type Ledger,
   loadLedger,
   loadOlder,
   MONEY_HISTORY_OFF,
   type MoneyHistoryContext,
   type MoneyRow,
   shouldAutoCheck,
   visibleRows,
   wrongNetworkVerdict,
   type WrongNetworkVerdict
} from '@/lib/moneyHistory';

// Hooks behind "Money in and out" (lib/moneyHistory). The switch answer is cached 5 minutes; a loaded list is kept
// for a minute per address (switching tabs or pages does not refetch); a wrong-network answer for 5 minutes.

/**
 * The money_history switch + what we know about the other side. `userId` null = no call (off). For an admin page,
 * pass `forUser` (someone else's id): the server answers for admins whatever the switch.
 */
export function useMoneyHistoryContext(
   userId: string | null | undefined,
   forUser?: string | null
): { context: MoneyHistoryContext; isLoading: boolean } {
   const { data, isLoading } = useQuery({
      queryKey: ['money-history-context', userId ?? '', forUser ?? ''],
      queryFn: () => fetchMoneyHistoryContext(forUser ?? null),
      enabled: Boolean(userId),
      staleTime: 5 * 60_000,
      retry: false
   });
   return { context: data ?? MONEY_HISTORY_OFF, isLoading: Boolean(userId) && isLoading };
}

const LEDGER_TTL_MS = 60_000;
const NETWORK_TTL_MS = 5 * 60_000;
const ledgers = new Map<string, { at: number; ledger: Ledger }>();
const networkChecks = new Map<string, { at: number; verdict: WrongNetworkVerdict }>();

/** Forget cached lists (tests). */
export const clearMoneyHistoryCache = () => {
   ledgers.clear();
   networkChecks.clear();
};

export interface MoneyLedgerState {
   rows: MoneyRow[];
   status: 'idle' | 'loading' | 'ready' | 'error';
   hasOlder: boolean;
   loadingOlder: boolean;
   showOlder: () => void;
   retry: () => void;
   /** True when nothing came in on Base in the last 90 days (the wrong-network check may run on its own). */
   autoCheck: boolean;
}

export function useMoneyLedger(address: string | null | undefined): MoneyLedgerState {
   const key = (address ?? '').toLowerCase();
   const cached = key ? ledgers.get(key) : undefined;
   const fresh = cached && Date.now() - cached.at < LEDGER_TTL_MS ? cached.ledger : null;
   const [ledger, setLedger] = useState<Ledger | null>(fresh);
   const [status, setStatus] = useState<MoneyLedgerState['status']>(fresh ? 'ready' : key ? 'loading' : 'idle');
   const [loadingOlder, setLoadingOlder] = useState(false);
   const [attempt, setAttempt] = useState(0);
   const live = useRef(true);

   useEffect(() => {
      live.current = true;
      return () => {
         live.current = false;
      };
   }, []);

   useEffect(() => {
      if (!key) {
         setStatus('idle');
         return;
      }
      const hit = ledgers.get(key);
      if (hit && Date.now() - hit.at < LEDGER_TTL_MS) {
         setLedger(hit.ledger);
         setStatus('ready');
         return;
      }
      setStatus('loading');
      let active = true;
      loadLedger(key)
         .then((l) => {
            ledgers.set(key, { at: Date.now(), ledger: l });
            if (active) {
               setLedger(l);
               setStatus('ready');
            }
         })
         .catch(() => {
            if (active) setStatus('error');
         });
      return () => {
         active = false;
      };
   }, [key, attempt]);

   const showOlder = useCallback(() => {
      if (!ledger || loadingOlder) return;
      setLoadingOlder(true);
      loadOlder(ledger)
         .then((l) => {
            ledgers.set(key, { at: Date.now(), ledger: l });
            if (live.current) setLedger(l);
         })
         .catch(() => undefined)
         .finally(() => {
            if (live.current) setLoadingOlder(false);
         });
   }, [key, ledger, loadingOlder]);

   const retry = useCallback(() => {
      ledgers.delete(key);
      setAttempt((n) => n + 1);
   }, [key]);

   return {
      rows: ledger ? visibleRows(ledger) : [],
      status,
      hasOlder: ledger ? hasOlder(ledger) : false,
      loadingOlder,
      showOlder,
      retry,
      autoCheck: Boolean(ledger) && status === 'ready' && shouldAutoCheck(ledger as Ledger)
   };
}

export interface WrongNetworkState {
   status: 'idle' | 'checking' | 'done';
   verdict: WrongNetworkVerdict | null;
   /** Asked by a tap (show every answer) or on its own (show only a find). */
   asked: boolean;
   run: (asked: boolean) => void;
}

export function useWrongNetworkCheck(address: string | null | undefined): WrongNetworkState {
   const key = (address ?? '').toLowerCase();
   const [status, setStatus] = useState<WrongNetworkState['status']>('idle');
   const [verdict, setVerdict] = useState<WrongNetworkVerdict | null>(null);
   const [asked, setAsked] = useState(false);
   const running = useRef(false);

   const run = useCallback(
      (byTap: boolean) => {
         if (!key) return;
         if (byTap) setAsked(true);
         const hit = networkChecks.get(key);
         if (hit && Date.now() - hit.at < NETWORK_TTL_MS) {
            setVerdict(hit.verdict);
            setStatus('done');
            return;
         }
         if (running.current) return;
         running.current = true;
         setStatus('checking');
         checkOtherNetworks(key)
            .then((checks) => {
               const v = wrongNetworkVerdict(checks);
               // A failed check is not cached: the next tap tries again.
               if (v.kind !== 'unknown') networkChecks.set(key, { at: Date.now(), verdict: v });
               setVerdict(v);
            })
            .catch(() => setVerdict({ kind: 'unknown' }))
            .finally(() => {
               running.current = false;
               setStatus('done');
            });
      },
      [key]
   );

   return { status, verdict, asked, run };
}
