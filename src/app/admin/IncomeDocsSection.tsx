'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
   type AdminIncomeDocument,
   decideIncomeDocument,
   INCOME_DOC_SELECT,
   incomeDocumentUrl,
   listIncomeDocuments
} from '@/app/admin/adminSupabase';
import PaperCards from '@/app/admin/approvals/PaperCards';
import { firstOlder, paperQueue } from '@/app/admin/approvals/paperQueue';
import {
   loadIncomePapersToDecide,
   type PaperToDecide,
   personUndecided,
   rowsInQueue,
   withOlderRows
} from '@/app/admin/approvals/papersToDecide';
import { usePaperQueueLive, useShowParam } from '@/app/admin/approvals/usePaperList';
import { BentoChips, BentoPageHead } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/papers.css';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import IncomeDocCard from '@/app/admin/papers/IncomeDocCard';
import { PaperEmpty, PaperError, PaperLoading } from '@/app/admin/papers/PaperBits';
import { sharedIncomeDocs } from '@/app/admin/sharedLoads';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

/**
 * Proof of income sent from moodeng.app/documents. Each card is one send (papers/IncomeDocCard.tsx): the answer, the
 * checks and the files, then Approve or Decline (with a reason the borrower sees); the borrower is told on push,
 * Messenger and Telegram, and sees it on /documents.
 */
/**
 * With `userId`: only that borrower's sends, decided ones too (call sheet + their account in Admin → Users),
 * so the team sees every proof and the AI's read while deciding the case. Team-only, never shown to them.
 */
