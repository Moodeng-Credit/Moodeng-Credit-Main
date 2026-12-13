'use client';

import { useEffect, useMemo, useState } from 'react';

import { type AdminIncomeDocument, incomeDocumentUrl } from '@/app/admin/adminSupabase';
import { sharedIncomeDocs } from '@/app/admin/sharedLoads';
import { aiAskOf, aiReadOf, contactOf, loanForSend, type ProofLoan, sameFilesAs } from '@/app/admin/user/proofSends';
import { bkkDate, bkkDateTime, usd } from '@/app/admin/user/userDossierModel';

// Account page, top: every proof-of-income send in one glance, grouped by the loan request it was for,
// each with when it came in, the AI's verdict and read, and whether the borrower heard back. The full
// read (rows, checks, Approve / Decline) stays in "Proof history" further down; "Full read" jumps there.

type Loan = ProofLoan & { repaid_at?: string | null; repayment_status?: string | null };

const VERDICT: Record<string, { label: string; cls: string }> = {
   looks_good: { label: '✅ Looks good', cls: 'bg-emerald-900/60 text-emerald-200' },
   needs_review: { label: '⚠️ Needs review', cls: 'bg-amber-900/60 text-amber-200' },
   resend: { label: '↩️ Asked to resend', cls: 'bg-[#34234f] text-[#d9c9f5]' }
};
const TONE = {
   good: 'text-emerald-300',
   warn: 'text-amber-300',
   bad: 'text-red-300',
   default: 'text-[#a89bb8]'
} as const;

const loanState = (l: Loan): { text: string; waiting: boolean } => {
   if (l.loan_status === 'Requested') return { text: 'waiting now', waiting: true };
   if (l.repaid_at || l.repayment_status === 'Paid') return { text: 'repaid', waiting: false };
   return { text: (l.loan_status ?? 'open').toLowerCase(), waiting: false };
};

const docTitle = (doc: AdminIncomeDocument) => {
   // note = "<their work> · <what they said they sent>"; the second half reads best.
   const said = doc.note?.split(' · ').pop()?.trim();
   return said || (doc.doc_type ?? 'Proof').replace(/_/g, ' ');
};

function Thumbs({ files }: { files: AdminIncomeDocument['files'] }) {
   const [urls, setUrls] = useState<Record<string, string>>({});
   useEffect(() => {
      let cancelled = false;
      for (const f of files) {
         void incomeDocumentUrl(f.path)
            .then((url) => !cancelled && setUrls((prev) => ({ ...prev, [f.path]: url })))
            .catch(() => undefined);
      }
      return () => {
         cancelled = true;
      };
   }, [files]);
   return (
      <div className="flex shrink-0 gap-2">
         {files.slice(0, 3).map((f) => {
            const url = urls[f.path];
            const image = (f.mime ?? '').startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(f.path);
            const tile = 'h-24 w-20 rounded-xl border border-[#2a1453] bg-black/30 object-cover';
            return (
               <a key={f.path} href={url} target="_blank" rel="noreferrer" title="Open full size" className="block no-underline">
                  {url && image ? (
                     <img src={url} alt={f.name ?? 'Proof'} loading="lazy" className={tile} />
                  ) : (
                     <span className={`${tile} grid place-items-center text-2xl`}>📄</span>
                  )}
               </a>
            );
         })}
         {files.length > 3 ? <span className="self-center text-xs font-black text-[#a89bb8]">+{files.length - 3}</span> : null}
      </div>
   );
}

