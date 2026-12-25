'use client';

import { useCallback, useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import {
   type AdminLoanRequestDraft,
   adminUnsentWhy,
   giveRequestPass,
   listUnsentLoanRequestDrafts,
   turnDownRequest
} from '@/app/admin/adminSupabase';
import { PaperWarnings, usePaperWarnings } from '@/app/admin/PaperWarnings';
import { type Tone, unsentVerdict, type UnsentWhy } from '@/app/admin/unsentWhy';
import { BUTTON } from '@/app/admin/user/pageParts';
import { loanRequestStopStepLabel } from '@/lib/loanRequestDraftSync';

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// The due date as typed (yyyy-mm-dd); shown as a plain date, never shifted by time zone.
const dueLabel = (value: string | null) => {
   if (!value) return '—';
   const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
   if (!m) return value;
   return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString('en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric'
   });
};

const money = (n: number | null) =>
   n === null || n === undefined ? '—' : `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

const personLabel = (p: AdminLoanRequestDraft['user']) =>
   p ? p.display_name?.trim() || (p.username ? `@${p.username}` : 'Unknown') : 'Deleted account';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

// Dark classes only; the light admin look remaps them.
const TONE_BOX: Record<Tone, string> = {
   bad: 'bg-red-900/50 text-red-300',
   warn: 'bg-amber-900/50 text-amber-300',
   wait: 'bg-[#2a1453] text-[#b99cff]',
   good: 'bg-emerald-900/50 text-emerald-300'
};
const TONE_TEXT: Record<Tone, string> = {
   bad: 'text-red-300',
   warn: 'text-amber-300',
   wait: 'text-[#b99cff]',
   good: 'text-emerald-300'
};

type Props = {
   /** Person page: only this person, and their card even when only a sent request is waiting. */
   userId?: string;
   /** Requests tab: open a sent request in "Loan request review" (Remove is there). */
   onOpenRequest?: (loanId: string) => void;
};

/**
 * Loan requests a borrower started but never sent, from the last 7 days: what they typed, the screen they stopped on
 * and when (Bangkok time), and WHY they haven't sent (public.admin_unsent_why): a paper the form still wants, a
 * request already sent and parked, a loan still out, a rejected account. Tap a card to open it: each paper, and
 * Approve (the team's papers pass) or Reject (a sent request, in "Loan request review").
 */
export default function UnsentLoanRequestsSection({ userId, onOpenRequest }: Props = {}) {
   const [drafts, setDrafts] = useState<AdminLoanRequestDraft[]>([]);
   const [why, setWhy] = useState<Record<string, UnsentWhy>>({});
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState<string | null>(null);
   const [open, setOpen] = useState<string | null>(userId ?? null);

   const load = useCallback(async () => {
      setLoading(true);
      try {
         const rows = await listUnsentLoanRequestDrafts(7, userId);
         setDrafts(rows);
         const ids = userId ? [userId] : rows.map((d) => d.user_id);
         // The cards still show if the why read fails: what they typed is useful on its own.
         setWhy(await adminUnsentWhy(ids).catch(() => ({})));
         setError(null);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setLoading(false);
      }
   }, [userId]);

   useEffect(() => {
      void load();
   }, [load]);

   // Person page: no card when nothing is started or waiting.
   if (userId) {
      const draft = drafts[0] ?? null;
      const w = why[userId];
      if (loading || error || (!draft && !w?.sent)) return null;
      return (
         <section className="space-y-2">
            <h2 className="text-lg font-black text-white">New loan request</h2>
            <RequestCard userId={userId} draft={draft} why={w} open onToggle={null} onOpenRequest={onOpenRequest} onChanged={load} />
         </section>
      );
   }

   return (
      <section className="mt-10 space-y-4">
         <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
               <h2 className="break-words text-2xl font-black sm:text-3xl">
                  Started, not sent <span className="text-base font-bold text-[#a89bb8]">({drafts.length})</span>
               </h2>
               <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                  Requests from the last 7 days that weren&apos;t sent, and why. Tap one to see each paper and approve or reject. Times are
                  Bangkok.
               </p>
            </div>
            <button
               type="button"
               onClick={() => void load()}
               className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
            >
               {loading ? 'Loading…' : 'Refresh'}
            </button>
         </div>
         {error ? <p className="text-sm font-bold text-red-300">{error}</p> : null}
         {!drafts.length && !loading && !error ? <p className="text-base font-bold text-[#6f6385]">Nobody has a request waiting.</p> : null}
         <ul className="grid items-start gap-3 lg:grid-cols-2">
            {drafts.map((d) => (
               <li key={d.user_id}>
                  <RequestCard
                     userId={d.user_id}
                     draft={d}
                     why={why[d.user_id]}
                     open={open === d.user_id}
                     onToggle={() => setOpen((cur) => (cur === d.user_id ? null : d.user_id))}
                     onOpenRequest={onOpenRequest}
                     onChanged={load}
                  />
               </li>
            ))}
         </ul>
      </section>
   );
}

function RequestCard({
   userId,
   draft,
   why,
   open,
   onToggle,
   onOpenRequest,
   onChanged
}: {
   userId: string;
   draft: AdminLoanRequestDraft | null;
   why: UnsentWhy | undefined;
   open: boolean;
   /** null = always open (person page). */
   onToggle: (() => void) | null;
   onOpenRequest?: (loanId: string) => void;
   onChanged: () => Promise<void>;
}) {
   const verdict = unsentVerdict(why, draft?.amount === null || draft?.amount === undefined ? null : Number(draft.amount));
   const [approving, setApproving] = useState(false);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [done, setDone] = useState<string | null>(null);
   const [failed, setFailed] = useState<string | null>(null);
   // Papers nobody checked (photos not read for betting, a paper our AI could not read): read again for the yes.
   const warnings = usePaperWarnings(approving ? [userId] : [])(userId);

   const turnDown = async () => {
      if (!verdict?.turnDown) return;
      const ok = window.confirm(
         `Reject ${draft ? personLabel(draft.user) : 'them'}? They get the kind message ("Thank you… We can't offer you a loan"), ` +
            `and they can't send a new request. A loan they still owe stays the same. Undo in Telegram: /reopen, then /approve.`
      );
      if (!ok) return;
      setBusy(true);
      setFailed(null);
      try {
         const r = await turnDownRequest(userId);
         if (r.ok) setDone(r.summary);
         else setFailed(r.summary);
         await onChanged();
      } catch (err) {
         setFailed(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };

   const approve = async () => {
      if (!verdict?.approve || note.trim().length < 3) return;
      setBusy(true);
      setFailed(null);
      try {
         await giveRequestPass(userId, note.trim(), warnings.at);
         setDone(`Approved. ${verdict.approve.after}`);
         setApproving(false);
         await onChanged();
      } catch (err) {
         setFailed(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };

   const name = draft ? personLabel(draft.user) : 'Their request';
   return (
      <div className={`rounded-2xl border bg-[#1c0a3a] p-4 ${open ? 'border-[#a06bff]' : 'border-[#2a1453]'}`}>
         <div className="flex flex-wrap items-baseline justify-between gap-2">
            {draft ? (
               <p className="text-lg font-black text-white">
                  <Link to={`/admin/user/${userId}`} className="underline underline-offset-4 hover:decoration-2" title="Open their page">
                     {name}
                  </Link>
                  {draft.user?.username && draft.user.display_name ? (
                     <span className="ml-2 text-sm font-bold text-[#a89bb8]">@{draft.user.username}</span>
                  ) : null}
               </p>
            ) : (
               <p className="text-lg font-black text-white">Sent, still waiting</p>
            )}
            {draft ? (
               <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-black text-black">
                  Last screen: {loanRequestStopStepLabel(draft.stopped_at)}
               </span>
            ) : null}
         </div>

         {verdict ? <p className={`mt-2 rounded-xl px-3 py-2 text-sm font-bold ${TONE_BOX[verdict.tone]}`}>{verdict.headline}</p> : null}

         {draft ? (
            <>
               <p className="mt-2 text-base font-bold text-[#e8e0f2]">
                  {money(draft.amount)} → repay {money(draft.repay)} · due {dueLabel(draft.due_date)}
               </p>
               {draft.reason ? <p className="mt-1.5 whitespace-pre-line text-sm text-[#cfc6dd]">“{draft.reason}”</p> : null}
               <p className="mt-2 text-xs font-medium text-[#a89bb8]">
                  Stopped {bkk(draft.updated_at)} · started {bkk(draft.started_at)}
               </p>
            </>
         ) : null}

         {onToggle ? (
            <button
               type="button"
               onClick={onToggle}
               aria-expanded={open}
               className="mt-3 text-sm font-black text-[#b99cff] underline underline-offset-4"
            >
               {open ? 'Close' : 'Open: papers, approve or reject'}
            </button>
         ) : null}

         {open && verdict ? (
            <div className="mt-3 space-y-3 border-t border-[#2a1453] pt-3">
               {verdict.papers.length ? (
                  <div>
                     <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">Papers the form wants</p>
                     <ul className="mt-1.5 space-y-1">
                        {verdict.papers.map((p) => (
                           <li key={p.label} className="flex flex-wrap justify-between gap-x-3 text-sm">
                              <span className="font-bold text-[#e8e0f2]">{p.label}</span>
                              <span className={`font-bold ${TONE_TEXT[p.tone]}`}>{p.words}</span>
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : why?.pass ? null : why?.rule_on === false ? (
                  <p className="text-sm text-[#a89bb8]">The papers rule is off: the form asks for no papers.</p>
               ) : null}

               {verdict.checks.length ? (
                  <div>
                     <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">What our checks found</p>
                     <ul className="mt-1.5 space-y-1.5">
                        {verdict.checks.map((c) => (
                           <li key={`${c.label}|${c.words}`} className="text-sm">
                              <span className="font-bold text-[#e8e0f2]">{c.label}:</span>{' '}
                              <span className={c.tone === 'wait' ? 'font-bold text-amber-300' : 'text-[#cfc6dd]'}>{c.words}</span>
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : null}

               {done ? <p className="text-sm font-bold text-emerald-300">{done}</p> : null}
               {failed ? <p className="text-sm font-bold text-red-300">{failed}</p> : null}

               {approving && verdict.approve ? (
                  <div className="space-y-2">
                     <label className="grid gap-1.5 text-sm font-semibold text-[#a89bb8]">
                        Why it can go without these papers (saved with your name; counts for one loan, 7 days)
                        <input
                           value={note}
                           onChange={(e) => setNote(e.target.value)}
                           maxLength={300}
                           placeholder="e.g. paid in cash, no electric bill in their name"
                           className="rounded-lg border border-[#3d1f6e] bg-[#241044] p-2.5 text-sm font-medium text-white placeholder:text-[#a89bb8]"
                        />
                     </label>
                     <PaperWarnings warnings={warnings} />
                     <div className="flex flex-wrap gap-2">
                        <button
                           type="button"
                           disabled={busy || warnings.loading || note.trim().length < 3}
                           onClick={() => void approve()}
                           className="inline-flex min-h-9 items-center justify-center rounded-lg bg-emerald-600 px-3 text-[13px] font-semibold text-white disabled:opacity-50"
                        >
                           {busy ? 'Approving…' : verdict.approve.label}
                        </button>
                        <button type="button" onClick={() => setApproving(false)} className={BUTTON}>
                           Cancel
                        </button>
                     </div>
                  </div>
               ) : (
                  <div className="flex flex-wrap gap-2">
                     {verdict.approve && !done ? (
                        <button
                           type="button"
                           onClick={() => setApproving(true)}
                           className="inline-flex min-h-9 items-center justify-center rounded-lg bg-emerald-600 px-3 text-[13px] font-semibold text-white"
                        >
                           {verdict.approve.label}
                        </button>
                     ) : null}
                     {verdict.turnDown && !done ? (
                        <button
                           type="button"
                           disabled={busy}
                           onClick={() => void turnDown()}
                           className="inline-flex min-h-9 items-center justify-center rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white disabled:opacity-50"
                        >
                           Reject: send the kind message
                        </button>
                     ) : null}
                     {verdict.sentId ? (
                        onOpenRequest ? (
                           <button
                              type="button"
                              onClick={() => onOpenRequest(verdict.sentId as string)}
                              className="inline-flex min-h-9 items-center justify-center rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white"
                           >
                              Reject: open the request
                           </button>
                        ) : (
                           <Link
                              to="/admin/requests"
                              className="inline-flex min-h-9 items-center justify-center rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white"
                           >
                              Reject: open Requests
                           </Link>
                        )
                     ) : null}
                     {onToggle ? (
                        <Link to={`/admin/user/${userId}`} className={BUTTON}>
                           Open their page
                        </Link>
                     ) : null}
                  </div>
               )}
            </div>
         ) : null}
      </div>
   );
}
