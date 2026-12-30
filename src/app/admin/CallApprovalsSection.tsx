'use client';

import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
   Ban,
   Check,
   ChevronDown,
   ChevronLeft,
   ChevronRight,
   ClipboardList,
   Inbox,
   type LucideIcon,
   User,
   UserCheck,
   UserX,
   Video
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import IndonesiaBadge from '@/components/IndonesiaBadge';

import { type AdminCallApprovalRow, getAdminCallApprovals, getAfterCall } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import { BentoChips, BentoFold, BentoPageHead } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/calls.css';
import CalendarSection from '@/app/admin/CalendarSection';
import type { CallSheetDecision } from '@/app/admin/call/CallDecisionBar';
import {
   buildCallLine,
   buildDaySchedule,
   callIsDue,
   type CallResult,
   callResult,
   cameNotDecided,
   completedAtMs,
   groupCallApprovals,
   isLiveNow,
   nextToDecide,
   type ScheduleState,
   splitCalls,
   waitingLabel
} from '@/app/admin/callApprovalsModel';
import CallBriefCard from '@/app/admin/CallBrief';
import { FaceStrip, useCallFaces } from '@/app/admin/CallFaces';
import type { AfterCallPerson } from '@/app/admin/calls/afterCall';
import AfterCallSection from '@/app/admin/calls/AfterCallSection';
import {
   actionWords,
   callTime,
   dayLabel,
   formatClock,
   hostName,
   localDayStart,
   personName,
   startsIn,
   whenWords,
   zoomWords
} from '@/app/admin/calls/callWords';
import CallSheet from '@/app/admin/CallSheet';
import { type AdminIndoProfile, fetchIndonesiaProfiles, telegramUrl, whatsappChatUrl } from '@/app/admin/indonesiaAdmin';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { takeTrailScroll } from '@/app/admin/trail/adminTrail';
import PersonLink from '@/app/admin/trail/PersonLink';
import { LOAN_LOCKED, useMaySkipSpending, useNotSeen } from '@/app/admin/spendingSeen';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { type CallAction, useCallDecisions } from '@/app/admin/useCallDecisions';
import { useSentBack } from '@/app/admin/useSentBack';
import WaitingToBookSection from '@/app/admin/WaitingToBookSection';

// Call approvals — approve a borrower the moment their video call ends, without waiting for the
// Telegram "Did they show up?" card. Same decisions as the card's buttons (admin-call-approvals
// runs the same code), so the borrower gets the usual message and Telegram stays in sync.
// The URL picks what is shown: the calls, ?view=after (who came: yes or no, what is missing, waiting for money),
// ?view=waiting (people who still have to book) or ?view=hours (calendar and hours). ?sheet=<userId> opens a call sheet on top of any of them.
// The look: the next call big on top, the later ones as short rows (bento/calls.css). Words: calls/callWords.ts.

type CallsView = 'calls' | 'after' | 'waiting' | 'hours';
const readView = (value: string | null): CallsView =>
   value === 'after' || value === 'waiting' || value === 'hours' ? value : 'calls';
// Where "Back to Calls" goes: never a link that would open somebody's call sheet again.
const CALLS_PATH = '/admin/calls';

const REFRESH_MS = 30000;
// The clock on the page (countdowns, who is on now / up next) moves this often without asking the server.
const CLOCK_MS = 15000;
// "Time changed" stays on a card this long after a borrower moves their call.
const MOVED_NOTE_MS = 3 * 60000;
// Who came and what they wait for: read again this often while it is on the screen.
const AFTER_REFRESH_MS = 60000;
const DAY_MS = 24 * 3600000;

// "My calls": show one host's calls only. Remembered on this computer.
const HOST_KEY = 'moodeng_admin_calls_host';
const readSavedHost = () => {
   try {
      return window.localStorage.getItem(HOST_KEY) ?? '';
   } catch {
      return '';
   }
};

// Phone sign-ups get a made-up email (phone_…@moodeng.app): never shown.
const PHONE_EMAIL = /^phone_[0-9a-f]+@moodeng\.app$/i;

const SCHEDULE_MARK: Record<ScheduleState, { label: string; tone: BentoTone }> = {
   approved: { label: 'Approved', tone: 'good' },
   no_show: { label: 'No show', tone: 'warn' },
   rejected: { label: 'Rejected', tone: 'bad' },
   unmarked: { label: 'Not marked', tone: 'plain' },
   now: { label: 'On now', tone: 'good' },
   next: { label: 'Up next', tone: 'plain' },
   waiting: { label: 'Decide', tone: 'warn' },
   upcoming: { label: '', tone: 'plain' }
};

// Cards slide to their new place when the order changes (a call starts, ends or is moved), so the eye
// can follow who went where. Every [data-flip] element under the root is tracked by its id.
function useSlideOnReorder(root: RefObject<HTMLElement | null>) {
   const tops = useRef(new Map<string, number>());
   useLayoutEffect(() => {
      const el = root.current;
      if (!el) return;
      const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const rootTop = el.getBoundingClientRect().top;
      const next = new Map<string, number>();
      el.querySelectorAll<HTMLElement>('[data-flip]').forEach((card) => {
         const id = card.dataset.flip ?? '';
         const top = card.getBoundingClientRect().top - rootTop;
         next.set(id, top);
         const before = tops.current.get(id);
         if (!still && before !== undefined && Math.abs(before - top) > 4 && typeof card.animate === 'function') {
            card.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'translateY(0)' }], {
               duration: 450,
               easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
            });
         }
      });
      tops.current = next;
   });
}

