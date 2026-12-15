'use client';

import { useEffect, useMemo, useState } from 'react';

import { Banknote, Check, FileText, type LucideIcon, MessageSquareText, Minus, Scale, X } from 'lucide-react';

import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';
import { incomeViewOf } from '@/app/admin/scorecard/scorecardModel';
import { sharedIncomeDocs } from '@/app/admin/sharedLoads';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import { type EvidenceStatement, withReads } from '@/app/admin/user/evidenceInput';
import { withPayrollLanding, withPayslipLanding, withProfileBand } from '@/app/admin/user/proofOfIncome/landedPay';
import { IncomePictures, OtherMessengerSection } from '@/app/admin/user/proofOfIncome/MessengerPictures';
import { DocCard, StatementCard } from '@/app/admin/user/proofOfIncome/ProofCard';
import {
   landedPays,
   landsDays,
   type MessengerFile,
   metricsById,
   missingAsks,
   type Pill,
   proofCards,
   readStatements,
   type SortedMessenger,
   sortMessengerFiles,
   sourceOf,
   statementCard,
   type Step,
   steps,
   strengthPill
} from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { ProofLoan } from '@/app/admin/user/proofSends';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import type { IncomePartKey, IncomeView } from '@/lib/evidence/teamView';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "💼 Proof of income" on /admin/user/:id (owner 2026-12-13: "clear what is proof of income, what it is, how helpful
// it is… what is missing too"). Top: where the proof stands in one word and the four steps (said / paper / landing /
// numbers agree). Then what is still missing, then one card per thing they sent, newest first. Messenger pictures
// that are not income proof go to their own closed section under it. The full reads (rows, checks, Approve / Decline)
// stay in the Income card further down; each card's "Full read ↓" jumps there. Worked out in proofOfIncomeModel.ts.

const PILL_TONE: Record<Pill['tone'], string> = {
   good: 'bg-emerald-900/60 text-emerald-200',
   warn: 'bg-amber-900/60 text-amber-200',
   bad: 'bg-red-900/60 text-red-200',
   muted: 'bg-[#2a1453] text-[#a89bb8]'
};
const STEP_ICON: Record<IncomePartKey, LucideIcon> = { stated: MessageSquareText, says: FileText, lands: Banknote, adds_up: Scale };
const STEP_BOX: Record<Step['status'], string> = {
   done: 'border border-emerald-700 bg-emerald-950/40',
   off: 'border border-amber-700 bg-amber-950/40',
   todo: 'border-2 border-dashed border-[#6f6385]'
};
const STEP_MARK: Record<Step['status'], { icon: LucideIcon; cls: string; label: string }> = {
   done: { icon: Check, cls: 'bg-emerald-500 text-white', label: 'Done' },
   off: { icon: X, cls: 'bg-amber-400 text-[#1c0a3a]', label: 'Does not agree' },
   todo: { icon: Minus, cls: 'border border-[#6f6385] text-[#a89bb8]', label: 'Not yet' }
};

function StepBox({ step, n }: { step: Step; n: number }) {
   const Icon = STEP_ICON[step.key];
   const mark = STEP_MARK[step.status];
   const Mark = mark.icon;
   return (
      <li className={`flex flex-col gap-2 rounded-2xl p-3 sm:min-h-[7rem] ${STEP_BOX[step.status]}`}>
         <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-black text-[#a89bb8]">
               <Icon aria-hidden="true" className="h-4 w-4" />
               Step {n}
            </span>
            <span className={`grid h-6 w-6 place-items-center rounded-full ${mark.cls}`} title={mark.label}>
               <Mark aria-label={mark.label} className="h-3.5 w-3.5" strokeWidth={3} />
            </span>
         </div>
         <p className="text-sm font-black leading-snug text-white">{step.name}</p>
         <p className={`text-xs leading-snug ${step.status === 'todo' ? 'text-[#a89bb8]' : 'text-[#c9c2d6]'}`}>{step.text}</p>
      </li>
   );
}

function StillMissing({ asks }: { asks: string[] }) {
   if (!asks.length)
      return (
         <p className="flex items-center gap-2 rounded-2xl border border-emerald-700 bg-emerald-950/40 px-4 py-3 text-sm font-black text-emerald-300">
            <Check aria-hidden="true" className="h-4 w-4" strokeWidth={3} /> Nothing missing.
         </p>
      );
   return (
      <div className="rounded-2xl border border-amber-700 bg-amber-950/40 px-4 py-3">
         <p className="text-sm font-black text-amber-300">Still missing</p>
         <ul className="mt-1.5 space-y-1">
            {asks.map((a) => (
               <li key={a} className="flex gap-2 text-sm text-white">
                  <span aria-hidden="true" className="text-amber-300">
                     →
                  </span>
                  <span>{a}</span>
               </li>
            ))}
         </ul>
      </div>
   );
}

export type ProofOfIncomeData = {
   /** null while the evidence record is still loading. */
   view: IncomeView | null;
   evidenceError?: string | null;
   /** income_documents rows, newest first; null while loading. */
   docs: AdminIncomeDocument[] | null;
   docsError?: string | null;
   /** The dossier's copy of the same rows (it carries the money numbers). */
   dossierDocs: Dossier['income_docs'];
   statements: EvidenceStatement[];
   loans: ProofLoan[];
   messenger: SortedMessenger | null;
};

/** The section itself, from loaded data (the page wraps it with the reads; the screenshot harness feeds it mocks). */
export function ProofOfIncomeView({ view, evidenceError, docs, docsError, dossierDocs, statements, loans, messenger }: ProofOfIncomeData) {
   const pill = view ? strengthPill(view) : null;
   const stepList = view ? steps(view) : null;
   const read = readStatements(statements);
   // Kept between renders: a new list would make new links for the file pictures each time.
   const statementCards = useMemo(() => readStatements(statements).map(statementCard), [statements]);
   const asks = view ? missingAsks(view.parts, view.strength, { landsDays: landsDays(dossierDocs, read) }) : null;
   const cards = useMemo(() => proofCards(docs ?? []), [docs]);
   const landed = useMemo(() => landedPays(docs ?? []), [docs]);
   const metrics = useMemo(() => metricsById(docs ?? [], dossierDocs), [docs, dossierDocs]);
   // Sends and statements together, newest first.
   const items = [
      ...cards.map((card) => ({ at: card.doc.created_at, card, statement: null })),
      ...statementCards.map((statement) => ({ at: statement.at ?? '', card: null, statement }))
   ].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
   const total = items.length;

   return (
      <section className="space-y-5 rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5" aria-labelledby="proof-of-income-title">
         <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
               <h2 id="proof-of-income-title" className="text-lg font-black text-white">
                  💼 Proof of income
               </h2>
               <p className="mt-0.5 text-xs text-[#a89bb8]">
                  Proven = what they said, a paper that says the pay, and the pay seen landing, all agreeing.
               </p>
            </div>
            {pill ? (
               <div className="flex flex-col items-start gap-1 sm:items-end sm:text-right">
                  <span className={`rounded-full px-3.5 py-1 text-sm font-black ${PILL_TONE[pill.tone]}`}>{pill.word}</span>
                  <span className="max-w-sm text-xs font-bold text-[#c9c2d6]">{pill.note}</span>
               </div>
            ) : (
               <span className="text-sm text-[#a89bb8]">Checking…</span>
            )}
         </header>
         {evidenceError ? (
            <p className="text-xs text-amber-300">Part of the record did not load ({evidenceError}); this may be missing something.</p>
         ) : null}

         {stepList ? (
            <ol className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
               {stepList.map((s, i) => (
                  <StepBox key={s.key} n={i + 1} step={s} />
               ))}
            </ol>
         ) : null}

         {asks ? <StillMissing asks={asks} /> : null}

         <div className="space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">
               What they sent{total ? ` (${total})` : ''}
               {total > 1 ? <span className="ml-2 font-bold normal-case tracking-normal">newest first</span> : null}
            </h3>
            {docsError ? <p className="text-sm text-red-300">Could not load what they sent: {docsError}</p> : null}
            {docs == null && !docsError ? <p className="text-sm text-[#a89bb8]">Loading…</p> : null}
            {docs != null && !total ? <p className="text-sm text-[#a89bb8]">Nothing sent yet.</p> : null}
            {items.map((item) =>
               item.card ? (
                  <DocCard
                     key={item.card.doc.id}
                     again={item.card.again}
                     all={docs ?? []}
                     landed={landed}
                     doc={item.card.doc}
                     loans={loans}
                     metrics={metrics.get(item.card.doc.id) ?? null}
                  />
               ) : (
                  <StatementCard key={item.statement.key} s={item.statement} />
               )
            )}
         </div>

         {messenger ? <IncomePictures items={messenger.income} /> : null}
      </section>
   );
}

/** The section and, under it, "Other things they sent on Messenger", with their reads. */
export default function ProofOfIncomeSection({
   userId,
   dossier,
   evidenceLoad
}: {
   userId: string;
   dossier: Dossier;
   evidenceLoad?: Promise<EvidenceLoad>;
}) {
   const [evidence, setEvidence] = useState<EvidenceLoad | null>(null);
   const [evidenceError, setEvidenceError] = useState<string | null>(null);
   const [docs, setDocs] = useState<AdminIncomeDocument[] | null>(null);
   const [docsError, setDocsError] = useState<string | null>(null);
   const [files, setFiles] = useState<MessengerFile[] | null>(null);
   const [filesFailed, setFilesFailed] = useState(false);

   useEffect(() => {
      let live = true;
      setEvidence(null);
      setEvidenceError(null);
      evidenceLoad
         ?.then((ev) => live && setEvidence(ev))
         .catch((err: unknown) => live && setEvidenceError(err instanceof Error ? err.message : 'could not load'));
      return () => {
         live = false;
      };
   }, [evidenceLoad]);

   useEffect(() => {
      let live = true;
      setDocs(null);
      setDocsError(null);
      setFiles(null);
      setFilesFailed(false);
      sharedIncomeDocs(userId)
         .then((rows) => live && setDocs(rows))
         .catch((err: unknown) => live && setDocsError(err instanceof Error ? err.message : 'Could not load proof.'));
      void getSupabaseBrowserClient()
         .functions.invoke('admin-messenger', { body: { action: 'messenger_files', userId } })
         .then(({ data, error }: { data: unknown; error: unknown }) => {
            // invoke does not throw on a failed call: it hands the error back.
            if (error) throw error;
            // Files whose link could not be made are left out (as before); skipped videos have no file and stay.
            if (live) setFiles(((data as { files?: MessengerFile[] } | null)?.files ?? []).filter((f) => f.url || f.kind === 'video'));
         })
         .catch(() => live && setFilesFailed(true));
      return () => {
         live = false;
      };
   }, [userId]);

   // Until the evidence record is in, the strength would read "Nothing yet" when it may not be: wait (or, if it failed,
   // read what the dossier alone shows and say so).
   const view = useMemo(
      () =>
         evidence
            ? incomeViewOf(withReads(dossier, docs), evidence, { payPapers: true })
            : evidenceError || !evidenceLoad
              ? incomeViewOf(withReads(dossier, docs), null, { payPapers: true })
              : null,
      [dossier, docs, evidence, evidenceError, evidenceLoad]
   );
   // The profile's income band, and a deposit named payroll on a history too short for a repeating one (landedPay.ts).
   const fullView = useMemo(
      () => (view ? withPayslipLanding(withPayrollLanding(withProfileBand(view, dossier.user.monthly_income), docs ?? []), docs ?? []) : null),
      [view, docs, dossier.user.monthly_income]
   );
   const messenger = useMemo(
      () =>
         files
            ? sortMessengerFiles(
                 files,
                 // Only documents made from Messenger files can be the read of a Messenger picture.
                 (docs ? docs.filter((d) => sourceOf(d.files) !== 'website') : dossier.income_docs).map((d) => d.created_at)
              )
            : null,
      [files, docs, dossier.income_docs]
   );

   return (
      <>
         <ProofOfIncomeView
            docs={docs}
            docsError={docsError}
            dossierDocs={dossier.income_docs}
            evidenceError={evidenceError}
            loans={dossier.loans}
            messenger={messenger}
            statements={evidence?.statements ?? []}
            view={docs || docsError ? fullView : null}
         />
         {filesFailed ? <p className="text-sm text-red-300">Could not load their Messenger pictures.</p> : null}
         {messenger ? <OtherMessengerSection items={messenger.other} summary={messenger.otherSummary} /> : null}
      </>
   );
}
