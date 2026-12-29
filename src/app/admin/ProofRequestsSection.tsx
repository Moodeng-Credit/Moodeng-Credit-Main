'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { Plus } from 'lucide-react';

import {
   type AdminProofRequest,
   type AdminUserOption,
   listParkedForInfo,
   listProofRequests,
   PROOF_REQUEST_SELECT
} from '@/app/admin/adminSupabase';
import PaperCards from '@/app/admin/approvals/PaperCards';
import { firstOlder, paperQueue } from '@/app/admin/approvals/paperQueue';
import { loadProofQueues, type ProofQueues, rowsInQueue, withOlderRows } from '@/app/admin/approvals/papersToDecide';
import { usePaperQueueLive, useShowParam } from '@/app/admin/approvals/usePaperList';
import { BentoChips, BentoPageHead } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/papers.css';
import { PaperEmpty, PaperError, PaperLoading } from '@/app/admin/papers/PaperBits';
import ProofRequestCard from '@/app/admin/papers/ProofRequestCard';
import { usePaperWarnings } from '@/app/admin/PaperWarnings';
import type { LinkAnswers } from '@/app/admin/proof/linkMarks';
import { forgetLinkAnswers, loadLinkAnswers, newestSent } from '@/app/admin/proof/linkMarksApi';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';
import UserPicker from '@/app/admin/UserPicker';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → People → Proof requests: every link sent to a new applicant after their call, with what they
// answered and uploaded, item by item, and how each paper came back. "Needs you" = a person decides: "Looks good"
// closes it, "Ask again" opens the link again with what's still missing and tells them. "The app is on it" = the app
// closes it or asks again by itself, so its card has no buttons until "Decide by hand" (the rule: proof/linkMarks.ts).

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
type Filter = 'submitted' | 'app' | 'open' | 'reviewed' | 'all';
const FILTERS: Array<{ id: Filter; label: string }> = [
   { id: 'submitted', label: 'Needs you' },
   { id: 'app', label: 'The app is on it' },
   { id: 'open', label: 'Waiting on them' },
   { id: 'reviewed', label: 'Done' },
   { id: 'all', label: 'Everything' }
];

const readBoth = async () => {
   const { needsYou, app } = await loadProofQueues();
   return [...needsYou, ...app];
};

/** Asked or sent back at/after `since` (ISO). */
const afterSince = (r: AdminProofRequest, since: number) =>
   Date.parse(r.created_at) >= since || (r.submitted_at ? Date.parse(r.submitted_at) >= since : false);

/**
 * With `userId`: every proof request to that person, any status (call sheet + account).
 * With `since` too: only the ones asked or sent back since then, and nothing at all when there are none
 * (the call sheet's "Since the call" card). `onCount` reports how many that is once loaded.
 */
