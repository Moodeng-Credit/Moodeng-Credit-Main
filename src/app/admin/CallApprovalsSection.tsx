'use client';

import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useSearchParams } from 'react-router-dom';

import IndonesiaBadge from '@/components/IndonesiaBadge';

import { type AdminCallApprovalRow, getAdminCallApprovals } from '@/app/admin/adminSupabase';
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
   relativeStart,
   type ScheduleState,
   splitCalls,
   waitingLabel
} from '@/app/admin/callApprovalsModel';
import CallBriefCard from '@/app/admin/CallBrief';
import { FaceStrip, FaceThumb, useCallFaces } from '@/app/admin/CallFaces';
import CallSheet from '@/app/admin/CallSheet';
import { Tabs } from '@/app/admin/creditLineUi';
import { type AdminIndoProfile, fetchIndonesiaProfiles, telegramUrl, whatsappChatUrl } from '@/app/admin/indonesiaAdmin';
import { PageIcon } from '@/app/admin/PageIcon';
import { takeTrailScroll } from '@/app/admin/trail/adminTrail';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { type CallAction, useCallDecisions } from '@/app/admin/useCallDecisions';
import { useSentBack } from '@/app/admin/useSentBack';
import WaitingToBookSection from '@/app/admin/WaitingToBookSection';

// Call approvals — approve a borrower the moment their video call ends, without waiting for the
// Telegram "Did they show up?" card. Same decisions as the card's buttons (admin-call-approvals
// runs the same code), so the borrower gets the usual message and Telegram stays in sync.
// The URL picks what is shown: the calls, ?view=waiting (people who still have to book) or ?view=hours
// (calendar and hours). ?sheet=<userId> opens a call sheet on top of any of them.

type CallsView = 'calls' | 'waiting' | 'hours';
const readView = (value: string | null): CallsView => (value === 'waiting' || value === 'hours' ? value : 'calls');
// Where "Back to Calls" goes: never a link that would open somebody's call sheet again.
const CALLS_PATH = '/admin/calls';

const REFRESH_MS = 30000;
// The clock on the page (countdowns, who is on now / up next) moves this often without asking the server.
const CLOCK_MS = 15000;
// "Time changed" stays on a card this long after a borrower moves their call.
const MOVED_NOTE_MS = 3 * 60000;
const DAY_MS = 24 * 3600000;
// The soft-teal look (preview). /admin/calls?look=teal turns it on for this computer (teal-light and
// teal-dark pick the mode; plain teal is dark, like the rest of the admin), ?look=off turns it off.
// Only the full Calls screen wears it: colors are CSS variables set by the .calls-teal wrapper
// (globals.css) and every class falls back to the purple admin look without it.
const LOOK_KEY = 'moodeng_admin_calls_look';
const LOOKS = ['teal', 'teal-light', 'teal-dark'];
const readLook = (): string => {
   try {
      const fromLink = new URLSearchParams(window.location.search).get('look');
      if (fromLink) {
         if (LOOKS.includes(fromLink)) window.localStorage.setItem(LOOK_KEY, fromLink);
         else window.localStorage.removeItem(LOOK_KEY);
      }
      const saved = window.localStorage.getItem(LOOK_KEY) ?? '';
      return LOOKS.includes(saved) ? saved : '';
   } catch {
      return '';
   }
};
const lookClass = (look: string): string => {
   if (!look) return '';
   // The admin shell is dark only, so plain 'teal' is the dark version; light is asked for by name.
   return `calls-teal ${look === 'teal-light' ? 'calls-teal-light' : ''} rounded-[28px] p-4 sm:p-6`;
};

// "My calls": show one host's calls only. Remembered on this computer.
const HOST_KEY = 'moodeng_admin_calls_host';
const readSavedHost = () => {
   try {
      return window.localStorage.getItem(HOST_KEY) ?? '';
   } catch {
      return '';
   }
};

