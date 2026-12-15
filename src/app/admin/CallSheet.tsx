'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Link } from 'react-router-dom';

import { type AdminCallApprovalRow, recheckAdminCallForm, rejectAdminUser, sendAdminCallFacebookSteps } from '@/app/admin/adminSupabase';
import CallBriefCard from '@/app/admin/CallBrief';
import { FaceStrip, useCallFaces } from '@/app/admin/CallFaces';
import { type CheckField, currentVerdict, type FormCheck, tallyCheck } from '@/app/admin/callFormCheck';
import {
   type BotAnswers,
   type CallScreening,
   type CallSheetProfile,
   type CallTranscript,
   CASH_VIDEOS,
   EXCHANGES,
   influencerFor,
   INFLUENCERS,
   linkReferral,
   loadBotAnswers,
   loadCallSheet,
   loadCallTranscript,
   loadLoanCap,
   type LoanCap,
   prefillAnswers,
   removeLoanCap,
   saveCallScreening,
   saveLoanCap,
   type ScreeningAnswers
} from '@/app/admin/callSheetData';
import IndonesiaContactCard from '@/app/admin/IndonesiaContactCard';
import CallFollowupsPanel from '@/app/admin/CallFollowupsPanel';
import CallSentBack from '@/app/admin/CallSentBack';
import TruthFunnel from '@/app/admin/TruthFunnel';
import VideoAnswersBlock from '@/app/admin/VideoAnswersBlock';
import ProofHistory from '@/app/admin/ProofHistory';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';
import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import { AMBITION_LABEL, JOB_TIME_LABEL } from '@/app/admin/scorecard/scorecardModel';
import SocialHandlesLine from '@/app/admin/SocialHandlesLine';
import { JOB_START_BANDS, type JobStartBand } from '@/lib/evidence/claims';

// Admin → Call approvals → Call sheet: everything the host needs on a borrower's onboarding call in
// one place — who they are (bio, checks, loans), the screening questions to fill in while talking
// (the old Fillout "Screening Questions" form, now saved to the borrower), and the host's notes. The
// Showed up / No-show buttons stay on the call row.

const money = (n: number) => `$${n.toFixed(n % 1 ? 2 : 0)}`;
const label = (v: string | null | undefined) => (v ? v.replace(/_/g, ' ') : '—');
const income = (v: string | null) => (v ? (v.endsWith('_plus') ? `$${v.replace('_plus', '+')}` : `$${v.replace('_', '–')}`) : '—');
const AUTOSAVE_MS = 1200;

