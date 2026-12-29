'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { approveCleanForLoan } from '@/app/admin/adminSupabase';
import { NOT_FIT_REASONS } from '@/app/admin/applicantSorting';
import PaperCards from '@/app/admin/approvals/PaperCards';
import { firstOlder, paperQueue, queueWords } from '@/app/admin/approvals/paperQueue';
import {
   ANSWER_DAYS,
   isOurs,
   loadPreScreeningsToDecide,
   PAPER_PERSON_COLUMNS,
   type PaperPerson,
   type PaperToDecide,
   preScreeningNeedsDecision,
   rowsInQueue,
   waitingText,
   withOlderRows
} from '@/app/admin/approvals/papersToDecide';
import { usePaperQueueLive, useShowParam } from '@/app/admin/approvals/usePaperList';
import { type GoalCheck, goalCheckView } from '@/app/admin/goalCheck';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { openPdfCopy } from '@/app/admin/openPdfCopy';
import { PageIcon } from '@/app/admin/PageIcon';
import { newPeople } from '@/app/admin/rulesMap/mapPeople';
import RulesMap from '@/app/admin/rulesMap/RulesMap';
import { savedFlag } from '@/app/admin/savedFlag';
import { type HearChecks, hearCheckView, type SecondListen, secondListenView } from '@/app/admin/secondListen';
import { CALL_LOCKED, isSpendingLocked, useMaySkipSpending, useNotSeen } from '@/app/admin/spendingSeen';
import PersonLink from '@/app/admin/trail/PersonLink';
import { answersToShow, unsentWords } from '@/app/admin/unfinishedAnswers';
import { useCleanForLoan } from '@/app/admin/useCleanForLoan';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Pre-screenings from moodeng.app/screen/<affiliate code> (optional, done before sign-up). Each card
 * is one person: the AI's grade, what they said to each question, and the clip to watch. "Signed up"
 * shows once the same browser made an account. The grade is advice only — nothing checks it.
 * Database: supabase/migrations/20261116180000_pre_screening.sql.
 */

type Question = { id: string; text: string; kind?: string };
// v2 (migration 20261120170500): job photos (photo + timing), the certificate (doc), coached answers
// (first + coach) and the medical choice.
type Answer = {
   q: string;
   video: string | null;
   audio: string | null;
   seconds: number;
   text?: string | null;
   first?: string | null;
   coach?: string | null;
   choice?: string | null;
   photo?: string | null;
   doc?: string | null;
   source?: string | null;
   asked_at?: string | null;
   uploaded_at?: string | null;
   late?: boolean | null;
   alt?: boolean | null;
   skip?: boolean | null;
   skip_reason?: string | null;
};
type Medical = { severity: 'none' | 'low' | 'medium' | 'high'; loan_for: string | null; condition: string | null; note: string };
const MEDICAL_BADGE: Record<Medical['severity'], string> = { none: '🟢 none', low: '🟢 low', medium: '🟡 medium', high: '🔴 HIGH' };
const photoTiming = (a: Answer) => {
   if (a.skip) return `⚠️ Skipped${a.skip_reason ? ` (${a.skip_reason})` : ''}`;
   const asked = a.asked_at ? Date.parse(a.asked_at) : NaN;
   const sent = a.uploaded_at ? Date.parse(a.uploaded_at) : NaN;
   const gap = Number.isFinite(asked) && Number.isFinite(sent) ? Math.round((sent - asked) / 1000) : null;
   return [
      a.uploaded_at ? `Sent ${bkk(a.uploaded_at)} BKK` : null,
      gap != null ? `${Math.floor(gap / 60)}m${String(gap % 60).padStart(2, '0')}s after the ask` : null,
      a.source === 'file' ? 'camera app' : a.source === 'camera' ? 'in-page camera' : null,
      a.alt ? '“not at work” option' : null,
      a.late ? '⚠️ LATE' : null
   ]
      .filter(Boolean)
      .join(' · ');
};
type ClipCheck = {
   person_visible: boolean | null;
   one_person: boolean | null;
   live_person: boolean | null;
   reading: boolean | null;
   language: string | null;
   note: string;
};
type GradedAnswer = { q: string; transcript: string | null; score: number | null; note: string; seen?: ClipCheck | null };
type IncomeFile = { path: string; name: string; mime: string; size: number };
type IncomeRead = {
   readable: boolean;
   doc_type: string | null;
   holder_name: string | null;
   institution: string | null;
   currency: string | null;
   period_start: string | null;
   period_end: string | null;
   months_covered: number | null;
   transactions: number;
   monthly_in: number | null;
   monthly_income_usd: number | null;
   warnings: string[];
};
type FollowupQuestion = { en?: string | null; team?: string | null; local?: string | null };
type FollowupAnswer = { at?: string | null; text?: string | null; photo?: string | null };
type PreScreening = {
   id: string;
   name: string;
   ref_code: string | null;
   status: 'open' | 'sent' | 'graded' | 'failed';
   video_watched: boolean;
   videos_watched: number | null;
   questions: Question[];
   answers: Answer[];
   /** Saved so far by someone who has not pressed Send (unfinishedAnswers.ts). */
   draft_answers?: Record<string, Partial<Answer> | null> | null;
   draft_at?: string | null;
   income_files: IncomeFile[] | null;
   grade: {
      summary?: string;
      unheard?: number;
      answers?: GradedAnswer[];
      income?: { files: number; read: IncomeRead | null; score: number | null; note: string } | null;
      flags?: string[];
      medical?: Medical | null;
      /** The AI's 0–100 chance they'd repay a first loan on time, and why. */
      repay_chance?: number | null;
      repay_reasons?: string[];
      /** What each question came to, and what did not fit (supabase/functions/_shared/goalCheck.ts). */
      goal_check?: GoalCheck | null;
   } | null;
   /** What the second AI heard in their video (supabase/functions/_shared/secondListener.ts). */
   second_listen: SecondListen | null;
   hear_checks?: HearChecks | null;
   score: number | null;
   verdict: 'good' | 'ok' | 'weak' | null;
   grade_error: string | null;
   user_id: string | null;
   browser: string | null;
   files_removed_at: string | null;
   created_at: string;
   team_decision: 'good' | 'not_fit' | null;
   team_decided_by: string | null;
   team_reason: string | null;
   /** Questions the team or the AI sent after the pre-screening, and what came back on Messenger. */
   followup_questions: FollowupQuestion[] | null;
   followup_answers: FollowupAnswer[] | null;
   user: (PaperPerson & { username: string | null; email: string | null }) | null;
};

