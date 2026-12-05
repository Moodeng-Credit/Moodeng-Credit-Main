'use client';

// Admin → Test lab → "Openfort deposit (test)". Browser-only: calls Openfort's public funding API with the
// app's publishable key to get a one-off deposit address on another network. Money sent there should arrive
// in the signed-in admin's own Moodeng wallet as USDC on Base. Not shown to borrowers. The last 10 tests are
// kept in this browser's localStorage so a refresh does not lose the address or its status.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Check, Copy, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useSelector } from 'react-redux';

import {
   feeSummary,
   findRoute,
   fromBaseUnits,
   FUNDING_ROUTES,
   FUNDING_TARGET,
   type FundingFee,
   type FundingRouteKey,
   newExternalId,
   statusText,
   toBaseUnits
} from '@/lib/openfortFunding';
import { OPENFORT_PUBLISHABLE_KEY } from '@/lib/web3/openfort/config';
import type { RootState } from '@/store/store';

const API = 'https://api.openfort.io/v2/funding/sessions';
const STORAGE_KEY = 'moodeng.openfortFundingTests';
const MAX_TESTS = 10;
const POLL_MS = 15_000;

type StoredTest = {
   id: string;
   clientSecret: string;
   routeKey: FundingRouteKey;
   amount: string; // base units of the source token
   receiverAddress: string;
   createdAt: number; // ms
   expiresAt: number; // unix seconds
   status: string;
   arrivedAt: number | null; // ms, first time we saw "succeeded"
   fees: FundingFee[];
   wallet: string;
};

type FundingSession = {
   id: string;
   status: string;
   clientSecret?: string;
   expiresAt?: number;
   paymentMethod?: { receiverAddress?: string; fees?: FundingFee[] } | null;
};

const loadTests = (): StoredTest[] => {
   try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as StoredTest[]).filter((test) => test && typeof test.id === 'string') : [];
   } catch {
      return [];
   }
};

const saveTests = (tests: StoredTest[]) => {
   try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tests.slice(0, MAX_TESTS)));
   } catch {
      // storage full or blocked: the card still works for this visit
   }
};

const callOpenfort = async <T,>(url: string, init?: { method: 'POST'; body: unknown }): Promise<T> => {
   let response: Response;
   try {
      response = await fetch(url, {
         method: init?.method ?? 'GET',
         headers: {
            Authorization: `Bearer ${OPENFORT_PUBLISHABLE_KEY}`,
            ...(init ? { 'Content-Type': 'application/json' } : {})
         },
         body: init ? JSON.stringify(init.body) : undefined
      });
   } catch {
      throw new Error('Could not reach Openfort. Check your connection and try again.');
   }
   const body = (await response.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
   if (!response.ok) throw new Error(body?.error?.message ?? `Openfort said no (${response.status}).`);
   if (!body) throw new Error('Openfort sent an empty reply.');
   return body;
};

// Same copy approach as AnyNetworkDeposit: clipboard API, then the hidden-textarea fallback.
const copyText = async (text: string) => {
   try {
      if (navigator.clipboard?.writeText) {
         await navigator.clipboard.writeText(text);
         return true;
      }
   } catch {
      // fall through to the legacy path (in-app browsers, iframes)
   }
   try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
   } catch {
      return false;
   }
};

// "0.6519" → "0.65": the card shows cents.
const dollars = (value: string) => (Number.isFinite(Number(value)) ? Number(value).toFixed(2) : value);

const formatTime = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

const toneClass = (tone: 'wait' | 'done' | 'bad') =>
   tone === 'done' ? 'text-[#16a34a]' : tone === 'bad' ? 'text-[#b91c1c] dark:text-[#fca5a5]' : 'text-[#6b6090] dark:text-[#a095c8]';
const toneMark = (tone: 'wait' | 'done' | 'bad') => (tone === 'done' ? '✓ ' : tone === 'bad' ? '⚠ ' : '… ');

