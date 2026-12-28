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
import { firstOlder, paperQueue, queueWords } from '@/app/admin/approvals/paperQueue';
import {
   loadIncomePapersToDecide,
   type PaperToDecide,
   personUndecided,
   rowsInQueue,
   waitingText,
   withOlderRows
} from '@/app/admin/approvals/papersToDecide';
import { usePaperQueueLive, useShowParam } from '@/app/admin/approvals/usePaperList';
import { BentoState } from '@/app/admin/bento/Bento';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { paperWaitsForClaude, WAITS_FOR_CLAUDE, WAITS_FOR_CLAUDE_LINE } from '@/app/admin/incomeDocModel';
import { PageIcon } from '@/app/admin/PageIcon';
import { paperWorries } from '@/app/admin/proof/paperWorries';
import { sharedIncomeDocs } from '@/app/admin/sharedLoads';
import PersonLink from '@/app/admin/trail/PersonLink';
import { usePictureLinks } from '@/app/admin/usePictureLinks';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { claimedIncome, isPlacedBand } from '../../../supabase/functions/_shared/saidPay';

const personLabel = (p: AdminIncomeDocument['user']) =>
   p ? p.display_name?.trim() || (p.username ? `@${p.username}` : 'Unknown') : 'Deleted account';

const pill = 'rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]';
const pillOn = 'rounded-full bg-amber-500 px-4 py-1.5 text-sm font-black text-[#1a0f2e]';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

/** Red only with evidence for it (paperWorries.ts): a sum that is off is amber. */
const shownRisk = (doc: AdminIncomeDocument) =>
   doc.risk === 'red' && !paperWorries({ ...doc, decision: null }).some((w) => w.level === 'red') ? 'orange' : doc.risk;
const RISK_STYLE: Record<string, string> = {
   red: 'border-red-500/70 bg-red-950/30',
   orange: 'border-amber-500/70 bg-amber-950/20',
   green: 'border-emerald-700/60 bg-emerald-950/20'
};

// The automatic verdict, like Didit's status: what the checks concluded before anyone looked.
const VERDICT_BADGE: Record<string, { label: string; className: string }> = {
   looks_good: { label: '✅ Looks good', className: 'bg-emerald-600 text-white' },
   needs_review: { label: '⚠️ Needs review', className: 'bg-amber-500 text-black' },
   resend: { label: '↩️ Asked to resend', className: 'bg-[#3a2d4f] text-[#cfc6dd]' }
};

// ✅ = the paper shows it, ⚪ = not shown yet (supabase/functions/_shared/incomeCard.ts).
const CHECK_ICON: Record<string, string> = { pass: '✅', warn: '🟠', fail: '🔴', skip: '⚪' };
/** "Looks good" may not stand next to a part of the proof that is still missing. */
const verdictBadge = (doc: AdminIncomeDocument) =>
   doc.verdict === 'looks_good' &&
   !doc.decision &&
   doc.checks?.some((c) => c.status === 'skip' && (c.key === 'income' || c.key === 'recent'))
      ? { label: '⏳ Not proven yet', className: 'bg-amber-500 text-black' }
      : doc.verdict
        ? VERDICT_BADGE[doc.verdict]
        : null;

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const STATUS_LINE: Record<string, string> = {
   pending: 'Waiting to be read…',
   processing: 'AI is reading it…',
   skipped: 'No AI read (no API key) — open the files and check by hand.'
};

/**
 * Proof of income sent from moodeng.app/documents. Each card is one send: open the files, read the
 * score, memo and AI note, then Approve or Decline (with a reason the borrower sees); the borrower is
 * told on push, Messenger and Telegram, and sees it on /documents. "Rows" lists every transaction the AI read with the
 * exact line it came from, so any number in the memo ([T4] = row 4) can be checked in one tap.
 */
// One tap fills the decline reason the borrower sees (still editable before sending).
const QUICK_REASONS = [
   'Please send your last 2–3 months of history, not just a few days.',
   'This is a company account. Please send your own personal account or payslip.',
   'The name on the document doesn’t match your ID. Please send one in your own name.',
   'The photo is too blurry to check. Please send a clearer screenshot with all 4 corners showing.',
   'Please send the original from your bank or GCash app, not an edited copy.'
];

