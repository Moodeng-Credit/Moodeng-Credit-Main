'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { type FraudAlert, type FraudAlertStatus, listFraudAlerts, setFraudAlertStatus } from '@/app/admin/adminSupabase';
import { secondaryButton } from '@/app/admin/creditLineUi';
import { loadAlertLoans } from '@/app/admin/fraudAlertLoans';
import { type AlertGroup, type AlertLoan, alertLoanIds, describeAlert, groupAlerts, isStrongAlert } from '@/app/admin/fraudAlertModel';
import PersonLink from '@/app/admin/trail/PersonLink';

// The daily scan's fraud alerts: one card for each kind and set of people. What follows the money comes first; what only
// knows the internet connection is folded away. Confirm, ignore or reopen acts on everything the card stands for.

const SIGNAL_LABEL: Record<string, string> = {
   cross_role_shared_ip: 'Borrower and lender on the same connection',
   high_mule_risk: 'May be passing money on for others',
   embedded_wallet_grant_stuck: 'Wallets that never finished',
   shared_wallet: 'Shared wallet',
   self_deal_wallet: 'Self-deal (same wallet both sides)',
   counterparty_shared_wallet: 'Both sides of a loan used one wallet',
   counterparty_shared_ip: 'Both sides of a loan on the same connection',
   datacenter_ip: 'Signed in through a data center (often a VPN)',
   impossible_travel: 'Sign-ins too far apart to be one trip',
   subnet_cluster: 'Several accounts on one network',
   shared_device: 'Shared device (one phone, many accounts)',
   application_colocation: 'Applied from same location',
   shared_payout_destination: 'Several borrowers sent their loan to one wallet',
   fast_offramp: 'Loan sent to an exchange right away'
};

function statusClass(s: FraudAlertStatus): string {
   if (s === 'confirmed') return 'bg-red-900/50 text-red-300';
   if (s === 'ignored') return 'bg-[#241044] text-[#a89bb8]';
   return 'bg-amber-900/50 text-amber-300';
}

/** Cards shown before "Show all", so the rest of the page stays in reach. */
const FIRST = 20;

const day = (iso: string) =>
   new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' });

