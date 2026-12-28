'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
   type AdminProofRequest,
   type AdminUserOption,
   incomeDocumentUrl,
   listParkedForInfo,
   listProofRequests,
   PROOF_REQUEST_SELECT,
   proofFileUrl,
   resendProofRequest,
   reviewProofRequest
} from '@/app/admin/adminSupabase';
import PaperCards from '@/app/admin/approvals/PaperCards';
import { firstOlder, paperQueue, queueWords } from '@/app/admin/approvals/paperQueue';
import {
   loadProofQueues,
   proofNeedsReview,
   type ProofQueues,
   rowsInQueue,
   waitingText,
   withOlderRows
} from '@/app/admin/approvals/papersToDecide';
import { usePaperQueueLive, useShowParam } from '@/app/admin/approvals/usePaperList';
import { BentoState } from '@/app/admin/bento/Bento';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { PageIcon } from '@/app/admin/PageIcon';
import { PaperWarnings, usePaperWarnings, type Warnings } from '@/app/admin/PaperWarnings';
import { type LinkAnswer, type LinkAnswers, linkLine, linkMove, paperStates } from '@/app/admin/proof/linkMarks';
import { forgetLinkAnswers, loadLinkAnswers, newestSent } from '@/app/admin/proof/linkMarksApi';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { usePictureLinks } from '@/app/admin/usePictureLinks';
import UserPicker from '@/app/admin/UserPicker';
import { askAgainNote, proofLink } from '@/lib/proofRequests';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { listOf, paymentWords, PAYOUTS_ITEM } from '../../../supabase/functions/_shared/agentProof';
import { linkBet } from '../../../supabase/functions/_shared/betFind';

// Admin → People → Proof requests: every link sent to a new applicant after their call, with what they
// answered and uploaded, item by item, and how each paper came back. "Needs you" = a person decides: "Looks good"
// closes it, "Ask again" opens the link again with what's still missing and tells them. "The app is on it" = the app
// closes it or asks again by itself, so its card has no buttons until "Decide by hand" (the rule: proof/linkMarks.ts).

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
const personLabel = (p: AdminProofRequest['user']) =>
   p ? p.display_name?.trim() || (p.username ? `@${p.username}` : 'Unknown') : 'Deleted account';
const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

type Filter = 'submitted' | 'app' | 'open' | 'reviewed' | 'all';
const FILTERS: Array<{ id: Filter; label: string }> = [
   { id: 'submitted', label: 'Needs you' },
   { id: 'app', label: 'The app is on it' },
   { id: 'open', label: 'Waiting on them' },
   { id: 'reviewed', label: 'Done' },
   { id: 'all', label: 'Everything' }
];

function FileTiles({ files }: { files: AdminProofRequest['files'] }) {
   const urls = usePictureLinks(
      'proof-requests',
      files.filter((f) => !/hei[cf]/.test(f.mime ?? '')),
      proofFileUrl
   );
   const open = async (path: string) => {
      try {
         window.open(await proofFileUrl(path), '_blank', 'noopener');
      } catch {
         // Link failed; nothing to open.
      }
   };
   return (
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
         {files.map((f, i) => (
            <button
               className="relative h-36 w-28 shrink-0 overflow-hidden rounded-xl border border-[#3a2d4f] bg-[#241044] text-left"
               key={f.path}
               onClick={() => void open(f.path)}
               title={f.name}
               type="button"
            >
               {urls[f.path] ? (
                  <img alt={f.name ?? `File ${i + 1}`} className="size-full object-cover object-top" src={urls[f.path]} />
               ) : (
                  <span className="flex size-full flex-col items-center justify-center gap-1 px-2 text-center text-xs font-bold text-[#cfc6dd]">
                     <span className="text-2xl">{f.mime === 'application/pdf' ? '📄' : '🖼️'}</span>
                     <span className="line-clamp-3 break-all">{f.name ?? `File ${i + 1}`}</span>
                  </span>
               )}
               <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1.5 py-0.5 text-[11px] font-bold text-white">open</span>
            </button>
         ))}
      </div>
   );
}