const SELECT = `id, name, ref_code, status, video_watched, videos_watched, income_files, questions, answers, draft_answers, draft_at, grade, second_listen, hear_checks, score, verdict, grade_error, user_id, browser, files_removed_at, created_at, team_decision, team_decided_by, team_reason, followup_questions, followup_answers, user:users(username, email, ${PAPER_PERSON_COLUMNS})`;

const VERDICT: Record<string, { label: string; className: string }> = {
   good: { label: '🟢 Good', className: 'bg-emerald-600 text-white' },
   ok: { label: '🟡 OK', className: 'bg-amber-500 text-black' },
   weak: { label: '🔴 Weak', className: 'bg-red-600 text-white' }
};

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const errorMessage = (err: unknown) => {
   const words = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
   return /statement timeout/i.test(words) ? 'The database was busy and stopped. Press Refresh to try again.' : words;
};

const pill = 'rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]';
const pillOn = 'rounded-full bg-amber-500 px-4 py-1.5 text-sm font-black text-[#1a0f2e]';

/** What each question came to; what was checked and fits is folded away. */
function GoalCheckBox({ check }: { check: GoalCheck | null | undefined }) {
   const view = goalCheckView(check);
   if (!view) return null;
   if (view.failed) return <p className="mt-2 text-sm text-[#a89bb8]">The goal check did not finish, so this was graded the usual way.</p>;
   const open = view.problems.filter((p) => !p.fine);
   const fine = view.problems.filter((p) => p.fine);
   return (
      <div className="mt-3 rounded-2xl bg-[#241044] p-3 text-sm text-[#e6def5]">
         <p className="font-black">What we know</p>
         {view.aiLine ? <p className="text-[#a89bb8]">{view.aiLine}</p> : null}
         {view.notes.map((n) => (
            <p className="text-[#a89bb8]" key={n}>
               {n}
            </p>
         ))}
         <ul className="mt-1 space-y-1">
            {view.goals.map((g) => (
               <li key={g.key}>{g.line}</li>
            ))}
         </ul>
         {open.length ? (
            <ul className="mt-2 space-y-1 font-bold text-amber-300">
               {open.map((p) => (
                  <li key={p.key}>{p.line}</li>
               ))}
            </ul>
         ) : null}
         {fine.length ? (
            <details className="mt-2 text-[#a89bb8]">
               <summary className="cursor-pointer">Checked, and it fits ({fine.length})</summary>
               <ul className="mt-1 space-y-1">
                  {fine.map((p) => (
                     <li key={p.key}>{p.line}</li>
                  ))}
               </ul>
            </details>
         ) : null}
      </div>
   );
}