export default function IncomeDocsSection({
   userId,
   since,
   newSince,
   onCount
}: {
   userId?: string;
   /** Call sheet: sends after this time (ms) get a NEW tag. */
   newSince?: number;
   /** With `userId`: only sends at/after this time (ISO), and nothing at all when there are none. */
   since?: string;
   /** How many sends are shown, once loaded (the call sheet's "Since the call" card). */
   onCount?: (n: number) => void;
} = {}) {
   const [docs, setDocs] = useState<AdminIncomeDocument[]>([]);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState<string | null>(null);
   // What still needs a decision (papersToDecide.ts), who is held up by it first; null until it has loaded.
   const [queue, setQueue] = useState<PaperToDecide[] | null>(null);
   // The list opens on those; ?show=all shows every paper.
   const [show, setShow] = useShowParam();
   const everything = show === 'all';
   // A decided paper whose buttons were brought back with "Change decision".
   const [changing, setChanging] = useState<string | null>(null);
   const [busy, setBusy] = useState<string | null>(null);
   const [declining, setDeclining] = useState<string | null>(null);
   const [reasons, setReasons] = useState<Record<string, string>>({});
   // ?doc=<id> (the Telegram / Discord card's link): that send first, highlighted, even if decided.
   const focusId = useMemo(() => (userId ? null : new URLSearchParams(window.location.search).get('doc')), [userId]);

   const load = useCallback(async () => {
      setLoading(true);
      try {
         if (userId) setDocs(await sharedIncomeDocs(userId));
         else {
            const [newest, waiting] = await Promise.all([listIncomeDocuments(), loadIncomePapersToDecide()]);
            setDocs(
               await withOlderRows(newest, [focusId, ...waiting.map((p) => p.id)], async (ids) => {
                  const { data, error: olderError } = await getSupabaseBrowserClient()
                     .from('income_documents')
                     .select(INCOME_DOC_SELECT)
                     .in('id', ids);
                  if (olderError) throw olderError;
                  return (data ?? []) as unknown as AdminIncomeDocument[];
               })
            );
            setQueue(waiting);
         }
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
   usePaperQueueLive(!userId, queue, loadIncomePapersToDecide, load);

   const openFile = useCallback(async (path: string) => {
      try {
         window.open(await incomeDocumentUrl(path), '_blank', 'noopener');
      } catch (err) {
         setError(errorMessage(err));
      }
   }, []);

   const decide = useCallback(async (doc: AdminIncomeDocument, decision: 'approved' | 'declined', reason: string | null) => {
      setBusy(doc.id);
      setError(null);
      try {
         await decideIncomeDocument(doc.id, decision, reason);
         homeWorkDone('income-docs');
         setDocs((prev) =>
            prev.map((d) => (d.id === doc.id ? { ...d, decision, decision_reason: reason, decided_at: new Date().toISOString() } : d))
         );
         setDeclining(null);
         setChanging(null);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(null);
      }
   }, []);

   // Yours to decide. One decided just now stays in its place until the next load, so a slip can be put right.
   const { ordered, recent, older } = paperQueue(queue);
   const queueDocs = rowsInQueue(docs, ordered);
   const why = new Map((queue ?? []).map((paper) => [paper.id, paper.why]));
   const toDecide = new Set(queueDocs.filter((d) => !d.decision).map((d) => d.id));
   const open = (papers: PaperToDecide[]) => papers.filter((paper) => toDecide.has(paper.id)).length;
   // Sent back to the borrower to fix: waiting on them, so only under Everything.
   const resent = docs.filter((d) => !d.decision && d.user && personUndecided(d.user) && d.verdict === 'resend' && d.risk !== 'red');
   const focused = docs.find((d) => d.id === focusId);
   const sinceMs = since ? Date.parse(since) : NaN;
   const shown = userId
      ? Number.isNaN(sinceMs)
         ? docs
         : docs.filter((d) => Date.parse(d.created_at) >= sinceMs)
      : [...(focused ? [focused] : []), ...(everything ? docs : queueDocs).filter((d) => d !== focused)];
   const olderAt =
      userId || everything
         ? -1
         : firstOlder(
              shown.map((d) => d.id),
              older,
              focused?.id
           );
   const trail = userId ? undefined : { label: 'Income papers', ids: shown.map((d) => d.user?.id) };

   useEffect(() => {
      if (!loading) onCount?.(shown.length);
   }, [loading, shown.length, onCount]);

   useEffect(() => {
      if (focused) document.getElementById(`income-doc-${focused.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      // Once per paper: a reload in the background must not pull the page back to it.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [focused?.id]);

   if (since && !shown.length) return null;

   const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
   const listNote = [
      open(older) ? `${open(older)} older than a week.` : '',
      resent.length ? `${count(resent.length, 'waits', 'wait')} for the borrower to send again.` : ''
   ]
      .filter(Boolean)
      .join(' ');

   return (
      <section className="bento">
         {userId ? (
            <div className="papers-own-head">
               <h3>
                  {since ? 'Proof of income (page or Messenger)' : 'Proof of income · team only'}
                  {shown.length ? ` (${count(shown.length, 'send', 'sends')})` : ''}
               </h3>
               <button className="bento-link" disabled={loading} onClick={() => void load()} type="button">
                  {loading ? 'Loading' : 'Refresh'}
               </button>
            </div>
         ) : (
            <>
               <BentoPageHead
                  help={
                     <p>
                        Proof of income that borrowers send from moodeng.app/documents. The AI reads the files and gives a score. The score
                        is not a proven prediction yet. Papers from people who are already approved, rejected or banned are under
                        Everything, which shows the newest 100.
                     </p>
                  }
                  loading={loading}
                  onRefresh={() => void load()}
                  tab="income-docs"
                  title="Income papers"
               />
               <BentoChips
                  chips={[
                     { id: 'todo', label: 'Needs a decision', count: queue ? open(recent) : null },
                     { id: 'all', label: 'Everything' }
                  ]}
                  label="Which papers"
                  onPick={(id) => setShow(id === 'all' ? 'all' : null)}
                  picked={everything ? 'all' : 'todo'}
               />
               {queue && listNote && !everything ? <p className="papers-list-note">{listNote}</p> : null}
            </>
         )}
         {error ? <PaperError onRetry={shown.length ? undefined : () => void load()}>{error}</PaperError> : null}
         {loading && !shown.length && !error && !userId ? <PaperLoading /> : null}
         {!shown.length && !loading && !error ? (
            <PaperEmpty art={userId || everything ? 'papers' : 'tick'}>
               {userId ? 'No proof of income sent yet.' : everything ? 'No papers yet.' : 'No paper is waiting for a decision.'}
            </PaperEmpty>
         ) : null}

         <PaperCards olderAt={olderAt}>
            {shown.map((doc) => (
               <IncomeDocCard
                  busy={busy === doc.id}
                  changing={changing === doc.id}
                  declining={declining === doc.id}
                  doc={doc}
                  focused={doc === focused}
                  isNew={newSince !== undefined ? Date.parse(doc.created_at) > newSince : null}
                  key={doc.id}
                  onApprove={() => void decide(doc, 'approved', null)}
                  onChange={() => setChanging(doc.id)}
                  onDecline={() => void decide(doc, 'declined', (reasons[doc.id] ?? '').trim() || null)}
                  onKeep={() => {
                     setChanging(null);
                     setDeclining(null);
                  }}
                  onOpenFile={(path) => void openFile(path)}
                  onReason={(text) => setReasons((prev) => ({ ...prev, [doc.id]: text }))}
                  onToggleDecline={() => setDeclining((cur) => (cur === doc.id ? null : doc.id))}
                  reason={reasons[doc.id] ?? ''}
                  toDecide={toDecide.has(doc.id)}
                  trail={trail}
                  why={why.get(doc.id)}
               />
            ))}
         </PaperCards>
      </section>
   );
}