export default function ProofRequestsSection({
   userId,
   since,
   newSince,
   onCount,
   onCountChange
}: {
   userId?: string;
   since?: string;
   newSince?: number;
   onCount?: (n: number) => void;
   /** The full list only: how many were sent in and not reviewed, each time that is read. */
   onCountChange?: (toReview: number) => void;
} = {}) {
   const [rows, setRows] = useState<AdminProofRequest[]>([]);
   const [parked, setParked] = useState<Record<string, number>>({});
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState<string | null>(null);
   // Sent in and not reviewed (papersToDecide.ts), who is held up by it first; null until it has loaded.
   const [queues, setQueues] = useState<ProofQueues | null>(null);
   const queue = queues?.needsYou ?? null;
   const appQueue = queues?.app ?? null;
   // Both lists: a link that moves from one to the other is a change too.
   const both = useMemo(() => queues && [...queues.needsYou, ...queues.app], [queues]);
   const [answers, setAnswers] = useState<LinkAnswers>(null);
   // "Open" on Home and on a person's page: that proof comes first, with a ring around it.
   const focusId = useMemo(() => (userId ? null : new URLSearchParams(window.location.search).get('request')), [userId]);
   const [show, setShow] = useShowParam();
   const filter = FILTERS.find((f) => f.id === show)?.id ?? 'submitted';
   const setFilter = (id: Filter) => setShow(id === 'submitted' ? null : id);
   const [picking, setPicking] = useState(false);
   const [composeFor, setComposeFor] = useState<AdminUserOption | null>(null);

   const load = useCallback(async () => {
      setLoading(true);
      // The card draws the newest read, so its line needs the database's newest answer too, not Home's kept one.
      forgetLinkAnswers();
      try {
         // The parked line is extra: without it the page still works.
         const [list, parkedNow, sorted] = await Promise.all([
            listProofRequests(userId),
            listParkedForInfo().catch(() => ({})),
            userId ? null : loadProofQueues()
         ]);
         const waiting = sorted && [...sorted.needsYou, ...sorted.app];
         const sentIn = list.filter((r) => r.status === 'submitted');
         // The same answers the queues were just made with.
         setAnswers(sentIn.length || waiting?.length ? await loadLinkAnswers(newestSent(sentIn)) : null);
         setRows(
            waiting
               ? await withOlderRows(list, [...waiting.map((p) => p.id), focusId], async (ids) => {
                    const { data, error: olderError } = await getSupabaseBrowserClient()
                       .from('proof_requests')
                       .select(PROOF_REQUEST_SELECT)
                       .in('id', ids);
                    if (olderError) throw olderError;
                    return (data ?? []) as unknown as AdminProofRequest[];
                 })
               : list
         );
         setQueues(sorted);
         setParked(parkedNow);
         setError(null);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setLoading(false);
      }
   }, [userId, focusId]);

   useEffect(() => {
      void load();
   }, [load]);
   usePaperQueueLive(!userId, both, readBoth, load);

   useEffect(() => {
      if (queue) onCountChange?.(paperQueue(queue).recent.length);
   }, [queue, onCountChange]);

   const { ordered, recent, older } = paperQueue(queue);
   const counts = Object.fromEntries(
      FILTERS.map((f) => [
         f.id,
         f.id === 'all' ? rows.length : f.id === 'app' ? (appQueue?.length ?? 0) : rows.filter((r) => r.status === f.id).length
      ])
   ) as Record<Filter, number>;
   // The same people as the list under it: someone closed or turned down has nothing left to decide.
   if (!userId && queue) counts.submitted = recent.length;
   const sinceMs = since ? Date.parse(since) : NaN;
   const listed = userId
      ? Number.isNaN(sinceMs)
         ? rows
         : rows.filter((r) => afterSince(r, sinceMs))
      : filter === 'submitted'
        ? rowsInQueue(rows, ordered)
        : filter === 'app'
          ? rowsInQueue(rows, appQueue ?? [])
          : filter === 'all'
            ? rows
            : rows.filter((r) => r.status === filter);
   const focused = rows.find((r) => r.id === focusId);
   const shown = focused ? [focused, ...listed.filter((r) => r !== focused)] : listed;
   const olderAt =
      userId || filter !== 'submitted'
         ? -1
         : firstOlder(
              shown.map((r) => r.id),
              older,
              focused?.id
           );
   const why = new Map((both ?? []).map((paper) => [paper.id, paper.why]));
   const trail = userId ? undefined : { label: 'Proof requests', ids: shown.map((r) => r.user?.id) };

   // Only for cards that still have the button. Empty while the list loads: Refresh and every action read them again.
   const warningsOf = usePaperWarnings(loading ? [] : shown.flatMap((r) => (r.user && r.status !== 'reviewed' ? [r.user.id] : [])));

   useEffect(() => {
      if (!loading) onCount?.(shown.length);
   }, [loading, shown.length, onCount]);

   if (since && !shown.length) return null;

   return (
      <section className="bento">
         {userId ? (
            <div className="papers-own-head">
               <h3>{since ? 'What you asked for' : 'Proof requests · team only'}</h3>
            </div>
         ) : (
            <>
               <BentoPageHead
                  help={
                     <p>
                        After a call, ask a new applicant to back up what they said: a work ID, a visa abroad, a business permit, a few
                        answers. They get one link, with no sign-in. You can also start one from the Call sheet.
                     </p>
                  }
                  loading={loading}
                  onRefresh={() => void load()}
                  tab="proof-requests"
                  title="Proof requests"
               >
                  <button className="bento-btn" data-kind="ink" onClick={() => setPicking(true)} type="button">
                     <Plus aria-hidden className="size-[18px]" strokeWidth={3} />
                     New request
                  </button>
               </BentoPageHead>
               {picking ? (
                  <UserPicker
                     onCancel={() => setPicking(false)}
                     onPick={(u) => {
                        setPicking(false);
                        setComposeFor(u);
                     }}
                  />
               ) : null}
               <BentoChips
                  chips={FILTERS.map((f) => ({ ...f, count: queue ? counts[f.id] : null }))}
                  label="Which requests"
                  onPick={setFilter}
                  picked={filter}
               />
               {queue && older.length && filter === 'submitted' ? (
                  <p className="papers-list-note">{older.length} older than a week.</p>
               ) : null}
            </>
         )}

         {error ? <PaperError onRetry={shown.length ? undefined : () => void load()}>{error}</PaperError> : null}
         {loading && !shown.length && !error && !userId ? <PaperLoading /> : null}
         {!shown.length && !loading && !error ? (
            <PaperEmpty art={userId || filter !== 'submitted' ? 'papers' : 'tick'}>
               {userId
                  ? 'No proof requests sent to them.'
                  : filter === 'submitted'
                    ? 'Nothing is waiting for a decision.'
                    : 'Nothing here.'}
            </PaperEmpty>
         ) : null}
         <PaperCards olderAt={olderAt}>
            {shown.map((r) => (
               <ProofRequestCard
                  answer={answers?.get(r.id)}
                  focused={r === focused}
                  inSheet={Boolean(since)}
                  key={r.id}
                  newSince={newSince}
                  onChanged={() => void load()}
                  // Only their newest ask decides (rows come newest first).
                  parked={
                     r.user && r.status !== 'reviewed' && rows.find((x) => x.user?.id === r.user?.id)?.id === r.id
                        ? parked[r.user.id]
                        : undefined
                  }
                  r={r}
                  warnings={{ ...warningsOf(r.user?.id ?? ''), ...(loading ? { loading } : {}) }}
                  trail={trail}
                  why={why.get(r.id)}
               />
            ))}
         </PaperCards>

         {composeFor ? (
            <ProofRequestComposer
               name={composeFor.username ? `@${composeFor.username}` : (composeFor.email ?? 'them')}
               onClose={() => setComposeFor(null)}
               onCreated={() => {
                  setFilter('open');
                  void load();
               }}
               userId={composeFor.id}
            />
         ) : null}
      </section>
   );
}