function RequestCard({
   r,
   onChanged,
   newSince,
   inSheet,
   parked,
   warnings,
   trail,
   why,
   focused,
   answer
}: {
   r: AdminProofRequest;
   /** Their loan request is off the board until this is OK ($). */
   parked?: number;
   /** The list this card sits on: the name then opens the person's page. */
   trail?: PersonLinkTrail;
   /** What waits on it: "Asking for a loan now". */
   why?: string;
   /** Opened from a link to this one. */
   focused?: boolean;
   /** What the database says about this link; not set = no answer, so it is the team's. */
   answer?: LinkAnswer;
   onChanged: () => void;
   /** Call sheet: sent back after this time (ms) = NEW. */
   newSince?: number;
   /** Call sheet's "Since the call" card (Messenger photos are listed under it). */
   inSheet?: boolean;
   /** What nobody checked on their papers: said above "Looks good", which can put their request on the board. */
   warnings: Warnings;
}) {
   const [busy, setBusy] = useState(false);
   const [asking, setAsking] = useState(false);
   const [note, setNote] = useState('');
   const [error, setError] = useState<string | null>(null);
   const [copied, setCopied] = useState(false);
   const [byHand, setByHand] = useState(false);

   const act = async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
         await fn();
         homeWorkDone('proof-requests');
         onChanged();
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };
   const states = paperStates(r);
   const nextStep = linkLine(r, answer);
   const appsMove = r.status === 'submitted' && linkMove(r, answer).whose === 'app';
   // What our checks say is still open, as the words to send them.
   const suggested = askAgainNote(r.ai_read?.checks);
   const bet = linkBet(r);
   // Say it when the AI hasn't read them: an empty card looked the same as one with nothing wrong.
   const notRead =
      r.status === 'submitted' &&
      !appsMove &&
      (r.files?.length ?? 0) > 0 &&
      (!r.ai_read || (!!r.ai_read.at && !!r.submitted_at && Date.parse(r.ai_read.at) < Date.parse(r.submitted_at)));
   // Sent on the loan form while our AI was down: only a person can check these.
   const unread = r.status === 'reviewed' ? [] : (r.papers ?? []).filter((p) => p.file);
   const openUnread = async (path: string) => {
      window.open(await incomeDocumentUrl(path), '_blank', 'noopener');
   };
   // Our AI's questions about what they sent, the newest send first.
   const asked = r.ai_ask
      ? [r.ai_ask, ...[...(r.ai_ask.past ?? [])].reverse()].flatMap((round, n) =>
           (round.list ?? []).map((q) => {
              const a = round.answers?.find((x) => x.id === q.id);
              const said = [a?.a ? `“${a.a}”` : '', a?.files ? `📎 sent ${a.files} more ${a.files === 1 ? 'file' : 'files'}` : '']
                 .filter(Boolean)
                 .join(' · ');
              return { key: `${n}-${q.id}`, q: q.en, said };
           })
        )
      : [];
   const expired = r.status === 'open' && new Date(r.expires_at).getTime() < Date.now();
   const isNew = newSince !== undefined && r.submitted_at != null && Date.parse(r.submitted_at) > newSince;
   const seen = r.opened_at ? `👀 Opened ${bkk(r.opened_at)}` : '🙈 Not opened yet';
   const sent = r.sent_at
      ? `📨 Sent ${r.sent_via?.length ? `via ${r.sent_via.join(', ')}` : '(no channel reached them — copy the link)'}`
      : '🔗 Link only';

   return (
      <li className={`rounded-2xl border border-[#3a2d4f] bg-[#1c0a3a] p-4 ${focused ? 'outline outline-4 outline-[#f5c542]' : ''}`}>
         <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
               <p className="text-lg font-black text-white">
                  {isNew ? <span className="mr-2 rounded-lg bg-[#f5c542] px-2 py-0.5 text-sm font-black text-[#1c0a3a]">NEW</span> : null}
                  {trail && r.user ? (
                     <PersonLink className="underline underline-offset-4" trail={trail} userId={r.user.id}>
                        {personLabel(r.user)}
                     </PersonLink>
                  ) : (
                     personLabel(r.user)
                  )}
                  {trail && proofNeedsReview(r) ? (
                     <span className="ml-2 rounded-lg bg-amber-500 px-2 py-0.5 text-sm font-black text-[#1a0f2e]">
                        {waitingText(r.submitted_at ?? r.created_at)}
                     </span>
                  ) : null}
                  {trail && why ? <span className="ml-2 text-sm font-bold text-[#a89bb8]">{why}</span> : null}
                  {r.submit_count > 1 ? (
                     <span className="ml-2 rounded-lg bg-[#34234f] px-2 py-0.5 text-sm text-[#cfc6dd]">sent #{r.submit_count}</span>
                  ) : null}
                  {r.review === 'ok' ? (
                     <span className="ml-2 rounded-lg bg-emerald-600 px-2 py-0.5 text-sm text-white">
                        {r.reviewed_by === 'Papers read clean' ? 'Filled out correctly · closed by the app' : '✅ Looks good'}
                     </span>
                  ) : null}
                  {expired ? <span className="ml-2 rounded-lg bg-[#5a2a2a] px-2 py-0.5 text-sm text-[#f2c4bf]">Expired</span> : null}
               </p>
               <p className="text-sm text-[#a89bb8]">
                  {r.created_by === 'Email' ? (
                     <>📧 Came by email {bkk(r.created_at)}</>
                  ) : (
                     <>
                        Asked {bkk(r.created_at)}
                        {r.created_by ? ` by ${r.created_by}` : ''} · {sent} · {seen}
                     </>
                  )}
                  {r.submitted_at ? ` · 📥 Sent back ${bkk(r.submitted_at)}` : ''}
               </p>
               {parked !== undefined ? (
                  <p className="mt-1 text-sm font-bold text-amber-300">
                     ⏸ Their ${parked} request is off the board until{' '}
                     {appsMove ? 'this link is closed' : `you tap ✅ ${r.status === 'submitted' ? 'Looks good' : 'We have what we need'}`}.
                  </p>
               ) : null}
               {r.message ? <p className="mt-1 text-sm italic text-[#cfc6dd]">Note: “{r.message}”</p> : null}
               {r.review === 'ask_again' && r.status === 'open' ? (
                  <p className="mt-1 text-sm font-bold text-amber-300">
                     ↩️ {r.reviewed_by === 'Papers ask again' ? `The app asked again (${r.app_asks ?? 1} of 2)` : 'Asked again'}: “
                     {r.review_note}”
                  </p>
               ) : null}
               {nextStep ? (
                  <p className="mt-2 text-base font-bold text-white" data-testid="proof-next">
                     {nextStep}
                  </p>
               ) : null}
               {notRead ? (
                  <p className="mt-2 rounded-xl bg-amber-400/15 p-2.5 text-sm font-bold text-amber-200">
                     ⚠️ The AI hasn’t read {r.ai_read ? 'the newest papers' : 'these papers'}. Open them and check by hand.
                     {/* The daily re-read (checkRefresh.ts) stops after 21 days. */}
                     {Date.now() - Date.parse(r.submitted_at ?? '') < 21 * 86_400_000 ? ' Our system keeps trying, two a morning.' : ''}
                  </p>
               ) : null}
               {bet ? (
                  <p className="mt-2 rounded-xl bg-red-500/15 p-2.5 text-sm font-bold text-red-200" data-testid="proof-betting">
                     🎰 {bet.big ? 'Gambling found' : bet.unsure ? 'May be gambling, please look' : 'Some betting found'}: {bet.text}.
                  </p>
               ) : null}
               {r.ai_read?.lines?.length ? (
                  <div className="mt-2 rounded-xl bg-[#2a1453] p-2.5">
                     <p className="text-sm font-black text-white">
                        {r.ai_read.worry === 'serious' ? '🔴' : r.ai_read.worry === 'some' ? '🟡' : '🟢'} AI read of what they sent · not a
                        decision{r.ai_read.by ? ` · read by ${r.ai_read.by}, our backup AI` : ''}
                     </p>
                     {r.ai_read.checks?.length ? (
                        <div className="mt-1.5 mb-2 rounded-lg bg-white/10 p-2">
                           <p className="text-xs font-black text-white">Checked by our system</p>
                           <ul className="mt-1 space-y-1 text-sm text-[#e4dcf0]">
                              {r.ai_read.checks.map((c) => (
                                 <li key={c.text}>
                                    {c.tone === 'good' ? '✅' : c.tone === 'note' ? 'ℹ️' : '⚠️'} {c.text}
                                 </li>
                              ))}
                           </ul>
                        </div>
                     ) : null}
                     <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-[#e4dcf0]">
                        {r.ai_read.lines.map((line) => (
                           <li key={line}>{line}</li>
                        ))}
                     </ul>
                  </div>
               ) : null}
               {asked.length ? (
                  <div className="mt-2 rounded-xl bg-[#2a1453] p-2.5" data-testid="proof-ai-questions">
                     <p className="text-sm font-black text-white">💬 The AI asked them</p>
                     <ul className="mt-1 space-y-1.5 text-sm text-[#e4dcf0]">
                        {asked.map((x) => (
                           <li key={x.key}>
                              {x.q}
                              <br />
                              {x.said ? <b className="text-white">{x.said}</b> : <span className="text-[#a89bb8]">No answer yet</span>}
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
               <button
                  className="rounded-xl bg-[#34234f] px-3 py-1.5 text-sm font-black text-white"
                  onClick={async () => {
                     await navigator.clipboard.writeText(proofLink(r.token));
                     setCopied(true);
                     window.setTimeout(() => setCopied(false), 1500);
                  }}
                  type="button"
               >
                  {copied ? 'Copied ✓' : '🔗 Copy link'}
               </button>
               {r.status === 'open' ? (
                  <button
                     className="rounded-xl bg-[#34234f] px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                     disabled={busy}
                     onClick={() => void act(() => resendProofRequest(r.id))}
                     type="button"
                  >
                     📨 Send again
                  </button>
               ) : null}
            </div>
         </div>

         {unread.map((p) => (
            <div
               className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-400/15 p-3"
               data-testid="unread-paper"
               key={p.id}
            >
               <p className="text-base font-bold text-amber-200">⚠️ {p.label ?? 'A paper'}: our AI could not read it. Please check it.</p>
               <button
                  className="rounded-xl bg-[#34234f] px-3 py-1.5 text-sm font-black text-white"
                  onClick={() => void act(() => openUnread(p.file as string))}
                  type="button"
               >
                  Open it
               </button>
            </div>
         ))}

         <ol className="mt-3 space-y-3">
            {r.items.map((item, i) => {
               const a = r.answers?.[item.id] ?? {};
               const files = r.files.filter((f) => f.item === item.id);
               const state = states.get(item.id);
               return (
                  <li className="rounded-xl bg-[#241044] p-3" key={item.id}>
                     <p className="text-base font-bold text-white">
                        {i + 1}. {item.kind === 'question' ? '❓' : item.kind === 'promise' ? '✍️' : '📎'} {item.label}
                     </p>
                     {state ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1" data-testid="paper-state">
                           <BentoState pill tone={state.tone}>
                              {state.words}
                           </BentoState>
                           {state.why ? <span className="min-w-0 text-sm text-[#e4dcf0]">{state.why}</span> : null}
                        </div>
                     ) : null}
                     {listOf(item).length ? (
                        <ul className="mt-1 text-sm text-[#cfc6dd]">
                           {listOf(item).map((p, n) => (
                              <li key={`${n}-${p.day}-${p.at}`}>{paymentWords(p, item.id === PAYOUTS_ITEM ? 'back' : 'paid')}</li>
                           ))}
                        </ul>
                     ) : null}
                     {item.kind === 'promise' ? (
                        <p className="mt-1 text-base text-[#e6def2]">
                           {a.text ??
                              'Not signed yet. They promise they don’t gamble, and sign with their full name. Only they can do this.'}
                        </p>
                     ) : item.kind === 'question' ? (
                        <p className="mt-1 whitespace-pre-wrap text-base text-[#e6def2]">
                           {a.text ? `“${a.text}”` : <span className="text-[#6f6385]">No answer yet</span>}
                        </p>
                     ) : a.missing ? (
                        <p className="mt-1 text-base font-semibold text-amber-300">⚠️ Can’t send it: “{a.text}”</p>
                     ) : files.length ? (
                        <>
                           <FileTiles files={files} />
                           {a.text ? <p className="mt-1 text-sm text-[#cfc6dd]">“{a.text}”</p> : null}
                        </>
                     ) : (
                        <p className="mt-1 text-sm text-[#6f6385]">
                           {inSheet ? 'Nothing on the link yet — photos they sent on Messenger show under Proof of income' : 'Nothing yet'}
                        </p>
                     )}
                  </li>
               );
            })}
         </ol>

         {appsMove && !byHand ? (
            <button
               className="mt-3 min-h-[44px] text-sm font-bold text-[#cfc6dd] underline underline-offset-4"
               onClick={() => setByHand(true)}
               type="button"
            >
               Decide by hand
            </button>
         ) : r.status === 'submitted' || (r.status === 'open' && !expired) ? (
            <div className="mt-3 space-y-2">
               {asking ? (
                  <>
                     <textarea
                        className="w-full rounded-xl border border-[#3a2d4f] bg-[#120626] p-2.5 text-base text-white placeholder:text-[#6f6385]"
                        maxLength={500}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="What's still missing? They see this, e.g. The payslip is cut off — please send the whole page with your name."
                        rows={note.length > 160 ? 7 : 2}
                        value={note}
                     />
                     {suggested && note === suggested ? (
                        <p className="text-sm text-[#a89bb8]">Written from the checks above. Change anything, then send.</p>
                     ) : null}
                     <div className="flex gap-2">
                        <button
                           className="rounded-xl bg-amber-500 px-4 py-2 text-base font-black text-black disabled:opacity-50"
                           disabled={busy || !note.trim()}
                           onClick={() => void act(() => reviewProofRequest(r.id, 'ask_again', note.trim()))}
                           type="button"
                        >
                           ↩️ Send back to them
                        </button>
                        <button
                           className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white"
                           onClick={() => setAsking(false)}
                           type="button"
                        >
                           Cancel
                        </button>
                     </div>
                  </>
               ) : (
                  <div className="flex flex-wrap gap-2">
                     <PaperWarnings ask="Is it still OK?" warnings={warnings} />
                     {/* Only they can sign a promise. */}
                     {r.items.some((i) => i.kind === 'promise') ? null : (
                        <button
                           className="rounded-xl bg-emerald-600 px-4 py-2 text-base font-black text-white disabled:opacity-50"
                           disabled={busy || warnings.loading}
                           onClick={() => void act(() => reviewProofRequest(r.id, 'ok', null, warnings.at))}
                           type="button"
                        >
                           {r.status === 'submitted' ? '✅ Looks good' : '✅ We have what we need'}
                        </button>
                     )}
                     <button
                        className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white"
                        onClick={() => {
                           setNote((n) => n || suggested);
                           setAsking(true);
                        }}
                        type="button"
                     >
                        ↩️ {suggested ? 'Ask for what’s missing' : 'Ask again'}
                     </button>
                  </div>
               )}
               <p className="text-xs text-[#6f6385]">
                  {r.status === 'open' ? 'For info that came another way (Messenger, the documents page). ' : ''}
                  {parked !== undefined
                     ? '✅ puts their loan request back on the board. It does not approve the loan.'
                     : '✅ only closes this request — approve the loan the usual way.'}
               </p>
            </div>
         ) : null}
         {error ? <p className="mt-2 text-sm font-bold text-red-300">{error}</p> : null}
      </li>
   );
}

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
      <section className="space-y-4">
         {userId ? (
            <p className="text-sm font-black uppercase text-[#a89bb8]">{since ? 'What you asked for' : 'Proof requests · team only'}</p>
         ) : null}
         {userId ? null : (
            <>
               <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                     <h2 className="break-words text-2xl font-black sm:text-3xl">
                        <PageIcon tab="proof-requests" />
                        Proof requests{' '}
                        {queue ? (
                           <span className="text-base font-bold text-[#a89bb8]">({queueWords(recent.length, older.length)})</span>
                        ) : null}
                     </h2>
                     <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                        After a call, ask a new applicant to back up what they said — work ID, visa abroad, business permit, a few answers.
                        They get one link, no sign-in. You can also start one from the Call sheet.
                     </p>
                  </div>
                  <button
                     className="rounded-xl bg-[#6b55f7] px-4 py-2 text-base font-black text-white"
                     onClick={() => setPicking(true)}
                     type="button"
                  >
                     + New request
                  </button>
               </div>
               {picking ? (
                  <UserPicker
                     onCancel={() => setPicking(false)}
                     onPick={(u) => {
                        setPicking(false);
                        setComposeFor(u);
                     }}
                  />
               ) : null}

               <div className="flex flex-wrap gap-2">
                  {FILTERS.map((f) => (
                     <button
                        className={`rounded-full px-4 py-1.5 text-sm font-black ${filter === f.id ? 'bg-white text-[#1c0a3a]' : 'bg-[#241044] text-[#a89bb8]'}`}
                        key={f.id}
                        onClick={() => setFilter(f.id)}
                        type="button"
                     >
                        {f.label}
                        {queue ? ` (${counts[f.id]})` : ''}
                     </button>
                  ))}
                  <button
                     className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
                     onClick={() => void load()}
                     type="button"
                  >
                     {loading ? 'Loading…' : '↻ Refresh'}
                  </button>
               </div>
            </>
         )}

         {error ? <p className="text-sm font-bold text-red-300">{error}</p> : null}
         {!shown.length && !loading && !error ? (
            <p className="text-base font-bold text-[#6f6385]">
               {userId
                  ? 'No proof requests sent to them.'
                  : filter === 'submitted'
                    ? 'Nothing is waiting for a decision.'
                    : 'Nothing here.'}
            </p>
         ) : null}
         <PaperCards olderAt={olderAt}>
            {shown.map((r) => (
               <RequestCard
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