/** With `userId`: only that person's pre-screening (videos, answers, proof photos, AI score) — call sheet + account. */
export default function PreScreeningSection({ userId }: { userId?: string } = {}) {
   const [rows, setRows] = useState<PreScreening[]>([]);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState<string | null>(null);
   const [onlySignedUp, setOnlySignedUp] = useState(false);
   // What still needs a decision (papersToDecide.ts), who is held up by it first; null until it has loaded.
   const [queue, setQueue] = useState<PaperToDecide[] | null>(null);
   // The list opens on those; ?show=all shows everyone, decided cards faded.
   const [show, setShow] = useShowParam();
   const everything = show === 'all';
   const [clips, setClips] = useState<Record<string, string>>({});
   const [busy, setBusy] = useState<string | null>(null);
   // ?screen=<id> (the Telegram / Discord card's link): that one first.
   const focusId = useMemo(() => (userId ? null : new URLSearchParams(window.location.search).get('screen')), [userId]);

   const load = useCallback(async () => {
      setLoading(true);
      const base = getSupabaseBrowserClient().from('pre_screenings').select(SELECT);
      // One person's page also shows one they started and never finished: hiding it read as "never started".
      const query = userId ? base.eq('user_id', userId) : base.neq('status', 'open');
      try {
         const [{ data, error: loadError }, waiting] = await Promise.all([
            query.order('created_at', { ascending: false }).limit(100),
            userId ? null : loadPreScreeningsToDecide()
         ]);
         if (loadError) throw loadError;
         const newest = (data ?? []) as unknown as PreScreening[];
         setRows(
            waiting
               ? await withOlderRows(newest, [focusId, ...waiting.map((p) => p.id)], async (ids) => {
                    const { data: older, error: olderError } = await getSupabaseBrowserClient()
                       .from('pre_screenings')
                       .select(SELECT)
                       .in('id', ids);
                    if (olderError) throw olderError;
                    return (older ?? []) as unknown as PreScreening[];
                 })
               : newest
         );
         setQueue(waiting);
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
   usePaperQueueLive(!userId, queue, loadPreScreeningsToDecide, load);

   const play = useCallback(async (path: string) => {
      try {
         const { data, error: urlError } = await getSupabaseBrowserClient()
            .storage.from('pre-screenings')
            .createSignedUrl(await openPdfCopy('pre-screenings', path), 600);
         if (urlError || !data?.signedUrl) throw urlError ?? new Error('No link');
         setClips((prev) => ({ ...prev, [path]: data.signedUrl }));
      } catch (err) {
         setError(errorMessage(err));
      }
   }, []);

   const regrade = useCallback(
      async (id: string) => {
         setBusy(id);
         const { error: rpcError } = await getSupabaseBrowserClient().rpc('regrade_pre_screening', { p_id: id });
         if (rpcError) setError(rpcError.message);
         else window.setTimeout(() => void load(), 15000);
         setBusy(null);
      },
      [load]
   );

   // ✅ Approve for call / ❌ Not a fit — same as the Telegram card's buttons (❌ turns their account down).
   // ❌ asks why first (the reason teaches the AI, same list as the Telegram card).
   const [askingReason, setAskingReason] = useState<string | null>(null);
   const notSeen = useNotSeen(rows.flatMap((r) => (r.user_id && r.status !== 'open' && !r.team_decision ? [r.user_id] : [])));
   const maySkip = useMaySkipSpending(notSeen.size > 0);
   const decide = useCallback(
      async (row: PreScreening, decision: 'good' | 'not_fit', reason?: string) => {
         if (
            decision === 'not_fit' &&
            !window.confirm(
               `Not a fit (${reason ?? 'no reason'}): ${row.name}. ${row.user_id ? 'Their account is turned down now' : 'If they sign up, the account is turned down'}. Continue?`
            )
         )
            return;
         const missing = decision === 'good' && row.user_id ? notSeen.get(row.user_id) : undefined;
         if (missing && !window.confirm(`${missing}.\n\nApprove ${row.name} for a call anyway?`)) return;
         setAskingReason(null);
         setBusy(row.id);
         const { error: rpcError } = await getSupabaseBrowserClient().rpc('decide_pre_screening', {
            p_id: row.id,
            p_decision: decision,
            p_reason: reason ?? null
         });
         if (rpcError)
            setError(
               isSpendingLocked(rpcError) ? `${row.name}: we have not seen the account they spend from. ${CALL_LOCKED}` : rpcError.message
            );
         else {
            homeWorkDone('pre-screening');
            await load();
         }
         setBusy(null);
      },
      [load, notSeen]
   );

   const { ordered, recent, older } = paperQueue(queue);
   // Everything is in and nothing looks odd: no call needed, they can borrow now (George, 2026-12-27). Only on their newest one.
   const openRows = rows.filter(
      (r, i) =>
         r.user_id &&
         r.status !== 'open' &&
         r.team_decision !== 'not_fit' &&
         r.user?.loan_access_status !== 'approved' &&
         r.user?.loan_access_status !== 'rejected' &&
         rows.findIndex((x) => x.user_id === r.user_id && x.status !== 'open') === i
   );
   const clean = useCleanForLoan(openRows.map((r) => r.user_id as string));
   const loanIds = new Set(openRows.filter((r) => clean.has(r.user_id as string)).map((r) => r.id));
   const approveLoan = useCallback(
      async (row: PreScreening) => {
         if (
            !window.confirm(
               `Approve for loan, no call: ${row.name}. Everything is in and nothing looks odd. They are told now that they can borrow. Continue?`
            )
         )
            return;
         setBusy(row.id);
         try {
            const got = await approveCleanForLoan(row.id);
            if (got.ok) homeWorkDone('pre-screening');
            await load();
            setError(got.ok ? null : got.summary);
         } catch {
            setError('No answer came back. Open the person and check before you try again.');
         } finally {
            setBusy(null);
         }
      },
      [load]
   );

   const focused = rows.find((r) => r.id === focusId);
   const shown = [
      ...(focused ? [focused] : []),
      ...(userId || everything ? rows : rowsInQueue(rows, ordered)).filter((r) => r !== focused && (!onlySignedUp || r.user_id))
   ];
   const olderAt =
      userId || everything
         ? -1
         : firstOlder(
              shown.map((r) => r.id),
              older,
              focused?.id
           );
   const trail = userId ? undefined : { label: 'Pre-screenings', ids: shown.map((r) => r.user_id) };
   const waits = new Map((queue ?? []).map((paper) => [paper.id, paper.waitingSince]));
   const mapPeople = useMemo(() => newPeople(rows), [rows]);

   return (
      <section className="space-y-4">
         {userId ? (
            <p className="text-sm font-black uppercase text-[#a89bb8]">Pre-screening · team only</p>
         ) : (
            <div className="flex flex-wrap items-end justify-between gap-3">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="pre-screening" />
                     Pre-screenings{' '}
                     {queue ? (
                        <span className="text-base font-bold text-[#a89bb8]">({queueWords(recent.length, older.length)})</span>
                     ) : null}
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     People who did moodeng.app/screen before signing up. The AI hears each answer and scores what was said — it does not
                     watch the video, so open the clips yourself. People already approved, rejected or banned are only under Everything, and
                     so is anyone we asked something in the last {ANSWER_DAYS} days: it is their turn.
                  </p>
               </div>
               <div className="flex flex-wrap gap-2">
                  <button aria-pressed={!everything} className={everything ? pill : pillOn} onClick={() => setShow(null)} type="button">
                     Needs a decision{queue ? ` (${recent.length})` : ''}
                  </button>
                  <button aria-pressed={everything} className={everything ? pillOn : pill} onClick={() => setShow('all')} type="button">
                     Everything
                  </button>
                  <button className={pill} onClick={() => setOnlySignedUp((v) => !v)} type="button">
                     {onlySignedUp ? 'Show everyone' : 'Only signed up'}
                  </button>
                  <button className={pill} onClick={() => void load()} type="button">
                     {loading ? 'Loading…' : 'Refresh'}
                  </button>
               </div>
            </div>
         )}
         {userId ? null : <RulesMap side="new" people={mapPeople} />}
         {error ? <p className="text-sm font-bold text-red-300">{error}</p> : null}
         {!shown.length && !loading && !error ? (
            <p className="text-base font-bold text-[#6f6385]">
               {userId
                  ? 'No pre-screening linked to this account.'
                  : onlySignedUp
                    ? 'Nobody who signed up here.'
                    : everything
                      ? 'Nobody yet.'
                      : 'Nobody is waiting for a decision.'}
            </p>
         ) : null}

         <PaperCards olderAt={olderAt}>
            {shown.map((row) => {
               const verdict = row.verdict ? VERDICT[row.verdict] : null;
               const given = answersToShow<Answer>(row);
               return (
                  <li
                     className={`rounded-2xl border-2 p-4 transition-opacity ${row.id === focusId ? 'border-[#7661f9] bg-[#1d1233]' : 'border-[#2b1d45] bg-[#150c26]'} ${row.team_decision && row.id !== focusId && !userId ? 'opacity-50 hover:opacity-100' : ''}`}
                     key={row.id}
                  >
                     <div className="flex flex-wrap items-center gap-2">
                        {trail && row.user_id ? (
                           <PersonLink className="text-lg font-black underline underline-offset-4" trail={trail} userId={row.user_id}>
                              {row.name}
                           </PersonLink>
                        ) : (
                           <span className="text-lg font-black">{row.name}</span>
                        )}
                        {row.team_decision ? (
                           <span
                              className={`rounded-full px-3 py-0.5 text-sm font-black ${row.team_decision === 'good' ? 'bg-emerald-900/60 text-emerald-200' : 'bg-red-900/60 text-red-200'}`}
                           >
                              {row.team_decision === 'good' ? '✅ Checked' : '❌ Checked'}
                              {row.team_decided_by ? ` · ${row.team_decided_by}` : ''}
                           </span>
                        ) : row.status === 'open' ? null : preScreeningNeedsDecision(row) ? (
                           <span className="rounded-full bg-amber-500 px-3 py-0.5 text-sm font-black text-[#1a0f2e]">
                              👀 To check · {waitingText(waits.get(row.id) ?? row.created_at)}
                           </span>
                        ) : (
                           <span className="rounded-full bg-[#241044] px-3 py-0.5 text-sm font-bold text-[#a89bb8]">
                              No decision needed:{' '}
                              {row.user?.loan_access_status === 'approved'
                                 ? 'already approved'
                                 : row.user?.loan_access_status === 'rejected'
                                   ? 'already rejected'
                                   : isOurs(row.user, row.name)
                                     ? 'our own test'
                                     : 'already closed'}
                           </span>
                        )}
                        {verdict ? (
                           <span className={`rounded-full px-3 py-0.5 text-sm font-black ${verdict.className}`}>
                              {verdict.label} · {row.score}/100
                              {row.grade?.unheard ? ` · ${row.grade.unheard} not heard` : ''}
                           </span>
                        ) : (
                           <span className="rounded-full bg-[#3a2d4f] px-3 py-0.5 text-sm font-black text-[#cfc6dd]">
                              {row.status === 'open'
                                 ? 'Started, not finished'
                                 : row.status === 'sent'
                                   ? 'AI is grading…'
                                   : 'Not graded — watch the clips'}
                           </span>
                        )}
                        {row.user_id ? (
                           <span className="rounded-full bg-emerald-900/60 px-3 py-0.5 text-sm font-black text-emerald-200">
                              ✅ Signed up{row.user?.username ? ` · @${row.user.username}` : row.user?.email ? ` · ${row.user.email}` : ''}
                           </span>
                        ) : (
                           <span className="rounded-full bg-[#241044] px-3 py-0.5 text-sm font-bold text-[#a89bb8]">No account yet</span>
                        )}
                     </div>
                     <p className="mt-1 text-sm text-[#a89bb8]">
                        {bkk(row.created_at)} · {row.ref_code ? `affiliate ${row.ref_code}` : 'no affiliate code'}
                        {row.videos_watched === 0 && row.video_watched ? '' : ' · '}
                        {row.status === 'open'
                           ? row.draft_at
                              ? `last answer saved ${bkk(row.draft_at)}`
                              : 'no answer saved yet'
                           : row.videos_watched === 0 && row.video_watched
                             ? null
                             : row.videos_watched != null
                               ? row.video_watched
                                  ? `watched all ${row.videos_watched} videos`
                                  : `⚠️ watched ${row.videos_watched} video${row.videos_watched === 1 ? '' : 's'} to the end`
                               : row.video_watched
                                 ? 'watched the video'
                                 : '⚠️ did not finish the video'}
                        {row.browser ? ` · ${row.browser}` : ''}
                     </p>
                     {row.grade?.summary ? <p className="mt-2 text-base font-bold text-[#e6def5]">{row.grade.summary}</p> : null}
                     {row.grade?.repay_chance != null ? (
                        <p className="mt-1 text-sm text-[#cfc6dd]">
                           🎯 AI: {row.grade.repay_chance}% chance of repaying a first loan on time
                           {row.grade.repay_reasons?.length ? ` — ${row.grade.repay_reasons.join('; ')}` : ''}
                        </p>
                     ) : null}
                     {row.grade?.flags?.length ? (
                        <ul className="mt-2 space-y-1">
                           {row.grade.flags.map(savedFlag).map((f) => (
                              <li className="text-sm font-bold text-amber-300" key={f}>
                                 ⚠️ {f}
                              </li>
                           ))}
                        </ul>
                     ) : null}
                     <GoalCheckBox check={row.grade?.goal_check} />

                     <ol className="mt-3 space-y-3">
                        {row.questions.map((q, i) => {
                           const answer = given.find((a) => a.q === q.id);
                           const graded = row.grade?.answers?.find((a) => a.q === q.id);
                           const path = answer?.video ?? answer?.audio ?? answer?.photo ?? answer?.doc ?? null;
                           const isFile = Boolean(answer?.photo || answer?.doc);
                           const second = secondListenView(row.second_listen, q.id, answer?.audio);
                           const sound = hearCheckView(row.hear_checks, q.id, answer?.audio);
                           const words = unsentWords(row, answer?.audio);
                           return (
                              <li className="rounded-xl bg-[#1b1030] p-3" key={q.id}>
                                 <p className="text-sm font-black text-[#cfc6dd]">
                                    {i + 1}. {q.text}{' '}
                                    <span className="text-[#a89bb8]">
                                       {q.kind === 'medical'
                                          ? '· graded apart'
                                          : graded?.score != null
                                            ? `· ${graded.score}/10`
                                            : '· no score'}
                                    </span>
                                 </p>
                                 <p className="mt-1 text-base text-white">
                                    {answer?.text ? (
                                       <>
                                          <span className="mr-1 rounded bg-[#241044] px-1.5 py-0.5 text-xs font-bold text-[#a89bb8]">
                                             typed
                                          </span>
                                          “{answer.text}”
                                       </>
                                    ) : graded?.transcript ? (
                                       `“${graded.transcript}”`
                                    ) : words ? (
                                       `“${words}”`
                                    ) : answer?.photo ? (
                                       <span className="text-[#cfc6dd]">📸 {photoTiming(answer)}</span>
                                    ) : answer?.skip ? (
                                       <span className="text-[#a89bb8]">
                                          {q.kind === 'photo' ? photoTiming(answer) : 'Skipped (optional).'}
                                       </span>
                                    ) : answer?.doc ? (
                                       <span className="text-[#cfc6dd]">📄 Sent</span>
                                    ) : (
                                       <span className="text-[#a89bb8]">
                                          {row.status === 'open' && !path ? 'Not answered yet.' : 'Not heard.'}
                                       </span>
                                    )}
                                 </p>
                                 {second ? (
                                    <div className={`mt-1 text-sm ${second.differs ? 'text-[#ffd479]' : 'text-[#a89bb8]'}`}>
                                       <p>👂 {second.line}</p>
                                       {second.differs && second.heard ? <p className="mt-1">Second AI heard: “{second.heard}”</p> : null}
                                    </div>
                                 ) : null}
                                 {sound ? (
                                    <div className="mt-1 text-sm text-[#ffd479]">
                                       <p>🎙 {sound.line}</p>
                                       {sound.words ? <p className="mt-1">The speech AI wrote: “{sound.words}”</p> : null}
                                    </div>
                                 ) : null}
                                 {answer?.text && answer.video ? (
                                    <p className="mt-1 text-sm text-[#ffd479]">
                                       🔇 Our AI could not hear their video, so they typed. Watch it before you decide.
                                    </p>
                                 ) : null}
                                 {answer?.first && answer.first !== answer.text ? (
                                    <p className="mt-1 text-sm text-[#cfc6dd]">
                                       ✍️ First try: “{answer.first}” <span className="text-[#a89bb8]">· hint: {answer.coach}</span>
                                    </p>
                                 ) : answer?.coach ? (
                                    <p className="mt-1 text-sm text-[#a89bb8]">✍️ Got a hint ({answer.coach}), kept the answer.</p>
                                 ) : null}
                                 {q.kind === 'medical' && row.grade?.medical ? (
                                    <p className="mt-1 text-sm font-bold text-[#e6def5]">
                                       🩺 {MEDICAL_BADGE[row.grade.medical.severity]}
                                       {row.grade.medical.loan_for ? ` · loan: ${row.grade.medical.loan_for}` : ''}
                                       {row.grade.medical.note ? (
                                          <span className="font-normal text-[#a89bb8]"> · {row.grade.medical.note}</span>
                                       ) : null}
                                    </p>
                                 ) : null}
                                 {graded?.note ? <p className="mt-1 text-sm text-[#a89bb8]">{graded.note}</p> : null}
                                 {graded?.seen?.note ? (
                                    <p className="mt-1 text-sm text-[#cfc6dd]">
                                       🎥 {graded.seen.note}
                                       {graded.seen.language ? <span className="text-[#a89bb8]"> · {graded.seen.language}</span> : null}
                                    </p>
                                 ) : null}
                                 {path && clips[path] && isFile ? (
                                    answer?.photo ? (
                                       <img alt="Job photo" className="mt-2 max-h-[360px] rounded-lg" src={clips[path]} />
                                    ) : (
                                       <a className={`${pill} mt-2 inline-block`} href={clips[path]} rel="noreferrer" target="_blank">
                                          📄 Open the file
                                       </a>
                                    )
                                 ) : path && isFile && !row.files_removed_at ? (
                                    <button className={`${pill} mt-2`} onClick={() => void play(path)} type="button">
                                       {answer?.photo ? '📸 Show photo' : '📄 Get the file'}
                                    </button>
                                 ) : path && clips[path] ? (
                                    answer?.video ? (
                                       <video className="mt-2 max-h-[360px] rounded-lg" controls playsInline src={clips[path]} />
                                    ) : (
                                       <audio className="mt-2 w-full" controls src={clips[path]} />
                                    )
                                 ) : path && !row.files_removed_at ? (
                                    <button className={`${pill} mt-2`} onClick={() => void play(path)} type="button">
                                       ▶️ {answer?.video ? 'Watch' : 'Listen (no video)'}
                                       {answer?.seconds ? ` · ${answer.seconds}s` : ''}
                                    </button>
                                 ) : (
                                    <p className="mt-2 text-sm text-[#6f6385]">
                                       {path
                                          ? 'Clip removed (older than 30 days, never signed up).'
                                          : answer?.text
                                            ? 'Typed answer.'
                                            : row.status === 'open'
                                              ? null
                                              : 'No clip for this answer.'}
                                    </p>
                                 )}
                              </li>
                           );
                        })}
                     </ol>
                     <Followups clips={clips} onOpen={play} row={row} />
                     <IncomeProof clips={clips} onOpen={play} row={row} />
                     <div className="mt-3 flex flex-wrap items-center gap-3">
                        {loanIds.has(row.id) ? (
                           <button className={pillOn} disabled={busy === row.id} onClick={() => void approveLoan(row)} type="button">
                              ✅ Approve for loan (all papers in, nothing odd, no call needed)
                           </button>
                        ) : null}
                        {row.team_decision ? (
                           <span
                              className={`rounded-full px-3 py-1 text-sm font-black ${row.team_decision === 'good' ? 'bg-emerald-900/60 text-emerald-200' : 'bg-red-900/60 text-red-200'}`}
                           >
                              {row.team_decision === 'good' ? '✅ Approved for call' : '❌ Not a fit'}
                              {row.team_reason ? ` — ${row.team_reason}` : ''}
                              {row.team_decided_by ? ` · ${row.team_decided_by}` : ''}
                           </span>
                        ) : row.status === 'open' ? null : (
                           <>
                              {row.user_id && notSeen.has(row.user_id) ? (
                                 <span className="w-full text-sm font-semibold text-red-300">
                                    {maySkip ? notSeen.get(row.user_id) : `${notSeen.get(row.user_id)}. ${CALL_LOCKED}`}
                                 </span>
                              ) : null}
                              {/* A rejected account cannot book, and an approved one is past the call: the message would be wrong. */}
                              {row.user?.loan_access_status === 'rejected' || row.user?.loan_access_status === 'approved' ? null : (
                                 <button
                                    className={pill}
                                    disabled={busy === row.id || (!maySkip && !!row.user_id && notSeen.has(row.user_id))}
                                    onClick={() => void decide(row, 'good')}
                                    type="button"
                                 >
                                    ✅ Approve for call
                                 </button>
                              )}
                              {askingReason === row.id ? (
                                 NOT_FIT_REASONS.map((reason) => (
                                    <button
                                       className={pill}
                                       disabled={busy === row.id}
                                       key={reason}
                                       onClick={() => void decide(row, 'not_fit', reason)}
                                       type="button"
                                    >
                                       ❌ {reason}
                                    </button>
                                 ))
                              ) : (
                                 <button className={pill} disabled={busy === row.id} onClick={() => setAskingReason(row.id)} type="button">
                                    ❌ Not a fit
                                 </button>
                              )}
                           </>
                        )}
                        {row.files_removed_at || row.status === 'open' ? null : (
                           <button className={pill} disabled={busy === row.id} onClick={() => void regrade(row.id)} type="button">
                              {busy === row.id ? 'Asking…' : 'Grade again'}
                           </button>
                        )}
                        {row.grade_error ? <span className="text-sm text-amber-300">AI problem: {row.grade_error}</span> : null}
                     </div>
                  </li>
               );
            })}
         </PaperCards>
      </section>
   );
}

/** What we asked after the pre-screening and what they answered. Answers come as a chat, not one per question. */
function Followups({ row, clips, onOpen }: { row: PreScreening; clips: Record<string, string>; onOpen: (path: string) => Promise<void> }) {
   const asked = (row.followup_questions ?? []).map((q) => q.team || q.en || q.local).filter(Boolean);
   const answers = row.followup_answers ?? [];
   if (!asked.length && !answers.length) return null;
   return (
      <div className="mt-3 rounded-xl bg-[#1b1030] p-3" data-testid="prescreen-followups">
         <p className="text-sm font-black text-[#cfc6dd]">💬 Asked after the pre-screening</p>
         <ul className="mt-1 space-y-1">
            {asked.map((q) => (
               <li className="text-sm text-[#a89bb8]" key={q}>
                  {q}
               </li>
            ))}
         </ul>
         {answers.length ? (
            <ul className="mt-2 space-y-1">
               {answers.map((a, i) => (
                  <li className="text-base text-white" key={`${a.at ?? ''}:${i}`}>
                     {a.text ? `“${a.text}”` : null}
                     {a.photo && clips[a.photo] ? (
                        <img alt="Sent as an answer" className="mt-2 max-h-[360px] rounded-lg" src={clips[a.photo]} />
                     ) : a.photo && !row.files_removed_at ? (
                        <button className={pill} onClick={() => void onOpen(a.photo as string)} type="button">
                           📸 Show photo
                        </button>
                     ) : null}
                     {a.at ? <span className="ml-2 text-sm text-[#a89bb8]">{bkk(a.at)}</span> : null}
                  </li>
               ))}
            </ul>
         ) : (
            <p className="mt-2 text-sm text-[#a89bb8]">No answer yet.</p>
         )}
      </div>
   );
}

/** The proof of income they sent: what the AI read from it, its 0-10, and the files to open. */
function IncomeProof({
   row,
   clips,
   onOpen
}: {
   row: PreScreening;
   clips: Record<string, string>;
   onOpen: (path: string) => Promise<void>;
}) {
   const files = row.income_files ?? [];
   const income = row.grade?.income ?? null;
   const read = income?.read ?? null;
   if (!files.length) {
      // Pre-screenings from before the proof step (Nov 17) never had one.
      return row.videos_watched != null ? <p className="mt-3 text-sm font-bold text-[#a89bb8]">📄 No proof of income sent.</p> : null;
   }
   return (
      <div className="mt-3 rounded-xl bg-[#1b1030] p-3">
         <p className="text-sm font-black text-[#cfc6dd]">
            📄 Proof of income · {files.length} file{files.length === 1 ? '' : 's'}{' '}
            <span className="text-[#a89bb8]">{income?.score != null ? `· ${income.score}/10` : '· no score'}</span>
         </p>
         {read?.readable ? (
            <p className="mt-1 text-base text-white">
               {[
                  read.doc_type?.replace(/_/g, ' '),
                  read.holder_name,
                  read.institution,
                  read.period_start && read.period_end ? `${read.period_start} → ${read.period_end}` : null,
                  `${read.transactions} rows`,
                  read.monthly_in != null ? `${read.monthly_in.toLocaleString()} ${read.currency ?? ''} in/month` : null,
                  read.monthly_income_usd != null ? `~$${Math.round(read.monthly_income_usd)}/month` : null
               ]
                  .filter(Boolean)
                  .join(' · ')}
            </p>
         ) : null}
         {income?.note ? <p className="mt-1 text-sm text-[#a89bb8]">{income.note}</p> : null}
         {read?.warnings?.length ? <p className="mt-1 text-sm font-bold text-red-300">🚩 {read.warnings.join(' · ')}</p> : null}
         {row.files_removed_at ? (
            <p className="mt-2 text-sm text-[#6f6385]">Files removed (older than 30 days, never signed up).</p>
         ) : (
            <div className="mt-2 flex flex-wrap gap-2">
               {files.map((f, i) =>
                  clips[f.path] ? (
                     f.mime === 'application/pdf' ? (
                        <a className={pill} href={clips[f.path]} key={f.path} rel="noreferrer" target="_blank">
                           📄 Open {f.name || `file ${i + 1}`}
                        </a>
                     ) : (
                        <a href={clips[f.path]} key={f.path} rel="noreferrer" target="_blank">
                           <img alt={f.name} className="max-h-[360px] rounded-lg" src={clips[f.path]} />
                        </a>
                     )
                  ) : (
                     <button className={pill} key={f.path} onClick={() => void onOpen(f.path)} type="button">
                        👀 {f.name || `File ${i + 1}`}
                     </button>
                  )
               )}
            </div>
         )}
      </div>
   );
}
