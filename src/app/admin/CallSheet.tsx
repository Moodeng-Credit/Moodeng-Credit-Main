'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Check, CircleCheck, Ear, ExternalLink, Paperclip, TriangleAlert, Video } from 'lucide-react';
import { Link } from 'react-router-dom';

import { type AdminCallApprovalRow, recheckAdminCallForm, rejectAdminUser, sendAdminCallFacebookSteps } from '@/app/admin/adminSupabase';
import CallDecisionBar, { type CallSheetDecision } from '@/app/admin/call/CallDecisionBar';
import { Fold, INPUT, MAIN_BUTTON, Part, Question, QUIET_BUTTON, Segments, TEXT_LINK, Tick } from '@/app/admin/call/callParts';
import SectionBar from '@/app/admin/call/SectionBar';
import { useBarRoom } from '@/app/admin/call/useBarRoom';
import CallBriefCard from '@/app/admin/CallBrief';
import { FaceStrip, useCallFaces } from '@/app/admin/CallFaces';
import CallFollowupsPanel from '@/app/admin/CallFollowupsPanel';
import { type CheckField, currentVerdict, type FormCheck, tallyCheck } from '@/app/admin/callFormCheck';
import { zoomWords } from '@/app/admin/calls/callWords';
import CallSentBack from '@/app/admin/CallSentBack';
import {
   type BotAnswers,
   type CallScreening,
   type CallSheetProfile,
   type CallTranscript,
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
import InterviewVideosBlock from '@/app/admin/InterviewVideosBlock';
import ProofHistory from '@/app/admin/ProofHistory';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import { AMBITION_LABEL, JOB_TIME_LABEL } from '@/app/admin/scorecard/scorecardModel';
import { sharedDossier } from '@/app/admin/sharedLoads';
import SocialHandlesLine from '@/app/admin/SocialHandlesLine';
import { overrideAsk, pressOverride } from '@/app/admin/takeBackYes';
import TeamNotes from '@/app/admin/TeamNotes';
import { clearTrail } from '@/app/admin/trail/adminTrail';
import TruthFunnel from '@/app/admin/TruthFunnel';
import FilesSection from '@/app/admin/user/files/FilesSection';
import type { PaperOpen } from '@/app/admin/user/files/paperRoom';
import { CARD } from '@/app/admin/user/pageParts';
import { newestDataAt } from '@/app/admin/user/userDossierModel';
import VideoAnswersBlock from '@/app/admin/VideoAnswersBlock';
import { JOB_START_BANDS, type JobStartBand } from '@/lib/evidence/claims';

import { familyChangeLine } from '../../../supabase/functions/_shared/familyChange';
import { saidPayText } from '../../../supabase/functions/_shared/saidPay';

// Admin → Call approvals → Call sheet: everything the host needs on a borrower's onboarding call in
// one place — who they are (bio, checks, loans), the screening questions to fill in while talking
// (the old Fillout "Screening Questions" form, now saved to the borrower), and the host's notes. Opened from the
// Calls list it also has that row's decision buttons, once the call has started or Done is pressed.

const money = (n: number) => `$${n.toFixed(n % 1 ? 2 : 0)}`;
const label = (v: string | null | undefined) => (v ? v.replace(/_/g, ' ') : '—');
/** A dollar band's code in words: "150_300" → "$150–300". */
const dollars = (v: string | null) =>
   !v
      ? '—'
      : v.endsWith('_plus')
        ? `$${v.replace('_plus', '+')}`
        : v.startsWith('under_')
          ? `Under $${v.slice(6)}`
          : `$${v.replace('_', '–')}`;
const AUTOSAVE_MS = 1200;
/** A part of the left side that has a chip on its bar (call/sectionMap.ts). One that draws nothing takes no room. */
const PART = 'flex min-w-0 flex-col gap-4 empty:hidden';
/** Zoom can miss a join (another link, another account). When the team marked them as showed up, the line says both. */
const attendanceSaid = (row: Pick<AdminCallApprovalRow, 'attendance' | 'callStartsAt' | 'outcome'>) =>
   row.attendance && row.outcome === 'attended' && !row.attendance.startsWith('✅')
      ? `${row.attendance.replace(/\.$/, '')} (the team marked them as showed up)`
      : zoomWords(row, Date.now());

const RISK_TONE: Record<string, string> = {
   low: 'bg-[#e7f6ec] text-[#17663a]',
   medium: 'bg-[#fff4e0] text-[#8a5200]',
   high: 'bg-[#fde8e8] text-[#b42318]'
};

function TranscriptBlock({ transcript }: { transcript: CallTranscript | null }) {
   if (!transcript)
      return (
         <Part title="Call transcript">
            <p className="text-sm text-[#6b6280]">
               The transcript and the AI&apos;s summary show here a few minutes after a recorded Zoom call ends.
            </p>
         </Part>
      );
   const s = transcript.summary;
   const fact = (title: string, text?: string | null) =>
      text ? (
         <div>
            <dt className="font-semibold text-[#1c1530]">{title}</dt>
            <dd>{text}</dd>
         </div>
      ) : null;
   const list = (title: string, items?: string[], tone = 'text-[#1c1530]') =>
      items?.length ? (
         <div>
            <h3 className={`font-semibold ${tone}`}>{title}</h3>
            <ul className="ml-5 list-disc">
               {items.map((item) => (
                  <li key={item}>{item}</li>
               ))}
            </ul>
         </div>
      ) : null;
   return (
      <Part hint="What the AI heard. A second pair of ears, not a decision." title="Call transcript">
         <div className="max-w-prose space-y-4 text-[15px] leading-relaxed text-[#3d3353]">
            {transcript.riskLevel ? (
               <span
                  className={`inline-block rounded-md px-2 py-0.5 text-[13px] font-semibold first-letter:uppercase ${RISK_TONE[transcript.riskLevel]}`}
               >
                  {transcript.riskLevel} risk
               </span>
            ) : null}
            {s ? (
               <>
                  {s.summary ? <p className="text-[#1c1530]">{s.summary}</p> : null}
                  <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                     {fact('Loan use', s.loan_use)}
                     {fact('Repayment plan', s.repayment_plan)}
                     {fact('Work and income', s.income_and_work)}
                     {fact('Matches their bio?', s.consistency_with_bio)}
                  </dl>
                  {list('Red flags', s.red_flags, 'text-[#b42318]')}
                  {list('Good signs', s.positives, 'text-[#17663a]')}
                  {list('Ask next time', s.follow_up_questions)}
               </>
            ) : (
               <p className="text-[#8a5200]">
                  {transcript.summaryError ? `The summary failed: ${transcript.summaryError}` : 'The summary is being written…'}
               </p>
            )}
         </div>
         <details>
            <summary className={`cursor-pointer text-[15px] ${TEXT_LINK}`}>Full transcript</summary>
            <pre className="mt-2 max-h-[360px] overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#f6f3fc] p-3 font-sans text-sm">
               {transcript.transcript}
            </pre>
         </details>
      </Part>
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
      <button className={`ml-1.5 ${TEXT_LINK}`} onClick={onUse} type="button">
         Use this
      </button>
   );
   const line = (tone: string, children: React.ReactNode, Icon?: typeof Check) => (
      <p className={`mt-1 flex items-start gap-1.5 text-[13px] leading-snug ${tone}`} title={quote}>
         {Icon ? <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" /> : null}
         <span>{children}</span>
      </p>
   );
   switch (verdict) {
      case 'match':
         return line('text-[#17663a]', 'Matches the call', Check);
      case 'differs':
         return line(
            'text-[#8a5200]',
            <>
               The call says “{said}”{use}
            </>,
            TriangleAlert
         );
      case 'ai_only':
         return line(
            'text-[#3d3353]',
            <>
               Heard on the call{said ? `: “${said}”` : ''}
               {use}
            </>,
            Ear
         );
      case 'not_in_call':
         return line('font-semibold text-[#b42318]', 'Ticked, but not heard on the call', TriangleAlert);
      case 'stale':
         return line('text-[#6b6280]', 'Changed since the check. Press Check again');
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
      <button className={QUIET_BUTTON} disabled={busy} onClick={onRecheck} type="button">
         {busy ? 'Checking…' : 'Check again'}
      </button>
   );
   const box = 'flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white px-5 py-4 text-sm text-[#3d3353]';
   if (!check)
      return (
         <div className={`${box} border-[#e7e1f4]`}>
            <p>
               {transcript.formCheckError
                  ? `The check of this form against the call did not run: ${transcript.formCheckError}`
                  : 'Comparing this form with the call…'}
            </p>
            {recheck}
         </div>
      );
   const t = tallyCheck(check, answers);
   const at = transcript.formCheckedAt
      ? new Date(transcript.formCheckedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
      : null;
   const Icon = t.mismatch ? TriangleAlert : CircleCheck;
   return (
      <div className={`${box} ${t.mismatch ? 'border-[#f0c48f]' : 'border-[#e7e1f4]'}`}>
         <div className="min-w-0 flex-1">
            <p className={`flex items-center gap-1.5 text-[15px] font-bold ${t.mismatch ? 'text-[#8a5200]' : 'text-[#17663a]'}`}>
               <Icon aria-hidden="true" className="size-4 shrink-0" />
               {t.mismatch
                  ? `${t.mismatch} ${t.mismatch === 1 ? 'answer does' : 'answers do'} not match the call`
                  : 'The form matches the call'}
            </p>
            <p>
               {[
                  `${t.match} match`,
                  t.aiOnly ? `${t.aiOnly} heard on the call but blank here` : null,
                  t.stale ? `${t.stale} changed since the check` : null,
                  at ? `checked ${at}` : null
               ]
                  .filter(Boolean)
                  .join(', ')}
            </p>
            {check.summary ? <p className="text-[#6b6280]">{check.summary}</p> : null}
         </div>
         {recheck}
      </div>
   );
}

// What they filled in themselves. ID, repayment and papers are on the evidence card; liveness is not, so it stays here.
function ProfileCard({ profile, signUp }: { profile: CallSheetProfile; signUp: unknown }) {
   const latest = profile.loans[0];
   const facts: Array<[string, React.ReactNode]> = [
      [
         'Facebook',
         profile.facebookName || profile.facebookProfileUrl ? (
            <a
               className={TEXT_LINK}
               href={
                  profile.facebookProfileUrl ??
                  `https://www.facebook.com/search/people/?q=${encodeURIComponent(profile.facebookName ?? '')}`
               }
               key="facebook"
               rel="noopener noreferrer"
               target="_blank"
               title={profile.facebookProfileUrl ? 'Open their Facebook profile' : 'Search Facebook for this name'}
            >
               {profile.facebookName ?? 'Open profile'}
            </a>
         ) : (
            'Not connected'
         )
      ],
      ['Job', `${profile.profession ?? 'Not given'}${profile.incomeType ? ` (${label(profile.incomeType)})` : ''}`],
      ['Pay, they said', saidPayText(profile.monthlyIncome, signUp) ?? dollars(profile.monthlyIncome)],
      ['Costs a month', dollars(profile.monthlyExpenses)],
      ['Gaps', profile.gapReasons.length ? profile.gapReasons.map(label).join(', ') : null],
      [
         'Joined',
         `${profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '—'}${profile.referralCode ? `, with code ${profile.referralCode}` : ''}`
      ],
      ['Liveness', profile.liveness ? 'Passed' : 'Not done'],
      [
         'Latest loan',
         latest
            ? `${money(latest.amount)}, repay ${money(latest.repay)}, ${latest.status === 'Lent' ? (latest.repayment === 'Paid' ? 'repaid' : 'active') : latest.status.toLowerCase()}${latest.reason ? `: “${latest.reason.slice(0, 70)}”` : ''}`
            : null
      ]
   ];
   return (
      <dl className="text-sm">
         {facts.map(([name, value]) =>
            value ? (
               <div className="flex gap-3 border-t border-[#e7e1f4] py-1.5 first:border-t-0" key={name}>
                  <dt className="w-28 shrink-0 text-[#6b6280]">{name}</dt>
                  <dd className="min-w-0 flex-1 break-words font-medium text-[#1c1530]">{value}</dd>
               </div>
            ) : null
         )}
      </dl>
   );
}

const FIT: Record<string, string> = {
   good: 'bg-[#e7f6ec] text-[#17663a]',
   talk: 'bg-[#fff4e0] text-[#8a5200]',
   review: 'bg-[#fde8e8] text-[#b42318]'
};
const LANG: Record<string, string> = { en: 'English', fil: 'Filipino', id: 'Bahasa Indonesia' };
const when = (iso: string) =>
   new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// What they told the Messenger booking bot before the call: the latest answers (and any held off).
function BotAnswersCard({ records }: { records: BotAnswers[] }) {
   if (!records.length) return null;
   return (
      <section className="space-y-5 rounded-2xl border border-[#e7e1f4] bg-white p-5 text-sm text-[#3d3353]">
         {records.map((r) => (
            <div className="space-y-2" key={r.id}>
               <div>
                  <h2 className="text-[15px] font-bold text-[#1c1530]">
                     {r.kind === 'held_off'
                        ? 'Held off by the Messenger bot'
                        : r.kind === 'stalled'
                          ? 'Stopped partway in the Messenger bot'
                          : 'Answers to the Messenger bot'}
                  </h2>
                  <p className="text-[13px] text-[#6b6280]">
                     {[
                        when(r.createdAt),
                        r.lang ? `in ${LANG[r.lang] ?? r.lang}` : null,
                        r.holdingAt ? `was holding ${when(r.holdingAt)}` : null
                     ]
                        .filter(Boolean)
                        .join(', ')}
                  </p>
               </div>
               {r.fitVerdict ? (
                  <p
                     className={`rounded-md px-2 py-1 text-[13px] font-semibold ${FIT[r.fitVerdict] ?? ''}`}
                     title="A note made by rules, not a decision"
                  >
                     Fit: {r.fitVerdict}. {r.fitReason}
                  </p>
               ) : null}
               {r.kind === 'held_off' ? (
                  <p>
                     Didn&apos;t answer “{r.heldOffQuestion}” twice ({r.heldOffValue}).{' '}
                     {r.items.length ? 'What they answered before that:' : ''}
                  </p>
               ) : r.kind === 'stalled' ? (
                  <p>
                     Stopped at “{r.heldOffQuestion}” and got one nudge. {r.items.length ? 'What they answered before that:' : ''}
                  </p>
               ) : null}
               {r.items.length ? (
                  <dl>
                     {r.items.map((it) => (
                        <div className="border-t border-[#e7e1f4] py-1.5 first:border-t-0" key={it.q}>
                           <dt className="text-[13px] text-[#6b6280]">{it.q.replace(/\s*\((just type it|tap the main one)\)\s*$/, '')}</dt>
                           <dd className="font-medium text-[#1c1530]">{it.a}</dd>
                        </div>
                     ))}
                  </dl>
               ) : null}
               {r.checks.map((c) => (
                  <p className="flex items-start gap-1.5 text-[13px] text-[#8a5200]" key={c}>
                     <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                     {c}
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

   if (cap === undefined) return <p className="text-sm text-[#6b6280]">Loading…</p>;
   return (
      <div className="space-y-2.5">
         <div className="flex gap-2">
            <div className="relative w-[110px] shrink-0">
               <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-[#6b6280]">$</span>
               <input
                  aria-label="Cap in USD"
                  className={`${INPUT} pl-7`}
                  inputMode="decimal"
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder="none"
                  value={amount}
               />
            </div>
            <input
               aria-label="Why capped"
               className={INPUT}
               onChange={(e) => setNote(e.target.value)}
               placeholder="Why (the team sees this)"
               value={note}
            />
         </div>
         <div className="flex gap-2">
            <button
               className={QUIET_BUTTON}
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
                  className={QUIET_BUTTON}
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
         <label className="flex items-center gap-2 text-sm text-[#3d3353]">
            <input checked={soft} onChange={(e) => setSoft(e.target.checked)} type="checkbox" />
            Soft cap: do not hold the request or tell them, only alert the team
         </label>
         {msg ? <p className={`text-[13px] ${msg.ok ? 'text-[#17663a]' : 'text-[#b42318]'}`}>{msg.text}</p> : null}
      </div>
   );
}

export default function CallSheet({
   row,
   onClose,
   decision
}: {
   row: AdminCallApprovalRow;
   onClose: () => void;
   /** The decision on this call, as on its row of the Calls list. Left out where there is no such row. */
   decision?: CallSheetDecision;
}) {
   const [profile, setProfile] = useState<CallSheetProfile | null>(null);
   const [screening, setScreening] = useState<CallScreening | null>(null);
   const [answers, setAnswers] = useState<ScreeningAnswers>({});
   /** The window with the papers of a row, over the left side: the form at the right keeps its place. Only "Wider" in it gives
    *  the left side more room. */
   const [paper, setPaper] = useState<PaperOpen | null>(null);
   const [paperSlot, setPaperSlot] = useState<HTMLElement | null>(null);
   const { setSheet, setHead, setFoot } = useBarRoom();
   /** The left side's own scroller, and the place on top of it for the four main figures. */
   const [side, setSide] = useState<HTMLElement | null>(null);
   const [glanceSlot, setGlanceSlot] = useState<HTMLElement | null>(null);
   const [notes, setNotes] = useState('');
   const [redFlags, setRedFlags] = useState('');
   const [score, setScore] = useState<number | null>(null);
   const [error, setError] = useState('');
   const [status, setStatus] = useState<'idle' | 'dirty' | 'saving' | 'saved'>('idle');
   const [transcript, setTranscript] = useState<CallTranscript | null>(null);
   const [botAnswers, setBotAnswers] = useState<BotAnswers[]>([]);
   // A brief written before their latest loan or paper says so, as on the person page.
   const [newestAt, setNewestAt] = useState<string | null>(null);
   const [rechecking, setRechecking] = useState(false);
   const [askingProof, setAskingProof] = useState(false);
   // Done → "Ask them for these?" (call follow-ups: Emma's fixed asks + the host's ask: lines).
   const [followingUp, setFollowingUp] = useState(false);
   const [fbStepsSentAt, setFbStepsSentAt] = useState<string | null>(row.fbStepsSentAt ?? null);
   const [sendingFbSteps, setSendingFbSteps] = useState(false);
   const [rejectNote, setRejectNote] = useState('');
   const [referralMsg, setReferralMsg] = useState<{ ok: boolean; text: string } | null>(null);
   /** Their sign-up answers, from the same dossier the scorecard reads: what they said they earn (saidPay.ts). */
   const [signUp, setSignUp] = useState<unknown>(null);
   /** Who lives on their money, when the interview changed what sign-up said. */
   const [family, setFamily] = useState<string | null>(null);
   /** Files they sent with something to look at: a dot on "Files" in the bar. */
   const [filesToLook, setFilesToLook] = useState(0);
   useEffect(() => setFilesToLook(0), [row.userId]);
   // Done was pressed: offer the decision even when the call was only due to start later.
   const [donePressed, setDonePressed] = useState(false);
   /** The save under way, if any. It never fails: false means it did not save. */
   const savingRef = useRef<Promise<boolean> | null>(null);
   /** Something was typed since the last save started. */
   const unsavedRef = useRef(false);
   const leavingRef = useRef(false);
   const questionsRef = useRef<HTMLDivElement>(null);
   const idRef = useRef<string | null>(null);
   /** What is on the sheet right now, so a save that had to wait writes the latest words. */
   const formRef = useRef({ answers, notes, redFlags, score });
   formRef.current = { answers, notes, redFlags, score };
   const loaded = profile !== null;

   useEffect(() => {
      let cancelled = false;
      void loadCallTranscript(row.userId).then((t) => !cancelled && setTranscript(t));
      void loadBotAnswers(row.userId).then((b) => !cancelled && setBotAnswers(b));
      setNewestAt(null);
      setSignUp(null);
      setFamily(null);
      sharedDossier(row.userId)
         .then((d) => {
            if (cancelled) return;
            setNewestAt(d ? newestDataAt(d) : null);
            setFamily(familyChangeLine(d?.user.family_changes));
            setSignUp((d?.user.loan_checkin as { sign_up?: unknown } | null | undefined)?.sign_up ?? null);
         })
         .catch(() => undefined);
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

   const touch = () => {
      unsavedRef.current = true;
      setStatus('dirty');
   };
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

   const { userId, callStartsAt } = row;
   const write = useCallback(async (): Promise<boolean> => {
      unsavedRef.current = false;
      setStatus('saving');
      setError('');
      try {
         const saved = await saveCallScreening({ id: idRef.current, userId, callStartsAt, ...formRef.current });
         idRef.current = saved.id;
         setScreening((s) => ({ ...(s as CallScreening), id: saved.id, updatedAt: saved.updatedAt }));
         setStatus((current) => (current === 'saving' ? 'saved' : current));
         return true;
      } catch (err) {
         unsavedRef.current = true;
         setStatus('dirty');
         setError(err instanceof Error ? err.message : 'Could not save.');
         return false;
      } finally {
         savingRef.current = null;
      }
   }, [userId, callStartsAt]);
   // One save at a time. A save asked for while another is under way waits for it and then writes what was typed since;
   // it used to be dropped, and those words were only saved if the host typed again.
   const save = useCallback(async (): Promise<boolean> => {
      // Not loaded yet (or it could not load): there is nothing of theirs to save, and an empty sheet must not be made.
      if (!loaded) return true;
      let waited = false;
      while (savingRef.current) {
         waited = true;
         await savingRef.current;
      }
      if (waited && !unsavedRef.current) return true;
      savingRef.current = write();
      return savingRef.current;
   }, [loaded, write]);

   // Autosave a moment after the host stops typing, so nothing is lost if they forget to press Done.
   useEffect(() => {
      if (status !== 'dirty') return undefined;
      const timer = window.setTimeout(() => void save(), AUTOSAVE_MS);
      return () => window.clearTimeout(timer);
   }, [status, save, answers, notes, redFlags, score]);

   // The sheet was swapped for another person's (a link opened from search) or the page was left: save the last words.
   const saveRef = useRef(save);
   saveRef.current = save;
   useEffect(
      () => () => {
         if (unsavedRef.current) void saveRef.current();
      },
      []
   );

   // Every way out of the sheet (Close, Esc, Next call) saves the last words first: they used to be lost when the sheet
   // was closed within a second of typing. A second press while it is saving leaves at once; the save still finishes.
   const leave = useCallback(
      async (go: () => void) => {
         if (!leavingRef.current && (unsavedRef.current || savingRef.current)) {
            leavingRef.current = true;
            const saved = await save();
            // They pressed again while it was saving, and are gone already.
            if (!leavingRef.current) return;
            leavingRef.current = false;
            if (!saved && !window.confirm('Your last changes did not save. Leave the sheet anyway?')) return;
         }
         leavingRef.current = false;
         go();
      },
      [save]
   );
   const close = useCallback(() => void leave(onClose), [leave, onClose]);

   useEffect(() => {
      // Esc closes what is on top first: with one of their files open, it closes the file, never the sheet under it.
      const onKey = (e: KeyboardEvent) =>
         e.key === 'Escape' && !askingProof && !followingUp && !document.querySelector('dialog[open]') && (paper ? paper.close() : close());
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
   }, [close, askingProof, followingUp, paper]);

   // "Lend to them?" = 1 is a rejection (George, 2026-11-15): one confirm, then the same Reject as
   // Telegram — request closed, rejected message sent, booked call cancelled.
   const pickScore = async (n: number) => {
      if (score === n) return (setScore(null), touch());
      if (n !== 1) return (setScore(n), touch());
      // Someone who can borrow already: a plain reject never undoes that, so it is the override.
      const approved = decision?.approved ?? row.loanAccessStatus === 'approved';
      const ask = approved
         ? `1 = reject. ${overrideAsk('loan', name)}`
         : '1 = reject. They get the rejected message and can’t book or ask again. Reject them?';
      if (!window.confirm(ask)) return;
      const before = score;
      setScore(1);
      touch();
      setRejectNote('Rejecting…');
      try {
         const result = await (approved ? pressOverride(row.userId, 'loan') : rejectAdminUser(row.userId));
         setRejectNote(result.summary);
         if (result.ok) decision?.onRejectedOnSheet(result.summary);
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
   const answered = checks.filter(Boolean).length;

   const statusText =
      status === 'saving'
         ? 'Saving…'
         : status === 'saved'
           ? 'Saved'
           : status === 'dirty'
             ? 'Editing…'
             : screening?.updatedAt
               ? `Saved ${when(screening.updatedAt)}`
               : 'Not saved yet';

   // Opened from their page: the call the saved sheet is for. Nothing is said about a call until that is read.
   const callAt = row.callStartsAt ?? screening?.callStartsAt ?? null;
   const hasFace = Boolean(face && (face.avatar || face.clip || face.photos.length || face.proof?.length));
   const oneToFive = [1, 2, 3, 4, 5];
   const decisionBar =
      decision && (decision.notice || (decision.actions.length && (decision.due || donePressed))) ? (
         <CallDecisionBar decision={decision} onClose={close} onNext={() => void leave(decision.onNext)} />
      ) : null;

   return (
      <div
         aria-label={`Call with ${name}`}
         aria-modal="true"
         className="fixed inset-0 z-[80] overflow-y-auto bg-[#f6f3fc] text-[#1c1530]"
         ref={setSheet}
         role="dialog"
      >
         <header className="sticky top-0 z-10 border-b border-[#e7e1f4] bg-white" ref={setHead}>
            <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5">
               <div className="min-w-0 flex-1 basis-64">
                  <h1 className="truncate text-lg font-bold leading-tight">
                     {/* New tab: leaving the sheet mid-call would lose unsaved notes. */}
                     <Link
                        className="rounded text-[#1c1530] no-underline hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6d3cff]"
                        onClick={clearTrail}
                        rel="noopener"
                        target="_blank"
                        title="Open everything about this person (new tab)"
                        to={`/admin/user/${row.userId}`}
                     >
                        {name}
                        <ExternalLink aria-hidden="true" className="ml-1.5 inline size-3.5 text-[#6b6280]" />
                     </Link>
                  </h1>
                  <p className="truncate text-[13px] text-[#6b6280]">
                     {[
                        callAt
                           ? new Date(callAt).toLocaleString(undefined, {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit'
                             })
                           : screening && !screening.id
                             ? 'No call booked'
                             : null,
                        row.host ? `with ${row.host}` : null,
                        attendanceSaid(row),
                        sheetUsername && sheetUsername !== name ? `@${sheetUsername}` : null,
                        sheetFacebook ? `Facebook: ${sheetFacebook}` : null
                     ]
                        .filter(Boolean)
                        .join(', ')}
                  </p>
               </div>
               <p aria-live="polite" className="text-[13px] text-[#6b6280]">
                  <span className="font-semibold text-[#1c1530]">
                     {answered} of {checks.length}
                  </span>{' '}
                  filled in. {statusText}
                  {/* On a phone the two sides are one long column, with what we know about them first. */}
                  <button
                     className={`ml-3 lg:hidden ${TEXT_LINK}`}
                     onClick={() => questionsRef.current?.scrollIntoView({ block: 'start' })}
                     type="button"
                  >
                     Go to the questions
                  </button>
               </p>
               <div className="flex flex-wrap gap-1.5 sm:gap-2">
                  {row.joinUrl && !row.outcome ? (
                     <a className={MAIN_BUTTON} href={row.joinUrl} rel="noreferrer" target="_blank">
                        <Video aria-hidden="true" className="size-4" /> Join Zoom
                     </a>
                  ) : null}
                  <button
                     className={QUIET_BUTTON}
                     onClick={() => setAskingProof(true)}
                     title="Send them a link to upload proof of what they said (work ID, visa, business…)"
                     type="button"
                  >
                     <Paperclip aria-hidden="true" className="hidden size-4 text-[#6b6280] sm:block" /> Ask for proof
                  </button>
                  <button
                     className="inline-flex min-h-9 items-center justify-center rounded-lg bg-[#1f1f1f] px-4 text-[13px] font-semibold text-white hover:bg-[#3a3a3a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d3cff] disabled:opacity-50"
                     disabled={status === 'saving'}
                     onClick={async () => {
                        // Not saved: stay here, the reason is at the top of the sheet.
                        if (!(await save())) return;
                        setDonePressed(true);
                        // Rejected or no-show: nothing to ask. Otherwise show what to ask them for before closing.
                        const turnedDown = score === 1 || row.outcome === 'no_show' || (decision && !decision.open);
                        if (!turnedDown) setFollowingUp(true);
                        // Just decided here, with another call waiting: the bar below offers it.
                        else if (!decision?.notice || !decision.nextName) onClose();
                     }}
                     title="Save, then see what to ask them for next (bank statement, payslips, GScore, the bill, your ask: lines)"
                     type="button"
                  >
                     Done
                  </button>
                  <button className={QUIET_BUTTON} onClick={close} type="button">
                     Close
                  </button>
               </div>
            </div>
         </header>

         <div className="mx-auto max-w-[1400px] px-5 pb-4 pt-5">
            {error ? (
               <p className="mb-4 rounded-lg bg-[#fde8e8] px-4 py-3 text-sm font-semibold text-[#b42318]" role="alert">
                  {error}
               </p>
            ) : null}
            <div
               className={`grid gap-5 lg:items-start ${paper?.wide ? 'lg:grid-cols-[minmax(0,min(54rem,60%))_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]'}`}
            >
               {/* Left: who they are and what we can prove. Stays in view while the host fills in the right side. */}
               <aside
                  aria-label="About them"
                  className={`flex min-w-0 flex-col gap-2 lg:sticky lg:top-[calc(var(--sheet-head)+12px)] lg:max-h-[calc(100vh-var(--sheet-head)-var(--sheet-foot)-32px)] ${paper ? 'lg:h-[calc(100vh-var(--sheet-head)-var(--sheet-foot)-32px)]' : ''}`}
               >
                  <SectionBar onGo={paper?.close} scroller={side} />
                  <div className="relative flex min-h-0 flex-auto flex-col">
                     {/* The bar does not scroll, so nothing goes under it. Under the papers it keeps its place, out of reach. */}
                     <div
                        className={`flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pr-1 ${paper ? 'invisible' : ''}`}
                        data-part-scroller=""
                        ref={setSide}
                     >
                        <div className="empty:hidden" ref={setGlanceSlot} />
                        <div className={PART} data-part="brief" id="part-brief">
                           <CallBriefCard light newestDataAt={newestAt} userId={row.userId} />
                        </div>
                        <div className={PART} data-part="notes" id="part-notes">
                           <TeamNotes look="card" userId={row.userId} />
                        </div>
                        {/* Papers, pay landing, paydays, bills, gambling and what is left. Shares its reads with the funnel.
                         Two parts of the bar are inside it: the evidence, and what they told us. */}
                        <BorrowerScorecard
                           ambitionOverride={profile ? (answers.ambition ?? null) : undefined}
                           glanceSlot={glanceSlot}
                           jobTimeOverride={profile ? (answers.jobTime ?? null) : undefined}
                           onPaperOpen={setPaper}
                           paperSlot={paperSlot}
                           userId={row.userId}
                        />
                        {/* What they sent since the call (asked-for proof + proof of income). Hidden when there is nothing. */}
                        <div className={`${PART} has-[>.hidden]:hidden`} data-part="sent" id="part-sent">
                           <CallSentBack callStartsAt={row.callStartsAt} userId={row.userId} />
                        </div>
                        <div className={PART} data-attention={filesToLook > 0 ? 'true' : undefined} data-part="files" id="part-files">
                           <div className={CARD}>
                              <FilesSection narrow onLook={setFilesToLook} userId={row.userId} />
                           </div>
                           {hasFace ? (
                              <section className="rounded-2xl border border-[#e7e1f4] bg-white p-5">
                                 <h2 className="mb-3 text-lg font-bold leading-tight text-[#1c1530]">
                                    <BentoIcon inline name="idcard" size={26} />
                                    Who you&apos;re meeting
                                 </h2>
                                 <FaceStrip face={face} light />
                              </section>
                           ) : null}
                        </div>
                        <div className={PART} data-part="videos" id="part-videos">
                           {/* What they recorded in the pre-screening, question by question. Hidden when there is nothing. */}
                           <InterviewVideosBlock family={family} userId={row.userId} />
                           {/* Three surprise questions about their own papers, answered on camera before the call. */}
                           <VideoAnswersBlock userId={row.userId} />
                        </div>
                        {/* What they told us vs each check of it, down to paying back. */}
                        <div className={PART} data-part="checks" id="part-checks">
                           <TruthFunnel userId={row.userId} />
                        </div>
                        {profile ? (
                           <div className={PART} data-part="filled" id="part-filled">
                              <Fold art="pencil" startOpen title="What they filled in">
                                 <ProfileCard profile={profile} signUp={signUp} />
                                 <div className="mt-2 empty:hidden">
                                    <SocialHandlesLine userId={row.userId} />
                                 </div>
                              </Fold>
                              {/* Indonesia track: how to reach them (WhatsApp/Telegram/Facebook), Walt address, KYC + income doc. */}
                              <IndonesiaContactCard userId={row.userId} />
                              <BotAnswersCard records={botAnswers} />
                              {/* Every proof they ever sent (income docs, pre-screening, proof requests) with the AI's read: team only. */}
                              <Fold title="Full AI reads of their proof and answers">
                                 <ProofHistory userId={row.userId} />
                              </Fold>
                           </div>
                        ) : null}
                        {/* The bar's way to know the end is in view. */}
                        <div aria-hidden="true" className="-mt-4 h-px shrink-0" data-part-end="" />
                     </div>
                     <div className="contents" ref={setPaperSlot} />
                  </div>
               </aside>

               {/* Right: the call itself, in the order it happens. */}
               <div className="min-w-0 scroll-mt-40 space-y-5 pb-8" ref={questionsRef}>
                  {!profile && !error ? (
                     <div
                        aria-busy="true"
                        aria-label="Loading the call sheet"
                        className="space-y-4 rounded-2xl border border-[#e7e1f4] bg-white p-5"
                     >
                        {[0, 1, 2, 3].map((i) => (
                           <div className="h-10 animate-pulse rounded-lg bg-[#efeafb] motion-reduce:animate-none" key={i} />
                        ))}
                     </div>
                  ) : null}
                  {profile ? (
                     <>
                        <FormCheckBar answers={answers} busy={rechecking} onRecheck={() => void recheck()} transcript={transcript} />
                        <Part hint="Read the brief back to them and fix anything that is wrong." title="Confirm who they are">
                           <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
                              <Question title="Full name">
                                 <input
                                    aria-label="Full name"
                                    className={INPUT}
                                    onChange={(e) => set('fullName', e.target.value)}
                                    placeholder="Their name"
                                    value={answers.fullName ?? ''}
                                 />
                                 {checkLine('fullName')}
                              </Question>
                              <Question title="What do they do?">
                                 <input
                                    aria-label="What do they do?"
                                    className={INPUT}
                                    onChange={(e) => set('role', e.target.value)}
                                    placeholder="Job or specialty"
                                    value={answers.role ?? ''}
                                 />
                                 {checkLine('role')}
                              </Question>
                              {/* Said on the call, not proven: a paper's start date wins on the scorecard. Never rejects. */}
                              <div className="sm:col-span-2">
                                 <Question hint="What they tell you. A paper can correct it later." title="How long in this job?">
                                    <Segments
                                       onPick={pickJobTime}
                                       options={JOB_START_BANDS.map((b) => ({
                                          value: b,
                                          label: JOB_TIME_LABEL[b],
                                          testId: `job-time-${b}`
                                       }))}
                                       value={answers.jobTime}
                                    />
                                 </Question>
                              </div>
                              <Question title="Facebook">
                                 <input
                                    aria-label="Facebook"
                                    className={INPUT}
                                    onChange={(e) => set('facebookUrl', e.target.value)}
                                    placeholder="facebook.com/…"
                                    value={answers.facebookUrl ?? ''}
                                 />
                                 {checkLine('facebookUrl')}
                              </Question>
                              <Question title="TikTok">
                                 <input
                                    aria-label="TikTok"
                                    className={INPUT}
                                    onChange={(e) => set('tiktokUrl', e.target.value)}
                                    placeholder="tiktok.com/@…"
                                    value={answers.tiktokUrl ?? ''}
                                 />
                                 {checkLine('tiktokUrl')}
                              </Question>
                              <Question title="Referred by">
                                 <select
                                    aria-label="Referred by"
                                    className={INPUT}
                                    onChange={(e) => void pickReferrer(e.target.value)}
                                    value={referredBy}
                                 >
                                    <option value="">Pick one</option>
                                    {INFLUENCERS.map((i) => (
                                       <option key={i.code} value={i.code}>
                                          {i.label}
                                       </option>
                                    ))}
                                    <option value="other">Someone else / nobody</option>
                                 </select>
                                 {referralMsg ? (
                                    <p className={`mt-1 text-[13px] ${referralMsg.ok ? 'text-[#17663a]' : 'text-[#b42318]'}`}>
                                       {referralMsg.text}
                                    </p>
                                 ) : null}
                              </Question>
                              <Question title="How do they know us?">
                                 <input
                                    aria-label="How do they know us?"
                                    className={INPUT}
                                    onChange={(e) => set('referral', e.target.value)}
                                    placeholder="e.g. Saw a Facebook poster"
                                    value={answers.referral ?? ''}
                                 />
                                 {checkLine('referral')}
                              </Question>
                           </div>
                        </Part>

                        <Part title="The loan">
                           <Question title="Loan today: how would they use it for an immediate win?">
                              <textarea
                                 aria-label="How would they use the loan?"
                                 className={`${INPUT} h-[76px] resize-y`}
                                 onChange={(e) => set('loanUse', e.target.value)}
                                 placeholder="Their words"
                                 value={answers.loanUse ?? ''}
                              />
                              {checkLine('loanUse')}
                           </Question>
                           <Question hint="Pick all they use." title="Local exchange they use">
                              <div className="flex flex-wrap gap-2">
                                 {EXCHANGES.map((ex) => {
                                    const on = (answers.exchanges ?? []).includes(ex);
                                    return (
                                       <button
                                          aria-pressed={on}
                                          className={`min-h-9 rounded-lg border px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6d3cff] ${on ? 'border-[#6d3cff] bg-[#6d3cff] text-white' : 'border-[#d9d0f0] text-[#1c1530] hover:bg-[#f6f3fc]'}`}
                                          key={ex}
                                          onClick={() => toggleExchange(ex)}
                                          type="button"
                                       >
                                          {ex}
                                       </button>
                                    );
                                 })}
                              </div>
                              {checkLine('exchanges')}
                           </Question>
                        </Part>

                        <Part hint="Tick each one as you cover it." title="Before you hang up">
                           <div>
                              <Tick
                                 on={Boolean(answers.showedCashInOut)}
                                 onToggle={() => set('showedCashInOut', !answers.showedCashInOut)}
                                 title="Showed how to cash out and repay"
                              >
                                 {formCheck ? checkLine('showedCashInOut') : null}
                              </Tick>
                              <Tick
                                 on={Boolean(answers.informedTerms)}
                                 onToggle={() => set('informedTerms', !answers.informedTerms)}
                                 title="Explained the repayment terms: a default is flagged right away and means a permanent ban across all affiliated platforms"
                              >
                                 {formCheck ? checkLine('informedTerms') : null}
                              </Tick>
                              <Tick
                                 on={Boolean(answers.addedEmma)}
                                 onToggle={() => set('addedEmma', !answers.addedEmma)}
                                 title="Added Emma Moodeng and Voices Against Unfair Loan on Facebook"
                              >
                                 <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-[#6b6280]">
                                    <button
                                       className={QUIET_BUTTON}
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
                              </Tick>
                           </div>
                        </Part>

                        <Part title="Your decision">
                           <Question title="Notes">
                              <textarea
                                 aria-label="Notes"
                                 className={`${INPUT} h-[180px] min-h-[96px] resize-y`}
                                 onChange={(e) => (setNotes(e.target.value), touch())}
                                 value={notes}
                              />
                              <p className="mt-1 text-[13px] text-[#6b6280]">
                                 Start a line with <b className="font-semibold text-[#1c1530]">ask:</b> to send it to them as written. Write{' '}
                                 <b className="font-semibold text-[#1c1530]">skip: bank statement</b> to not ask for it.
                              </p>
                           </Question>
                           <Question title="Red flags, if any">
                              <textarea
                                 aria-label="Red flags"
                                 className={`${INPUT} h-[76px] min-h-[60px] resize-y`}
                                 onChange={(e) => (setRedFlags(e.target.value), touch())}
                                 value={redFlags}
                              />
                           </Question>
                           <Question hint="Are they trying to build something? 1 is no plan, 5 is already building." title="Ambition">
                              <Segments
                                 onPick={pickAmbition}
                                 options={oneToFive.map((n) => ({
                                    value: n,
                                    label: n,
                                    name: `Ambition ${n}: ${AMBITION_LABEL[n]}`,
                                    testId: `ambition-${n}`
                                 }))}
                                 value={answers.ambition}
                              />
                              <p className="mt-1 text-[13px] text-[#6b6280]" data-testid="ambition-label">
                                 {answers.ambition ? AMBITION_LABEL[answers.ambition] : 'Not rated'}
                              </p>
                           </Question>
                           <Question
                              hint={
                                 decision
                                    ? '1 rejects them, 5 is great. For the rest: Showed up at the bottom, then yes or no to a loan.'
                                    : '1 rejects them, 5 is great. For the rest: Showed up on the Calls screen, then yes or no to a loan.'
                              }
                              title="Lend to them?"
                           >
                              <Segments
                                 onPick={(n) => void pickScore(n)}
                                 options={oneToFive.map((n) => ({ value: n, label: n, name: n === 1 ? '1: reject' : undefined }))}
                                 value={score}
                              />
                              {rejectNote ? <p className="mt-1.5 whitespace-pre-line text-sm text-[#b42318]">{rejectNote}</p> : null}
                           </Question>
                           <Question hint="Optional. Asking for more than this needs a team override." title="Loan cap">
                              <LoanCapBox userId={row.userId} />
                           </Question>
                        </Part>
                        <TranscriptBlock transcript={transcript} />
                     </>
                  ) : null}
               </div>
            </div>
         </div>
         {decisionBar && !followingUp ? (
            <div className="sticky bottom-0 z-10 border-t border-[#e7e1f4] bg-white" ref={setFoot}>
               <div className="mx-auto max-w-[1400px] px-5 py-2.5">{decisionBar}</div>
            </div>
         ) : null}
         {followingUp ? (
            <CallFollowupsPanel
               decision={decisionBar}
               firstName={(answers.fullName || profile?.displayName || '').trim().split(/\s+/)[0] || null}
               name={name}
               notes={notes}
               onBack={() => setFollowingUp(false)}
               onFinish={close}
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
