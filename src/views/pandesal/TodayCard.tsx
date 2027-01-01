// "Today with Moodeng" (the daily Pandesal loop, 20261201190000): a three-item checklist (Spin, Feed Moodeng,
// Play), the come-back streak flame, the week in one strip (seven marks, the nearest reward, "See all rewards":
// weekModel.ts, 2027-01-02), the next goal ("Repay from Dec 18 for a sure +$1") and the "You waited it out!" line. One purple button for the next thing left to do; "All done today.
// See you tomorrow!" when nothing is. Overdue: "Pay first to spin again".
// Renders NOTHING unless my_pandesal says spending is on for them (so with the switch off the host screen is
// exactly what it was, and today_state is not even asked), and nothing while loading or when the read fails.
// Feed shows only with the hub on, Play only with games on. Every number comes from the server.
// Inside the hub page `.pdl-hub button { color: inherit }` outranks a plain text colour class, so the two coloured
// buttons use `!text-…`. The spin sheet is portalled to <body> (no parent can clip or transform a fixed layer).
import { useContext, useEffect, useRef, useState } from 'react';

import { QueryClient, QueryClientContext, useIsFetching, useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import type { LimitGrowth } from '@/lib/limitGrowth';
import { isRaiseAmountHidden, useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { PANDESAL_KEYS, useEntryState, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { BAKERY_PATH } from '@/views/pandesal/entry';
import NearestLineLazy, { preloadNearestLine } from '@/views/pandesal/NearestLineLazy';
import { ht, pdlLang, type PdlLang } from '@/views/pandesal/strings';
import { tt } from '@/views/pandesal/todayStrings';
import type { TodayGoal, TodayLimitSlice, TodayState } from '@/views/pandesal/types';
import { afterSpin, nearestReward, weekMarks, weekRewards } from '@/views/pandesal/weekModel';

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

const PICS: Record<ItemId, string> = {
   spin: '/pandesal/today/spin.webp',
   feed: '/pandesal/today/feed.webp',
   play: '/pandesal/today/play.webp'
};
const CHECK = (
   <svg viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6.5l2.6 2.6L10 3.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
   </svg>
);

/**
 * The card's two looks: the app's own (white and purple, the dashboard) and the cream of Moodeng's place (`.pdl-hub .tc-…`
 * in pandesal.css, which only that page loads). The same card, parts and words in both.
 */
export type TodayLook = 'app' | 'cream';
const APP = {
   card: 'flex flex-col gap-3 rounded-[24px] bg-white p-4 shadow-[0_2px_14px_rgba(64,22,140,0.10)] dark:bg-[#1E1729]',
   head: 'flex items-center justify-between gap-2',
   title: 'text-[18px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]',
   flame: 'inline-flex items-center gap-1.5 text-[17px] font-extrabold text-[#8A3D0A] dark:text-[#FFB27A] [&_img]:h-6',
   waited: 'text-center text-[17px] font-black text-[#8A4B00] dark:text-[#FFD34D] [&_img]:ml-1 [&_img]:inline-block [&_img]:h-[18px]',
   pay: 'flex flex-col gap-1 rounded-2xl bg-[#FCEDEE] px-3 py-3 dark:bg-[#3A1E24]',
   payB: 'text-[16px] font-extrabold text-[#9B1C2C] dark:text-[#FF9AA8]',
   payS: 'text-[14px] text-[#70617F] dark:text-[#A89BB8]',
   go: 'min-h-[52px] w-full rounded-2xl bg-[#6010D2] px-4 text-[17px] font-extrabold !text-white transition-colors active:bg-[#4A0BA6] disabled:opacity-70',
   list: 'flex flex-col divide-y divide-[#EFE7FB] dark:divide-[#3A2F55]',
   item: 'flex min-h-[60px] w-full items-center gap-3 py-2 text-left',
   pic: 'flex h-[42px] w-[46px] shrink-0 items-center justify-center [&_img]:max-h-full [&_img]:max-w-full [&_img]:object-contain',
   text: 'flex min-w-0 flex-1 flex-col',
   name: 'text-[16px] font-bold leading-5 text-[#040033] dark:text-[#F0EAFF]',
   sub: 'text-[14px] font-semibold leading-5 text-[#70617F] dark:text-[#A89BB8]',
   tick: 'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full ring-2 ring-inset ring-[#D8CCEF] data-[on]:bg-[#2F7A3A] data-[on]:ring-0 dark:ring-[#4A3D66] [&_svg]:h-3.5 [&_svg]:w-3.5',
   done: 'py-1 text-center text-[16px] font-extrabold text-[#2f7a3a] dark:text-[#8FDB9C]',
   fail: 'text-center text-[13px] font-semibold text-[#D14B4B]',
   box: 'flex flex-col gap-2 border-t border-[#EFE7FB] pt-3 dark:border-[#3A2F55]',
   boxT: 'text-[16px] font-extrabold leading-5 text-[#040033] dark:text-[#F0EAFF]',
   days: 'flex justify-between gap-0.5',
   day: 'group flex min-w-0 flex-1 flex-col items-center gap-1 text-[13px] font-bold text-[#70617F] data-[today]:text-[#040033] dark:text-[#A89BB8] dark:data-[today]:text-[#F0EAFF]',
   mark: 'flex h-[30px] w-[30px] items-center justify-center rounded-full bg-[#EFE7FB] outline-offset-2 group-data-[on]:bg-[#6010D2] group-data-[today]:outline group-data-[today]:outline-[3px] group-data-[today]:outline-[#8336F0] dark:bg-[#3A2F55] dark:group-data-[on]:bg-[#8336F0] dark:group-data-[today]:outline-[#C4B8FF] [&_svg]:h-[15px] [&_svg]:w-[15px]',
   near: 'mt-1 text-[15px] font-bold leading-5 text-[#040033] dark:text-[#F0EAFF]',
   link: '-my-2 min-h-[44px] self-start text-[15px] font-semibold !text-[#6010D2] underline underline-offset-[3px] dark:!text-[#C4B8FF]',
   use: 'min-h-[44px] rounded-xl border-2 border-[#6010D2] text-[15px] font-extrabold !text-[#6010D2] dark:border-[#C4B8FF] dark:!text-[#C4B8FF]',
   rule: 'block w-full border-t border-[#EFE7FB] py-2.5 text-left dark:border-[#3A2F55] [&_b]:block [&_b]:text-[15px] [&_b]:font-semibold [&_b]:leading-5 [&_b]:text-[#40344F] dark:[&_b]:text-[#D9CFEA] [&_b[data-had]]:text-[#2f7a3a] dark:[&_b[data-had]]:text-[#8FDB9C] [&_small]:mt-0.5 [&_small]:block [&_small]:text-[14px] [&_small]:font-semibold [&_small]:text-[#70617F] dark:[&_small]:text-[#A89BB8]',
   line: 'text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]'
};
const CREAM: typeof APP = {
   card: 'tc',
   head: '',
   title: '',
   flame: 'tc-flame',
   waited: 'tc-line',
   pay: 'tc-pay',
   payB: '',
   payS: '',
   go: 'tc-go',
   list: '',
   item: 'tc-item',
   pic: 'tc-pic',
   text: 'tc-tx',
   name: '',
   sub: '',
   tick: 'tc-tick',
   done: 'tc-line tc-done',
   fail: 'tc-line',
   box: 'tc-box',
   boxT: '',
   days: 'tc-days',
   day: 'tc-day',
   mark: '',
   near: 'tc-near',
   link: 'tc-lnk',
   use: 'tc-use',
   rule: 'tc-rule',
   line: 'tc-line'
};

/** The week in one strip: seven marks, the nearest reward, and the list of every reward behind a link. */
function Week({
   s,
   lang,
   L,
   onDays,
   stamp
}: {
   s: TodayState;
   lang: PdlLang;
   L: typeof APP;
   onDays?: () => void;
   /** Above 0: she was just fed here. Today's mark is pressed in, before the server's new answer is back. */
   stamp: number;
}) {
   const [all, setAll] = useState(false);
   const marks = weekMarks(s, lang).map((m) => (m.today && stamp > 0 ? { ...m, on: true } : m));
   const rewards = weekRewards(s, lang);
   const near = nearestReward(rewards);
   if (!marks.length && !rewards.length) return null;
   return (
      <>
         {marks.length ? (
            <>
               <h3 className={L.boxT}>{tt(lang, 'weekT')}</h3>
               <ol className={L.days} data-testid="today-week">
                  {marks.map((m, i) => (
                     <li key={i} className={L.day} data-on={m.on ? '' : undefined} data-today={m.today ? '' : undefined}>
                        <i key={m.today ? stamp : 0} className={`${L.mark}${m.today && stamp > 0 ? ' tc-stamp' : ''}`.trim()}>
                           {m.on ? CHECK : null}
                        </i>
                        <span aria-hidden="true">{m.letter}</span>
                        <span className="sr-only">
                           {m.name}
                           {m.today ? `, ${tt(lang, 'weekToday')}` : ''}: {ht(lang, m.on ? 'yes' : 'notyet')}
                        </span>
                     </li>
                  ))}
               </ol>
            </>
         ) : null}
         {near?.near ? (
            <p className={L.near} data-testid="today-near" data-reward={near.id}>
               {near.near}
            </p>
         ) : null}
         {rewards.length ? (
            <button type="button" className={L.link} aria-expanded={all} onClick={() => setAll(!all)} data-testid="today-all-rewards">
               {tt(lang, 'weekAll')}
            </button>
         ) : null}
         {all ? (
            <div data-testid="today-rewards">
               {rewards.map((r) => {
                  const inner = (
                     <>
                        {r.rule.map((x) => (
                           <b key={x.text} data-had={x.had ? '' : undefined}>
                              {x.text}
                              {x.had ? <span className="sr-only">: {ht(lang, 'yes')}</span> : null}
                           </b>
                        ))}
                        <small>{r.stand}</small>
                     </>
                  );
                  // (the days she played have their own page in Moodeng's place: what counts, her luck, every game)
                  return r.id === 'luck' && onDays ? (
                     <button key={r.id} type="button" className={L.rule} data-rule={r.id} onClick={onDays}>
                        {inner}
                     </button>
                  ) : (
                     <div key={r.id} className={L.rule} data-rule={r.id}>
                        {inner}
                     </div>
                  );
               })}
            </div>
         ) : null}
      </>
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
   /** Pandesal to spend after it. */
   toSpend: number;
   /** The same as the spin left it: the purse on the wheel counts up to this. */
   purse: number;
   /** "1 more day in a row: 3 Pandesal": the nearest reward of the week, with this spin in it. */
   near: string | null;
};

export default function TodayCard({
   className = '',
   enabled = true,
   growth = null,
   look = 'app',
   onDays,
   onFed,
   eating = false,
   stamp = 0
}: {
   className?: string;
   enabled?: boolean;
   look?: TodayLook;
   /** Moodeng's place: opens the page about the days she played (from the list of rewards). */
   onDays?: () => void;
   /** Moodeng's place: she eats before the result shows (from the button that was tapped). */
   onFed?: (button: Element | null) => Promise<void>;
   /** She is at it (fed from here or from under her room): nothing is asked twice. */
   eating?: boolean;
   stamp?: number;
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
   const [fedNow, setFedNow] = useState(false);
   const L = look === 'cream' ? CREAM : APP;
   const client = queryClient ?? idleClient;
   const reading = useIsFetching({ queryKey: PANDESAL_KEYS.entry }, client) + useIsFetching({ queryKey: PANDESAL_KEYS.today }, client) > 0;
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
            preloadNearestLine(); // it is there when the wheel stops
            setSpinUp({
               prize: r.prize,
               kind: r.kind,
               slices: r.slices.length ? r.slices : s.spin.slices,
               limit: r.limit,
               claim: r.claim,
               // The slice as it was when they spun (a win shows it gold, even if this win just used the week up).
               slice: r.limit > 0 ? { open: true, amount: r.limit, reason: null, opensAt: null } : s.spin.limit,
               toSpend: r.toSpend,
               purse: r.toSpend,
               near: nearestReward(weekRewards(afterSpin(s, r.streak), lang))?.near ?? null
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
   // In her place the games stand below the card: its space is kept while it is read.
   if (!s && reading && look === 'cream') return <div className="tc-wait" aria-hidden="true" data-todaywait />;
   if (!s || s.notNow) return null;

   const view = todayView(s, lang, hideAmount);
   const goal = goalLine(s.goal, lang, growth, hideAmount);

   const doFeed = (button: Element | null) =>
      once.run(async () => {
         setFailed(false);
         const r = await api.feed();
         if (!r.ok) setFailed(r.reason === 'error');
         else {
            if (!r.already) await onFed?.(button);
            setFedNow(true);
         }
         refresh();
      });
   const go = (id: ItemId, button: Element | null) => {
      if (id === 'spin') void doSpin();
      else if (id === 'feed') void doFeed(button);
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
      <section
         className={`${L.card} ${className}`.trim()}
         data-testid="today-card"
         data-state={s.overdue ? 'overdue' : view.next ? 'open' : 'done'}
      >
         <header className={L.head}>
            <h2 className={L.title}>{tt(lang, 'title')}</h2>
            <span className={L.flame} role="img" aria-label={tt(lang, 'streak', { n: s.streak.days })} data-testid="today-flame">
               <img src="/pandesal/today/flame.webp" alt="" draggable={false} />
               <span className="tabular-nums">{s.streak.days}</span>
            </span>
         </header>

         {s.waitedOut ? (
            <p className={L.waited} data-testid="today-waited">
               {tt(lang, 'waited', { n: s.waitedOut.amount }).replace(/\s*🥖/u, '')}
               <img src="/pandesal/roll.webp" alt="Pandesal" draggable={false} />
            </p>
         ) : null}

         {s.overdue ? (
            <>
               <p className={L.pay} data-testid="today-overdue">
                  <b className={L.payB}>{tt(lang, 'payFirst')}</b>
                  <small className={L.payS}>{tt(lang, 'payFirstSub')}</small>
               </p>
               <button type="button" className={L.go} onClick={() => navigate(REPAY_PATH)} data-testid="today-pay">
                  {tt(lang, 'payNow')}
               </button>
            </>
         ) : (
            <>
               <ul className={L.list}>
                  {view.items.map((item) => (
                     <li key={item.id}>
                        <button
                           type="button"
                           disabled={item.done || once.busy || eating || Boolean(spinUp)}
                           onClick={(e) => go(item.id, e.currentTarget)}
                           className={L.item}
                           data-testid={`today-item-${item.id}`}
                           data-done={item.done ? 'true' : 'false'}
                        >
                           <span className={L.pic} aria-hidden="true">
                              <img src={PICS[item.id]} alt="" draggable={false} />
                           </span>
                           <span className={L.text}>
                              <b className={L.name}>{tt(lang, item.id === 'spin' ? 'spin' : item.id === 'feed' ? 'feed' : 'play')}</b>
                              <small className={L.sub}>{item.sub}</small>
                           </span>
                           <span className={L.tick} data-on={item.done && !item.muted ? '' : undefined} aria-hidden="true">
                              {item.done && !item.muted ? CHECK : null}
                           </span>
                        </button>
                     </li>
                  ))}
               </ul>
               {/* (in her place the line stands under the room, where she is fed) */}
               {fedNow && look === 'app' ? <NearestLineLazy have={s.toSpend} lang={lang} onSpend={refresh} /> : null}
               {view.next ? (
                  <button
                     type="button"
                     className={L.go}
                     disabled={once.busy || eating || Boolean(spinUp)}
                     onClick={(e) => go(view.next as ItemId, e.currentTarget)}
                     data-testid="today-next"
                  >
                     {once.busy && !eating
                        ? tt(lang, 'busy')
                        : tt(lang, view.next === 'spin' ? 'goSpin' : view.next === 'feed' ? 'goFeed' : 'goPlay')}
                  </button>
               ) : (
                  <p className={L.done} data-testid="today-all-done">
                     {tt(lang, 'allDone')}
                  </p>
               )}
               {failed ? (
                  <p role="alert" className={L.fail}>
                     {tt(lang, 'failed')}
                  </p>
               ) : null}
               <div className={L.box}>
                  {/* The week's lucky try is there to be used: said and done here, above the marks. */}
                  {s.mission?.ready || mission ? (
                     <div className={L.card === 'tc' ? 'tc-try' : 'flex flex-col gap-2'} data-testid="today-mission">
                        {s.mission?.ready && !mission ? (
                           <>
                              <p className={L.near}>{tt(lang, 'missionDone')}</p>
                              <button
                                 type="button"
                                 disabled={once.busy}
                                 onClick={() => void takeMission()}
                                 className={L.use}
                                 data-testid="today-mission-use"
                              >
                                 {tt(lang, 'missionGo')}
                              </button>
                           </>
                        ) : (
                           <p role="status" className={L.near}>
                              {mission}
                           </p>
                        )}
                     </div>
                  ) : null}
                  <Week s={s} lang={lang} L={L} onDays={onDays} stamp={stamp} />
               </div>
               {goal ? (
                  <p className={L.line} data-testid="today-goal">
                     {goal.line}
                     {goal.when ? ` · ${goal.when}` : null}
                  </p>
               ) : null}
            </>
         )}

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
                             purse: { from: Math.max(0, spinUp.purse - spinUp.prize), to: spinUp.purse },
                             after:
                                spinUp.limit > 0 ? null : (
                                   <>
                                      {spinUp.near ? (
                                         <p
                                            className="text-center text-[15px] font-bold leading-5 text-[#040033] dark:text-[#F0EAFF]"
                                            data-testid="spin-near-reward"
                                         >
                                            {spinUp.near}
                                         </p>
                                      ) : null}
                                      <NearestLineLazy
                                         have={spinUp.toSpend}
                                         lang={lang}
                                         onSpend={(n) => setSpinUp((up) => (up ? { ...up, toSpend: n } : up))}
                                      />
                                   </>
                                ),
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