const formatClock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
// The row name is "Name · @username · email"; the card shows just the name, the rest sits underneath.
const shortName = (name: string) => name.split(' · ')[0] || name;
// New accounts get a made-up handle ("moodeng-nx8wxv") until they set a name; their Facebook name says who
// they are, so show that instead.
const PHONE_EMAIL = /^phone_[0-9a-f]+@moodeng\.app$/i;
const AUTO_HANDLE = /^@?moodeng-[a-z0-9]{4,}$/i;
const personName = (row: Pick<AdminCallApprovalRow, 'name' | 'facebookName'>) => {
   const name = shortName(row.name);
   return AUTO_HANDLE.test(name) && row.facebookName?.trim() ? row.facebookName.trim() : name;
};
const localDayStart = (ms: number, offsetDays = 0) => {
   const d = new Date(ms);
   d.setHours(0, 0, 0, 0);
   d.setDate(d.getDate() + offsetDays);
   return d.getTime();
};
const dayLabel = (dayStart: number, now: number) => {
   const diff = Math.round((dayStart - localDayStart(now)) / DAY_MS);
   if (diff === 0) return 'Today';
   if (diff === 1) return 'Tomorrow';
   if (diff === -1) return 'Yesterday';
   return new Date(dayStart).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
};

const SCHEDULE_MARK: Record<ScheduleState, { icon: string; label: string; color: string }> = {
   approved: { icon: '✅', label: 'Approved', color: 'text-[color:var(--ct-good,#6ee7b7)]' },
   no_show: { icon: '❌', label: 'No-show', color: 'text-[color:var(--ct-warn,#fcd34d)]' },
   rejected: { icon: '🚫', label: 'Rejected', color: 'text-[color:var(--ct-bad,#fca5a5)]' },
   unmarked: { icon: '❔', label: 'Not marked', color: 'text-[color:var(--ct-dim,#a89bb8)]' },
   now: { icon: '🟢', label: 'On now', color: 'text-[color:var(--ct-good,#6ee7b7)]' },
   next: { icon: '⏭', label: 'Up next', color: 'text-[color:var(--ct-gold-text,#ffd166)]' },
   waiting: { icon: '⏳', label: 'Decide', color: 'text-[color:var(--ct-warn,#fcd34d)]' },
   upcoming: { icon: '', label: '', color: 'text-[color:var(--ct-dim,#a89bb8)]' }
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

const formatCallTime = (iso: string | null) =>
   iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
// Completed calls go back further, so they also show the date.
const formatCallDate = (iso: string | null) =>
   iso
      ? new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      : '';

type ResultFilter = 'all' | CallResult;
// Upcoming, or one of the finished-call tabs ('all' = every finished call, not-marked ones included).
type CallsTab = 'upcoming' | ResultFilter;

const RESULT_LABEL: Record<CallResult, string> = {
   approved: '✅ Approved',
   no_show: '❌ No-show',
   rejected: '🚫 Rejected',
   unmarked: '❔ Not marked'
};
const resultLabel = (row: AdminCallApprovalRow) =>
   cameNotDecided(row) ? '✅ Showed up · not approved for loans yet' : RESULT_LABEL[callResult(row)];
const RESULT_COLOR: Record<CallResult, string> = {
   approved: 'text-[color:var(--ct-good,#6ee7b7)]',
   no_show: 'text-[color:var(--ct-warn,#fcd34d)]',
   rejected: 'text-[color:var(--ct-bad,#fca5a5)]',
   unmarked: 'text-[color:var(--ct-dim,#a89bb8)]'
};
const ACTION_CLASS: Record<CallAction['tone'], string> = {
   main: 'bg-emerald-600 text-white hover:bg-emerald-500',
   outline: 'border border-emerald-700 text-[color:var(--ct-good,#6ee7b7)] hover:bg-emerald-950',
   plain: 'border border-[color:var(--ct-line2,#3d1f6e)] text-[color:var(--ct-ink,#fff)] hover:bg-[var(--ct-soft,#2a1453)]',
   bad: 'border border-red-800 text-[color:var(--ct-bad,#fca5a5)] hover:bg-red-950'
};
const RESULT_TABS: { id: ResultFilter; label: string }[] = [
   { id: 'approved', label: '✅ Approved' },
   { id: 'rejected', label: '🚫 Rejected' },
   { id: 'no_show', label: '❌ No-show' },
   { id: 'all', label: 'All finished' }
];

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
   const look = useMemo(() => lookClass(readLook()), []);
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

   const reload = useCallback(() => load(), [load]);
   const { busyId, notice, setNotice, actionsFor } = useCallDecisions(reload);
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
      return actions.map((a) => (
         <button
            key={a.key}
            type="button"
            disabled={busyId === row.userId}
            onClick={() => void a.run()}
            className={`rounded-xl px-4 py-2 text-sm font-black disabled:opacity-50 ${ACTION_CLASS[a.tone]}`}
         >
            {a.label}
         </button>
      ));
   };

   const callTimeLine = (row: AdminCallApprovalRow, withDate: boolean) =>
      row.callStartsAt ? (
         <p className="mt-0.5 text-sm font-bold text-[color:var(--ct-soft-ink,#c9a7ff)]">
            {withDate ? formatCallDate(row.callStartsAt) : `${formatCallTime(row.callStartsAt)} · ${relativeStart(row.callStartsAt, now)}`}
            {row.host ? ` · with ${row.host}` : ''}
         </p>
      ) : (
         <p className="mt-0.5 text-sm font-bold text-[color:var(--ct-soft-ink,#c9a7ff)]">
            {row.request?.kind === 'call' ? 'Asked for a call, no time booked' : 'Asked for access (no call)'}
         </p>
      );

   // 📥 They sent proof back since the call: "2 new" until this browser opens their call sheet, then a quiet "sent back".
   const sentBackPill = (row: AdminCallApprovalRow) => {
      const s = sentBack.summary.get(row.userId);
      if (!s) return null;
      return (
         <button
            type="button"
            onClick={() => openSheet(row)}
            title={`Last sent ${formatCallDate(s.latestAt)}`}
            className={`rounded-full px-2.5 py-0.5 text-xs font-black ${s.unseen ? 'bg-[#6b55f7] text-white' : 'bg-[var(--ct-soft,#2a1453)] text-[color:var(--ct-soft-ink,#c9bde0)]'}`}
         >
            📥 {s.unseen ? `${s.unseen} new` : 'Sent back'}
         </button>
      );
   };

   const movedNote = (row: AdminCallApprovalRow) => {
      const m = moved[row.userId];
      if (!m || now - m.at > MOVED_NOTE_MS) return null;
      return (
         <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-black text-[color:var(--ct-warn,#fde68a)]">
            🔄 Time changed · was {formatCallTime(m.from)}
         </span>
      );
   };

   // Everything we know for the call, under the name: handles, how to reach them, Zoom, why they borrow, result.
   const renderDetails = (row: AdminCallApprovalRow) => {
      const p = indo.get(row.userId);
      const wa = p ? whatsappChatUrl(p.whatsappNumber) : null;
      const tg = p ? telegramUrl(p.telegramUsername) : null;
      // Their handle and email, minus the made-up email phone sign-ups get (phone_…@moodeng.app).
      const extra = row.name
         .split(' · ')
         .slice(1)
         .filter((part) => !PHONE_EMAIL.test(part))
         .join(' · ');
      // When the headline is already their Facebook name, don't say it twice.
      const fb = row.facebookName && personName(row) !== row.facebookName.trim() ? `FB: ${row.facebookName}` : null;
      const handles = [extra || (row.username ? `@${row.username}` : null), fb].filter(Boolean).join(' · ');
      return (
         <>
            {handles ? <p className="break-words text-sm text-[color:var(--ct-soft-ink,#c9bde0)]">{handles}</p> : null}
            {p ? (
               <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm font-bold">
                  {wa ? (
                     <a className="text-[color:var(--ct-good,#6ee7b7)] underline" href={wa} rel="noopener noreferrer" target="_blank">
                        Chat on WhatsApp
                     </a>
                  ) : null}
                  {tg ? (
                     <a className="text-[color:var(--ct-link,#7dd3fc)] underline" href={tg} rel="noopener noreferrer" target="_blank">
                        @{p.telegramUsername?.replace(/^@/, '')}
                     </a>
                  ) : null}
                  <span className="text-[color:var(--ct-dim,#a89bb8)]">
                     KYC {p.kyc} · income doc {p.incomeDoc ?? 'none'}
                  </span>
               </p>
            ) : null}
            {row.attendance ? <p className="mt-1 text-sm text-[color:var(--ct-dim,#a89bb8)]">{row.attendance}</p> : null}
            {row.request?.reason ? (
               <p className="mt-1 break-words text-sm text-[color:var(--ct-dim,#a89bb8)]">“{row.request.reason}”</p>
            ) : null}
            {row.outcome || row.loanAccessStatus === 'rejected' ? (
               <p className={`mt-1 text-sm font-black ${RESULT_COLOR[callResult(row)]}`}>
                  {resultLabel(row)}
                  {row.outcomeAt ? ` · ${formatCallDate(row.outcomeAt)}` : ''}
               </p>
            ) : null}
         </>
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
   const nameLink = (row: AdminCallApprovalRow, className: string) => (
      <PersonLink userId={row.userId} trail={trail} className={`${className} hover:text-[color:var(--ct-soft-ink,#c9a7ff)]`}>
         {personName(row)}
      </PersonLink>
   );

   const prepButtons = (row: AdminCallApprovalRow, big: boolean) => (
      <>
         <button
            type="button"
            onClick={() => openSheet(row)}
            className={`rounded-xl font-black ${big ? 'bg-[var(--ct-pill,#8336f0)] px-5 py-3 text-base text-[color:var(--ct-pill-ink,#fff)] hover:bg-[var(--ct-pill-hover,#9450f5)]' : 'border border-[color:var(--ct-pill,#8336f0)] px-3.5 py-2 text-sm text-[color:var(--ct-ink,#fff)] hover:bg-[var(--ct-soft,#2a1453)]'}`}
         >
            📋 {big ? 'Get ready — call sheet' : 'Call sheet'}
         </button>
         {row.joinUrl && !row.outcome && row.loanAccessStatus !== 'rejected' ? (
            <a
               href={row.joinUrl}
               target="_blank"
               rel="noreferrer"
               className={`rounded-xl border border-[color:var(--ct-line2,#3d1f6e)] font-black text-[color:var(--ct-ink,#fff)] no-underline hover:bg-[var(--ct-soft,#2a1453)] ${big ? 'px-5 py-3 text-base' : 'px-3.5 py-2 text-sm'}`}
            >
               🎥 Join call
            </a>
         ) : null}
      </>
   );

   // The big card at the top: the call that is on now, or the next one.
   const renderHero = (row: AdminCallApprovalRow, kind: 'now' | 'next') => {
      return (
         <div
            key={row.userId}
            id={`call-${row.userId}`}
            data-flip={row.userId}
            className={`rounded-3xl border-2 p-5 sm:p-6 ${kind === 'now' ? 'border-emerald-500 bg-emerald-950/30' : 'border-[color:var(--ct-pill,#8336f0)] bg-[var(--ct-card,#1c0a3a)]'}`}
         >
            <div className="flex flex-wrap items-center gap-2">
               <span
                  className={`rounded-full px-3 py-1 text-xs font-black uppercase tracking-wide ${kind === 'now' ? 'bg-emerald-500 text-[#06281a]' : 'bg-[#ffd166] text-[color:var(--ct-gold-ink,#2a1453)]'}`}
               >
                  {kind === 'now' ? '🟢 On now' : '⏭ Up next'}
               </span>
               <span className="text-lg font-black text-[color:var(--ct-ink,#fff)]">{relativeStart(row.callStartsAt, now)}</span>
               <span className="text-base font-bold text-[color:var(--ct-soft-ink,#c9a7ff)]">
                  {formatCallTime(row.callStartsAt)}
                  {row.host ? ` · with ${row.host}` : ''}
               </span>
               {movedNote(row)}
            </div>
            <div className="mt-3 flex items-start gap-4">
               <FaceThumb face={faces[row.userId]} name={personName(row)} size="lg" />
               <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 break-words text-3xl font-black text-[color:var(--ct-ink,#fff)]">
                     {nameLink(row, 'text-[color:var(--ct-ink,#fff)] no-underline')}
                     {indo.has(row.userId) ? <IndonesiaBadge /> : null}
                  </p>
                  <div className="mt-1">{renderDetails(row)}</div>
               </div>
            </div>
            <div className="mt-3">
               <FaceStrip face={faces[row.userId]} />
            </div>
            <div className="mt-3">
               <CallBriefCard userId={row.userId} />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
               {prepButtons(row, true)}
               <PersonLink
                  userId={row.userId}
                  trail={trail}
                  className="rounded-xl border border-[color:var(--ct-line2,#3d1f6e)] px-5 py-3 text-base font-black text-[color:var(--ct-ink,#fff)] no-underline hover:bg-[var(--ct-soft,#2a1453)]"
               >
                  👤 Full profile
               </PersonLink>
            </div>
            {/* The decision is always one tap away, on now or up next: no need to open anything first. */}
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[color:var(--ct-line,#2a1453)] pt-3">
               <span className="mr-1 text-xs font-black uppercase tracking-wide text-[color:var(--ct-dim,#a89bb8)]">Decide</span>
               {renderActions(row)}
            </div>
         </div>
      );
   };

   // One person on the list. 'open' shows everything with the decision buttons (people waiting on a
   // decision); 'line' is a single line that opens on a tap.
   const renderRow = (row: AdminCallApprovalRow, mode: 'open' | 'line' = 'open', waits = false) => {
      const open = mode === 'open' || openId === row.userId;
      const finished = tab !== 'upcoming';
      const live = isLiveNow(row, now);
      return (
         <li
            key={row.userId}
            id={`call-${row.userId}`}
            data-flip={row.userId}
            className={`rounded-2xl border bg-[var(--ct-card,#1c0a3a)] ${open ? 'p-4' : 'px-4 py-2.5'} ${live ? 'border-emerald-600' : 'border-[color:var(--ct-line,#2a1453)]'}`}
         >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
               <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                  {mode === 'line' && row.callStartsAt ? (
                     <span className="w-[5.5rem] shrink-0 text-base font-black tabular-nums text-[color:var(--ct-ink,#fff)]">
                        {finished
                           ? new Date(row.callStartsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
                           : formatClock(Date.parse(row.callStartsAt))}
                     </span>
                  ) : null}
                  <span className="flex min-w-0 flex-wrap items-center gap-2 break-words text-lg font-black text-[color:var(--ct-ink,#fff)]">
                     {tab === 'upcoming' ? <FaceThumb face={faces[row.userId]} name={personName(row)} /> : null}
                     {nameLink(
                        row,
                        'text-[color:var(--ct-ink,#fff)] underline decoration-[color:var(--ct-pill,#8336f0)] decoration-2 underline-offset-4'
                     )}
                     {indo.has(row.userId) ? <IndonesiaBadge /> : null}
                  </span>
                  {mode === 'line' ? (
                     <span className="text-sm font-bold text-[color:var(--ct-dim,#a89bb8)]">
                        {finished ? (
                           <span className={RESULT_COLOR[callResult(row)]}>{resultLabel(row)}</span>
                        ) : (
                           relativeStart(row.callStartsAt, now)
                        )}
                        {row.host ? ` · ${row.host}` : ''}
                     </span>
                  ) : null}
                  {waits ? (
                     <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-black text-[color:var(--ct-warn,#fde68a)]">
                        {waitingLabel(row, now)}
                     </span>
                  ) : null}
                  {sentBackPill(row)}
                  {movedNote(row)}
               </div>
               <div className="flex flex-wrap items-center gap-2">
                  {prepButtons(row, false)}
                  {mode === 'line' ? (
                     <button
                        type="button"
                        aria-expanded={open}
                        aria-label={open ? 'Show less' : 'Show more'}
                        onClick={() => setOpenId(open ? null : row.userId)}
                        className="rounded-xl border border-[color:var(--ct-line2,#3d1f6e)] px-3 py-2 text-sm font-black text-[color:var(--ct-soft-ink,#c9bde0)] hover:bg-[var(--ct-soft,#2a1453)]"
                     >
                        {open ? '▴' : '▾'}
                     </button>
                  ) : null}
               </div>
            </div>
            {open ? (
               <div className="mt-2">
                  {callTimeLine(row, finished || (waits && now - Date.parse(row.callStartsAt ?? '') > DAY_MS))}
                  {renderDetails(row)}
                  {(() => {
                     const actions = renderActions(row);
                     return actions ? <div className="mt-3 flex flex-wrap gap-2">{actions}</div> : null;
                  })()}
               </div>
            ) : null}
         </li>
      );
   };

   const heading = (title: string, count: number) => (
      <h3 className="text-sm font-black uppercase tracking-wide text-[color:var(--ct-dim,#a89bb8)]">
         {title} <span className="text-[color:var(--ct-faint,#6f6385)]">{count}</span>
      </h3>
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
      <aside className="rounded-2xl border border-[color:var(--ct-line,#2a1453)] bg-[var(--ct-card,#1c0a3a)] p-4 xl:sticky xl:top-4">
         <div className="flex items-center justify-between gap-2">
            <button
               type="button"
               aria-label="Day before"
               disabled={dayOffset <= -7}
               onClick={() => setDayOffset((d) => d - 1)}
               className="rounded-lg border border-[color:var(--ct-line2,#3d1f6e)] px-2.5 py-1 text-sm font-black text-[color:var(--ct-ink,#fff)] hover:bg-[var(--ct-soft,#2a1453)] disabled:opacity-40"
            >
               ‹
            </button>
            <div className="text-center">
               <p className="text-base font-black text-[color:var(--ct-ink,#fff)]">{dayLabel(dayStart, now)}</p>
               <p className="text-xs text-[color:var(--ct-dim,#a89bb8)]">
                  {new Date(dayStart).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                  {dayOffset !== 0 ? (
                     <button
                        type="button"
                        onClick={() => setDayOffset(0)}
                        className="ml-2 font-black text-[color:var(--ct-soft-ink,#c9a7ff)] hover:text-[color:var(--ct-ink,#fff)]"
                     >
                        Back to today
                     </button>
                  ) : null}
               </p>
            </div>
            <button
               type="button"
               aria-label="Day after"
               disabled={dayOffset >= 13}
               onClick={() => setDayOffset((d) => d + 1)}
               className="rounded-lg border border-[color:var(--ct-line2,#3d1f6e)] px-2.5 py-1 text-sm font-black text-[color:var(--ct-ink,#fff)] hover:bg-[var(--ct-soft,#2a1453)] disabled:opacity-40"
            >
               ›
            </button>
         </div>
         {schedule.length ? (
            <>
               <p className="mt-2 text-center text-xs font-bold text-[color:var(--ct-dim,#a89bb8)]">
                  {schedule.length} {schedule.length === 1 ? 'call' : 'calls'} ·{' '}
                  {schedule.filter((e) => e.state === 'now' || e.state === 'next' || e.state === 'upcoming').length} to go
               </p>
               <ol className="mt-3 max-h-64 space-y-1 overflow-y-auto xl:max-h-[calc(100vh-11rem)]">
                  {schedule.map((entry, i) => {
                     const mark = SCHEDULE_MARK[entry.state];
                     const nowLine = dayOffset === 0 && entry.startMs > now && (i === 0 || schedule[i - 1].startMs <= now);
                     const done =
                        entry.state === 'approved' || entry.state === 'no_show' || entry.state === 'rejected' || entry.state === 'unmarked';
                     return (
                        <li key={entry.row.userId}>
                           {nowLine ? (
                              <div className="my-1.5 flex items-center gap-2 text-[11px] font-black uppercase text-[color:var(--ct-gold-text,#ffd166)]">
                                 <span className="h-px flex-1 bg-[#ffd166]/60" />
                                 Now {formatClock(now)}
                                 <span className="h-px flex-1 bg-[#ffd166]/60" />
                              </div>
                           ) : null}
                           <button
                              type="button"
                              onClick={() => jumpTo(entry.row)}
                              className={`flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--ct-soft,#2a1453)] ${entry.state === 'now' ? 'bg-emerald-950/50' : entry.state === 'next' ? 'bg-[var(--ct-soft,#2a1453)]' : ''}`}
                           >
                              <span
                                 className={`w-[4.75rem] shrink-0 whitespace-nowrap text-sm font-black tabular-nums ${done ? 'text-[color:var(--ct-faint,#6f6385)]' : 'text-[color:var(--ct-ink,#fff)]'}`}
                              >
                                 {formatClock(entry.startMs)}
                              </span>
                              <span className="min-w-0 flex-1">
                                 <span
                                    className={`block truncate text-sm font-bold ${done ? 'text-[color:var(--ct-dim,#a89bb8)]' : 'text-[color:var(--ct-ink,#fff)]'}`}
                                 >
                                    {personName(entry.row)}
                                 </span>
                                 <span className={`block text-xs font-bold ${mark.color}`}>
                                    {[mark.icon && `${mark.icon} ${mark.label}`, entry.row.host].filter(Boolean).join(' · ')}
                                 </span>
                              </span>
                           </button>
                        </li>
                     );
                  })}
               </ol>
            </>
         ) : (
            <p className="mt-4 text-center text-sm text-[color:var(--ct-dim,#a89bb8)]">{rows ? 'No calls this day.' : 'Loading…'}</p>
         )}
      </aside>
   );

   const banners = (
      <>
         {notice ? (
            <p
               className={`rounded-2xl border p-4 text-base font-bold ${notice.ok ? 'border-emerald-900 bg-emerald-950/60 text-[color:var(--ct-good,#6ee7b7)]' : 'border-amber-900 bg-amber-950/60 text-[color:var(--ct-warn,#fcd34d)]'}`}
            >
               {notice.text}
            </p>
         ) : null}
         {error ? (
            <p className="rounded-2xl border border-red-900 bg-red-950/60 p-4 text-base font-bold text-[color:var(--ct-bad,#fca5a5)]">
               {error}
            </p>
         ) : null}
         {!rows && !error ? <p className="text-lg text-[color:var(--ct-dim,#a89bb8)]">Loading calls…</p> : null}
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
         busy: busyId === listed.userId,
         due: callIsDue(listed, now),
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
   const viewTabs = (
      <Tabs
         active={view}
         onChange={pickView}
         tabs={[
            { id: 'calls', label: 'Calls', count: rows ? toDecide : undefined, alert: toDecide > 0 },
            { id: 'waiting', label: 'Waiting to book' },
            { id: 'hours', label: 'Calendar and hours' }
         ]}
      />
   );
   if (view !== 'calls')
      return (
         <div className="space-y-5">
            {sheet}
            {viewTabs}
            {view === 'waiting' ? <WaitingToBookSection /> : <CalendarSection />}
         </div>
      );

   const noCalls = !line.onNow.length && !line.upNext;
   return (
      <section className={`space-y-5 ${look}`}>
         {sheet}
         {viewTabs}
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               <PageIcon tab="calls" />
               Calls
            </h2>
            <p className="mt-1 text-base text-[color:var(--ct-dim,#a89bb8)]">
               Who you meet next, and one tap to get ready. The list moves by itself.
            </p>
         </div>
         {banners}
         <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
            <div className="xl:col-start-2 xl:row-start-1">{scheduleCard}</div>
            <div ref={lineRef} className="min-w-0 space-y-5 xl:col-start-1 xl:row-start-1">
               <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-wrap gap-1.5" role="tablist">
                     {([{ id: 'upcoming', label: 'Upcoming' }, ...RESULT_TABS] as { id: CallsTab; label: string }[]).map(
                        ({ id, label }) => (
                           <button
                              key={id}
                              type="button"
                              role="tab"
                              aria-selected={tab === id}
                              onClick={() => setTab(id)}
                              className={`rounded-full px-3.5 py-1.5 text-sm font-black ${tab === id ? 'bg-[var(--ct-pill,#8336f0)] text-[color:var(--ct-pill-ink,#fff)]' : 'border border-[color:var(--ct-line2,#3d1f6e)] text-[color:var(--ct-soft-ink,#c9bde0)] hover:bg-[var(--ct-soft,#2a1453)]'}`}
                           >
                              {label}{' '}
                              {rows ? (
                                 <span className="opacity-70">
                                    {id === 'upcoming' ? groups.needsDecision.length + groups.upcoming.length : resultCounts[id]}
                                 </span>
                              ) : null}
                           </button>
                        )
                     )}
                  </div>
                  {hosts.length > 1 ? (
                     <div
                        className="ml-auto flex overflow-hidden rounded-full border border-[color:var(--ct-line2,#3d1f6e)]"
                        role="group"
                        aria-label="Whose calls"
                     >
                        {['', ...hosts].map((host) => (
                           <button
                              key={host || 'all'}
                              type="button"
                              aria-pressed={activeHost === host}
                              onClick={() => pickHost(host)}
                              className={`px-3 py-1.5 text-sm font-black capitalize ${activeHost === host ? 'bg-[#ffd166] text-[color:var(--ct-gold-ink,#2a1453)]' : 'text-[color:var(--ct-soft-ink,#c9bde0)] hover:bg-[var(--ct-soft,#2a1453)]'}`}
                           >
                              {host || 'Everyone'}
                           </button>
                        ))}
                     </div>
                  ) : null}
               </div>
               {hiddenToDecide > 0 ? (
                  <p className="text-sm font-bold text-[color:var(--ct-warn,#fcd34d)]">
                     {hiddenToDecide} more to decide for other hosts{' '}
                     <button type="button" onClick={() => pickHost('')} className="font-black underline underline-offset-4">
                        Show all
                     </button>
                  </p>
               ) : null}
               {rows && tab === 'upcoming' ? (
                  <>
                     {line.onNow.map((r) => renderHero(r, 'now'))}
                     {line.upNext ? renderHero(line.upNext, 'next') : null}
                     {noCalls && !line.waiting.length ? (
                        <p className="rounded-2xl border border-[color:var(--ct-line,#2a1453)] bg-[var(--ct-card,#1c0a3a)] p-5 text-base text-[color:var(--ct-dim,#a89bb8)]">
                           No calls booked in the next 2 weeks. 🎉
                        </p>
                     ) : null}
                     {waiting.recent.length ? (
                        <div>
                           {heading('⏳ Still to decide', waiting.recent.length)}
                           <ul className="mt-2 space-y-2">{waiting.recent.map((r) => renderRow(r, 'open', true))}</ul>
                        </div>
                     ) : null}
                     {waiting.older.length ? (
                        <div>
                           {heading('Older than a week, still undecided', waiting.older.length)}
                           <ul className="mt-2 space-y-2">{waiting.older.map((r) => renderRow(r, 'open', true))}</ul>
                        </div>
                     ) : null}
                     {laterByDay.map((day) => (
                        <div key={day.start}>
                           {heading(`After that · ${dayLabel(day.start, now)}`, day.list.length)}
                           <ul className="mt-2 space-y-2">{day.list.map((r) => renderRow(r, 'line'))}</ul>
                        </div>
                     ))}
                  </>
               ) : null}
               {rows && tab !== 'upcoming' ? (
                  <div className="space-y-3">
                     <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-[color:var(--ct-dim,#a89bb8)]">
                           Last 30 days{tab === 'all' && resultCounts.unmarked ? ` · ${resultCounts.unmarked} never marked` : ''}
                        </p>
                        <button
                           type="button"
                           onClick={() => setNewestFirst((v) => !v)}
                           className="rounded-full border border-[color:var(--ct-pill,#8336f0)] px-3.5 py-1.5 text-sm font-black text-[color:var(--ct-ink,#fff)] hover:bg-[var(--ct-soft,#2a1453)]"
                        >
                           {newestFirst ? '↓ Newest first' : '↑ Oldest first'}
                        </button>
                     </div>
                     {completedShown.length ? (
                        <ul className="space-y-2">{completedShown.map((r) => renderRow(r, 'line'))}</ul>
                     ) : (
                        <p className="text-base text-[color:var(--ct-dim,#a89bb8)]">None in the last 30 days.</p>
                     )}
                  </div>
               ) : null}
            </div>
         </div>
      </section>
   );
}