export default function OpenfortFundingTest() {
   const wallet = useSelector((state: RootState) => state.auth.user?.walletAddress);
   const userId = useSelector((state: RootState) => state.auth.user?.id);

   const [routeKey, setRouteKey] = useState<FundingRouteKey>('ethereum');
   const [amount, setAmount] = useState('3');
   const [busy, setBusy] = useState(false);
   const [refreshing, setRefreshing] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [copied, setCopied] = useState(false);
   const [tests, setTests] = useState<StoredTest[]>([]);
   const testsRef = useRef<StoredTest[]>([]);

   const updateTests = useCallback((next: StoredTest[]) => {
      testsRef.current = next;
      setTests(next);
      saveTests(next);
   }, []);

   const route = findRoute(routeKey) ?? FUNDING_ROUTES[0];
   const amountUnits = toBaseUnits(amount, route.decimals);

   const myTests = useMemo(
      () => (wallet ? tests.filter((test) => test.wallet?.toLowerCase() === wallet.toLowerCase()) : []),
      [tests, wallet]
   );
   const newest = myTests[0] ?? null;

   // Re-read the status of some tests and store what changed.
   const refresh = useCallback(
      async (ids: string[]) => {
         if (!ids.length) return;
         setRefreshing(true);
         const results = await Promise.all(
            ids.map(async (id) => {
               const test = testsRef.current.find((item) => item.id === id);
               if (!test) return null;
               try {
                  const session = await callOpenfort<FundingSession>(
                     `${API}/${encodeURIComponent(test.id)}?clientSecret=${encodeURIComponent(test.clientSecret)}`
                  );
                  return { id, status: session.status };
               } catch {
                  return null;
               }
            })
         );
         setRefreshing(false);
         const changes = new Map(
            results.filter((result): result is { id: string; status: string } => Boolean(result)).map((r) => [r.id, r.status])
         );
         if (!changes.size) return;
         updateTests(
            testsRef.current.map((test) => {
               const status = changes.get(test.id);
               if (!status) return test;
               const arrivedAt = test.arrivedAt ?? (status === 'succeeded' ? Date.now() : null);
               return { ...test, status, arrivedAt };
            })
         );
      },
      [updateTests]
   );

   // On mount: load the stored tests and refresh this wallet's ones still waiting.
   useEffect(() => {
      const stored = loadTests();
      testsRef.current = stored;
      setTests(stored);
      if (!OPENFORT_PUBLISHABLE_KEY || !wallet) return;
      void refresh(
         stored
            .filter((test) => test.wallet?.toLowerCase() === wallet.toLowerCase() && statusText(test.status).tone === 'wait')
            .map((test) => test.id)
      );
   }, [refresh, wallet]);

   // While the newest test is still on its way, re-check every 15 s.
   const newestId = newest?.id ?? null;
   const newestWaiting = newest ? statusText(newest.status).tone === 'wait' : false;
   useEffect(() => {
      if (!newestId || !newestWaiting) return;
      const timer = window.setInterval(() => void refresh([newestId]), POLL_MS);
      return () => window.clearInterval(timer);
   }, [newestId, newestWaiting, refresh]);

   const handleGetAddress = async () => {
      if (!wallet || !amountUnits) return;
      setBusy(true);
      setError(null);
      setCopied(false);
      try {
         const created = await callOpenfort<FundingSession>(API, {
            method: 'POST',
            body: {
               target: { chain: FUNDING_TARGET.chain, currency: FUNDING_TARGET.currency, address: wallet },
               externalId: newExternalId(userId ?? 'admin', route.key, Date.now())
            }
         });
         if (!created.clientSecret) throw new Error('Openfort did not send back what it needs. Try again.');
         const withRoute = await callOpenfort<FundingSession>(`${API}/${encodeURIComponent(created.id)}/payment_methods`, {
            method: 'POST',
            body: {
               clientSecret: created.clientSecret,
               paymentMethod: { type: 'evm', source: { chain: route.chain, currency: route.token, amount: amountUnits } }
            }
         });
         const receiverAddress = withRoute.paymentMethod?.receiverAddress;
         if (!receiverAddress) throw new Error('Openfort did not give an address. Try again.');
         const test: StoredTest = {
            id: created.id,
            clientSecret: created.clientSecret,
            routeKey: route.key,
            amount: amountUnits,
            receiverAddress,
            createdAt: Date.now(),
            expiresAt: withRoute.expiresAt ?? created.expiresAt ?? Math.floor(Date.now() / 1000) + 86_400,
            status: withRoute.status,
            arrivedAt: null,
            fees: withRoute.paymentMethod?.fees ?? [],
            wallet
         };
         updateTests([test, ...testsRef.current.filter((item) => item.id !== test.id)].slice(0, MAX_TESTS));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      } finally {
         setBusy(false);
      }
   };

   const handleCopy = async () => {
      if (!newest) return;
      if (await copyText(newest.receiverAddress)) {
         setCopied(true);
         window.setTimeout(() => setCopied(false), 1800);
      }
   };

   const panelClass = 'space-y-3 rounded-2xl bg-white p-4 ring-1 ring-[#e4e0f0] dark:bg-[#1e1233] dark:ring-[#3a2a55]';
   const mutedText = 'text-[12px] text-[#6b6090] dark:text-[#a095c8]';
   const stepTitle = 'mb-2 text-[12px] font-semibold text-[#1a1240] dark:text-white';

   if (!OPENFORT_PUBLISHABLE_KEY) {
      return (
         <div className={panelClass}>
            <p className="text-[13px] text-[#6b6090] dark:text-[#a095c8]">Openfort is not set up here.</p>
         </div>
      );
   }
   if (!wallet) {
      return (
         <div className={panelClass}>
            <p className="text-[13px] text-[#6b6090] dark:text-[#a095c8]">Set up your Moodeng wallet first.</p>
         </div>
      );
   }

   const newestRoute = newest ? findRoute(newest.routeKey) : undefined;
   const newestStatus = newest ? statusText(newest.status) : null;
   // Only offer the address while money can still go there (still waiting and not past its time).
   const canSend = Boolean(newest && newestStatus?.tone === 'wait' && newest.expiresAt * 1000 > Date.now());
   const newestFees = newest && newestRoute ? feeSummary(newest.fees, newestRoute.decimals, newest.amount, newestRoute.nativeSymbol) : null;

   return (
      <div className={panelClass}>
         <div>
            <p className={stepTitle}>1. Pick the network</p>
            <div className="flex flex-wrap gap-2">
               {FUNDING_ROUTES.map((item) => {
                  const active = item.key === route.key;
                  return (
                     <button
                        key={item.key}
                        type="button"
                        onClick={() => setRouteKey(item.key)}
                        aria-pressed={active}
                        className={`min-h-[36px] rounded-full px-3 text-[12px] font-semibold ring-1 ${
                           active
                              ? 'bg-[#6010D2] text-white ring-[#6010D2]'
                              : 'bg-[#f5f4fa] text-[#1a1240] ring-[#e4e0f0] dark:bg-[#2a1740] dark:text-white dark:ring-[#3a2a55]'
                        }`}
                     >
                        {item.label}
                     </button>
                  );
               })}
            </div>
         </div>

         <div>
            <label htmlFor="openfort-test-amount" className={`block ${stepTitle}`}>
               2. How much USDC
            </label>
            <div className="flex flex-wrap items-center gap-2">
               <input
                  id="openfort-test-amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  className="min-h-[36px] w-28 rounded-xl bg-[#f5f4fa] px-3 text-[13px] font-semibold text-[#1a1240] ring-1 ring-[#e4e0f0] focus:outline-none focus:ring-[#6010D2] dark:bg-[#2a1740] dark:text-white dark:ring-[#3a2a55]"
               />
               <button
                  type="button"
                  onClick={() => void handleGetAddress()}
                  disabled={busy || !amountUnits}
                  className="inline-flex min-h-[36px] items-center rounded-full bg-[#6010D2] px-4 text-[12px] font-bold text-white disabled:opacity-50"
               >
                  {busy ? 'Getting address…' : 'Get address'}
               </button>
            </div>
            <p className={`mt-1 ${mutedText}`}>
               At least this much must arrive. If your exchange takes its fee out of what you send, send a bit more.
               {route.key === 'ethereum' ? ' Ethereum fees run about $0.30 to $0.70, so use $3 or more there.' : ''}
            </p>
         </div>

         {error ? (
            <p className="rounded-xl bg-[#fef2f2] p-3 text-[13px] font-medium text-[#b91c1c] dark:bg-[#3a1414] dark:text-[#fca5a5]">
               {error}
            </p>
         ) : null}

         {newest && newestRoute && newestStatus && newestFees ? (
            <div>
               {canSend ? (
                  <>
                     <p className="mb-2 text-[12px] font-bold text-[#1a1240] dark:text-white">
                        Send USDC on {newestRoute.label} only, to this address
                     </p>
                     <div className="flex gap-3 rounded-2xl bg-[#f5f4fa] p-3 dark:bg-[#2a1740]">
                        <div className="shrink-0 rounded-lg bg-white p-1.5">
                           <QRCodeSVG value={newest.receiverAddress} size={84} />
                        </div>
                        <div className="min-w-0 flex-1">
                           <p className="break-all font-mono text-[12px] font-semibold leading-snug text-[#1a1240] dark:text-white">
                              {newest.receiverAddress}
                           </p>
                           <button
                              type="button"
                              onClick={() => void handleCopy()}
                              className={`mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[12px] font-bold text-white ${copied ? 'bg-[#16a34a]' : 'bg-[#6010D2]'}`}
                           >
                              {copied ? (
                                 <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                 <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {copied ? 'Copied!' : 'Copy address'}
                           </button>
                        </div>
                     </div>
                     <ul className={`mt-2 space-y-1 ${mutedText}`}>
                        <li>
                           Amount: {fromBaseUnits(newest.amount, newestRoute.decimals)} USDC. Fees: about ${dollars(newestFees.takenUsd)}.
                           You should get about ${dollars(newestFees.arrivesUsd)}.
                        </li>
                        {newestFees.gasLine ? <li className="text-[11px]">Network fee: {newestFees.gasLine}</li> : null}
                        <li>Good until {formatTime(newest.expiresAt * 1000)}</li>
                        <li>This address is for this test only. Each network and each new test gets a new one.</li>
                     </ul>
                  </>
               ) : null}
               <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-[#f5f4fa] px-3 py-2 text-[12px] dark:bg-[#2a1740]">
                  <span className={`font-semibold ${toneClass(newestStatus.tone)}`}>
                     {toneMark(newestStatus.tone)}
                     {newestStatus.label}
                     {newest.arrivedAt ? `. Arrived in ${Math.max(1, Math.round((newest.arrivedAt - newest.createdAt) / 60_000))} min` : ''}
                  </span>
                  <button
                     type="button"
                     onClick={() => void refresh([newest.id])}
                     disabled={refreshing}
                     className="inline-flex min-h-[36px] items-center gap-1 text-[12px] font-semibold text-[#6010D2] disabled:opacity-50 dark:text-[#c4b5fd]"
                  >
                     <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                     Refresh
                  </button>
               </div>
            </div>
         ) : null}

         {myTests.length > 0 ? (
            <div>
               <p className={stepTitle}>Your tests</p>
               <ul className="space-y-1.5">
                  {myTests.map((test) => {
                     const testRoute = findRoute(test.routeKey);
                     const status = statusText(test.status);
                     return (
                        <li
                           key={test.id}
                           className="flex items-center justify-between gap-2 rounded-xl bg-[#f5f4fa] px-3 py-2 text-[12px] dark:bg-[#2a1740]"
                        >
                           <span className="font-semibold text-[#1a1240] dark:text-white">
                              {testRoute?.label ?? test.routeKey},{' '}
                              {testRoute ? fromBaseUnits(test.amount, testRoute.decimals) : test.amount} USDC
                              <span className="block text-[11px] font-normal text-[#6b6090] dark:text-[#a095c8]">
                                 {formatTime(test.createdAt)}
                              </span>
                           </span>
                           <span className={`text-right font-semibold ${toneClass(status.tone)}`}>
                              {toneMark(status.tone)}
                              {status.label}
                           </span>
                        </li>
                     );
                  })}
               </ul>
            </div>
         ) : null}
      </div>
   );
}
