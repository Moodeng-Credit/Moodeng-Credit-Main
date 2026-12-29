'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { sharedIncomeDocs } from '@/app/admin/sharedLoads';
import { evidenceFileUrl, type EvidenceLoad, loadEvidence } from '@/app/admin/user/evidenceApi';
import {
   type EvidenceDossierPart,
   idNameOf,
   onFileLine,
   profileBand,
   profileMonthly,
   toClaimsInput,
   withReads
} from '@/app/admin/user/evidenceInput';
import { buildClaims, type Claim, type ClaimStatus, FOLLOWUP_KEY } from '@/lib/evidence/claims';
import { pesos } from '@/lib/evidence/docMeaning';
import { CLAIM_STATUS_LABEL } from '@/lib/evidence/labels';
import {
   claimLabel,
   DEDUCTION_KIND_LABEL,
   type DeductionKind,
   evidenceReading,
   incomeParts,
   modelsByPath,
   parseScanFacts,
   pathsOf,
   type ScanRow,
   typeLabel,
   under4Months
} from '@/lib/evidence/teamView';

import { othersScan } from '../../../../supabase/functions/_shared/notAddingUp';

// "Evidence" on /admin/user/:id (evidence spec phase 5). Team only: one row per claim from the claims record
// (src/lib/evidence/claims.ts): status, what they said, the papers on file (10-minute links), what each reader read,
// and flags. Under it the income line and its four parts, then a copy of what the reader saw per document (collapsed).
// Everything worked out is code (src/lib/evidence/teamView.ts), never an AI. Shows only once it is on screen (using the
// read the page started for the borrower scorecard when given one), and never holds up the rest of the page. The Truth funnel above it stays as it is.

const CHIP: Record<ClaimStatus, string> = {
   checked: 'bg-emerald-900/60 text-emerald-200',
   shown: 'bg-amber-900/60 text-amber-200',
   said: 'bg-[#34234f] text-[#cfc6dd]',
   off: 'bg-red-900/60 text-red-200',
   none: 'bg-[#2a1453] text-[#a89bb8]'
};
const BAR: Record<ClaimStatus, string> = {
   checked: 'bg-emerald-500',
   shown: 'bg-amber-400',
   said: 'bg-[#6b55f7]',
   off: 'bg-red-500',
   none: 'bg-[#2a1453]'
};
const ORIGIN: Record<string, string> = {
   intake_card: 'sign-up upload',
   statement: 'statement step',
   prescreen_grade: 'pre-screening',
   income_doc: 'income document',
   proof_request: 'proof request'
};
const day = (iso: string) =>
   new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' });

function FileLinks({ paths, origin }: { paths: string[]; origin?: string | null }) {
   if (!paths.length) return null;
   const open = (p: string) =>
      void evidenceFileUrl(p, origin)
         .then((url) => window.open(url, '_blank', 'noopener,noreferrer'))
         .catch(() => undefined);
   return (
      <span className="inline-flex flex-wrap gap-x-2">
         {paths.map((p, i) => (
            <button className="font-bold text-[#c9a7ff] underline" key={p} onClick={() => open(p)} type="button">
               📎 file {i + 1}
            </button>
         ))}
      </span>
   );
}

