// "Today with Moodeng" (the daily Pandesal loop, 20261201190000): a three-item checklist (Spin, Feed Moodeng,
// Play), the come-back streak flame, the weekly mission's five dots, the next goal ("Repay from Dec 18 for a
// sure +$1") and the "You waited it out!" line. One purple button for the next thing left to do; "All done today.
// See you tomorrow!" when nothing is. Overdue: "Pay first to spin again".
// Renders NOTHING unless my_pandesal says spending is on for them (so with the switch off the host screen is
// exactly what it was, and today_state is not even asked), and nothing while loading or when the read fails.
// Feed shows only with the hub on, Play only with games on. Every number comes from the server.
// Inside the hub page `.pdl-hub button { color: inherit }` outranks a plain text colour class, so the two coloured
// buttons use `!text-…`. The spin sheet is portalled to <body> (no parent can clip or transform a fixed layer).
import { useContext, useEffect, useRef, useState } from 'react';

import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import type { LimitGrowth } from '@/lib/limitGrowth';
import { isRaiseAmountHidden, useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { PANDESAL_KEYS, useEntryState, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { BAKERY_PATH } from '@/views/pandesal/entry';
import { pdlLang, type PdlLang } from '@/views/pandesal/strings';
import { tt } from '@/views/pandesal/todayStrings';
import type { TodayGoal, TodayLimitSlice, TodayState } from '@/views/pandesal/types';

export const PLAY_PATH = '/play';
export const REPAY_PATH = '/repay';
/** `?spin=1`: the paid screen's spin button (EARLY_PLAY_SPIN_PATH) opens the dashboard with today's spin turning. */
export const SPIN_PARAM = 'spin';

/** The wheel's slices from the server's prize list: at least 8, so it looks like a wheel. */
export const pandesalWheelSlices = (prizes: number[]): number[] => {
   const list = prizes.filter((n) => Number.isFinite(n) && n > 0);
   if (list.length === 0) return [];
   const out: number[] = [];
   while (out.length < 8) out.push(...list);
   return out.slice(0, Math.max(8, list.length));
};

/** The wheel with the "+$1 limit" slice (20261202110000_daily_spin_limit) in its middle; as before without one. */
export const wheelWithLimit = (prizes: number[], limit: TodayLimitSlice | null): Array<number | 'limit'> => {
   const base = pandesalWheelSlices(prizes);
   if (!limit || base.length === 0) return base;
   const at = Math.floor(base.length / 2);
   return [...base.slice(0, at), 'limit', ...base.slice(at)];
};

/** The line under the wheel for a locked limit slice (null = open, or nothing to say). */
export const limitLockedLine = (limit: TodayLimitSlice | null, lang: PdlLang): string | null => {
   if (!limit || limit.open) return null;
   const d = limit.opensAt
      ? new Date(limit.opensAt).toLocaleDateString(lang === 'fil' ? 'fil-PH' : 'en-US', {
           month: 'short',
           day: 'numeric',
           timeZone: 'Asia/Manila'
        })
      : null;
   if (limit.reason === 'week' && d) return tt(lang, 'wLimitWeek', { d });
   // The month's growth is used up: never the date it grows again (George, 2026-12-17). A week lock with no date
   // (older raises the server can't date yet) says the same, never a silent locked slice.
   if (limit.reason === 'month' || limit.reason === 'week') return tt(lang, 'wLimitUsed');
   if (limit.reason === 'needs_repay') return tt(lang, 'wLimitRepay');
   if (limit.reason === 'at_ceiling') return tt(lang, 'wLimitTop');
   return null;
};

type ItemId = 'spin' | 'feed' | 'play';
export type TodayItem = { id: ItemId; done: boolean; muted: boolean; sub: string };

/** The checklist as the card draws it, and the next thing to do (null = all done). Pure, for the tests. */
export const todayView = (s: TodayState, lang: PdlLang, hideAmount: boolean = isRaiseAmountHidden()) => {
   const items: TodayItem[] = [];
   const spinFull = s.spin.full && s.spin.left > 0;
   items.push({
      id: 'spin',
      done: s.spin.left === 0 || spinFull,
      muted: spinFull,
      sub: spinFull
         ? tt(lang, 'spinFull')
         : s.spin.left > 1
           ? tt(lang, 'spinTwo', { n: s.spin.left })
           : s.spin.left === 1 && !s.spin.daily
             ? tt(lang, 'spinExtra')
             : s.spin.lastLimit && s.spin.left === 0
               ? // The raise may still wait for their Claim: no dollars while raises are hidden.
                 hideAmount
                  ? tt(lang, 'hSpinGotLimit')
                  : tt(lang, 'spinGotLimit', { a: 1 })
               : s.spin.last && s.spin.left === 0
                 ? tt(lang, 'spinGot', { n: s.spin.last.prize })
                 : tt(lang, 'spinSub')
   });
   if (s.feed.on) items.push({ id: 'feed', done: s.feed.done, muted: false, sub: tt(lang, 'feedSub') });
   if (s.play.on) {
      const left = s.play.left ?? 0;
      items.push({
         id: 'play',
         done: s.play.done || left === 0,
         muted: !s.play.done && left === 0,
         sub: left > 0 ? tt(lang, 'playLeft', { n: left }) : tt(lang, 'playNone')
      });
   }
   const next = items.find((i) => !i.done)?.id ?? null;
   return { items, next };
};

const dateLabel = (iso: string, lang: PdlLang) => {
   const d = new Date(`${iso}T00:00:00Z`);
   if (Number.isNaN(d.getTime())) return iso;
   return d.toLocaleDateString(lang === 'fil' ? 'fil-PH' : 'en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
};

/** This month's growth is used up (the server's answer; not known = false). */
const monthGrowthUsed = (growth: LimitGrowth | null): boolean => Boolean(growth?.on && growth.left !== null && growth.left < 1);

/**
 * The next goal's line (null = nothing to say). `growth` (+$1 rule on): the loan goal's amount is the server's
 * full_amount and the word "sure" goes (spec design-plus-one §3); without that amount the goal is not said.
 */
export const goalLine = (
   g: TodayGoal | null,
   lang: PdlLang,
   growth: LimitGrowth | null = null,
   hideAmount: boolean = isRaiseAmountHidden()
): { line: string; when: string | null } | null => {
   if (!g) return null;
   // This month's growth is used up: no goal about the limit, with a loan out or not (George, 2026-12-17).
   if (monthGrowthUsed(growth)) return null;
   if (g.kind === 'next') return { line: hideAmount ? tt(lang, 'goalNextPlain') : tt(lang, 'goalNext', { a: g.amount }), when: null };
   const when = g.now ? null : g.daysLeft === 1 ? tt(lang, 'goalDay') : g.daysLeft > 1 ? tt(lang, 'goalDays', { n: g.daysLeft }) : null;
   if (growth?.on) {
      const full = growth.openLoan?.fullAmount ?? null;
      if (full === null || !(full > 0)) return null;
   }
   // raise_amount_hidden: when to pay, never how many dollars (the same rule as above for whether to say it at all).
   if (hideAmount) {
      return g.now
         ? { line: tt(lang, 'goalNowPlain', { due: dateLabel(g.due, lang) }), when: null }
         : { line: tt(lang, 'goalLoanPlain', { from: dateLabel(g.from, lang) }), when };
   }
   if (growth?.on) {
      const full = growth.openLoan?.fullAmount ?? 0;
      if (g.now) return { line: tt(lang, 'goalNowGrow', { due: dateLabel(g.due, lang), a: full }), when: null };
      return {
         line: tt(lang, 'goalLoanGrow', { from: dateLabel(g.from, lang), a: full }),
         when: g.daysLeft === 1 ? tt(lang, 'goalDay') : g.daysLeft > 1 ? tt(lang, 'goalDays', { n: g.daysLeft }) : null
      };
   }
   if (g.now) return { line: tt(lang, 'goalNow', { due: dateLabel(g.due, lang), a: g.amount }), when: null };
   return {
      line: tt(lang, 'goalLoan', { from: dateLabel(g.from, lang), a: g.amount }),
      when: g.daysLeft === 1 ? tt(lang, 'goalDay') : g.daysLeft > 1 ? tt(lang, 'goalDays', { n: g.daysLeft }) : null
   };
};

// Rendered without a QueryClient (static renders in tests): nothing is read and the card stays hidden.
const idleClient = new QueryClient();

/** today_state, asked only once my_pandesal says spending is on for them. */
export const useTodayState = (enabled = true): TodayState | null => {
   const api = usePandesalApi();
   const client = useContext(QueryClientContext);
   const entry = useEntryState(enabled);
   const on = enabled && Boolean(client) && Boolean(entry?.spendOn) && typeof api.today === 'function';
   const { data } = useQuery(
      {
         queryKey: PANDESAL_KEYS.today,
         queryFn: async () => (await api.today?.()) ?? null,
         enabled: on,
         retry: false,
         staleTime: 30_000,
         refetchOnWindowFocus: false
      },
      client ?? idleClient
   );
   return on ? (data ?? null) : null;
};

const ICONS: Record<ItemId, string> = { spin: '🎡', feed: '🥣', play: '🎮' };
const CARD = 'flex flex-col gap-3 rounded-[24px] bg-white p-4 shadow-[0_2px_14px_rgba(64,22,140,0.10)] dark:bg-[#1E1729]';
const PURPLE =
   'h-[52px] w-full rounded-2xl bg-[linear-gradient(180deg,#7a2cf0,#5a0fc8)] text-[17px] font-extrabold !text-white shadow-[0_5px_0_#3d0890] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#3d0890] disabled:opacity-70';

function Flame({ days, lang }: { days: number; lang: PdlLang }) {
   return (
      <span
         className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#FFF1E0] px-2.5 text-[15px] font-extrabold text-[#B4470B] dark:bg-[#3A2416] dark:text-[#FFB27A]"
         aria-label={tt(lang, 'streak', { n: days })}
         data-testid="today-flame"
      >
         <span aria-hidden="true">🔥</span>
         <span className="tabular-nums">{days}</span>
      </span>
   );
}

function Dots({ have, need }: { have: number; need: number }) {
   return (
      <span className="flex gap-1.5" aria-hidden="true">
         {Array.from({ length: need }, (_, i) => (
            <span
               key={i}
               className={`h-3 w-3 rounded-full ${i < have ? 'bg-[#6010D2] dark:bg-[#C4B8FF]' : 'bg-[#E4DAF5] dark:bg-[#3A2F55]'}`}
            />
         ))}
      </span>
   );
}

/** Paid screen / anywhere: the "You waited it out!" line and the next goal. Nothing when off. */
export function TodayGoalLine({
   enabled = true,
   className = '',
   growth = null
}: {
   enabled?: boolean;
   className?: string;
   growth?: LimitGrowth | null;
}) {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const hideAmount = useRaiseAmountHidden();
   const s = useTodayState(enabled);
   if (!s || s.overdue || s.notNow) return null;
   const goal = monthGrowthUsed(growth) ? null : goalLine(s.goal, lang, null, hideAmount);
   if (!goal && !s.waitedOut) return null;
   return (
      <div className={`flex flex-col gap-1 text-center ${className}`} data-testid="today-goal-line">
         {s.waitedOut ? (
            <p className="text-[18px] font-black text-[#B4470B] dark:text-[#FFB27A]" data-testid="today-waited">
               {tt(lang, 'waited', { n: s.waitedOut.amount })}
            </p>
         ) : null}
         {goal ? (
            <p className="text-[15px] font-semibold text-[#40344F] dark:text-[#D9CFEA]">
               🎯 {goal.line}
               {goal.when ? <span className="text-[#70617F] dark:text-[#A89BB8]"> · {goal.when}</span> : null}
            </p>
         ) : null}
      </div>
   );
}

type SpinUp = {
   prize: number;
   kind: 'daily' | 'early';
   slices: number[];
   /** The limit slice: +$ won (0 = Pandesal), whether it waits for Claim, and the slice as drawn (null = off). */
   limit: number;
   claim: boolean;
   slice: TodayLimitSlice | null;
};

export default function TodayCard({
   className = '',
   enabled = true,
   growth = null
}: {
   className?: string;
   enabled?: boolean;
   /** +$1 rule (useLimitGrowth, read by the dashboard): the goal's amount from the server. Null = as before. */
   growth?: LimitGrowth | null;
}) {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const hideAmount = useRaiseAmountHidden();
   const api = usePandesalApi();
   const navigate = useNavigate();
   const queryClient = useContext(QueryClientContext);
   const entry = useEntryState(enabled);
   const s = useTodayState(enabled);
   const once = useOnce();
   const [failed, setFailed] = useState(false);
   const [spinUp, setSpinUp] = useState<SpinUp | null>(null);
   const [mission, setMission] = useState<string | null>(null);
   const [claimed, setClaimed] = useState<number | null>(null);
   const [claiming, setClaiming] = useState(false);
   const [params, setParams] = useSearchParams();
   const wantsSpin = params.get(SPIN_PARAM) === '1';
   const autoSpun = useRef(false);

   const refresh = () => {
      void queryClient?.invalidateQueries({ queryKey: PANDESAL_KEYS.today });
      void queryClient?.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
      // In Moodeng's place the room and the hub show the same feed and balance.
      void queryClient?.invalidateQueries({ queryKey: PANDESAL_KEYS.hub });
      void queryClient?.invalidateQueries({ queryKey: PANDESAL_KEYS.wardrobe });
   };

   const doSpin = () =>
      once.run(async () => {
         if (!s) return;
         setFailed(false);
         const r = api.dailySpin ? await api.dailySpin() : ({ ok: false, reason: 'error' } as const);
         if (r.ok) {
            api.event('daily_spin', { amount: r.prize, item: r.kind });
            setClaimed(null);
            setSpinUp({
               prize: r.prize,
               kind: r.kind,
               slices: r.slices.length ? r.slices : s.spin.slices,
               limit: r.limit,
               claim: r.claim,
               // The slice as it was when they spun (a win shows it gold, even if this win just used the week up).
               slice: r.limit > 0 ? { open: true, amount: r.limit, reason: null, opensAt: null } : s.spin.limit
            });
            return;
         }
         if (r.reason === 'error') setFailed(true);
         refresh();
      });

   // Arrived from the paid screen's "Spin now" (`?spin=1`): today's spin turns by itself, once, as soon as the
   // state is read and the spin is the next thing left. The mark leaves the address either way, so going back or
   // reloading never spins again (the server gives one daily spin a day anyway).
   useEffect(() => {
      if (!wantsSpin || autoSpun.current || !s) return;
      autoSpun.current = true;
      setParams(
         (prev) => {
            const next = new URLSearchParams(prev);
            next.delete(SPIN_PARAM);
            return next;
         },
         { replace: true }
      );
      if (!s.notNow && !s.overdue && todayView(s, lang).next === 'spin') void doSpin();
      // Runs when the state arrives; the spin itself is guarded by `autoSpun`.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [wantsSpin, s]);

   // Not in good standing right now (pending, ghosted, blocked): nothing to do here, so nothing is drawn.
   if (!s || s.notNow) return null;

   const view = todayView(s, lang, hideAmount);
   const goal = goalLine(s.goal, lang, growth, hideAmount);

   const doFeed = () =>
      once.run(async () => {
         setFailed(false);
         const r = await api.feed();
         if (!r.ok) setFailed(r.reason === 'error');
         refresh();
      });
   const go = (id: ItemId) => {
      if (id === 'spin') void doSpin();
      else if (id === 'feed') void doFeed();
      else navigate(PLAY_PATH);
   };
   const takeMission = () =>
      once.run(async () => {
         if (!api.missionUse) return;
         const r = await api.missionUse();
         if (r.ok) {
            setMission(
               r.how === 'limit' && r.newLimit !== null
                  ? tt(lang, 'missionWonLimit', { n: r.newLimit })
                  : r.how === 'claim'
                    ? hideAmount
                       ? tt(lang, 'hMissionWon')
                       : tt(lang, 'missionWon', { a: r.amount })
                    : r.how === 'saved'
                      ? tt(lang, hideAmount ? 'hMissionSaved' : 'missionSaved')
                      : tt(lang, 'missionMiss')
            );
         } else setMission(r.reason === 'error' ? tt(lang, 'failed') : tt(lang, 'missionWait'));
         refresh();
      });

   const closeSpin = () => {
      setSpinUp(null);
      refresh();
   };

   return (
      <section className={`${CARD} ${className}`} data-testid="today-card" data-state={s.overdue ? 'overdue' : view.next ? 'open' : 'done'}>
         <header className="flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]">{tt(lang, 'title')}</h2>
            <Flame days={s.streak.days} lang={lang} />
         </header>

         {s.waitedOut ? (
            <p
               className="rounded-2xl bg-[#FFF6D1] px-3 py-2 text-center text-[17px] font-black text-[#8A4B00] dark:bg-[#3A2E10] dark:text-[#FFD34D]"
               data-testid="today-waited"
            >
               {tt(lang, 'waited', { n: s.waitedOut.amount })}
            </p>
         ) : null}

         {s.overdue ? (
            <>
               <div className="flex flex-col gap-1 rounded-2xl bg-[#FCEDEE] px-3 py-3 dark:bg-[#3A1E24]" data-testid="today-overdue">
                  <p className="text-[16px] font-extrabold text-[#9B1C2C] dark:text-[#FF9AA8]">{tt(lang, 'payFirst')}</p>
                  <p className="text-[14px] text-[#70617F] dark:text-[#A89BB8]">{tt(lang, 'payFirstSub')}</p>
               </div>
               <button type="button" className={PURPLE} onClick={() => navigate(REPAY_PATH)} data-testid="today-pay">
                  {tt(lang, 'payNow')}
               </button>
            </>
         ) : (
            <>
               <ul className="flex flex-col gap-2">
                  {view.items.map((item) => (
                     <li key={item.id}>
                        <button
                           type="button"
                           disabled={item.done || once.busy || Boolean(spinUp)}
                           onClick={() => go(item.id)}
                           className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors ${
                              item.done
                                 ? 'bg-[#F3EEFB] dark:bg-[#2A2138]'
                                 : 'bg-[#FAF7FF] ring-1 ring-[#E4DAF5] dark:bg-[#251D33] dark:ring-[#3A2F55]'
                           }`}
                           data-testid={`today-item-${item.id}`}
                           data-done={item.done ? 'true' : 'false'}
                        >
                           <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[15px] ${
                                 item.done && !item.muted
                                    ? 'bg-[#2f8a4a] text-white'
                                    : 'bg-white ring-2 ring-[#D8CCEF] dark:bg-[#1E1729] dark:ring-[#4A3D66]'
                              }`}
                              aria-hidden="true"
                           >
                              {item.done && !item.muted ? '✓' : ''}
                           </span>
                           <span className="flex min-w-0 flex-1 flex-col">
                              <span
                                 className={`text-[16px] font-bold leading-5 ${item.done ? 'text-[#70617F] dark:text-[#A89BB8]' : 'text-[#040033] dark:text-[#F0EAFF]'}`}
                              >
                                 <span aria-hidden="true">{ICONS[item.id]} </span>
                                 {tt(lang, item.id === 'spin' ? 'spin' : item.id === 'feed' ? 'feed' : 'play')}
                              </span>
                              <span className="truncate text-[13px] font-semibold leading-5 text-[#70617F] dark:text-[#A89BB8]">
                                 {item.sub}
                              </span>
                           </span>
                        </button>
                     </li>
                  ))}
               </ul>
               {view.next ? (
                  <button
                     type="button"
                     className={PURPLE}
                     disabled={once.busy || Boolean(spinUp)}
                     onClick={() => go(view.next as ItemId)}
                     data-testid="today-next"
                  >
                     {once.busy ? tt(lang, 'busy') : tt(lang, view.next === 'spin' ? 'goSpin' : view.next === 'feed' ? 'goFeed' : 'goPlay')}
                  </button>
               ) : (
                  <p
                     className="py-1 text-center text-[16px] font-extrabold text-[#2f7a3a] dark:text-[#8FDB9C]"
                     data-testid="today-all-done"
                  >
                     {tt(lang, 'allDone')}
                  </p>
               )}
               {failed ? (
                  <p role="alert" className="text-center text-[13px] font-semibold text-[#D14B4B]">
                     {tt(lang, 'failed')}
                  </p>
               ) : null}
            </>
         )}

         {s.streak.next && !s.overdue ? (
            <p className="text-[13px] font-semibold text-[#70617F] dark:text-[#A89BB8]" data-testid="today-streak-next">
               🔥 {tt(lang, 'streakNext', { d: s.streak.next.at, a: s.streak.next.amount })}
            </p>
         ) : null}

         {s.mission && !s.overdue ? (
            <div className="flex flex-col gap-2 rounded-2xl bg-[#F3EEFB] px-3 py-3 dark:bg-[#2A2138]" data-testid="today-mission">
               <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-bold leading-5 text-[#40344F] dark:text-[#D9CFEA]">
                     {s.mission.ready
                        ? tt(lang, 'missionDone')
                        : s.mission.used
                          ? tt(lang, 'missionUsed')
                          : tt(lang, 'mission', { need: s.mission.need })}
                  </span>
                  <Dots have={s.mission.days} need={s.mission.need} />
               </div>
               {s.mission.ready && !mission ? (
                  <button
                     type="button"
                     disabled={once.busy}
                     onClick={() => void takeMission()}
                     className="min-h-[44px] rounded-xl border-2 border-[#6010D2] text-[15px] font-extrabold !text-[#6010D2] dark:border-[#C4B8FF] dark:!text-[#C4B8FF]"
                     data-testid="today-mission-use"
                  >
                     {tt(lang, 'missionGo')}
                  </button>
               ) : null}
               {mission ? (
                  <p role="status" className="text-[14px] font-semibold text-[#40344F] dark:text-[#D9CFEA]">
                     {mission}
                  </p>
               ) : null}
            </div>
         ) : null}

         {goal && !s.overdue ? (
            <p className="text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]" data-testid="today-goal">
               🎯 {goal.line}
               {goal.when ? <span className="text-[#70617F] dark:text-[#A89BB8]"> · {goal.when}</span> : null}
            </p>
         ) : null}

         {spinUp && typeof document !== 'undefined'
            ? createPortal(
                 <div
                    className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(16,6,40,0.55)] sm:items-center"
                    role="dialog"
                    aria-modal="true"
                    data-testid="today-spin-sheet"
                 >
                    <div className="max-h-[100dvh] w-full max-w-[440px] overflow-y-auto rounded-t-[28px] bg-white px-4 pb-6 pt-5 dark:bg-[#1E1729] sm:rounded-[28px]">
                       <LimitSpinWheel
                          amount={spinUp.limit > 0 ? spinUp.limit : spinUp.prize}
                          toLimit={0}
                          sliceValues={wheelWithLimit(spinUp.slices, spinUp.slice)}
                          teaser={false}
                          sharkOffer={false}
                          pandesal={{
                             kind: spinUp.kind,
                             onPlay: s.play.on && (s.play.left ?? 0) > 0 ? () => navigate(PLAY_PATH) : null,
                             onBakery: entry?.bakery ? () => navigate(BAKERY_PATH) : null,
                             onClose: closeSpin,
                             limit: spinUp.slice
                                ? {
                                     won: spinUp.limit > 0,
                                     locked: !spinUp.slice.open,
                                     line:
                                        spinUp.limit > 0
                                           ? claimed !== null
                                              ? tt(lang, 'wLimitClaimed', { a: claimed })
                                              : spinUp.claim
                                                ? null
                                                : tt(lang, 'wLimitPaced', { a: spinUp.limit })
                                           : limitLockedLine(spinUp.slice, lang),
                                     claim:
                                        spinUp.limit > 0 && spinUp.claim && claimed === null
                                           ? {
                                                label: hideAmount ? tt(lang, 'hwLimitClaim') : tt(lang, 'wLimitClaim', { a: spinUp.limit }),
                                                busy: claiming,
                                                onClaim: () => {
                                                   if (claiming) return;
                                                   setClaiming(true);
                                                   void api
                                                      .claimLimit()
                                                      .then((res) => {
                                                         if (res.ok) setClaimed(res.newLimit);
                                                         else setFailed(true);
                                                      })
                                                      .catch(() => setFailed(true))
                                                      .finally(() => {
                                                         setClaiming(false);
                                                         // The dashboard's limit, claims card and paced limit read again.
                                                         void queryClient?.invalidateQueries();
                                                      });
                                                }
                                             }
                                           : null
                                  }
                                : null
                          }}
                       />
                    </div>
                 </div>,
                 document.body
              )
            : null}
      </section>
   );
}
