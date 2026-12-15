import { useState } from 'react';
import type { ReactNode } from 'react';

import { Wallet } from 'lucide-react';

import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';
import {
   aiSplitOf,
   bkkShort,
   docTitle,
   factsOf,
   type Help,
   type HelpLevel,
   helpOf,
   type LandedPay,
   paperLines,
   readRightIn,
   ROLE_TAG,
   roleTag,
   slipLine,
   sourceOf,
   type StatementCardModel,
   withoutMisread,
   worryFlags
} from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import Thumbs, { openIncomeFile } from '@/app/admin/user/proofOfIncome/Thumbs';
import { aiAskOf, contactOf, loanForSend, type ProofLoan } from '@/app/admin/user/proofSends';
import { usd } from '@/app/admin/user/userDossierModel';
import { docMeaningOf, type DocRole } from '@/lib/evidence/docMeaning';

// One card per proof they sent (ProofOfIncomeSection.tsx): what it is, what it does for income proof, how helpful it
// is, and why, with everything else (full AI read, every flag, its question, whether they heard back) behind "More".

const bkkDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' });

const SEG: Record<HelpLevel, string> = {
   strong: 'bg-emerald-500',
   some: 'bg-amber-400',
   little: 'bg-red-500',
   unusable: '',
   reading: '',
   old: '',
   paper: ''
};
const WORD: Record<HelpLevel, string> = {
   strong: 'text-emerald-300',
   some: 'text-amber-300',
   little: 'text-red-300',
   unusable: 'text-[#a89bb8]',
   reading: 'text-[#a89bb8]',
   old: 'text-[#a89bb8]',
   paper: 'text-[#a89bb8]'
};
const ROLE_CHIP: Record<DocRole, string> = {
   says: 'bg-[#34234f] text-[#d9c9f5]',
   lands: 'bg-sky-900/60 text-sky-200',
   record: 'bg-[#2a1453] text-[#a89bb8]',
   none: 'bg-[#2a1453] text-[#a89bb8]'
};
const CONTACT_TONE = { good: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-red-300', default: 'text-[#a89bb8]' } as const;
const HELP_TIP = 'How far this paper goes toward proving the income, 0 to 100.';
const OLD_TIP =
   'Scored before 12 Dec 2026, on an older scale that mixed proof with lending risk. It does not say how helpful the paper is.';

export function HelpMeter({ help, tip = HELP_TIP }: { help: Help; tip?: string }) {
   return (
      <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end" title={help.level === 'old' ? OLD_TIP : tip}>
         <span className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">
            {help.level === 'old' ? 'AI score' : 'How helpful'}
         </span>
         <div className="flex items-center gap-2">
            <span aria-hidden="true" className="flex gap-1">
               {[1, 2, 3].map((i) => (
                  <span key={i} className={`h-2 w-6 rounded-full ${i <= help.filled ? SEG[help.level] : 'bg-[#6f6385]/30'}`} />
               ))}
            </span>
            <span className={`text-sm font-black ${WORD[help.level]}`}>{help.word}</span>
            {help.score != null ? <span className="text-xs font-bold text-[#a89bb8]">{help.score}</span> : null}
         </div>
      </div>
   );
}

function Chip({ className, children }: { className: string; children: ReactNode }) {
   return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-black ${className}`}>{children}</span>;
}

/** The shared frame: picture column, then title row (title, tags, meter), then the body. */
function CardFrame({
   side,
   title,
   tags,
   meter,
   children
}: {
   side: ReactNode;
   title: string;
   tags: ReactNode;
   meter: ReactNode;
   children: ReactNode;
}) {
   return (
      <article className="flex flex-col gap-4 rounded-2xl border border-[#2a1453] bg-[#14062b] p-4 sm:flex-row">
         {/* One fixed-width picture column, so every card's title lines up. */}
         <div className="shrink-0 sm:w-[10.5rem]">{side}</div>
         <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
               <div className="min-w-0 space-y-1.5">
                  <h3 className="text-base font-black leading-tight text-white">{title}</h3>
                  <div className="flex flex-wrap gap-1.5">{tags}</div>
               </div>
               {meter}
            </div>
            {children}
         </div>
      </article>
   );
}

export function DocCard({
   doc,
   again,
   metrics,
   loans,
   all,
   landed
}: {
   doc: AdminIncomeDocument;
   again: AdminIncomeDocument[];
   metrics: Record<string, unknown> | null;
   loans: ProofLoan[];
   /** Their other sends: a payslip read wrong here may have been read right in another one. */
   all: AdminIncomeDocument[];
   /** Payslip pay found landing in their histories (landedPays). */
   landed: LandedPay[];
}) {
   const [open, setOpen] = useState(false);
   const help = helpOf(doc, metrics);
   const role = roleTag(doc, metrics);
   // Read wrong here and right in another send: what was said about the wrong number is not shown.
   const right = readRightIn(doc, all);
   const ai = right ? null : aiSplitOf(doc);
   const flags = right ? withoutMisread(doc, worryFlags(doc, landed)) : worryFlags(doc, landed);
   const ask = right ? null : aiAskOf(doc);
   const contact = contactOf(doc);
   const loan = loanForSend(doc, loans);
   const source = sourceOf(doc.files);
   const meaning = doc.doc_type ? docMeaningOf(doc.doc_type) : null;
   const facts = [...(right ? [] : factsOf(doc, metrics)), `sent ${bkkShort(doc.created_at)}`, ...(source ? [`on ${source}`] : [])];
   // A pay paper found among the pages of this (history) send: shown, and a second "Says the pay" chip when usable.
   // A pay paper sent alone (the send IS the paper): its own title, "Says the pay" and "No score".
   const papers = paperLines(metrics, role?.role === 'says' && doc.doc_type === 'other');
   const slip = slipLine(doc, metrics);
   const paperSays = (papers.some((p) => p.usable) || slip !== null) && role?.role !== 'says';

   return (
      <CardFrame
         side={<Thumbs files={doc.files} />}
         title={docTitle(doc, metrics)}
         tags={
            <>
               {role ? <Chip className={ROLE_CHIP[role.role]}>{role.text}</Chip> : null}
               {paperSays ? <Chip className={ROLE_CHIP.says}>{ROLE_TAG.says}</Chip> : null}
               {doc.decision ? (
                  <Chip className={doc.decision === 'approved' ? 'bg-emerald-900/60 text-emerald-200' : 'bg-red-900/60 text-red-200'}>
                     Team {doc.decision}
                  </Chip>
               ) : null}
            </>
         }
         meter={<HelpMeter help={help} />}
      >
         <p className="text-sm text-[#c9c2d6]">{facts.join(' · ')}</p>
         {slip ? <p className="text-sm font-bold text-[#d9c9f5]">{slip}</p> : null}
         {papers.map((p) => (
            <p key={p.text} className={p.usable ? 'text-sm font-bold text-[#d9c9f5]' : 'text-sm text-[#a89bb8]'}>
               {p.text}
            </p>
         ))}
         {help.reason ? <p className="text-sm font-bold text-[#c9c2d6]">Why not: {help.reason}.</p> : null}
         {loan || again.length ? (
            <p className="text-xs text-[#a89bb8]">
               {loan
                  ? `Sent for the ${usd(loan.loan.amount)} request of ${bkkDay(loan.loan.created_at)}${loan.loan.loan_status === 'Requested' ? ' (still waiting)' : ''}`
                  : null}
               {loan && again.length ? ' · ' : null}
               {again.length ? `Sent again ${again.map((a) => bkkShort(a.created_at)).join(', ')} (same file, not read again)` : null}
            </p>
         ) : null}
         {right ? (
            <p className="text-sm text-[#a89bb8]">
               The AI misread a number on this one. The same payslip sent {bkkShort(right.created_at)} was read right and adds up: use that one.
            </p>
         ) : null}
         {ai || flags.length ? (
            <div className="space-y-1 text-sm text-[#c9c2d6]">
               {ai ? (
                  <p className={open ? '' : 'line-clamp-2'}>
                     <span className="mr-1.5 rounded-md bg-[#2a1453] px-1.5 py-0.5 text-[11px] font-black text-[#d9c9f5]">
                        AI{ai.tag ? `: ${ai.tag}` : ''}
                     </span>
                     {ai.first}
                  </p>
               ) : null}
               {flags.slice(0, open ? flags.length : 1).map((f) => (
                  <p key={f.code} className={open ? '' : 'line-clamp-1'}>
                     {f.severity === 'red' ? '🔴' : '🟠'} {f.detail}
                  </p>
               ))}
            </div>
         ) : null}
         {open ? (
            <div className="space-y-3 rounded-xl border border-[#2a1453] p-3 text-sm text-[#c9c2d6]">
               {ai?.rest ? <p>{ai.rest}</p> : null}
               {ask && !doc.questions?.length ? <p className="text-[#a89bb8]">❓ The AI wanted to ask: {ask}</p> : null}
               <p className={`font-black ${CONTACT_TONE[contact.tone]}`}>💬 {contact.text}</p>
               {meaning && (meaning.shows.length || meaning.not_shown.length) ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                     <div>
                        <p className="text-[11px] font-black uppercase tracking-wide text-emerald-300">A {meaning.label} shows</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                           {meaning.shows.map((s) => (
                              <li key={s}>{s}</li>
                           ))}
                        </ul>
                     </div>
                     {meaning.not_shown.length ? (
                        <div>
                           <p className="text-[11px] font-black uppercase tracking-wide text-amber-300">It does not show</p>
                           <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                              {meaning.not_shown.map((s) => (
                                 <li key={s}>{s}</li>
                              ))}
                           </ul>
                        </div>
                     ) : null}
                  </div>
               ) : null}
            </div>
         ) : null}
         <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
            <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-black text-[#b69cff]" aria-expanded={open}>
               {open ? 'Less ▴' : 'More ▾'}
            </button>
            <a href={`#income-doc-${doc.id}`} className="text-xs font-black text-[#b69cff] underline">
               Full read ↓
            </a>
         </div>
      </CardFrame>
   );
}

/** One file of a history. */
function OpenFile({ path, label }: { path: string; label: string }) {
   const [failed, setFailed] = useState(false);
   const open = () =>
      openIncomeFile(path)
         .then(() => setFailed(false))
         .catch(() => setFailed(true));
   return (
      <button type="button" onClick={() => void open()} className="rounded-xl bg-[#34234f] px-3 py-1.5 text-sm font-black text-white">
         {failed ? 'Could not open. Try again' : label}
      </button>
   );
}

export function StatementCard({ s }: { s: StatementCardModel }) {
   const tip = 'A statement counts as strong when it covers a full month (28 days or more).';
   return (
      <CardFrame
         side={
            s.files.length ? (
               <Thumbs files={s.files} />
            ) : (
               <span className="grid h-24 w-20 shrink-0 place-items-center rounded-xl border border-[#2a1453] bg-black/30 text-[#a89bb8]">
                  <Wallet aria-hidden="true" className="h-7 w-7" />
               </span>
            )
         }
         title={s.title}
         tags={<Chip className={ROLE_CHIP.lands}>Shows money landing</Chip>}
         meter={<HelpMeter help={s.help} tip={tip} />}
      >
         <p className="text-sm text-[#c9c2d6]">
            {[...s.facts, ...(s.at ? [`sent ${bkkShort(s.at)}`] : []), 'from the statement step'].join(' · ')}
         </p>
         {s.help.reason ? <p className="text-sm font-bold text-[#c9c2d6]">Why not stronger: {s.help.reason}.</p> : null}
         {s.files.length ? (
            <div className="flex flex-wrap gap-2 pt-0.5">
               {s.files.map((f) => (
                  <OpenFile key={f.path} path={f.path} label={f.label} />
               ))}
            </div>
         ) : null}
         {s.lock ? <p className="text-sm font-bold text-[#d9c9f5]">{s.lock}</p> : null}
      </CardFrame>
   );
}