function ClaimRow({ c, data, models }: { c: Claim; data: EvidenceLoad; models: Map<string, string> }) {
   const paths = pathsOf(c, data.rows);
   const readers = [...new Set(paths.map((p) => models.get(p)).filter((m): m is string => Boolean(m)))];
   const flagSet = new Set(c.flags);
   const docs = c.sources.filter(
      (s) => s.kind === 'document' || s.kind === 'statement' || s.kind === 'video' || s.kind === 'proof_request'
   );
   // Read-then-ask answers (a debt still being paid is already a note: not listed twice).
   const followups = c.sources.filter((s) => s.kind === 'evidence_row' && FOLLOWUP_KEY.test(s.ref ?? '') && !flagSet.has(s.label));
   const u4 = c.id === 'job_start' ? under4Months(data.rows) : null;
   const notes = [...c.flags];
   if (u4 && u4.paper && !u4.said) notes.push('Under 4 months in this work (paper)');
   return (
      <tr className="border-t border-[#2a1453] align-top">
         <td className="py-2 pr-3 font-bold text-white">{claimLabel(c.id)}</td>
         <td className="py-2 pr-3">
            <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${CHIP[c.status]}`}>
               {CLAIM_STATUS_LABEL[c.status] ?? c.status}
            </span>
         </td>
         <td className="space-y-0.5 py-2 pr-3 text-sm text-white">
            {c.said ? <p>Said: “{c.said}”</p> : null}
            {c.sources
               .filter((s) => s.kind === 'identity')
               .map((s) => (
                  <p key={s.label}>{s.label}</p>
               ))}
            {c.reads.map((r) => (
               <p key={`${r.by}:${r.summary}`}>
                  <span className="text-[#a89bb8]">{r.by}:</span> {r.summary}
               </p>
            ))}
            {followups.map((s) => (
               <p key={s.ref ?? s.label}>↳ {s.label}</p>
            ))}
            {docs.length || paths.length ? (
               <p className="text-[#a89bb8]">
                  {docs.map((s) => (s.kind === 'document' ? typeLabel(s.label.replace(/ /g, '_')) : s.label)).join(' · ')}
                  {docs.length && paths.length ? ' · ' : null}
                  <FileLinks paths={paths} />
                  {readers.length ? ` · read by ${readers.join(', ')}` : null}
               </p>
            ) : null}
            {!c.said &&
            !c.sources.some((s) => s.kind === 'identity') &&
            !c.reads.length &&
            !followups.length &&
            !docs.length &&
            !paths.length ? (
               <p className="text-[#6f6385]">—</p>
            ) : null}
         </td>
         <td className="space-y-0.5 py-2 text-sm">
            {notes.map((f) => (
               <p
                  className={
                     /Under 4 months|Doesn|papers show|wrong|Betting|worried/i.test(f) ? 'font-bold text-red-300' : 'text-[#cfc6dd]'
                  }
                  key={f}
               >
                  {f}
               </p>
            ))}
         </td>
      </tr>
   );
}

function Strength({ claims }: { claims: Claim[] }) {
   const r = evidenceReading(claims);
   return (
      <div className="min-w-[220px]" title="Team only. How much is on file, not a risk read.">
         <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
            {r.segments.map((s) => (
               <span className={`flex-1 ${BAR[s.status]}`} key={s.id} title={`${claimLabel(s.id)}: ${CLAIM_STATUS_LABEL[s.status]}`} />
            ))}
         </div>
         <p className="mt-1 text-right text-xs font-bold text-[#a89bb8]">{r.label}</p>
      </div>
   );
}

function ScanCopy({ s }: { s: ScanRow }) {
   const f = parseScanFacts(s.facts);
   const byKind = (k: DeductionKind) => f.payslip?.deductions.filter((d) => d.kind === k) ?? [];
   const empty = !f.top_in.length && !f.cash_in.length && !f.senders.length && !f.payslip && !f.sss;
   return (
      <li className="rounded-2xl border border-[#2a1453] p-3 text-sm">
         <p className="font-bold text-white">
            {typeLabel(s.doc_type)}
            <span className="font-normal text-[#a89bb8]">
               {' '}
               · {ORIGIN[s.origin] ?? s.origin}
               {s.slot ? ` (${s.slot})` : ''} · {day(s.created_at)}
               {s.model ? ` · read by ${s.model}` : ''}
               {s.readable === false ? ' · could not read' : ''}
            </span>{' '}
            <FileLinks origin={s.origin} paths={s.paths ?? []} />
         </p>
         <details className="mt-1">
            <summary className="cursor-pointer text-xs font-bold text-[#c9a7ff]">What the reader saw</summary>
            {empty ? <p className="mt-1 text-[#6f6385]">Nothing worked out from this read.</p> : null}
            <div className="mt-2 space-y-2 text-[#cfc6dd]">
               {f.top_in.length ? (
                  <div>
                     <p className="text-[13px] font-semibold text-[#a89bb8]">Top money in</p>
                     {f.top_in.map((t) => (
                        <p key={`${t.php}:${t.date}:${t.text}`}>
                           {pesos(t.php)} {t.date ? `on ${t.date}` : ''} {t.sender ? `from ${t.sender}` : `(${t.text || 'no sender'})`}
                        </p>
                     ))}
                  </div>
               ) : null}
               {f.senders.length ? (
                  <div>
                     <p className="text-[13px] font-semibold text-[#a89bb8]">
                        Senders{f.pay_sender ? ` · looks like the payer: ${f.pay_sender}` : ''}
                     </p>
                     {f.senders.map((x) => (
                        <p key={x.sender}>
                           {x.sender}: {pesos(x.total_php)} in {x.count} line{x.count === 1 ? '' : 's'}
                           {x.months.length ? ` (${x.months.join(', ')})` : ''}
                        </p>
                     ))}
                  </div>
               ) : null}
               {f.cash_in.length ? (
                  <div>
                     <p className="text-[13px] font-semibold text-[#a89bb8]">Cash put in by them</p>
                     {f.cash_in.map((t) => (
                        <p key={`${t.php}:${t.date}:${t.text}`}>
                           {pesos(t.php)} {t.date ? `on ${t.date}` : ''} {t.via ? `at ${t.via}` : ''}
                        </p>
                     ))}
                  </div>
               ) : null}
               {f.payslip ? (
                  <div>
                     <p className="text-[13px] font-semibold text-[#a89bb8]">Payslip</p>
                     <p>
                        {[
                           f.payslip.employer,
                           f.payslip.period_start && f.payslip.period_end ? `${f.payslip.period_start} to ${f.payslip.period_end}` : null,
                           f.payslip.gross_pay != null ? `gross ${pesos(f.payslip.gross_pay)}` : null,
                           f.payslip.net_pay != null ? `net ${pesos(f.payslip.net_pay)}` : null,
                           ...f.payslip.one_time_pay.map((l) => `with ${l.label} ${pesos(l.amount)} (not a normal month)`),
                           f.payslip.hire_date ? `hired ${f.payslip.hire_date}` : null,
                           f.payslip.ytd_gross != null ? `year to date ${pesos(f.payslip.ytd_gross)}` : null
                        ]
                           .filter(Boolean)
                           .join(' · ')}
                     </p>
                     {(['loan_advance', 'tax_contribution', 'other'] as const).map((k) =>
                        byKind(k).length ? (
                           <p key={k}>
                              <span className="text-[#a89bb8]">{DEDUCTION_KIND_LABEL[k]}:</span>{' '}
                              {byKind(k)
                                 .map((d) => `${d.label} ${pesos(d.amount)}`)
                                 .join(' · ')}
                           </p>
                        ) : null
                     )}
                  </div>
               ) : null}
               {f.sss ? (
                  <p>
                     SSS: {f.sss.months} month{f.sss.months === 1 ? '' : 's'}
                     {f.sss.employer ? ` from ${f.sss.employer}` : ''}
                     {f.sss.first && f.sss.last ? ` (${f.sss.first} to ${f.sss.last})` : ''}
                  </p>
               ) : null}
            </div>
         </details>
      </li>
   );
}

/** `theirs`: the same record without photos of papers in somebody else's name, for what their pay is. */
function Body({ d, data, theirs }: { d: EvidenceDossierPart; data: EvidenceLoad; theirs: EvidenceLoad }) {
   const claims = useMemo(() => buildClaims({ ...toClaimsInput(d, data), now: data.loadedAt ?? null }), [d, data]);
   const models = useMemo(() => modelsByPath(data.scans), [data.scans]);
   const income = useMemo(() => {
      // A pay paper found in a history send fills "a paper that says the pay" here too; the claims above stay without it.
      const input = toClaimsInput(d, data, { payPapers: true });
      return incomeParts({
         answers: input.answers,
         reads: input.reads,
         scans: theirs.scans,
         incomeDocs: input.incomeDocs,
         statements: data.statements,
         profileMonthly: profileMonthly(d),
         profileBand: profileBand(d)
      });
   }, [d, data, theirs]);
   // A claim that does not apply and has nothing on file is left out of the table.
   const shown = claims.filter((c) => c.counts || c.status !== 'none' || c.flags.length || c.reads.length);
   return (
      <>
         <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <h2 className="text-lg font-bold text-white">Evidence</h2>
            <Strength claims={claims} />
         </div>
         <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
               <thead>
                  <tr className="text-[13px] font-semibold text-[#a89bb8]">
                     <th className="w-40 pb-2 pr-3">Claim</th>
                     <th className="w-28 pb-2 pr-3">Status</th>
                     <th className="pb-2 pr-3">What we have</th>
                     <th className="w-[30%] pb-2">Notes for the team</th>
                  </tr>
               </thead>
               <tbody>
                  {shown.map((c) => (
                     <ClaimRow c={c} data={data} key={c.id} models={models} />
                  ))}
               </tbody>
            </table>
         </div>
         <div className="mt-4 rounded-2xl border border-[#2a1453] bg-[#120429] p-4">
            <p className="text-sm font-bold text-white">{income.line}</p>
            <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
               {income.parts.map((p) => (
                  <li className={p.ok ? 'text-emerald-300' : 'text-amber-300'} key={p.key}>
                     {p.ok ? '✓' : '○'} <span className="font-bold">{p.label}:</span> <span className="text-[#cfc6dd]">{p.text}</span>
                  </li>
               ))}
            </ul>
         </div>
         {data.scans.length ? (
            <div className="mt-4">
               <p className="mb-2 text-[13px] font-semibold text-[#a89bb8]">Document copies</p>
               <ul className="space-y-2">
                  {data.scans.map((s) => (
                     <ScanCopy key={s.id} s={s} />
                  ))}
               </ul>
            </div>
         ) : null}
      </>
   );
}

export default function EvidenceSection({
   userId,
   dossier,
   evidenceLoad
}: {
   userId: string;
   dossier: EvidenceDossierPart;
   /** A read the page already started (shared with the borrower scorecard): used instead of a second one. */
   evidenceLoad?: Promise<EvidenceLoad>;
}) {
   const ref = useRef<HTMLElement | null>(null);
   const [visible, setVisible] = useState(false);
   const [data, setData] = useState<EvidenceLoad | null>(null);
   // What only the income_documents rows carry: each paper's currency and its pay lines.
   const [docs, setDocs] = useState<Awaited<ReturnType<typeof sharedIncomeDocs>> | null>(null);
   const [docsFailed, setDocsFailed] = useState(false);
   const [error, setError] = useState<string | null>(null);

   const hasDocs = dossier.income_docs.length > 0;

   // Load only once the section is on screen.
   useEffect(() => {
      const el = ref.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
         setVisible(true);
         return;
      }
      const io = new IntersectionObserver((entries) => {
         if (entries.some((e) => e.isIntersecting)) {
            setVisible(true);
            io.disconnect();
         }
      });
      io.observe(el);
      return () => io.disconnect();
   }, []);

   useEffect(() => {
      if (!visible) return;
      let live = true;
      setError(null);
      (evidenceLoad ?? loadEvidence(userId))
         .then((x) => live && setData(x))
         .catch((err: unknown) => live && setError(err instanceof Error ? err.message : 'Could not load the evidence.'));
      return () => {
         live = false;
      };
   }, [userId, visible, evidenceLoad]);
   // Started with the page, not on screen, so it joins the read the scorecard already has running.
   useEffect(() => {
      let live = true;
      setDocs(null);
      setDocsFailed(false);
      if (hasDocs)
         sharedIncomeDocs(userId)
            .then((rows) => live && setDocs(rows))
            .catch(() => live && setDocsFailed(true));
      return () => {
         live = false;
      };
   }, [userId, hasDocs, evidenceLoad]);
   const d = useMemo(() => withReads(dossier, docs), [dossier, docs]);
   // A photo of a paper in somebody else's name says nothing about their pay.
   const theirs = useMemo(() => {
      const idName = idNameOf(dossier);
      return data && idName ? { ...data, scans: data.scans.filter((s) => !othersScan(s, docs, idName)) } : data;
   }, [data, docs, dossier]);

   // Everyone before the evidence switches has no record: one quiet line with what is on file, not an empty table.
   const empty = data !== null && data.rows.length === 0 && data.scans.length === 0;
   const onFile = empty && data ? onFileLine(dossier, data) : null;
   return (
      <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5" id="evidence" ref={ref}>
         {error ? (
            <p className="text-sm text-[#a89bb8]">
               <span className="font-bold text-white">Evidence</span> · could not load ({error})
            </p>
         ) : data === null ? (
            <p className="text-sm text-[#a89bb8]">
               <span className="font-bold text-white">Evidence</span> · {visible ? 'Loading…' : ' '}
            </p>
         ) : empty ? (
            <p className="text-sm text-[#6f6385]">
               <span className="font-bold text-white">Evidence</span> ·{' '}
               {onFile ? `No claims recorded. On file: ${onFile}.` : 'No evidence record yet'}
            </p>
         ) : (
            <>
               {docsFailed ? (
                  <p className="mb-2 text-xs text-amber-300">The income documents did not load: an amount may be in another currency.</p>
               ) : null}
               <Body d={d} data={data} theirs={theirs ?? data} />
            </>
         )}
      </section>
   );
}