type ResultFilter = 'all' | CallResult;
// Upcoming, or one of the finished-call tabs ('all' = every finished call, not-marked ones included).
type CallsTab = 'upcoming' | ResultFilter;

const RESULT: Record<CallResult, { label: string; tone: BentoTone }> = {
   approved: { label: 'Approved', tone: 'good' },
   no_show: { label: 'No show', tone: 'warn' },
   rejected: { label: 'Rejected', tone: 'bad' },
   unmarked: { label: 'Not marked', tone: 'plain' }
};
const resultOf = (row: AdminCallApprovalRow): { label: string; tone: BentoTone } =>
   cameNotDecided(row) ? { label: 'Showed up, waiting for our yes or no', tone: 'warn' } : RESULT[callResult(row)];
const ACTION_ICON: Record<CallAction['key'], LucideIcon> = { came: UserCheck, approve: Check, no_show: UserX, reject: Ban };
const ACTION_KIND: Record<CallAction['tone'], 'ink' | 'bad' | undefined> = {
   main: 'ink',
   outline: undefined,
   plain: undefined,
   bad: 'bad'
};
const TABS: { id: CallsTab; label: string }[] = [
   { id: 'upcoming', label: 'Upcoming' },
   { id: 'approved', label: 'Approved' },
   { id: 'rejected', label: 'Rejected' },
   { id: 'no_show', label: 'No show' },
   { id: 'all', label: 'All finished' }
];

// Their handle and email, minus the made-up email phone sign-ups get. When the headline is already their Facebook
// name, it is not said twice.
const handlesOf = (row: AdminCallApprovalRow) => {
   const extra = row.name
      .split(' · ')
      .slice(1)
      .filter((part) => !PHONE_EMAIL.test(part))
      .join(' · ');
   const fb = row.facebookName && personName(row) !== row.facebookName.trim() ? `FB: ${row.facebookName}` : null;
   // The headline shows their Facebook name instead of a handle: the handle stays, small.
   const first = row.name.split(' · ')[0];
   const handle = first.startsWith('@') && personName(row) !== first ? first : null;
   return [handle ?? (extra ? null : row.username ? `@${row.username}` : null), extra, fb].filter(Boolean).join(' · ');
};

interface CallApprovalsSectionProps {
   // How many calls need a decision, for the tab badge: everyone's, whatever the host filter shows.
   onCountChange?: (count: number) => void;
}

