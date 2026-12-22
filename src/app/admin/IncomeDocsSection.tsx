'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { type AdminIncomeDocument, decideIncomeDocument, incomeDocumentUrl, listIncomeDocuments } from '@/app/admin/adminSupabase';
import { incomeDocWaiting } from '@/app/admin/incomeDocModel';
import { paperWorries } from '@/app/admin/proof/paperWorries';
import { sharedIncomeDocs } from '@/app/admin/sharedLoads';

import { claimedIncome, isPlacedBand } from '../../../supabase/functions/_shared/saidPay';

const personLabel = (p: AdminIncomeDocument['user']) =>
   p ? p.display_name?.trim() || (p.username ? `@${p.username}` : 'Unknown') : 'Deleted account';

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
   const [urls, setUrls] = useState<Record<string, string>>({});
   useEffect(() => {
      let cancelled = false;
      for (const f of files) {
         if (!(f.mime ?? '').startsWith('image/')) continue;
         void incomeDocumentUrl(f.path)
            .then((url) => !cancelled && setUrls((prev) => ({ ...prev, [f.path]: url })))
            .catch(() => undefined);
      }
      return () => {
         cancelled = true;
      };
   }, [files]);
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
   const [showReviewed, setShowReviewed] = useState(false);
   const [busy, setBusy] = useState<string | null>(null);
   const [declining, setDeclining] = useState<string | null>(null);
   const [reasons, setReasons] = useState<Record<string, string>>({});
   // ?doc=<id> (the Telegram / Discord card's link): that send first, highlighted, even if decided.
   const focusId = useMemo(() => (userId ? null : new URLSearchParams(window.location.search).get('doc')), [userId]);

   const load = useCallback(async () => {
      setLoading(true);
      try {
         setDocs(await (userId ? sharedIncomeDocs(userId) : listIncomeDocuments()));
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
         setDocs((prev) =>
            prev.map((d) => (d.id === doc.id ? { ...d, decision, decision_reason: reason, decided_at: new Date().toISOString() } : d))
         );
         setDeclining(null);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(null);
      }
   }, []);

   // Yours to decide: no decision yet, not already sent back to the borrower to fix, and not from an
   // account already rejected. Sent back to the borrower but with fraud signs (risk red) stays on the list.
   const toReview = docs.filter(incomeDocWaiting);
   const rejectedAccount = (d: AdminIncomeDocument) => d.user?.loan_access_status === 'rejected';
   // Sent back to fix: still listed (newest first, like everything else) so the upload can be seen
   // and approved anyway, but not counted as "to review".
   const resent = docs.filter((d) => !d.decision && !rejectedAccount(d) && d.verdict === 'resend' && d.risk !== 'red');
   const focused = docs.find((d) => d.id === focusId);
   const sinceMs = since ? Date.parse(since) : NaN;
   const shown = userId
      ? Number.isNaN(sinceMs)
         ? docs
         : docs.filter((d) => Date.parse(d.created_at) >= sinceMs)
      : [
           ...(focused ? [focused] : []),
           ...(showReviewed ? docs : docs.filter((d) => !d.decision && !rejectedAccount(d))).filter((d) => d !== focused)
        ];

   useEffect(() => {
      if (!loading) onCount?.(shown.length);
   }, [loading, shown.length, onCount]);

   useEffect(() => {
      if (focused) document.getElementById(`income-doc-${focused.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
   }, [focused]);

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
                     Income docs{' '}
                     <span className="text-base font-bold text-[#a89bb8]">
                        ({toReview.length} to review{resent.length ? ` · ${resent.length} asked to resend` : ''})
                     </span>
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Proof of income borrowers send from moodeng.app/documents. The AI reads the files; numbers, checks and the score are
                     worked out in code. The score isn&apos;t a tested prediction yet — compare it with repayments once ~30 loans above $60
                     have come due.
                  </p>
               </div>
               <div className="flex gap-2">
                  <button
                     type="button"
                     onClick={() => setShowReviewed((v) => !v)}
                     className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
                  >
                     {showReviewed ? 'Hide decided' : 'Show decided + rejected too'}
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
         {!shown.length && !loading ? (
            <p className="text-base font-bold text-[#6f6385]">{userId ? 'No proof of income sent yet.' : 'Nothing to review.'}</p>
         ) : null}

         <ul className="space-y-3">
            {shown.map((doc) => {
               // Two accounts in one send: each has its own table, its own currency and its own T1, T2…
               const accounts = [doc.extracted, ...(doc.extracted?.accounts ?? [])].flatMap((a) => (a?.transactions?.length ? [a] : []));
               const rowCount = accounts.reduce((n, a) => n + (a.transactions?.length ?? 0), 0);
               return (
                  <li
                     key={doc.id}
                     id={`income-doc-${doc.id}`}
                     className={`scroll-mt-4 rounded-2xl border p-4 ${RISK_STYLE[shownRisk(doc) ?? ''] ?? 'border-[#3a2d4f] bg-[#1c0a3a]'} ${doc === focused ? 'ring-4 ring-[#f5c542]' : ''}`}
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
                              {verdictBadge(doc) ? (
                                 <span className={`mr-2 rounded-lg px-2 py-0.5 text-sm ${verdictBadge(doc)?.className}`}>
                                    {verdictBadge(doc)?.label}
                                 </span>
                              ) : null}
                              {doc.score != null ? <span className="mr-2 rounded-lg bg-white/10 px-2 py-0.5">{doc.score}/100</span> : null}
                              {personLabel(doc.user)}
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
                           <button
                              type="button"
                              disabled={busy === doc.id}
                              onClick={() => void decide(doc, 'approved', null)}
                              className="rounded-xl bg-emerald-600 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                           >
                              ✅ Approve
                           </button>
                           <button
                              type="button"
                              disabled={busy === doc.id}
                              onClick={() => setDeclining((cur) => (cur === doc.id ? null : doc.id))}
                              className="rounded-xl bg-red-700 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                           >
                              ❌ Decline
                           </button>
                        </div>
                     </div>

                     <DocPreviews files={doc.files} onOpen={(path) => void openFile(path)} />
                     {doc.checks?.length ? (
                        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                           {doc.checks.map((c) => (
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
                           {doc.status === 'failed' ? `⚠️ ${doc.error}` : STATUS_LINE[doc.status]}
                        </p>
                     )}
                     {declining === doc.id ? (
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
         </ul>
      </section>
   );
}