export default function FraudAlertQueue() {
   const [alerts, setAlerts] = useState<FraudAlert[]>([]);
   const [loans, setLoans] = useState<ReadonlyMap<string, AlertLoan>>(new Map());
   const [error, setError] = useState<string | null>(null);
   const [showAll, setShowAll] = useState(false);
   const [showWeak, setShowWeak] = useState(false);
   const [loading, setLoading] = useState(false);
   const [busy, setBusy] = useState<string | null>(null);
   const [filter, setFilter] = useState<FraudAlertStatus | 'all'>('open');
   const [notes, setNotes] = useState<Record<string, string>>({});

   const load = useCallback(async () => {
      setLoading(true);
      setError(null);
      try {
         const next = await listFraudAlerts();
         setAlerts(next);
         // Names for the alerts that only know a loan. The queue still works if this one fails.
         setLoans(await loadAlertLoans(alertLoanIds(next)).catch(() => new Map<string, AlertLoan>()));
      } catch {
         setError('Could not load the alerts. Press Refresh to try again.');
      } finally {
         setLoading(false);
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   const act = useCallback(
      async (group: AlertGroup, status: FraudAlertStatus) => {
         setBusy(group.key);
         setError(null);
         const note = notes[group.key]?.trim() || null;
         const saved = await Promise.allSettled(group.alerts.map((a) => setFraudAlertStatus(a.id, status, note)));
         const done = new Set(group.alerts.filter((_, i) => saved[i].status === 'fulfilled').map((a) => a.id));
         setAlerts((prev) =>
            prev.map((a) => (done.has(a.id) ? { ...a, review_status: status, reviewed_note: note ?? a.reviewed_note } : a))
         );
         if (done.size < group.alerts.length) setError('Not everything was saved. Try again on what is still here.');
         setBusy(null);
      },
      [notes]
   );

   const counts = useMemo(() => {
      const c = { open: 0, ignored: 0, confirmed: 0 };
      alerts.forEach((a) => (c[a.review_status] += 1));
      return c;
   }, [alerts]);
   const groups = useMemo(
      () => groupAlerts(filter === 'all' ? alerts : alerts.filter((a) => a.review_status === filter), loans),
      [alerts, filter, loans]
   );
   const strong = groups.filter((g) => isStrongAlert(g.type));
   const weak = groups.filter((g) => !isStrongAlert(g.type));
   const visible = showAll ? strong : strong.slice(0, FIRST);
   const trailIds = useMemo(() => [...new Set(groups.flatMap((g) => g.people.map((p) => p.userId)))], [groups]);

   const card = (g: AlertGroup) => {
      const newest = g.alerts[0];
      const lines = [...new Set(g.alerts.map(describeAlert))];
      const many = g.alerts.length > 1;
      return (
         <article key={g.key} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
               <div className="min-w-0">
                  <p className="text-xl font-black">
                     {SIGNAL_LABEL[g.type] ?? g.type}
                     {many ? <span className="text-base font-bold text-[#a89bb8]"> · found {g.alerts.length} times</span> : null}
                  </p>
                  <p className="mt-1 break-words text-lg font-bold text-[#cfc6dd]">{lines[0]}</p>
                  {lines.length > 1 ? (
                     <details className="mt-1 text-sm font-medium text-[#a89bb8]">
                        <summary className="cursor-pointer underline underline-offset-4">{lines.length - 1} more like this</summary>
                        <ul className="mt-1 list-disc space-y-1 pl-5">
                           {lines.slice(1).map((l) => (
                              <li className="break-words" key={l}>
                                 {l}
                              </li>
                           ))}
                        </ul>
                     </details>
                  ) : null}
                  {g.people.length ? (
                     <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-base font-bold text-white">
                        {g.people.map((p) => (
                           <PersonLink
                              className="underline underline-offset-4 hover:decoration-2"
                              key={p.userId}
                              trail={{ label: 'Fraud alerts', ids: trailIds }}
                              userId={p.userId}
                           >
                              {p.name}
                           </PersonLink>
                        ))}
                     </p>
                  ) : null}
                  <p className="mt-1 text-sm font-medium text-[#6f6385]">
                     {many ? 'Last found ' : 'Found '}
                     {day(newest.created_at)}
                  </p>
               </div>
               <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-black uppercase ${statusClass(newest.review_status)}`}>
                  {newest.review_status}
               </span>
            </div>

            {newest.reviewed_note ? (
               <p className="mt-2 rounded-xl bg-[#241044] p-2 text-sm font-bold text-[#a89bb8]">note: {newest.reviewed_note}</p>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center gap-2">
               <input
                  aria-label="Note"
                  value={notes[g.key] ?? ''}
                  onChange={(e) => setNotes((n) => ({ ...n, [g.key]: e.target.value }))}
                  placeholder="optional note"
                  className="min-w-40 flex-1 rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white placeholder:text-[#6f6385]"
               />
               {newest.review_status !== 'confirmed' ? (
                  <button
                     type="button"
                     onClick={() => void act(g, 'confirmed')}
                     disabled={busy !== null}
                     className="rounded-xl bg-red-600 px-4 py-2 text-base font-black text-white disabled:opacity-50"
                  >
                     Confirm fraud
                  </button>
               ) : null}
               {newest.review_status !== 'ignored' ? (
                  <button
                     type="button"
                     onClick={() => void act(g, 'ignored')}
                     disabled={busy !== null}
                     className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white disabled:opacity-50"
                  >
                     {many ? `Ignore all ${g.alerts.length}` : 'Ignore'}
                  </button>
               ) : null}
               {newest.review_status !== 'open' ? (
                  <button
                     type="button"
                     onClick={() => void act(g, 'open')}
                     disabled={busy !== null}
                     className="rounded-xl border border-[#3d1f6e] px-4 py-2 text-base font-black text-[#a89bb8] disabled:opacity-50"
                  >
                     Reopen
                  </button>
               ) : null}
            </div>
         </article>
      );
   };

   return (
      <div className="space-y-4">
         <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-3xl font-black">
               Alerts to review <span className="text-xl font-bold text-[#a89bb8]">({counts.open} open)</span>
            </h3>
            <div className="flex flex-wrap items-center gap-2">
               {(['open', 'confirmed', 'ignored', 'all'] as const).map((f) => (
                  <button
                     key={f}
                     type="button"
                     onClick={() => setFilter(f)}
                     className={`rounded-full px-4 py-1.5 text-sm font-black capitalize ${filter === f ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                  >
                     {f}
                     {f !== 'all' ? ` (${counts[f]})` : ''}
                  </button>
               ))}
               <button
                  type="button"
                  onClick={load}
                  disabled={loading}
                  className="rounded-full bg-[#1c053d] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
               >
                  {loading ? '…' : 'Refresh'}
               </button>
            </div>
         </div>

         {error ? <div className="rounded-2xl border border-red-900 bg-red-950/40 p-4 text-lg font-bold text-red-300">{error}</div> : null}

         {groups.length ? (
            <div className="space-y-3">
               <h4 className="text-xl font-black">Look at these first ({strong.length})</h4>
               <p className="max-w-3xl text-base text-[#a89bb8]">
                  The money, a wallet, a phone or both sides of one loan connect these people.
               </p>
               {strong.length ? visible.map(card) : <p className="text-base text-[#a89bb8]">Nothing here.</p>}
               {strong.length > visible.length ? (
                  <button className={secondaryButton} onClick={() => setShowAll(true)} type="button">
                     Show all {strong.length}
                  </button>
               ) : null}
               {weak.length ? (
                  <div className="space-y-3 pt-5">
                     <h4 className="text-xl font-black">Weak signs ({weak.length})</h4>
                     <p className="max-w-3xl text-base text-[#a89bb8]">
                        Mostly about the internet connection, or a wallet that was never finished. Many strangers share one phone network
                        here, so this alone proves nothing.
                     </p>
                     <button aria-expanded={showWeak} className={secondaryButton} onClick={() => setShowWeak((v) => !v)} type="button">
                        {showWeak ? 'Hide the weak signs' : `Show the ${weak.length} weak signs`}
                     </button>
                     {showWeak ? weak.map(card) : null}
                  </div>
               ) : null}
            </div>
         ) : error ? null : (
            <div className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-xl font-black text-[#a89bb8]">
               {loading
                  ? 'Loading alerts…'
                  : `No ${filter === 'all' ? '' : filter} alerts. The daily scan writes here when it finds new signals.`}
            </div>
         )}
      </div>
   );
}