function SendRow({ doc, all }: { doc: AdminIncomeDocument; all: AdminIncomeDocument[] }) {
   const [open, setOpen] = useState(false);
   const read = aiReadOf(doc);
   const ask = aiAskOf(doc);
   const contact = contactOf(doc);
   const same = sameFilesAs(doc, all);
   const verdict = doc.verdict ? VERDICT[doc.verdict] : null;
   const flags = (doc.flags ?? []).filter((f) => f.severity !== 'info');
   return (
      <div className="flex flex-col gap-3 rounded-2xl border border-[#2a1453] bg-[#14062b] p-3 sm:flex-row">
         <Thumbs files={doc.files} />
         <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
               <span className="text-sm font-black text-white">{bkkDateTime(doc.created_at)}</span>
               <span className="text-sm text-[#d9c9f5]">· {docTitle(doc)}</span>
               {verdict ? (
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-black uppercase ${verdict.cls}`}>{verdict.label}</span>
               ) : null}
               {doc.score != null && doc.verdict !== 'resend' ? (
                  <span className="text-xs font-bold text-[#a89bb8]">score {doc.score}/100</span>
               ) : null}
               {doc.decision ? (
                  <span
                     className={`rounded-full px-2.5 py-0.5 text-[11px] font-black uppercase ${doc.decision === 'approved' ? 'bg-emerald-900/60 text-emerald-200' : 'bg-red-900/60 text-red-200'}`}
                  >
                     team: {doc.decision}
                  </span>
               ) : null}
               <a href={`#income-doc-${doc.id}`} className="ml-auto text-xs font-black text-[#b69cff] underline">
                  Full read ↓
               </a>
            </div>
            {same ? (
               <p className="mt-1 text-xs font-bold text-[#a89bb8]">
                  🔁 Same picture as their {bkkDateTime(same.created_at)} send: the AI didn’t read it again, this is the old read.
               </p>
            ) : null}
            {read ? (
               <button
                  type="button"
                  onClick={() => setOpen((v) => !v)}
                  className={`mt-1 block text-left text-sm text-[#d9c9f5] ${open ? '' : 'line-clamp-2'}`}
               >
                  <span className="font-black text-white">AI: </span>
                  {read}
               </button>
            ) : null}
            {flags.length ? (
               <ul className="mt-1 space-y-0.5 text-xs text-[#d9c9f5]">
                  {flags.slice(0, open ? flags.length : 2).map((f) => (
                     <li key={f.code}>
                        {f.severity === 'red' ? '🔴' : '🟠'} {f.detail}
                     </li>
                  ))}
                  {!open && flags.length > 2 ? <li className="text-[#a89bb8]">+{flags.length - 2} more</li> : null}
               </ul>
            ) : null}
            {ask && !doc.questions?.length ? <p className="mt-1 text-xs text-[#a89bb8]">❓ AI wanted to ask: {ask}</p> : null}
            <p className={`mt-1 text-xs font-black ${TONE[contact.tone]}`}>💬 {contact.text}</p>
         </div>
      </div>
   );
}

export default function ProofSendsCard({ userId, loans }: { userId: string; loans: Loan[] }) {
   const [docs, setDocs] = useState<AdminIncomeDocument[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   useEffect(() => {
      let cancelled = false;
      setDocs(null);
      sharedIncomeDocs(userId)
         .then((rows) => !cancelled && setDocs(rows))
         .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'Could not load proof.'));
      return () => {
         cancelled = true;
      };
   }, [userId]);

   // Newest send first; sends for the same request sit together under one heading.
   const groups = useMemo(() => {
      const out: Array<{ key: string; loan: Loan | null; how: 'linked' | 'sent_before' | null; docs: AdminIncomeDocument[] }> = [];
      for (const doc of docs ?? []) {
         const match = loanForSend(doc, loans);
         const key = match?.loan.id ?? 'none';
         const group = out.find((g) => g.key === key);
         if (group) group.docs.push(doc);
         else out.push({ key, loan: (match?.loan as Loan | undefined) ?? null, how: match?.how ?? null, docs: [doc] });
      }
      return out;
   }, [docs, loans]);

   if (error) return <p className="text-sm text-red-300">Proof: {error}</p>;
   if (docs == null) return <p className="text-sm text-[#a89bb8]">Loading proof…</p>;
   if (!docs.length) return <p className="text-sm text-[#6f6385]">No proof of income sent.</p>;
   return (
      <div className="space-y-4">
         {groups.map((g) => {
            const state = g.loan ? loanState(g.loan) : null;
            return (
               <div key={g.key}>
                  <p className={`mb-2 text-sm font-black ${state?.waiting ? 'text-[#f5c542]' : 'text-[#d9c9f5]'}`}>
                     {g.loan
                        ? `${state?.waiting ? '⏳ ' : ''}For the ${usd(g.loan.amount)} request · ${bkkDate(g.loan.created_at)} · ${state?.text}${g.how === 'sent_before' ? ' (sent just before it)' : ''}`
                        : 'No loan request after these'}
                     <span className="ml-2 text-xs font-bold text-[#a89bb8]">
                        {g.docs.length} send{g.docs.length > 1 ? 's' : ''}
                     </span>
                  </p>
                  <div className={`space-y-2 ${state?.waiting ? 'rounded-2xl border-2 border-[#f5c542]/70 p-2' : ''}`}>
                     {g.docs.map((doc) => (
                        <SendRow key={doc.id} doc={doc} all={docs} />
                     ))}
                  </div>
               </div>
            );
         })}
      </div>
   );
}