// Tally-style building blocks, compact so the whole sheet fits on one screen: a numbered question with an
// inline hint, a soft input, a lettered choice row.
function Question({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
   return (
      <section>
         <p className="text-[14px] font-semibold leading-[18px] text-[#1f1f1f]">
            <span className="mr-1.5 text-[12px] font-medium text-[#6b55f7]">{n} →</span>
            {title}
            {hint ? <span className="ml-1.5 font-normal text-[#9a9a9a]">{hint}</span> : null}
         </p>
         <div className="mt-1">{children}</div>
      </section>
   );
}

// The sheet's layout pieces: a numbered step of the call (right side), and the reference cards (left side).
function Step({
   n,
   title,
   hint,
   strong,
   children
}: {
   n: number;
   title: string;
   hint?: string;
   strong?: boolean;
   children: React.ReactNode;
}) {
   return (
      <section className={`rounded-2xl border bg-white p-4 shadow-sm ${strong ? 'border-[#6b55f7]' : 'border-[#ececec]'}`}>
         <h2 className="mb-3 flex flex-wrap items-center gap-2 text-[16px] font-bold leading-tight">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#6b55f7] text-[12px] font-bold text-white">{n}</span>
            {title}
            {hint ? <span className="text-[12px] font-normal text-[#9a9a9a]">{hint}</span> : null}
         </h2>
         {children}
      </section>
   );
}

function Pane({ title, children }: { title: string; children: React.ReactNode }) {
   return (
      <section className="rounded-2xl border border-[#ececec] bg-white p-3 shadow-sm">
         <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#9a9a9a]">{title}</h2>
         {children}
      </section>
   );
}

// A reference card that opens on a tap, so the left side stays short.
function Fold({ title, startOpen, children }: { title: string; startOpen?: boolean; children: React.ReactNode }) {
   return (
      <details className="group rounded-2xl border border-[#ececec] bg-white shadow-sm" open={startOpen}>
         <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[13px] font-bold text-[#37352f]">
            {title}
            <span className="text-[#9a9a9a] group-open:rotate-180">▾</span>
         </summary>
         <div className="border-t border-[#f0f0f0] p-3">{children}</div>
      </details>
   );
}

const inputClass =
   'w-full rounded-md border border-[#e3e3e3] bg-white px-2.5 py-1.5 text-[14px] text-[#1f1f1f] placeholder:text-[#b3b3b3] focus:border-[#6b55f7] focus:outline-none focus:ring-2 focus:ring-[#6b55f7]/20';

function Choice({
   letter,
   selected,
   onClick,
   children
}: {
   letter: string;
   selected: boolean;
   onClick: () => void;
   children: React.ReactNode;
}) {
   return (
      <button
         aria-pressed={selected}
         className={`flex w-full items-start gap-2 rounded-md border px-2 py-1.5 text-left text-[13px] leading-[17px] transition ${
            selected ? 'border-[#6b55f7] bg-[#f4f1ff] text-[#1f1f1f]' : 'border-[#e3e3e3] bg-white text-[#37352f] hover:bg-[#fafafa]'
         }`}
         onClick={onClick}
         type="button"
      >
         <span
            className={`grid size-[18px] shrink-0 place-items-center rounded border text-[10px] font-semibold ${
               selected ? 'border-[#6b55f7] bg-[#6b55f7] text-white' : 'border-[#d4d4d4] text-[#7a7a7a]'
            }`}
         >
            {selected ? '✓' : letter}
         </span>
         <span className="min-w-0 flex-1">{children}</span>
      </button>
   );
}

const RISK_TONE: Record<string, string> = {
   low: 'bg-[#e7f6ec] text-[#1f7a3d]',
   medium: 'bg-[#fff4e0] text-[#9a5b00]',
   high: 'bg-[#fde8e8] text-[#b42318]'
};

function TranscriptBlock({ transcript }: { transcript: CallTranscript | null }) {
   if (!transcript) {
      return (
         <section className="rounded-xl border border-dashed border-[#e3e3e3] p-5 text-[15px] text-[#7a7a7a]">
            <b className="text-[#1f1f1f]">Call transcript & AI risk summary</b> — appears here a few minutes after a recorded Zoom call
            ends.
         </section>
      );
   }
   const s = transcript.summary;
   const list = (title: string, items?: string[]) =>
      items?.length ? (
         <div>
            <p className="font-semibold text-[#1f1f1f]">{title}</p>
            <ul className="ml-5 list-disc">
               {items.map((item) => (
                  <li key={item}>{item}</li>
               ))}
            </ul>
         </div>
      ) : null;
   return (
      <section className="space-y-3 rounded-xl border border-[#e3e3e3] bg-white p-5 text-[15px] text-[#37352f]">
         <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[18px] font-semibold text-[#1f1f1f]">AI risk summary</h3>
            {transcript.riskLevel ? (
               <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold uppercase ${RISK_TONE[transcript.riskLevel]}`}>
                  {transcript.riskLevel} risk
               </span>
            ) : null}
            <span className="text-[13px] text-[#9a9a9a]">a second pair of ears, not a decision</span>
         </div>
         {s ? (
            <>
               {s.summary ? <p className="text-[16px] text-[#1f1f1f]">{s.summary}</p> : null}
               <div className="grid gap-2 sm:grid-cols-2">
                  {s.loan_use ? (
                     <p>
                        <b>Loan use:</b> {s.loan_use}
                     </p>
                  ) : null}
                  {s.repayment_plan ? (
                     <p>
                        <b>Repayment plan:</b> {s.repayment_plan}
                     </p>
                  ) : null}
                  {s.income_and_work ? (
                     <p>
                        <b>Work & income:</b> {s.income_and_work}
                     </p>
                  ) : null}
                  {s.consistency_with_bio ? (
                     <p>
                        <b>Matches their bio?</b> {s.consistency_with_bio}
                     </p>
                  ) : null}
               </div>
               {list('🚩 Red flags', s.red_flags)}
               {list('👍 Positives', s.positives)}
               {list('Ask next time', s.follow_up_questions)}
            </>
         ) : (
            <p className="text-[#9a5b00]">
               {transcript.summaryError ? `Summary failed: ${transcript.summaryError}` : 'Summary is being written…'}
            </p>
         )}
         <details>
            <summary className="cursor-pointer font-semibold text-[#6b55f7]">Full transcript</summary>
            <pre className="mt-2 max-h-[360px] overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#fafafa] p-3 font-sans text-[14px]">
               {transcript.transcript}
            </pre>
         </details>
      </section>
   );
}

// Under each question once the call's transcript is in: what the AI heard on the call next to the host's
// answer (callFormCheck.ts). "Use this" copies the call's answer onto the sheet.
const showValue = (v: FormCheck['fields'][CheckField] extends infer T ? (T extends { ai: infer A } ? A : never) : never) =>
   Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '';

function CheckLine({
   field,
   check,
   answers,
   onUse
}: {
   field: CheckField;
   check: FormCheck | null;
   answers: ScreeningAnswers;
   onUse: () => void;
}) {
   if (!check) return null;
   const fc = check.fields[field];
   const verdict = currentVerdict(field, fc, answers);
   const said = fc ? showValue(fc.ai) : '';
   const quote = fc?.evidence ? `“${fc.evidence}”` : undefined;
   const use = (
      <button className="ml-1.5 font-semibold text-[#6b55f7] underline" onClick={onUse} type="button">
         Use this
      </button>
   );
   const line = (tone: string, children: React.ReactNode) => (
      <p className={`mt-1 text-[12px] leading-[16px] ${tone}`} title={quote}>
         {children}
      </p>
   );
   switch (verdict) {
      case 'match':
         return line('text-[#1f7a3d]', '✓ Matches the call');
      case 'differs':
         return line(
            'text-[#9a5b00]',
            <>
               ⚠ The call says “{said}”{use}
            </>
         );
      case 'ai_only':
         return line(
            'text-[#5b47d6]',
            <>
               ➕ Heard on the call{said ? `: “${said}”` : ''}
               {use}
            </>
         );
      case 'not_in_call':
         return line('font-semibold text-[#b42318]', '⚠ Ticked, but not heard on the call');
      case 'stale':
         return line('text-[#9a9a9a]', 'Changed since the check — press Re-check');
      default:
         return null;
   }
}

function FormCheckBar({
   transcript,
   answers,
   busy,
   onRecheck
}: {
   transcript: CallTranscript | null;
   answers: ScreeningAnswers;
   busy: boolean;
   onRecheck: () => void;
}) {
   if (!transcript) return null;
   const check = transcript.formCheck;
   const recheck = (
      <button
         className="rounded-md border border-[#e3e3e3] bg-white px-2.5 py-1 text-[12px] font-semibold text-[#37352f] disabled:opacity-50"
         disabled={busy}
         onClick={onRecheck}
         type="button"
      >
         {busy ? 'Checking…' : 'Re-check'}
      </button>
   );
   if (!check) {
      return (
         <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-[#e3e3e3] px-3 py-2 text-[13px] text-[#7a7a7a]">
            <span>
               <b className="text-[#1f1f1f]">Call check</b> ·{' '}
               {transcript.formCheckError ? `didn't run: ${transcript.formCheckError}` : 'comparing the form with the call…'}
            </span>
            {recheck}
         </div>
      );
   }
   const t = tallyCheck(check, answers);
   const at = transcript.formCheckedAt
      ? new Date(transcript.formCheckedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
      : null;
   const tone = t.mismatch ? 'border-[#f5c99b] bg-[#fff8ef]' : 'border-[#cdebd7] bg-[#f3fbf6]';
   return (
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-[13px] text-[#37352f] ${tone}`}>
         <b className="text-[#1f1f1f]">{t.mismatch ? `⚠ ${t.mismatch} don't match the call` : '✓ Form matches the call'}</b>
         <span>
            {t.match} match{t.aiOnly ? ` · ${t.aiOnly} heard on the call but blank here` : ''}
            {t.stale ? ` · ${t.stale} changed since the check` : ''}
         </span>
         {check.summary ? <span className="text-[#7a7a7a]">{check.summary}</span> : null}
         <span className="ml-auto text-[12px] text-[#9a9a9a]">{at ? `checked ${at}` : ''}</span>
         {recheck}
      </div>
   );
}

// The Facebook / ID / loans chips moved to the borrower scorecard at the top of this column ("ID and face",
// "Repays on time"). Liveness is not on the card, so its chip stays here.
function ProfileCard({ profile }: { profile: CallSheetProfile }) {
   const latest = profile.loans[0];
   return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-[#f7f7f5] px-3 py-2 text-[13px] text-[#37352f]">
         <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${profile.liveness ? 'bg-[#e7f6ec] text-[#1f7a3d]' : 'bg-[#ececea] text-[#7a7a7a]'}`}
         >
            Liveness {profile.liveness ? '✓' : '—'}
         </span>
         <span>
            <b>Facebook:</b>{' '}
            {profile.facebookName ? (
               <a
                  className="font-semibold text-[#6c5ce7] underline"
                  href={
                     profile.facebookProfileUrl ?? `https://www.facebook.com/search/people/?q=${encodeURIComponent(profile.facebookName)}`
                  }
                  rel="noopener noreferrer"
                  target="_blank"
                  title={profile.facebookProfileUrl ? 'Open their Facebook profile' : 'Search Facebook for this name'}
               >
                  {profile.facebookName}
               </a>
            ) : profile.facebookProfileUrl ? (
               <a className="text-[#6c5ce7] underline" href={profile.facebookProfileUrl} rel="noopener noreferrer" target="_blank">
                  profile
               </a>
            ) : (
               <span className="text-[#9a9a9a]">not connected</span>
            )}
         </span>
         <span>
            <b>Job:</b> {profile.profession ?? '—'} ({label(profile.incomeType)})
         </span>
         <span>
            <b>Income:</b> {income(profile.monthlyIncome)}/mo · exp. {income(profile.monthlyExpenses)}
         </span>
         {profile.gapReasons.length ? (
            <span>
               <b>Gaps:</b> {profile.gapReasons.map(label).join(', ')}
            </span>
         ) : null}
         <span>
            <b>Joined:</b> {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '—'}
            {profile.referralCode ? ` · ref ${profile.referralCode}` : ''}
         </span>
         {latest ? (
            <span className="text-[#5a5a5a]">
               <b className="text-[#37352f]">Latest:</b> {money(latest.amount)} → {money(latest.repay)} ·{' '}
               {latest.status === 'Lent' ? (latest.repayment === 'Paid' ? 'repaid' : 'active') : latest.status.toLowerCase()}
               {latest.reason ? ` · “${latest.reason.slice(0, 70)}”` : ''}
            </span>
         ) : null}
      </div>
   );
}

const FIT: Record<string, { icon: string; className: string }> = {
   good: { icon: '🟢', className: 'bg-[#e7f6ec] text-[#1f7a3d]' },
   talk: { icon: '🟡', className: 'bg-[#fff6db] text-[#8a6100]' },
   review: { icon: '🔴', className: 'bg-[#fde8e8] text-[#b42318]' }
};
const LANG: Record<string, string> = { en: 'English', fil: 'Filipino', id: 'Bahasa Indonesia' };
const when = (iso: string) =>
   new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// What they told the Messenger booking bot before the call: the latest answers (and any held off).
function BotAnswersCard({ records }: { records: BotAnswers[] }) {
   if (!records.length) return null;
   return (
      <section className="space-y-2 rounded-lg border border-[#e3e3e3] bg-white px-3 py-2.5 text-[13px] text-[#37352f]">
         {records.map((r) => (
            <div key={r.id} className="space-y-1.5">
               <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <b className="text-[14px] text-[#1f1f1f]">
                     {r.kind === 'held_off'
                        ? '⏸️ Held off by the Messenger bot'
                        : r.kind === 'stalled'
                          ? '🕓 Stopped partway in the Messenger bot'
                          : '💬 Answers to the Messenger bot'}
                  </b>
                  <span className="text-[#9a9a9a]">
                     {when(r.createdAt)}
                     {r.lang ? ` · in ${LANG[r.lang] ?? r.lang}` : ''}
                     {r.holdingAt ? ` · was holding ${when(r.holdingAt)}` : ''}
                  </span>
                  {r.fitVerdict ? (
                     <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${FIT[r.fitVerdict]?.className ?? ''}`}
                        title="Rules-based note, not a decision"
                     >
                        {FIT[r.fitVerdict]?.icon} Fit: {r.fitVerdict} — {r.fitReason}
                     </span>
                  ) : null}
               </p>
               {r.kind === 'held_off' ? (
                  <p className="text-[#5a5a5a]">
                     Didn&apos;t answer “{r.heldOffQuestion}” twice ({r.heldOffValue}).{' '}
                     {r.items.length ? 'What they answered before that:' : ''}
                  </p>
               ) : r.kind === 'stalled' ? (
                  <p className="text-[#5a5a5a]">
                     Stopped at “{r.heldOffQuestion}” and got one nudge. {r.items.length ? 'What they answered before that:' : ''}
                  </p>
               ) : null}
               {r.items.length ? (
                  <dl className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
                     {r.items.map((it) => (
                        <div key={it.q} className="flex gap-1.5">
                           <dt className="text-[#7a7a7a]">{it.q.replace(/\s*\((just type it|tap the main one)\)\s*$/, '')}</dt>
                           <dd className="font-semibold text-[#1f1f1f]">{it.a}</dd>
                        </div>
                     ))}
                  </dl>
               ) : null}
               {r.checks.map((c) => (
                  <p key={c} className="text-[#8a6100]">
                     ⚠️ {c}
                  </p>
               ))}
            </div>
         ))}
      </section>
   );
}

// Loan cap: a ceiling on top of their normal limit. Asking above it holds the request and alerts the
// team; funding it then needs Override + a reason. Saved on its own (not part of the sheet autosave).
function LoanCapBox({ userId }: { userId: string }) {
   const [cap, setCap] = useState<LoanCap | null | undefined>(undefined);
   const [amount, setAmount] = useState('');
   const [note, setNote] = useState('');
   const [soft, setSoft] = useState(false);
   const [busy, setBusy] = useState(false);
   const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

   useEffect(() => {
      let cancelled = false;
      loadLoanCap(userId)
         .then((c) => {
            if (cancelled) return;
            setCap(c);
            setAmount(c ? String(c.capUsd) : '');
            setNote(c?.note ?? '');
            setSoft(c?.soft ?? false);
         })
         .catch(
            (err) =>
               !cancelled && (setCap(null), setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not load the cap.' }))
         );
      return () => {
         cancelled = true;
      };
   }, [userId]);

   const run = async (work: () => Promise<void>, done: string, next: LoanCap | null) => {
      setBusy(true);
      setMsg(null);
      try {
         await work();
         setCap(next);
         setMsg({ ok: true, text: done });
         return true;
      } catch (err) {
         setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not save the cap.' });
         return false;
      } finally {
         setBusy(false);
      }
   };
   const value = Number(amount);
   const changed = cap ? value !== cap.capUsd || note.trim() !== cap.note || soft !== cap.soft : amount.trim() !== '';

   if (cap === undefined) return <p className="text-[13px] text-[#9b9a97]">Loading…</p>;
   return (
      <div className="space-y-1.5">
         <div className="flex gap-1.5">
            <div className="relative w-[110px] shrink-0">
               <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[14px] text-[#9b9a97]">$</span>
               <input
                  aria-label="Cap in USD"
                  className={`${inputClass} pl-6`}
                  inputMode="decimal"
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder="none"
                  value={amount}
               />
            </div>
            <input
               aria-label="Why capped"
               className={inputClass}
               onChange={(e) => setNote(e.target.value)}
               placeholder="Why (the team sees this)"
               value={note}
            />
         </div>
         <div className="flex gap-1.5">
            <button
               className="h-9 flex-1 rounded-md bg-[#6b55f7] text-[14px] font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
               disabled={busy || !changed || !(value > 0)}
               onClick={() =>
                  void run(() => saveLoanCap(userId, value, note, soft), `${soft ? 'Soft cap' : 'Capped'} at $${value}`, {
                     capUsd: value,
                     note: note.trim(),
                     soft,
                     setAt: new Date().toISOString()
                  })
               }
               type="button"
            >
               {busy ? 'Saving…' : cap ? 'Update cap' : 'Set cap'}
            </button>
            {cap ? (
               <button
                  className="h-9 rounded-md border border-[#e3e3e3] px-3 text-[14px] font-semibold text-[#37352f] hover:bg-[#fafafa] disabled:opacity-40"
                  disabled={busy}
                  onClick={() =>
                     void run(() => removeLoanCap(userId), 'Cap removed', null).then((ok) => ok && (setAmount(''), setNote('')))
                  }
                  type="button"
               >
                  Remove
               </button>
            ) : null}
         </div>
         <label className="flex items-center gap-2 text-[13px] text-[#37352f]">
            <input checked={soft} onChange={(e) => setSoft(e.target.checked)} type="checkbox" />
            Soft: don’t hold or tell them, just alert the team
         </label>
         {msg ? <p className={`text-[13px] ${msg.ok ? 'text-[#0f7b3f]' : 'text-[#b42318]'}`}>{msg.text}</p> : null}
      </div>
   );
}

export default function CallSheet({ row, onClose }: { row: AdminCallApprovalRow; onClose: () => void }) {
   const [profile, setProfile] = useState<CallSheetProfile | null>(null);
   const [screening, setScreening] = useState<CallScreening | null>(null);
   const [answers, setAnswers] = useState<ScreeningAnswers>({});
   const [notes, setNotes] = useState('');
   const [redFlags, setRedFlags] = useState('');
   const [score, setScore] = useState<number | null>(null);
   const [error, setError] = useState('');
   const [status, setStatus] = useState<'idle' | 'dirty' | 'saving' | 'saved'>('idle');
   const [transcript, setTranscript] = useState<CallTranscript | null>(null);
   const [botAnswers, setBotAnswers] = useState<BotAnswers[]>([]);
   const [rechecking, setRechecking] = useState(false);
   const [askingProof, setAskingProof] = useState(false);
   // Done → "Ask them for these?" (call follow-ups: Emma's fixed asks + the host's ask: lines).
   const [followingUp, setFollowingUp] = useState(false);
   const [fbStepsSentAt, setFbStepsSentAt] = useState<string | null>(row.fbStepsSentAt ?? null);
   const [sendingFbSteps, setSendingFbSteps] = useState(false);
   const [rejectNote, setRejectNote] = useState('');
   const [referralMsg, setReferralMsg] = useState<{ ok: boolean; text: string } | null>(null);
   const savingRef = useRef(false);
   const idRef = useRef<string | null>(null);

   useEffect(() => {
      let cancelled = false;
      void loadCallTranscript(row.userId).then((t) => !cancelled && setTranscript(t));
      void loadBotAnswers(row.userId).then((b) => !cancelled && setBotAnswers(b));
      loadCallSheet(row.userId, row.callStartsAt)
         .then(({ profile: p, screening: s }) => {
            if (cancelled) return;
            setProfile(p);
            setScreening(s);
            idRef.current = s.id;
            setAnswers(s.id ? s.answers : prefillAnswers(p));
            setNotes(s.notes);
            setRedFlags(s.redFlags);
            setScore(s.score);
         })
         .catch((err) => !cancelled && setError(err instanceof Error ? err.message : 'Could not load the call sheet.'));
      return () => {
         cancelled = true;
      };
   }, [row.userId, row.callStartsAt]);

   useEffect(() => {
      const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !askingProof && !followingUp && onClose();
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
   }, [onClose, askingProof, followingUp]);

   const touch = () => setStatus('dirty');
   const set = <K extends keyof ScreeningAnswers>(key: K, value: ScreeningAnswers[K]) => {
      setAnswers((a) => ({ ...a, [key]: value }));
      touch();
   };
   // "Referred by": picking Irish or Mahjid links them to that code right away (not on save).
   const pickReferrer = async (value: string) => {
      set('referredBy', value || undefined);
      setReferralMsg(null);
      const influencer = INFLUENCERS.find((i) => i.code === value);
      if (!influencer || influencerFor(profile?.referralCode ?? null) === influencer.code) return;
      try {
         const code = await linkReferral(row.userId, influencer.code);
         setProfile((p) => (p ? { ...p, referralCode: code } : p));
         setReferralMsg({ ok: true, text: `Linked to ${code}. ${influencer.label} gets paid when they repay.` });
      } catch (err) {
         setReferralMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not link the code.' });
      }
   };
   const referredBy = answers.referredBy ?? influencerFor(profile?.referralCode ?? null) ?? '';

   // Ambition is a plain 1-5 note for the scorecard: its own setter, never the lend score's (1 there rejects).
   const pickAmbition = (n: number) => set('ambition', answers.ambition === n ? undefined : n);
   // How long in this job: a plain note for the scorecard, same idea (tap again clears; never rejects, no confirm).
   const pickJobTime = (b: JobStartBand) => set('jobTime', answers.jobTime === b ? undefined : b);

   const toggleExchange = (name: string) =>
      set(
         'exchanges',
         (answers.exchanges ?? []).includes(name)
            ? (answers.exchanges ?? []).filter((x) => x !== name)
            : [...(answers.exchanges ?? []), name]
      );

   const save = useCallback(async () => {
      if (savingRef.current) return;
      savingRef.current = true;
      setStatus('saving');
      setError('');
      try {
         const saved = await saveCallScreening({
            id: idRef.current,
            userId: row.userId,
            callStartsAt: row.callStartsAt,
            answers,
            notes,
            redFlags,
            score
         });
         idRef.current = saved.id;
         setScreening((s) => ({ ...(s as CallScreening), id: saved.id, updatedAt: saved.updatedAt }));
         setStatus((current) => (current === 'saving' ? 'saved' : current));
      } catch (err) {
         setStatus('dirty');
         setError(err instanceof Error ? err.message : 'Could not save.');
      } finally {
         savingRef.current = false;
      }
   }, [row.userId, row.callStartsAt, answers, notes, redFlags, score]);

   // Autosave a moment after the host stops typing, so nothing is lost if they forget to press Done.
   useEffect(() => {
      if (status !== 'dirty') return undefined;
      const timer = window.setTimeout(() => void save(), AUTOSAVE_MS);
      return () => window.clearTimeout(timer);
   }, [status, save]);

   // "Lend to them?" = 1 is a rejection (George, 2026-11-15): one confirm, then the same Reject as
   // Telegram — request closed, rejected message sent, booked call cancelled.
   const pickScore = async (n: number) => {
      if (score === n) return (setScore(null), touch());
      if (n !== 1) return (setScore(n), touch());
      if (!window.confirm('1 = reject. They get the rejected message and can’t book or ask again. Reject them?')) return;
      const before = score;
      setScore(1);
      touch();
      setRejectNote('Rejecting…');
      try {
         const result = await rejectAdminUser(row.userId);
         setRejectNote(result.summary);
         // Not rejected (e.g. already approved): don't leave a 1 on the sheet that didn't happen.
         if (!result.ok) {
            setScore(before);
            touch();
         }
      } catch (err) {
         // The reject didn't go through, so the 1 doesn't stand either.
         setScore(before);
         touch();
         setRejectNote('');
         setError(err instanceof Error ? `Not rejected: ${err.message}` : 'Not rejected — try again.');
      }
   };

   // Save the sheet first so the check compares against what's on screen.
   const recheck = async () => {
      setRechecking(true);
      setError('');
      try {
         if (status === 'dirty') await save();
         const check = await recheckAdminCallForm(row.userId);
         setTranscript((t) => (t ? { ...t, formCheck: check, formCheckedAt: new Date().toISOString(), formCheckError: null } : t));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not re-check the form.');
      } finally {
         setRechecking(false);
      }
   };
   const sendFbSteps = async () => {
      setSendingFbSteps(true);
      setError('');
      try {
         setFbStepsSentAt((await sendAdminCallFacebookSteps(row.userId)).sentAt);
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not send the Facebook steps.');
      } finally {
         setSendingFbSteps(false);
      }
   };
   const formCheck = transcript?.formCheck ?? null;
   const aiText = (field: CheckField) => {
      const v = formCheck?.fields[field]?.ai;
      return typeof v === 'string' ? v : '';
   };
   const checkLine = (field: CheckField) => (
      <CheckLine
         answers={answers}
         check={formCheck}
         field={field}
         onUse={() => {
            if (field === 'exchanges') {
               const ai = formCheck?.fields.exchanges?.ai;
               set('exchanges', [...new Set([...(answers.exchanges ?? []), ...(Array.isArray(ai) ? ai : [])])]);
            } else if (field === 'showedCashInOut' || field === 'informedTerms' || field === 'addedEmma') {
               set(field, true);
            } else {
               set(field, aiText(field));
            }
         }}
      />
   );

   const name = profile?.displayName || profile?.username || row.name;
   const face = useCallFaces([row.userId])[row.userId];
   const sheetUsername = profile?.username || row.username;
   const sheetFacebook = profile?.facebookName || row.facebookName;
   // Title shows every name they go by, so the team can match them to Facebook / Messenger.
   const aliases = [sheetUsername && sheetUsername !== name ? `@${sheetUsername}` : null, sheetFacebook ? `FB: ${sheetFacebook}` : null]
      .filter(Boolean)
      .join(' · ');
   const checks = [
      Boolean(answers.fullName?.trim()),
      Boolean(answers.role?.trim()),
      answers.jobTime != null,
      Boolean(answers.facebookUrl?.trim()),
      Boolean(answers.tiktokUrl?.trim()),
      Boolean(answers.referral?.trim()),
      Boolean(answers.loanUse?.trim()),
      Boolean(answers.exchanges?.length),
      Boolean(answers.showedCashInOut),
      Boolean(answers.informedTerms),
      Boolean(answers.addedEmma),
      answers.ambition != null,
      score !== null
   ];
   const progress = checks.filter(Boolean).length / checks.length;

   const statusText =
      status === 'saving'
         ? 'Saving…'
         : status === 'saved'
           ? 'Saved ✓'
           : status === 'dirty'
             ? 'Editing…'
             : screening?.updatedAt
               ? `Saved ${new Date(screening.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
               : 'Not saved yet';

   return (
      <div aria-modal="true" className="fixed inset-0 z-[80] overflow-y-auto bg-[#f7f6fb] text-[#1f1f1f]" role="dialog">
         {/* Header + progress, pinned. Everything below is laid out to fit one laptop screen. */}
         <div className="sticky top-0 z-10 border-b border-[#f0f0f0] bg-white/95 backdrop-blur">
            <div className="h-1 bg-[#f0f0f0]">
               <div className="h-1 bg-[#6b55f7] transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2">
               <h1 className="min-w-0 truncate text-[18px] font-bold">
                  {/* New tab: leaving the sheet mid-call would lose unsaved notes. */}
                  <Link
                     to={`/admin/user/${row.userId}`}
                     target="_blank"
                     rel="noopener"
                     title="Open everything about this person (new tab)"
                     className="underline decoration-[#8336f0] decoration-2 underline-offset-4"
                  >
                     {name}
                  </Link>
               </h1>
               {aliases ? <span className="min-w-0 truncate text-[14px] font-semibold text-[#37352f]">{aliases}</span> : null}
               <span className="text-[13px] text-[#7a7a7a]">
                  {row.callStartsAt
                     ? new Date(row.callStartsAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
                     : 'No call booked'}
                  {row.host ? ` · with ${row.host}` : ''}
                  {row.attendance ? ` · ${row.attendance}` : ''}
               </span>
               <span className="ml-auto text-[12px] text-[#9a9a9a]">{statusText}</span>
               {row.joinUrl && !row.outcome ? (
                  <a
                     className="rounded-md bg-[#0b5cff] px-2.5 py-1 text-[13px] font-semibold text-white no-underline"
                     href={row.joinUrl}
                     rel="noreferrer"
                     target="_blank"
                  >
                     🎥 Join Zoom
                  </a>
               ) : null}
               <button
                  className="rounded-md border border-[#6b55f7] px-2.5 py-1 text-[13px] font-semibold text-[#6b55f7]"
                  onClick={() => setAskingProof(true)}
                  title="Send them a link to upload proof of what they said (work ID, visa, business…)"
                  type="button"
               >
                  📎 Ask for proof
               </button>
               <button
                  className="rounded-md bg-[#1f1f1f] px-3 py-1 text-[13px] font-semibold text-white disabled:opacity-50"
                  disabled={status === 'saving'}
                  onClick={async () => {
                     await save();
                     // Rejected (1) or no-show: nothing to ask. Otherwise show what to ask them for before closing.
                     if (score === 1 || row.outcome === 'no_show') onClose();
                     else setFollowingUp(true);
                  }}
                  title="Save, then see what to ask them for next (bank statement, payslips, GScore, the bill, your ask: lines)"
                  type="button"
               >
                  Done
               </button>
               <button
                  className="rounded-md border border-[#e3e3e3] px-2.5 py-1 text-[13px] font-semibold text-[#37352f]"
                  onClick={onClose}
                  type="button"
               >
                  Close
               </button>
            </div>
         </div>

         <div className="mx-auto max-w-[1320px] px-5 pb-10 pt-4">
            {error ? <p className="mb-2 rounded-md bg-[#fde8e8] p-2 text-[13px] font-semibold text-[#b42318]">{error}</p> : null}
            <div className="grid gap-5 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:items-start">
               {/* Left: who they are. Stays in view while the host fills in the right side. */}
               <aside className="space-y-3 lg:sticky lg:top-[60px] lg:max-h-[calc(100vh-76px)] lg:overflow-y-auto lg:pr-1">
                  {/* Every part of them as a number, the three musts on top (team only). Shares its reads with the funnel. */}
                  <BorrowerScorecard
                     ambitionOverride={profile ? (answers.ambition ?? null) : undefined}
                     jobTimeOverride={profile ? (answers.jobTime ?? null) : undefined}
                     userId={row.userId}
                  />
                  {/* Three surprise questions about their own papers, answered on camera before the call. */}
                  <VideoAnswersBlock userId={row.userId} />
                  {/* What they told us vs each check of it, down to paying back. */}
                  <TruthFunnel userId={row.userId} />
                  {/* What they sent since the call (asked-for proof + proof of income), open on top. */}
                  <CallSentBack callStartsAt={row.callStartsAt} userId={row.userId} />
                  <Pane title="Who you're meeting">
                     <FaceStrip face={face} light />
                  </Pane>
                  <CallBriefCard userId={row.userId} light />
                  {profile ? (
                     <>
                        <Fold title="What they filled in" startOpen>
                           <ProfileCard profile={profile} />
                        </Fold>
                        {/* Indonesia track: how to reach them (WhatsApp/Telegram/Facebook), Walt address, KYC + income doc. */}
                        <IndonesiaContactCard userId={row.userId} />
                        <SocialHandlesLine userId={row.userId} />
                        <BotAnswersCard records={botAnswers} />
                        {/* Every proof they ever sent (income docs, pre-screening, proof requests) with the AI's read: team only. */}
                        <Fold title="All their proof and pre-screening answers">
                           <ProofHistory userId={row.userId} />
                        </Fold>
                     </>
                  ) : null}
               </aside>

               {/* Right: the call itself, in the order it happens. */}
               <div className="min-w-0 space-y-3">
                  {!profile && !error ? <p className="mt-6 text-[#7a7a7a]">Loading…</p> : null}
                  {profile ? (
                     <>
                        <FormCheckBar answers={answers} busy={rechecking} onRecheck={() => void recheck()} transcript={transcript} />
                        <Step n={1} title="Confirm who they are" hint="read the brief back, fix anything that's wrong">
                           <div className="space-y-2.5">
                              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                                 <Question n={1} title="Full name">
                                    <input
                                       className={inputClass}
                                       onChange={(e) => set('fullName', e.target.value)}
                                       placeholder="Their name"
                                       value={answers.fullName ?? ''}
                                    />
                                    {checkLine('fullName')}
                                 </Question>
                                 <Question n={2} title="What do they do?">
                                    <input
                                       className={inputClass}
                                       onChange={(e) => set('role', e.target.value)}
                                       placeholder="Role / specialty"
                                       value={answers.role ?? ''}
                                    />
                                    {checkLine('role')}
                                 </Question>
                                 {/* Said on the call, not proven: a paper's start date wins on the scorecard. Never rejects. */}
                                 <div className="col-span-2">
                                    <Question n={3} title="How long in this job?" hint="what they tell you · a paper later can correct it">
                                       <div className="flex gap-1.5">
                                          {JOB_START_BANDS.map((b) => (
                                             <button
                                                aria-pressed={answers.jobTime === b}
                                                className={`h-9 flex-1 rounded-md border text-[15px] font-semibold transition ${
                                                   answers.jobTime === b
                                                      ? 'border-[#6b55f7] bg-[#6b55f7] text-white'
                                                      : 'border-[#e3e3e3] bg-white text-[#37352f] hover:bg-[#fafafa]'
                                                }`}
                                                data-testid={`job-time-${b}`}
                                                key={b}
                                                onClick={() => pickJobTime(b)}
                                                type="button"
                                             >
                                                {JOB_TIME_LABEL[b]}
                                             </button>
                                          ))}
                                       </div>
                                    </Question>
                                 </div>
                                 <Question n={4} title="Facebook">
                                    <input
                                       className={inputClass}
                                       onChange={(e) => set('facebookUrl', e.target.value)}
                                       placeholder="facebook.com/…"
                                       value={answers.facebookUrl ?? ''}
                                    />
                                    {checkLine('facebookUrl')}
                                 </Question>
                                 <Question n={5} title="TikTok">
                                    <input
                                       className={inputClass}
                                       onChange={(e) => set('tiktokUrl', e.target.value)}
                                       placeholder="tiktok.com/@…"
                                       value={answers.tiktokUrl ?? ''}
                                    />
                                    {checkLine('tiktokUrl')}
                                 </Question>
                              </div>
                              <Question n={6} title="How do they know us?" hint="referred by / where they saw us">
                                 <label className="mb-2 flex items-center gap-2 text-[14px] font-semibold">
                                    Referred by
                                    <select
                                       className={inputClass.replace('w-full', 'w-auto')}
                                       onChange={(e) => void pickReferrer(e.target.value)}
                                       value={referredBy}
                                    >
                                       <option value="">—</option>
                                       {INFLUENCERS.map((i) => (
                                          <option key={i.code} value={i.code}>
                                             {i.label}
                                          </option>
                                       ))}
                                       <option value="other">Someone else / nobody</option>
                                    </select>
                                 </label>
                                 {referralMsg ? (
                                    <p className={`mb-2 text-[13px] ${referralMsg.ok ? 'text-[#0f7b3f]' : 'text-[#b42318]'}`}>
                                       {referralMsg.text}
                                    </p>
                                 ) : null}
                                 <input
                                    className={inputClass}
                                    onChange={(e) => set('referral', e.target.value)}
                                    placeholder="e.g. Saw a Facebook poster"
                                    value={answers.referral ?? ''}
                                 />
                                 {checkLine('referral')}
                              </Question>
                           </div>
                        </Step>
                        <Step n={2} title="The loan" hint="what it's for and how they cash out">
                           <div className="space-y-2.5">
                              <Question n={7} title="Loan today: how would they use it for an immediate win?">
                                 <textarea
                                    className={`${inputClass} h-[64px] resize-none`}
                                    onChange={(e) => set('loanUse', e.target.value)}
                                    placeholder="Their words"
                                    value={answers.loanUse ?? ''}
                                 />
                                 {checkLine('loanUse')}
                              </Question>
                              <Question n={8} title="Local exchange they use">
                                 <div className="flex flex-wrap gap-1.5">
                                    {EXCHANGES.map((ex) => {
                                       const on = (answers.exchanges ?? []).includes(ex);
                                       return (
                                          <button
                                             aria-pressed={on}
                                             className={`rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${on ? 'border-[#6b55f7] bg-[#6b55f7] text-white' : 'border-[#e3e3e3] text-[#37352f] hover:bg-[#fafafa]'}`}
                                             key={ex}
                                             onClick={() => toggleExchange(ex)}
                                             type="button"
                                          >
                                             {on ? '✓ ' : ''}
                                             {ex}
                                          </button>
                                       );
                                    })}
                                 </div>
                                 {checkLine('exchanges')}
                              </Question>
                           </div>
                        </Step>
                        <Step n={3} title="Before you hang up" hint="tick each one as you cover it">
                           <div className="space-y-2.5">
                              <Question n={9} title="Before you finish, cover these">
                                 <div className="space-y-1.5">
                                    <Choice
                                       letter="A"
                                       onClick={() => set('showedCashInOut', !answers.showedCashInOut)}
                                       selected={Boolean(answers.showedCashInOut)}
                                    >
                                       Showed how to cash out and repay ·{' '}
                                       {CASH_VIDEOS.map((v, i) => (
                                          <a
                                             className="font-semibold text-[#6b55f7] underline"
                                             href={v.url}
                                             key={v.url}
                                             onClick={(e) => e.stopPropagation()}
                                             rel="noreferrer"
                                             target="_blank"
                                          >
                                             {i ? ' · ' : ''}▶ {v.label}
                                          </a>
                                       ))}
                                    </Choice>
                                    {checkLine('showedCashInOut')}
                                    <Choice
                                       letter="B"
                                       onClick={() => set('informedTerms', !answers.informedTerms)}
                                       selected={Boolean(answers.informedTerms)}
                                    >
                                       Explained the repayment terms: a default is flagged right away and means a permanent ban across all
                                       affiliated platforms
                                    </Choice>
                                    {checkLine('informedTerms')}
                                    <Choice
                                       letter="C"
                                       onClick={() => set('addedEmma', !answers.addedEmma)}
                                       selected={Boolean(answers.addedEmma)}
                                    >
                                       Added Emma Moodeng and Voices Against Unfair Loan on Facebook
                                    </Choice>
                                    <div className="flex items-center gap-2 pl-7 text-[11px] text-[#6f6f6f]">
                                       <button
                                          className="rounded-md border border-[#d9d4ff] bg-[#f4f1ff] px-2 py-1 font-semibold text-[#6b55f7] disabled:opacity-50"
                                          disabled={sendingFbSteps}
                                          onClick={() => void sendFbSteps()}
                                          type="button"
                                       >
                                          {sendingFbSteps ? 'Sending…' : fbStepsSentAt ? 'Send again' : 'Send Facebook steps'}
                                       </button>
                                       <span>
                                          {fbStepsSentAt
                                             ? `Links sent ${new Date(fbStepsSentAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}. Accept both on Facebook, then tick.`
                                             : 'Not sent yet. Sends the two links to their Messenger.'}
                                       </span>
                                    </div>
                                    {checkLine('addedEmma')}
                                 </div>
                              </Question>
                           </div>
                        </Step>
                        <Step n={4} title="Your decision" hint="score 1 rejects them; otherwise mark Showed up on the Calls screen" strong>
                           <div className="space-y-2.5">
                              <Question n={10} title="Notes" hint="a line starting ask: is sent to them as written · skip: bank statement = don’t ask for it">
                                 <textarea
                                    className={`${inputClass} min-h-[96px] h-[200px] resize-y`}
                                    onChange={(e) => (setNotes(e.target.value), touch())}
                                    value={notes}
                                 />
                              </Question>
                              <Question n={11} title="Red flags" hint="if any">
                                 <textarea
                                    className={`${inputClass} min-h-[60px] h-[76px] resize-y`}
                                    onChange={(e) => (setRedFlags(e.target.value), touch())}
                                    value={redFlags}
                                 />
                              </Question>
                              <Question n={12} title="Ambition" hint="Are they trying to build something? 1 = no plan, 5 = already building">
                                 <div className="flex items-center gap-2">
                                    <div className="flex flex-1 gap-1.5">
                                       {[1, 2, 3, 4, 5].map((n) => (
                                          <button
                                             aria-label={`Ambition ${n}: ${AMBITION_LABEL[n]}`}
                                             aria-pressed={answers.ambition === n}
                                             className={`h-9 flex-1 rounded-md border text-[15px] font-semibold transition ${
                                                answers.ambition === n
                                                   ? 'border-[#6b55f7] bg-[#6b55f7] text-white'
                                                   : 'border-[#e3e3e3] bg-white text-[#37352f] hover:bg-[#fafafa]'
                                             }`}
                                             data-testid={`ambition-${n}`}
                                             key={n}
                                             onClick={() => pickAmbition(n)}
                                             type="button"
                                          >
                                             {n}
                                          </button>
                                       ))}
                                    </div>
                                    <span className="w-[9.5rem] shrink-0 text-[13px] text-[#5a5a5a]" data-testid="ambition-label">
                                       {answers.ambition ? AMBITION_LABEL[answers.ambition] : 'Not rated'}
                                    </span>
                                 </div>
                              </Question>
                              <Question n={13} title="Lend to them?" hint="1 = reject · 5 = great">
                                 <div className="flex gap-1.5">
                                    {[1, 2, 3, 4, 5].map((n) => (
                                       <button
                                          aria-pressed={score === n}
                                          className={`h-9 flex-1 rounded-md border text-[15px] font-semibold transition ${
                                             score === n
                                                ? 'border-[#6b55f7] bg-[#6b55f7] text-white'
                                                : 'border-[#e3e3e3] bg-white text-[#37352f] hover:bg-[#fafafa]'
                                          }`}
                                          key={n}
                                          onClick={() => void pickScore(n)}
                                          type="button"
                                       >
                                          {n}
                                       </button>
                                    ))}
                                 </div>
                                 {rejectNote ? <p className="mt-1.5 whitespace-pre-line text-[13px] text-[#b42318]">{rejectNote}</p> : null}
                              </Question>
                              <Question n={14} title="Loan cap" hint="optional · asking above it needs a team override">
                                 <LoanCapBox userId={row.userId} />
                              </Question>
                           </div>
                        </Step>
                        <TranscriptBlock transcript={transcript} />
                     </>
                  ) : null}
               </div>
            </div>
         </div>
         {followingUp ? (
            <CallFollowupsPanel
               firstName={(answers.fullName || profile?.displayName || '').trim().split(/\s+/)[0] || null}
               name={name}
               notes={notes}
               onBack={() => setFollowingUp(false)}
               onFinish={onClose}
               redFlags={redFlags}
               userId={row.userId}
            />
         ) : null}
         {askingProof ? (
            <ProofRequestComposer
               firstName={(answers.fullName || profile?.displayName || '').trim().split(/\s+/)[0] || null}
               name={name}
               onClose={() => setAskingProof(false)}
               userId={row.userId}
            />
         ) : null}
      </div>
   );
}