/** The files of one send as tappable previews: photos inline, PDFs as a tile. */
function DocPreviews({ files, onOpen }: { files: AdminIncomeDocument['files']; onOpen: (path: string) => void }) {
   const urls = usePictureLinks('income-docs', files, incomeDocumentUrl);
   return (
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
         {files.map((f, i) => (
            <button
               key={f.path}
               type="button"
               onClick={() => onOpen(f.path)}
               title={f.name}
               className="relative h-40 w-28 shrink-0 overflow-hidden rounded-xl border border-[#3a2d4f] bg-[#241044] text-left"
            >
               {urls[f.path] ? (
                  <img alt={f.name ?? `File ${i + 1}`} className="size-full object-cover object-top" src={urls[f.path]} />
               ) : (
                  <span className="flex size-full flex-col items-center justify-center gap-1 px-2 text-center text-xs font-bold text-[#cfc6dd]">
                     <span className="text-2xl">{f.mime === 'application/pdf' ? '📄' : '🖼️'}</span>
                     <span className="line-clamp-3 break-all">{f.name ?? `File ${i + 1}`}</span>
                  </span>
               )}
               <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1.5 py-0.5 text-[11px] font-bold text-white">
                  {i + 1} · {f.mime === 'application/pdf' ? 'PDF' : 'photo'} · open
               </span>
            </button>
         ))}
      </div>
   );
}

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
   const [openRows, setOpenRows] = useState<string | null>(null);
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

   return (
      <section className="space-y-4">
         {userId ? (
            <div className="flex items-center justify-between gap-3">
               <p className="text-sm font-black uppercase text-[#a89bb8]">
                  {since ? 'Proof of income (page or Messenger)' : 'Proof of income · team only'}
                  {shown.length ? ` (${shown.length} ${shown.length === 1 ? 'send' : 'sends'})` : ''}
               </p>
               <button
                  type="button"
                  onClick={() => void load()}
                  className="rounded-full bg-[#241044] px-3 py-1 text-xs font-black text-[#a89bb8]"
               >
                  {loading ? 'Loading…' : 'Refresh'}
               </button>
            </div>
         ) : (
            <div className="flex flex-wrap items-end justify-between gap-3">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="income-docs" />
                     Income papers{' '}
                     {queue ? (
                        <span className="text-base font-bold text-[#a89bb8]">
                           ({queueWords(open(recent), open(older))}
                           {resent.length ? ` · ${resent.length} waiting on the borrower to send again` : ''})
                        </span>
                     ) : null}
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Proof of income borrowers send from moodeng.app/documents. The AI reads the files and gives a score; the score is not a
                     proven prediction yet. Papers from people already approved, rejected or banned are under Everything, which shows the
                     newest 100.
                  </p>
               </div>
               <div className="flex flex-wrap gap-2">
                  <button aria-pressed={!everything} type="button" onClick={() => setShow(null)} className={everything ? pill : pillOn}>
                     Needs a decision{queue ? ` (${open(recent)})` : ''}
                  </button>
                  <button aria-pressed={everything} type="button" onClick={() => setShow('all')} className={everything ? pillOn : pill}>
                     Everything
                  </button>
                  <button
                     type="button"
                     onClick={() => void load()}
                     className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
                  >
                     {loading ? 'Loading…' : 'Refresh'}
                  </button>
               </div>
            </div>
         )}
         {error ? <p className="text-sm font-bold text-red-300">{error}</p> : null}
         {!shown.length && !loading && !error ? (
            <p className="text-base font-bold text-[#6f6385]">
               {userId ? 'No proof of income sent yet.' : everything ? 'No papers yet.' : 'No paper is waiting for a decision.'}
            </p>
         ) : null}

         <PaperCards olderAt={olderAt}>
            {shown.map((doc) => {
               // Two accounts in one send: each has its own table, its own currency and its own T1, T2…
               const accounts = [doc.extracted, ...(doc.extracted?.accounts ?? [])].flatMap((a) => (a?.transactions?.length ? [a] : []));
               const rowCount = accounts.reduce((n, a) => n + (a.transactions?.length ?? 0), 0);
               const waits = paperWaitsForClaude(doc);
               // Not read yet: only what the files themselves already showed, not a list of "couldn't read it".
               const checks = (doc.checks ?? []).filter(
                  (c) => !waits || (c.key !== 'readable' && (c.status === 'warn' || c.status === 'fail'))
               );
               return (
                  <li
                     key={doc.id}
                     id={`income-doc-${doc.id}`}
                     className={`scroll-mt-4 rounded-2xl border p-4 ${RISK_STYLE[shownRisk(doc) ?? ''] ?? 'border-[#3a2d4f] bg-[#1c0a3a]'} ${doc === focused ? 'outline outline-4 outline-[#f5c542]' : ''}`}
                  >
                     <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                           <p className="text-lg font-black text-white">
                              {newSince !== undefined && Date.parse(doc.created_at) > newSince ? (
                                 <span className="mr-2 rounded-lg bg-[#f5c542] px-2 py-0.5 text-sm font-black text-[#1c0a3a]">NEW</span>
                              ) : null}
                              {paperWorries({ ...doc, decision: null })
                                 .filter((w) => w.level === 'red' || doc.risk === 'red')
                                 .map((w) => (
                                    <span
                                       className={`mr-2 rounded-lg px-2 py-0.5 text-sm ${w.level === 'red' ? 'bg-red-600 text-white' : 'bg-amber-950 text-amber-300'}`}
                                       key={w.title}
                                    >
                                       {w.title}
                                    </span>
                                 ))}
                              {waits ? (
                                 <BentoState className="mr-2" pill tone="plain">
                                    {WAITS_FOR_CLAUDE}
                                 </BentoState>
                              ) : verdictBadge(doc) ? (
                                 <span className={`mr-2 rounded-lg px-2 py-0.5 text-sm ${verdictBadge(doc)?.className}`}>
                                    {verdictBadge(doc)?.label}
                                 </span>
                              ) : null}
                              {doc.score != null ? <span className="mr-2 rounded-lg bg-white/10 px-2 py-0.5">{doc.score}/100</span> : null}
                              {trail && doc.user ? (
                                 <PersonLink className="underline underline-offset-4" trail={trail} userId={doc.user.id}>
                                    {personLabel(doc.user)}
                                 </PersonLink>
                              ) : (
                                 personLabel(doc.user)
                              )}
                              {toDecide.has(doc.id) ? (
                                 <span className="ml-2 rounded-lg bg-amber-500 px-2 py-0.5 text-sm font-black text-[#1a0f2e]">
                                    {waitingText(doc.created_at)}
                                 </span>
                              ) : null}
                              {why.get(doc.id) ? <span className="ml-2 text-sm font-bold text-[#a89bb8]">{why.get(doc.id)}</span> : null}
                           </p>
                           <p className="text-sm font-medium text-[#a89bb8]">
                              {(doc.doc_type ?? 'document').replace(/_/g, ' ')} · sent {bkk(doc.created_at)}
                              {doc.note?.startsWith('Sent on Messenger')
                                 ? doc.note.endsWith('unasked')
                                    ? ' 💬 (sent unasked)'
                                    : ' 💬'
                                 : ''}
                              {doc.requested_amount ? ` · asking $${Number(doc.requested_amount)}` : ''}
                              {doc.tier
                                 ? ` · $${doc.tier.min} step (${doc.tier.months ? `${doc.tier.months}+ months` : 'any recent'}${doc.tier.fresh ? ', fresh' : ''}${doc.tier.maxShare != null ? `, repay ≤${Math.round(doc.tier.maxShare * 100)}%` : ''}${doc.tier.liveCall ? ', live GCash on call' : ''}${doc.tier.autoApprove ? ', approves itself if every check passes' : ''})`
                                 : ''}
                              {doc.note ? ` · “${doc.note}”` : ''}
                              {doc.user?.monthly_income
                                 ? isPlacedBand(doc.user.monthly_income)
                                    ? ` · we placed them at ${claimedIncome(doc.user.monthly_income)?.label} a month`
                                    : ` · they said ${claimedIncome(doc.user.monthly_income)?.label ?? doc.user.monthly_income} a month`
                                 : ''}
                              {doc.decision
                                 ? ` · ${doc.decision === 'approved' ? '✅ approved' : '❌ declined'} by ${doc.decided_by ?? 'admin'}${doc.notified_at ? ' · borrower told' : ''}`
                                 : ''}
                           </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                           {rowCount ? (
                              <button
                                 type="button"
                                 onClick={() => setOpenRows((cur) => (cur === doc.id ? null : doc.id))}
                                 className="rounded-xl bg-[#241044] px-3 py-1.5 text-sm font-black text-[#cfc6dd]"
                              >
                                 {openRows === doc.id ? 'Hide rows' : `Rows (${rowCount})`}
                              </button>
                           ) : null}
                           {/* Deciding again sends the borrower another message, so a decided paper hides its buttons. */}
                           {doc.decision && changing !== doc.id ? (
                              <>
                                 <span
                                    className={`rounded-full px-3 py-1 text-sm font-black ${doc.decision === 'approved' ? 'bg-emerald-900/60 text-emerald-200' : 'bg-red-900/60 text-red-200'}`}
                                 >
                                    {doc.decision === 'approved' ? '✅ Approved' : '❌ Declined'}
                                 </span>
                                 <button
                                    type="button"
                                    onClick={() => setChanging(doc.id)}
                                    className="rounded-full bg-[#241044] px-3 py-1 text-xs font-black text-[#a89bb8]"
                                 >
                                    Change decision
                                 </button>
                              </>
                           ) : waits ? null : (
                              <>
                                 <button
                                    type="button"
                                    disabled={busy === doc.id}
                                    onClick={() => void decide(doc, 'approved', null)}
                                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                                 >
                                    ✅ Approve this paper
                                 </button>
                                 <button
                                    type="button"
                                    disabled={busy === doc.id}
                                    onClick={() => setDeclining((cur) => (cur === doc.id ? null : doc.id))}
                                    className="rounded-xl bg-red-700 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                                 >
                                    ❌ Decline
                                 </button>
                                 {doc.decision ? (
                                    <>
                                       <button
                                          type="button"
                                          onClick={() => {
                                             setChanging(null);
                                             setDeclining(null);
                                          }}
                                          className="rounded-full bg-[#241044] px-3 py-1 text-xs font-black text-[#a89bb8]"
                                       >
                                          Keep it as it is
                                       </button>
                                       <span className="w-full text-xs text-[#a89bb8]">They get another message.</span>
                                    </>
                                 ) : null}
                              </>
                           )}
                        </div>
                     </div>

                     <DocPreviews files={doc.files} onOpen={(path) => void openFile(path)} />
                     {checks.length ? (
                        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                           {checks.map((c) => (
                              <li
                                 key={c.key}
                                 className="rounded-lg bg-white/5 px-3 py-1.5 [overflow-wrap:anywhere] text-sm text-[#e8e0f2]"
                                 title={c.notes.join('\n')}
                              >
                                 {CHECK_ICON[c.status]} <b>{c.label}</b>
                                 {c.status === 'skip' && !c.notes[0] ? (
                                    <span className="block text-xs text-[#a89bb8]">Not checked — couldn’t read it</span>
                                 ) : null}
                                 {c.status !== 'pass' && c.notes[0] ? (
                                    <span className="block text-xs text-[#a89bb8]">{c.notes[0]}</span>
                                 ) : null}
                              </li>
                           ))}
                        </ul>
                     ) : null}
                     {doc.verdict === 'resend' && !doc.decision ? (
                        <p className="mt-2 text-sm text-[#cfc6dd]">
                           Borrower was asked to resend ({(doc.resend_reason ?? '').replace(/_/g, ' ')}).
                        </p>
                     ) : null}
                     {doc.status === 'done' && doc.memo ? (
                        <p className="mt-3 whitespace-pre-line [overflow-wrap:anywhere] text-[15px] leading-6 text-[#e8e0f2]">{doc.memo}</p>
                     ) : (
                        <p className="mt-3 [overflow-wrap:anywhere] text-sm font-bold text-[#cfc6dd]">
                           {doc.status !== 'failed' ? STATUS_LINE[doc.status] : waits ? WAITS_FOR_CLAUDE_LINE : `⚠️ ${doc.error}`}
                        </p>
                     )}
                     {declining === doc.id && !waits ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                           <div className="flex w-full flex-wrap gap-1.5">
                              {QUICK_REASONS.map((text) => (
                                 <button
                                    key={text}
                                    type="button"
                                    onClick={() => setReasons((prev) => ({ ...prev, [doc.id]: text }))}
                                    className={`rounded-full px-3 py-1 text-xs font-bold ${reasons[doc.id] === text ? 'bg-red-700 text-white' : 'bg-[#241044] text-[#cfc6dd]'}`}
                                 >
                                    {text.split('.')[0]}
                                 </button>
                              ))}
                           </div>
                           <input
                              value={reasons[doc.id] ?? ''}
                              onChange={(event) => setReasons((prev) => ({ ...prev, [doc.id]: event.target.value }))}
                              placeholder="Reason the borrower sees, e.g. Please send your last 2 months, not 1 week."
                              maxLength={300}
                              className="min-w-0 flex-1 rounded-xl bg-[#241044] px-3 py-2 text-sm text-white placeholder:text-[#6f6385]"
                           />
                           <button
                              type="button"
                              disabled={busy === doc.id}
                              onClick={() => void decide(doc, 'declined', (reasons[doc.id] ?? '').trim() || null)}
                              className="rounded-xl bg-red-700 px-4 py-2 text-sm font-black text-white disabled:opacity-50"
                           >
                              Send decline
                           </button>
                        </div>
                     ) : null}
                     {doc.decision === 'declined' && doc.decision_reason ? (
                        <p className="mt-2 text-sm text-red-200">Told them: “{doc.decision_reason}”</p>
                     ) : null}
                     {doc.ai_note ? (
                        <p className="mt-2 rounded-xl bg-white/5 px-3 py-2 text-[15px] leading-6 text-[#e8e0f2]">🤖 {doc.ai_note}</p>
                     ) : null}
                     {doc.questions?.length ? (
                        <div className="mt-2 flex flex-col gap-2 rounded-xl bg-white/5 px-3 py-2 text-[15px] leading-6 text-[#e8e0f2]">
                           <p className="text-sm font-semibold text-[#a89bb8]">
                              Asked them{doc.messenger_confirmed_at ? ' · 💬 sent DOCS on Messenger' : ''}
                           </p>
                           {doc.questions.map((q) => {
                              const a = doc.answers?.find((x) => x.id === q.id);
                              // A screenshot answer is saved as photo:<path in income-docs>.
                              const photoPath = a?.a.startsWith('photo:') ? a.a.slice('photo:'.length) : null;
                              return (
                                 <div key={q.id}>
                                    <p>❓ {q.en}</p>
                                    {photoPath ? (
                                       <button
                                          className="text-left font-semibold text-[#b4a6ff] underline"
                                          onClick={() => void openFile(photoPath)}
                                          type="button"
                                       >
                                          📸 Open their screenshot
                                       </button>
                                    ) : (
                                       <p className={a ? 'text-white' : 'text-[#a89bb8]'}>
                                          💬 {a ? `${a.a}${a.via === 'messenger' ? ' (Messenger)' : ''}` : 'No answer yet'}
                                       </p>
                                    )}
                                 </div>
                              );
                           })}
                        </div>
                     ) : null}

                     {openRows === doc.id ? (
                        <div className="mt-3 overflow-x-auto">
                           {accounts.map((account, n) => (
                              // A fixed list read once from the files; position is the account's id.
                              // eslint-disable-next-line react/no-array-index-key
                              <div key={n} className={n ? 'mt-5' : undefined}>
                                 {accounts.length > 1 ? (
                                    <p className="mb-1 text-sm font-black text-white">
                                       {account.institution ?? `Account ${n + 1}`} ({account.currency ?? 'currency not printed'})
                                    </p>
                                 ) : null}
                                 <table className="w-full min-w-[560px] text-left text-sm">
                                    <thead className="text-[#a89bb8]">
                                       <tr>
                                          <th className="py-1 pr-2">#</th>
                                          <th className="py-1 pr-2">Date</th>
                                          <th className="py-1 pr-2">Description</th>
                                          <th className="py-1 pr-2 text-right">Amount</th>
                                          <th className="py-1 pr-2 text-right">Balance</th>
                                          <th className="py-1">Read from (page)</th>
                                       </tr>
                                    </thead>
                                    <tbody>
                                       {(account.transactions ?? []).map((row, i) => (
                                          // Rows are a fixed list read once from the file; position is their id ([T4]).
                                          // eslint-disable-next-line react/no-array-index-key
                                          <tr key={i} className="border-t border-[#3a2d4f] text-[#e8e0f2]">
                                             <td className="py-1 pr-2 font-mono text-[#a89bb8]">T{i + 1}</td>
                                             <td className="whitespace-nowrap py-1 pr-2">{row.date}</td>
                                             <td className="py-1 pr-2">{row.description}</td>
                                             <td
                                                className={`py-1 pr-2 text-right font-mono ${row.amount > 0 ? 'text-emerald-300' : 'text-[#cfc6dd]'}`}
                                             >
                                                {row.amount > 0 ? '+' : ''}
                                                {row.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                                                {account.currency ?? 'PHP'}
                                             </td>
                                             <td className="py-1 pr-2 text-right font-mono">
                                                {row.balance?.toLocaleString('en-US', { maximumFractionDigits: 2 }) ?? '—'}
                                             </td>
                                             <td className="py-1 font-mono text-xs text-[#a89bb8]">
                                                “{row.source_text}” (p{row.page})
                                             </td>
                                          </tr>
                                       ))}
                                    </tbody>
                                 </table>
                              </div>
                           ))}
                        </div>
                     ) : null}
                  </li>
               );
            })}
         </PaperCards>
      </section>
   );
}