export default function CallApprovalsSection({ onCountChange }: CallApprovalsSectionProps) {
   const [rows, setRows] = useState<AdminCallApprovalRow[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [now, setNow] = useState(() => Date.now());
   // The call sheet open on top (profile + screening questions + notes for this borrower's call).
   const [sheetRow, setSheetRow] = useState<AdminCallApprovalRow | null>(null);
   // "Decide later" on the sheet: "Next call" passes these over until the sheet is closed.
   const [laterIds, setLaterIds] = useState<ReadonlySet<string>>(() => new Set());
   const [params, setParams] = useSearchParams();
   const view = readView(params.get('view'));
   const pickView = (next: CallsView) =>
      setParams((current) => {
         const p = new URLSearchParams(current);
         p.delete('sheet');
         if (next === 'calls') p.delete('view');
         else p.set('view', next);
         return p;
      });
   // Indonesia-track people in this list (🇮🇩 + how to reach them), read from users.market.
   const [indo, setIndo] = useState<Map<string, AdminIndoProfile>>(() => new Map());
   // Search by name / username across every group.
   // Upcoming (needs a decision + booked calls, soonest first) or Completed (newest first).
   const [tab, setTab] = useState<CallsTab>('upcoming');
   const [newestFirst, setNewestFirst] = useState(true);
   // The one card opened up to show everything + the decision buttons (the rest stay one line).
   const [openId, setOpenId] = useState<string | null>(null);
   // Which day the schedule on the right shows (0 = today).
   const [dayOffset, setDayOffset] = useState(0);
   // '' = everyone's calls, else one host's (people asking for access without a call always show).
   const [hostFilter, setHostFilter] = useState(readSavedHost);
   const pickHost = (host: string) => {
      setHostFilter(host);
      try {
         window.localStorage.setItem(HOST_KEY, host);
      } catch {
         // Private mode: the choice just isn't remembered.
      }
   };
   // People whose call time just changed: the time it was, and when we noticed.
   const [moved, setMoved] = useState<Record<string, { from: string; at: number }>>({});
   const lastStarts = useRef<Map<string, string | null> | null>(null);
   const lineRef = useRef<HTMLDivElement>(null);
   useSlideOnReorder(lineRef);

   // The people whose 🇮🇩 profiles are loaded; only re-read when the list of people changes.
   const indoIdsKey = useRef('');
   const load = useCallback(async (maxAgeMs?: number) => {
      try {
         const next = await getAdminCallApprovals({ maxAgeMs });
         setRows(next);
         setError(null);
         const starts = new Map(next.map((r) => [r.userId, r.callStartsAt] as const));
         const before = lastStarts.current;
         if (before) {
            const changed: Record<string, { from: string; at: number }> = {};
            for (const [id, start] of starts) {
               const was = before.get(id);
               if (was && start && was !== start) changed[id] = { from: was, at: Date.now() };
            }
            if (Object.keys(changed).length) setMoved((m) => ({ ...m, ...changed }));
         }
         lastStarts.current = starts;
         const ids = next.map((r) => r.userId);
         const key = [...ids].sort().join(',');
         if (key !== indoIdsKey.current) {
            indoIdsKey.current = key;
            void fetchIndonesiaProfiles(ids)
               .then(setIndo)
               .catch(() => {
                  indoIdsKey.current = '';
               });
         }
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load calls.');
      }
      setNow(Date.now());
   }, []);

   // After the call: loaded with the page, because its number stands on the button that opens it.
   const [after, setAfter] = useState<AfterCallPerson[] | null>(null);
   const [afterError, setAfterError] = useState<string | null>(null);
   const loadAfter = useCallback(async () => {
      try {
         setAfter(await getAfterCall());
         setAfterError(null);
      } catch (err) {
         // The database's error is a plain object, not an Error.
         setAfterError((err as { message?: string } | null)?.message ?? 'no answer');
      }
   }, []);
   useEffect(() => {
      void loadAfter();
      const timer = window.setInterval(() => {
         if (view === 'after' && document.visibilityState === 'visible') void loadAfter();
      }, AFTER_REFRESH_MS);
      return () => window.clearInterval(timer);
   }, [loadAfter, view]);
   useAdminLiveReload(['users', 'loan_access_requests', 'loans'], () => loadAfter());

   const reload = useCallback(async () => {
      await Promise.all([load(), loadAfter()]);
   }, [load, loadAfter]);
   // Not seen the account they spend from: no yes for a loan yet. Indonesia has its own papers.
   const notSeen = useNotSeen(
      [
         ...(rows ?? []).filter((r) => r.loanAccessStatus !== 'approved' && r.loanAccessStatus !== 'rejected').map((r) => r.userId),
         ...(after ?? []).filter((p) => p.group === 'decide').map((p) => p.id)
      ]
   );
   const mayLend = useMaySkipSpending(notSeen.size > 0);
   const heldLine = useCallback(
      (row: AdminCallApprovalRow) => (row.loanAccessStatus === 'approved' || indo.has(row.userId) ? null : (notSeen.get(row.userId) ?? null)),
      [indo, notSeen]
   );
   const heldWords = (row: AdminCallApprovalRow) => {
      const why = heldLine(row);
      return why ? `${why}.${mayLend ? '' : ` ${LOAN_LOCKED}`}` : null;
   };
   const { busyId, notice, setNotice, actionsFor } = useCallDecisions(reload, heldLine, mayLend);
   // Once the linked sheet is left, its id leaves the address, so the same link works again and a reload doesn't reopen it.
   const dropSheetParam = () => {
      if (!params.has('sheet')) return;
      setParams(
         (current) => {
            const p = new URLSearchParams(current);
            p.delete('sheet');
            return p;
         },
         { replace: true }
      );
   };
   const openSheet = (row: AdminCallApprovalRow) => {
      setNotice(null);
      setSheetRow(row);
   };

   // Timer refresh (call times tick past, Zoom arrivals). Nothing while the tab is hidden; coming back
   // refreshes at once. A list another section loaded within the last ~25 s is reused, so the Calls
   // tab and the badge count don't each call the server.
   useEffect(() => {
      void load();
      const tick = () => {
         if (document.visibilityState === 'visible') void load(REFRESH_MS - 5000);
      };
      const timer = window.setInterval(tick, REFRESH_MS);
      document.addEventListener('visibilitychange', tick);
      return () => {
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', tick);
      };
   }, [load]);
   useAdminLiveReload(['users', 'loan_access_requests'], () => load());
   useEffect(() => {
      const timer = window.setInterval(() => {
         if (document.visibilityState === 'visible') setNow(Date.now());
      }, CLOCK_MS);
      return () => window.clearInterval(timer);
   }, []);

   const hosts = useMemo(() => [...new Set((rows ?? []).map((r) => r.host).filter((h): h is string => Boolean(h)))].sort(), [rows]);
   // A saved host nobody has calls with is ignored.
   const activeHost = hosts.includes(hostFilter) ? hostFilter : '';
   const hostRows = useMemo(
      () => (activeHost ? (rows ?? []).filter((r) => !r.host || r.host === activeHost) : (rows ?? [])),
      [rows, activeHost]
   );

   const groups = useMemo(() => groupCallApprovals(hostRows, now), [hostRows, now]);
   // The one honest count: every host's, and only this week's, as on Home. The filter only changes what is listed.
   const allToDecide = useMemo(() => groupCallApprovals(rows ?? [], now).needsDecision, [rows, now]);
   const toDecide = useMemo(() => splitCalls(allToDecide, now).recent.length, [allToDecide, now]);
   const hiddenToDecide = allToDecide.length - groups.needsDecision.length;
   // Who sent proof back since their call (📥 on their line).
   const sentBack = useSentBack(hostRows, now);

   const line = useMemo(() => buildCallLine(groups, now), [groups, now]);
   // What waits for more than a week stands under its own line, and is not in the count.
   const waiting = useMemo(() => splitCalls(line.waiting, now), [line, now]);
   // Faces for everyone still ahead or waiting (not the 30 days of finished calls).
   const faceIds = useMemo(
      () => [...groups.needsDecision, ...groups.upcoming].map((r) => r.userId),
      [groups.needsDecision, groups.upcoming]
   );
   const faces = useCallFaces(faceIds);
   // The schedule ignores the search box: it is the whole day, finished calls included.
   const dayStart = localDayStart(now, dayOffset);
   const schedule = useMemo(
      () => buildDaySchedule(hostRows, now, dayStart, localDayStart(now, dayOffset + 1)),
      [hostRows, now, dayStart, dayOffset]
   );
   // Nothing booked today: open the schedule on the next day that has calls (once, when the list first loads).
   const pickedDay = useRef(false);
   useEffect(() => {
      if (pickedDay.current || !rows) return;
      pickedDay.current = true;
      if (buildDaySchedule(hostRows, now, localDayStart(now), localDayStart(now, 1)).length) return;
      for (let offset = 1; offset <= 13; offset++) {
         if (buildDaySchedule(hostRows, now, localDayStart(now, offset), localDayStart(now, offset + 1)).length) {
            setDayOffset(offset);
            return;
         }
      }
   }, [rows, hostRows, now]);

   const completedShown = useMemo(() => {
      if (tab === 'upcoming') return [];
      const list = tab === 'all' ? groups.completed : groups.completed.filter((r) => callResult(r) === tab);
      return newestFirst ? list : [...list].sort((a, b) => completedAtMs(a) - completedAtMs(b));
   }, [groups.completed, tab, newestFirst]);
   const resultCounts = useMemo(() => {
      const counts: Record<ResultFilter, number> = { all: groups.completed.length, approved: 0, no_show: 0, rejected: 0, unmarked: 0 };
      for (const r of groups.completed) counts[callResult(r)] += 1;
      return counts;
   }, [groups.completed]);

   // Opened from the pre-call Telegram / Discord alert: /admin/calls?sheet=<userId> opens that borrower's
   // call sheet. A call outside this tab's window still opens, with what we know from the link.
   // Search and Home link here while Calls is already open, so each new id in the address opens its sheet, once.
   const sheetId = params.get('sheet');
   const sheetParamHandled = useRef<string | null>(null);
   useEffect(() => {
      if (!sheetId) sheetParamHandled.current = null;
      if (!sheetId || sheetParamHandled.current === sheetId || !rows) return;
      const userId = sheetId;
      sheetParamHandled.current = userId;
      setNotice(null);
      setSheetRow(
         rows.find((r) => r.userId === userId) ?? {
            userId,
            name: 'Borrower',
            username: null,
            loanAccessStatus: null,
            callStartsAt: null,
            host: null,
            joinUrl: null,
            attendance: null,
            outcome: null,
            outcomeAt: null,
            request: null
         }
      );
   }, [rows, sheetId, setNotice]);

   useEffect(() => {
      if (rows) onCountChange?.(toDecide);
   }, [rows, toDecide, onCountChange]);

   // Back from a person's page: down to where they were on the list.
   const scrolledBack = useRef(false);
   useEffect(() => {
      if (scrolledBack.current || !rows || view !== 'calls') return;
      scrolledBack.current = true;
      const y = takeTrailScroll(CALLS_PATH);
      if (y) window.scrollTo(0, y);
   }, [rows, view]);
   const renderActions = (row: AdminCallApprovalRow) => {
      const actions = actionsFor(row);
      if (!actions.length) return null;
      const held = heldWords(row);
      const buttons = actions.map((a) => {
         const Icon = ACTION_ICON[a.key];
         return (
            <button
               key={a.key}
               type="button"
               disabled={busyId === row.userId || a.locked}
               onClick={() => void a.run()}
               className="bento-btn"
               data-kind={ACTION_KIND[a.tone]}
            >
               <Icon aria-hidden className="size-[18px]" strokeWidth={2.6} />
               {actionWords(a)}
            </button>
         );
      });
      return (
         <>
            {buttons}
            {held ? <p className="calls-held">{held}</p> : null}
         </>
      );
   };

   const callTimeLine = (row: AdminCallApprovalRow, withDate: boolean) => (
      <p className="calls-when">
         {row.callStartsAt
            ? `${withDate ? callTime(row.callStartsAt, true) : whenWords(row.callStartsAt, now)}${row.host ? `, with ${hostName(row.host)}` : ''}`
            : row.request?.kind === 'call'
              ? 'Asked for a call, no time booked'
              : 'Asked for access (no call)'}
      </p>
   );

   // They sent proof back since the call: "2 new" until this browser opens their call sheet, then a quiet "sent back".
   const sentBackPill = (row: AdminCallApprovalRow) => {
      const s = sentBack.summary.get(row.userId);
      if (!s) return null;
      return (
         <button
            type="button"
            onClick={() => openSheet(row)}
            title={`Last sent ${callTime(s.latestAt, true)}`}
            className="calls-pill"
            data-new={s.unseen ? '' : undefined}
         >
            <Inbox aria-hidden strokeWidth={2.6} />
            {s.unseen ? `${s.unseen} new` : 'Sent back'}
         </button>
      );
   };

   const movedNote = (row: AdminCallApprovalRow) => {
      const m = moved[row.userId];
      if (!m || now - m.at > MOVED_NOTE_MS) return null;
      return (
         <BentoState pill tone="warn">
            Time changed, was {callTime(m.from)}
         </BentoState>
      );
   };

   // Everything we know for the call, under the name: handles, how to reach them, Zoom, why they borrow, result.
   const renderDetails = (row: AdminCallApprovalRow, withHandles = true) => {
      const p = indo.get(row.userId);
      const wa = p ? whatsappChatUrl(p.whatsappNumber) : null;
      const tg = p ? telegramUrl(p.telegramUsername) : null;
      const handles = withHandles ? handlesOf(row) : '';
      const result = row.outcome || row.loanAccessStatus === 'rejected' ? resultOf(row) : null;
      const zoom = zoomWords(row, now);
      if (!handles && !p && !zoom && !row.request?.reason && !result) return null;
      return (
         <div className="calls-details">
            {handles ? <p className="calls-quiet">{handles}</p> : null}
            {p ? (
               <p className="calls-reach">
                  {wa ? (
                     <a className="bento-link" href={wa} rel="noopener noreferrer" target="_blank">
                        Chat on WhatsApp
                     </a>
                  ) : null}
                  {tg ? (
                     <a className="bento-link" href={tg} rel="noopener noreferrer" target="_blank">
                        @{p.telegramUsername?.replace(/^@/, '')}
                     </a>
                  ) : null}
                  <span className="calls-quiet">
                     KYC {p.kyc} · income doc {p.incomeDoc ?? 'none'}
                  </span>
               </p>
            ) : null}
            {zoom ? (
               <p className="calls-fact">
                  <Video aria-hidden strokeWidth={2.4} />
                  {zoom}
               </p>
            ) : null}
            {row.request?.reason ? <p className="calls-said">“{row.request.reason}”</p> : null}
            {result ? (
               <BentoState tone={result.tone}>
                  {result.label}
                  {row.outcomeAt ? `, ${callTime(row.outcomeAt, true)}` : ''}
               </BentoState>
            ) : null}
         </div>
      );
   };

   // The people on the screen, top to bottom: their page then offers Previous and Next.
   const trail = {
      label: 'Calls',
      path: CALLS_PATH,
      ids: (tab === 'upcoming'
         ? [...line.onNow, ...(line.upNext ? [line.upNext] : []), ...waiting.recent, ...waiting.older, ...line.later]
         : completedShown
      ).map((r) => r.userId)
   };
   const nameLink = (row: AdminCallApprovalRow) => (
      <PersonLink userId={row.userId} trail={trail} className="calls-name">
         {personName(row)}
      </PersonLink>
   );
   const canJoin = (row: AdminCallApprovalRow) => Boolean(row.joinUrl && !row.outcome && row.loanAccessStatus !== 'rejected');

   // The call on top of the page gets the one deep purple box.
   const topId = line.onNow[0]?.userId ?? line.upNext?.userId;

   // The big card at the top: the call that is on now, or the next one.
   const renderHero = (row: AdminCallApprovalRow, kind: 'now' | 'next') => {
      const face = faces[row.userId];
      const pictures = (face?.avatar ? 1 : 0) + (face?.clip ? 1 : 0) + (face?.photos.length ?? 0) + (face?.proof?.length ?? 0);
      const handles = handlesOf(row);
      const details = renderDetails(row, false);
      return (
         <article key={row.userId} id={`call-${row.userId}`} data-flip={row.userId} className="bento-tray calls-hero" data-kind={kind}>
            <div className="bento-box calls-hero-top" data-tone={row.userId === topId ? 'nori' : undefined}>
               <BentoPhoto className="calls-hero-photo" face={face} name={personName(row)} trail={trail} userId={row.userId} />
               <div className="calls-hero-who">
                  <p className="calls-hero-state">
                     <BentoState pill tone={kind === 'now' ? 'good' : 'plain'}>
                        {kind === 'now' ? 'On now' : 'Up next'}
                     </BentoState>
                     {movedNote(row)}
                  </p>
                  <h2>
                     {nameLink(row)}
                     {indo.has(row.userId) ? <IndonesiaBadge /> : null}
                  </h2>
                  {handles ? <p className="calls-hero-handles">{handles}</p> : null}
                  <p className="calls-hero-when">{whenWords(row.callStartsAt, now)}</p>
                  {row.host ? <p className="calls-hero-host">With {hostName(row.host)}</p> : null}
               </div>
               <div className="calls-hero-acts">
                  <button type="button" onClick={() => openSheet(row)} className="bento-btn" data-kind="go">
                     <ClipboardList aria-hidden className="size-[22px]" strokeWidth={2.4} />
                     Get ready: call sheet
                  </button>
                  {canJoin(row) ? (
                     <a href={row.joinUrl ?? undefined} target="_blank" rel="noreferrer" className="bento-btn">
                        <Video aria-hidden className="size-[18px]" strokeWidth={2.4} />
                        Join call
                     </a>
                  ) : null}
                  <PersonLink userId={row.userId} trail={trail} className="bento-btn">
                     <User aria-hidden className="size-[18px]" strokeWidth={2.4} />
                     Full profile
                  </PersonLink>
               </div>
            </div>
            {details}
            {/* The decision is always one tap away, on now or up next: no need to open anything first. */}
            <div className="calls-decide" role="group" aria-label={`Decide on ${personName(row)}`}>
               <span className="calls-label">Decide</span>
               {renderActions(row)}
            </div>
            <CallBriefCard userId={row.userId} />
            {pictures ? (
               <BentoFold art="look" hint={`${pictures} to look at`} title="Their pictures">
                  <FaceStrip face={face} light />
               </BentoFold>
            ) : null}
         </article>
      );
   };

   // One person on the list. 'open' shows everything with the decision buttons (people waiting on a
   // decision); 'line' is a single line that opens on a tap.
   const renderRow = (row: AdminCallApprovalRow, mode: 'open' | 'line' = 'open', waits = false) => {
      const open = mode === 'open' || openId === row.userId;
      const finished = tab !== 'upcoming';
      const live = isLiveNow(row, now);
      const result = resultOf(row);
      const actions = open ? renderActions(row) : null;
      return (
         <li
            key={row.userId}
            id={`call-${row.userId}`}
            data-flip={row.userId}
            className="calls-row"
            data-tone={waits ? 'butter' : undefined}
            data-live={live ? '' : undefined}
            data-open={open ? '' : undefined}
         >
            <div className="calls-row-line">
               {mode === 'line' && row.callStartsAt ? (
                  <span className="calls-row-time">
                     {finished
                        ? new Date(row.callStartsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
                        : formatClock(Date.parse(row.callStartsAt))}
                  </span>
               ) : null}
               {tab === 'upcoming' ? (
                  <BentoPhoto
                     className="calls-row-photo"
                     face={faces[row.userId]}
                     name={personName(row)}
                     trail={trail}
                     userId={row.userId}
                  />
               ) : null}
               <span className="calls-row-who">
                  <span className="calls-row-name">
                     {nameLink(row)}
                     {indo.has(row.userId) ? <IndonesiaBadge /> : null}
                  </span>
                  {mode === 'line' ? (
                     <span className="calls-row-sub">
                        {finished ? <BentoState tone={result.tone}>{result.label}</BentoState> : startsIn(row.callStartsAt, now)}
                        {row.host ? `${finished ? ' ' : ', '}with ${hostName(row.host)}` : ''}
                     </span>
                  ) : null}
               </span>
               <span className="calls-row-marks">
                  {waits ? (
                     <BentoState pill tone="warn">
                        {waitingLabel(row, now)}
                     </BentoState>
                  ) : null}
                  {sentBackPill(row)}
                  {movedNote(row)}
               </span>
               <span className="calls-row-acts">
                  <button type="button" onClick={() => openSheet(row)} className="bento-btn">
                     <ClipboardList aria-hidden className="size-[18px]" strokeWidth={2.4} />
                     Call sheet
                  </button>
                  {mode === 'line' ? (
                     <button
                        type="button"
                        aria-expanded={open}
                        aria-label={open ? 'Show less' : 'Show more'}
                        onClick={() => setOpenId(open ? null : row.userId)}
                        className="calls-more"
                     >
                        <ChevronDown aria-hidden strokeWidth={2.6} />
                     </button>
                  ) : null}
               </span>
            </div>
            {open ? (
               <div className="calls-row-more">
                  {callTimeLine(row, finished || (waits && now - Date.parse(row.callStartsAt ?? '') > DAY_MS))}
                  {renderDetails(row)}
                  {actions || canJoin(row) ? (
                     <div className="calls-row-decide">
                        {canJoin(row) ? (
                           <a href={row.joinUrl ?? undefined} target="_blank" rel="noreferrer" className="bento-btn">
                              <Video aria-hidden className="size-[18px]" strokeWidth={2.4} />
                              Join call
                           </a>
                        ) : null}
                        {actions}
                     </div>
                  ) : null}
               </div>
            ) : null}
         </li>
      );
   };

   const heading = (title: string, count: number) => (
      <h2 className="calls-group-title">
         {title} <span>{count}</span>
      </h2>
   );

   // The calls after the next one, a heading per day.
   const laterByDay = (() => {
      const days: { start: number; list: AdminCallApprovalRow[] }[] = [];
      for (const row of line.later) {
         const start = localDayStart(Date.parse(row.callStartsAt ?? ''));
         const last = days[days.length - 1];
         if (last && last.start === start) last.list.push(row);
         else days.push({ start, list: [row] });
      }
      return days;
   })();

   // Tap a name on the schedule: jump to their card on the line, or open the call sheet if they're not on it.
   const jumpTo = (row: AdminCallApprovalRow) => {
      const card = tab === 'upcoming' ? document.getElementById(`call-${row.userId}`) : null;
      if (!card) {
         openSheet(row);
         return;
      }
      setOpenId(row.userId);
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
   };

   const scheduleCard = (
      <aside className="bento-tray calls-day">
         <div className="calls-day-head">
            <button type="button" aria-label="Day before" disabled={dayOffset <= -7} onClick={() => setDayOffset((d) => d - 1)}>
               <ChevronLeft aria-hidden strokeWidth={2.6} />
            </button>
            <div>
               <h2>
                  <BentoIcon inline name="calendar" size={22} />
                  {dayLabel(dayStart, now)}
               </h2>
               <p className="calls-quiet">
                  {new Date(dayStart).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
               </p>
            </div>
            <button type="button" aria-label="Day after" disabled={dayOffset >= 13} onClick={() => setDayOffset((d) => d + 1)}>
               <ChevronRight aria-hidden strokeWidth={2.6} />
            </button>
         </div>
         {dayOffset !== 0 ? (
            <button type="button" onClick={() => setDayOffset(0)} className="bento-link calls-day-back">
               Back to today
            </button>
         ) : null}
         {schedule.length ? (
            <>
               <p className="calls-day-count">
                  {schedule.length} {schedule.length === 1 ? 'call' : 'calls'} ·{' '}
                  {schedule.filter((e) => e.state === 'now' || e.state === 'next' || e.state === 'upcoming').length} to go
               </p>
               <ol className="calls-day-list">
                  {schedule.map((entry, i) => {
                     const mark = SCHEDULE_MARK[entry.state];
                     const nowLine = dayOffset === 0 && entry.startMs > now && (i === 0 || schedule[i - 1].startMs <= now);
                     const done =
                        entry.state === 'approved' || entry.state === 'no_show' || entry.state === 'rejected' || entry.state === 'unmarked';
                     return (
                        <li key={entry.row.userId}>
                           {nowLine ? <div className="calls-day-now">Now {formatClock(now)}</div> : null}
                           <button
                              type="button"
                              onClick={() => jumpTo(entry.row)}
                              data-state={entry.state}
                              data-done={done ? '' : undefined}
                           >
                              <span className="calls-day-time">{formatClock(entry.startMs)}</span>
                              <span className="calls-day-who">
                                 <b>{personName(entry.row)}</b>
                                 <span>
                                    {mark.label ? <BentoState tone={mark.tone}>{mark.label}</BentoState> : null}
                                    {entry.row.host ? <span className="calls-quiet">{hostName(entry.row.host)}</span> : null}
                                 </span>
                              </span>
                           </button>
                        </li>
                     );
                  })}
               </ol>
            </>
         ) : (
            <p className="calls-day-count">{rows ? 'No calls this day.' : 'Loading…'}</p>
         )}
      </aside>
   );

   const banners = (
      <>
         {notice ? (
            <p className="bento-notice" role="status">
               <BentoState tone={notice.ok ? 'good' : 'warn'}>{notice.text}</BentoState>
            </p>
         ) : null}
         {error ? (
            <p className="bento-notice" role="alert">
               <BentoState tone="bad">Could not load the calls. It tries again by itself. ({error})</BentoState>
            </p>
         ) : null}
         {!rows && !error ? (
            <div aria-busy="true" className="bento-tray calls-wait" role="status">
               <div className="bento-box" data-tone="white">
                  <BentoIcon name="phone" size={56} />
                  <p>Loading the calls…</p>
               </div>
            </div>
         ) : null}
      </>
   );

   // The decision on the open sheet, from this person's row as it is now. The sheet itself keeps the row it was opened
   // with: a new call time must not swap the notes being typed for another sheet. Someone outside the list (a link to an
   // old call) gets no buttons, because we don't know here what was already decided.
   const sheetDecision = ((): CallSheetDecision | undefined => {
      if (!sheetRow) return undefined;
      const said = notice?.userId === sheetRow.userId ? notice : null;
      // A decided request without a call leaves the list at once; what happened must still show.
      const listed = rows?.find((r) => r.userId === sheetRow.userId) ?? (said ? sheetRow : undefined);
      if (!listed) return undefined;
      const turnedDown = Boolean(said?.ok && (said.key === 'reject' || said.key === 'no_show'));
      const next = nextToDecide(hostRows, listed, now, laterIds);
      return {
         actions: actionsFor(listed),
         held: heldWords(listed),
         busy: busyId === listed.userId,
         due: callIsDue(listed, now),
         approved: listed.loanAccessStatus === 'approved',
         decided: listed.loanAccessStatus === 'approved' && listed.outcome === 'attended',
         open: !turnedDown && listed.outcome !== 'no_show' && listed.loanAccessStatus !== 'rejected',
         notice: said,
         nextName: next ? personName(next) : null,
         onNext: () => {
            if (!next) return;
            dropSheetParam();
            openSheet(next);
         },
         onLater: () => {
            setLaterIds((ids) => new Set(ids).add(listed.userId));
            setNotice({
               userId: listed.userId,
               ok: true,
               later: true,
               text: 'Left for later. The call stays on the list until you decide.'
            });
         },
         onRejectedOnSheet: (text) => {
            setNotice({ userId: listed.userId, ok: true, text, key: 'reject' });
            void load();
         }
      };
   })();
   const sheet = sheetRow ? (
      <CallSheet
         // A fresh sheet per person: nothing typed for one can land on the next.
         key={sheetRow.userId}
         decision={sheetDecision}
         onClose={() => {
            setSheetRow(null);
            dropSheetParam();
            setLaterIds(new Set());
            if (notice?.later) setNotice(null);
            sentBack.refreshSeen();
         }}
         row={sheetRow}
      />
   ) : null;
   const hostPick =
      view === 'calls' && hosts.length > 1 ? (
         <div className="calls-hosts" role="group" aria-label="Whose calls">
            {['', ...hosts].map((host) => (
               <button key={host || 'all'} type="button" aria-pressed={activeHost === host} onClick={() => pickHost(host)}>
                  {host || 'Everyone'}
               </button>
            ))}
         </div>
      ) : null;
   const head = (
      <>
         <BentoPageHead
            help={
               <p>
                  Who you meet next, and one tap to get ready. The list moves by itself. After a call, say if they showed up, then yes or no to a
                  loan. After the call shows who said yes, and what each person still waits for. Finished calls of the last 30 days are under
                  Approved, Rejected and No show.
               </p>
            }
            tab="calls"
            title="Calls"
         >
            {hostPick}
         </BentoPageHead>
         <BentoChips
            chips={[
               { id: 'calls', label: 'Calls', count: rows ? toDecide : null },
               { id: 'after', label: 'After the call', count: after ? after.length : null },
               { id: 'waiting', label: 'Waiting to book' },
               { id: 'hours', label: 'Calendar and hours' }
            ]}
            label="Part of Calls"
            onPick={pickView}
            picked={view}
         />
      </>
   );
   if (view !== 'calls')
      return (
         <section className="bento calls">
            {sheet}
            {head}
            {view === 'after' ? (
               <AfterCallSection
                  actionsFor={actionsFor}
                  busyId={busyId}
                  error={afterError}
                  heldWords={heldWords}
                  notice={notice}
                  now={now}
                  onOpenSheet={openSheet}
                  people={after}
                  rows={rows}
               />
            ) : view === 'waiting' ? (
               <WaitingToBookSection />
            ) : (
               <CalendarSection />
            )}
         </section>
      );

   const noCalls = !line.onNow.length && !line.upNext;
   return (
      <section className="bento calls">
         {sheet}
         {head}
         <div className="calls-tabs" role="tablist" aria-label="Which calls">
            {TABS.map(({ id, label }) => (
               <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                  {label}
                  {rows ? <b>{id === 'upcoming' ? groups.needsDecision.length + groups.upcoming.length : resultCounts[id]}</b> : null}
               </button>
            ))}
         </div>
         {banners}
         {hiddenToDecide > 0 ? (
            <p className="bento-notice">
               <BentoState tone="warn">{hiddenToDecide} more to decide for other hosts</BentoState>
               <button type="button" onClick={() => pickHost('')} className="bento-link calls-show-all">
                  Show all
               </button>
            </p>
         ) : null}
         <div ref={lineRef} className="calls-line">
            {rows && tab === 'upcoming' ? (
               <>
                  {line.onNow.map((r) => renderHero(r, 'now'))}
                  {line.upNext ? renderHero(line.upNext, 'next') : null}
                  {noCalls && !line.waiting.length ? (
                     <div className="bento-tray">
                        <div className="bento-box calls-empty" data-tone="white">
                           <BentoIcon name="calendar" size={56} />
                           <p>No calls booked in the next 2 weeks.</p>
                        </div>
                     </div>
                  ) : null}
               </>
            ) : null}
            <div className="calls-below">
               {scheduleCard}
               <div className="calls-lists">
                  {rows && tab === 'upcoming' ? (
                     <>
                        {waiting.recent.length ? (
                           <div className="bento-tray calls-group">
                              {heading('Still to decide', waiting.recent.length)}
                              <ul>{waiting.recent.map((r) => renderRow(r, 'open', true))}</ul>
                           </div>
                        ) : null}
                        {waiting.older.length ? (
                           <div className="bento-tray calls-group">
                              {heading('Older than a week, still undecided', waiting.older.length)}
                              <ul>{waiting.older.map((r) => renderRow(r, 'open', true))}</ul>
                           </div>
                        ) : null}
                        {laterByDay.length ? (
                           <div className="bento-tray calls-group">
                              {laterByDay.map((day, i) => (
                                 <div key={day.start}>
                                    {heading(`${i ? '' : 'After that: '}${dayLabel(day.start, now)}`, day.list.length)}
                                    <ul>{day.list.map((r) => renderRow(r, 'line'))}</ul>
                                 </div>
                              ))}
                           </div>
                        ) : null}
                     </>
                  ) : null}
                  {rows && tab !== 'upcoming' ? (
                     <div className="bento-tray calls-group">
                        <div className="calls-done-head">
                           <p className="calls-quiet">
                              Last 30 days{tab === 'all' && resultCounts.unmarked ? `, ${resultCounts.unmarked} never marked` : ''}
                           </p>
                           <button type="button" onClick={() => setNewestFirst((v) => !v)} className="bento-link">
                              {newestFirst ? 'Newest first' : 'Oldest first'}
                              <ChevronDown aria-hidden className="size-[18px]" data-up={newestFirst ? undefined : ''} strokeWidth={2.6} />
                           </button>
                        </div>
                        {completedShown.length ? (
                           <ul>{completedShown.map((r) => renderRow(r, 'line'))}</ul>
                        ) : (
                           <p className="calls-none">None in the last 30 days.</p>
                        )}
                     </div>
                  ) : null}
               </div>
            </div>
         </div>
      </section>
   );
}
