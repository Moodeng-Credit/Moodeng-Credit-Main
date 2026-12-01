// "While you wait" (/while-you-wait): the hub a borrower lands in after an early repayment (spec 6q). Feed
// Moodeng once a day, the "+$1 for sure" bar, the repay jar, the lesson of the week, play + luck, the streak
// board (their own rank only) and the bakery. Ported from the approved prototype (scratchpad wait-hub/): painted
// scene headers, Moodeng cut-outs, numbers on painted objects, one purple button per card, gold only for
// rewards. Everything comes from hub_state() and the contract's actions; each part shows only when the server
// sends it. After a missed spin the wheel hands off here (route state `{ from: 'spin' }`) and the bar opens with
// the notch that spin just filled.
import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useCallLesson } from '@/hooks/useCallLesson';
import { useLocalization } from '@/i18n';
import { CALL_LESSON_PATH } from '@/lib/callLesson';
import { useUsdcRate } from '@/lib/useUsdcRate';
import { PANDESAL_KEYS, useAfterLimitChange, useOnce, usePandesalApi, useStill } from '@/views/pandesal/apiContext';
import { LimitSign, PDL_ART } from '@/views/pandesal/art';
import { useWornOutfitWhen } from '@/views/pandesal/entry';
import { boardView, feedView, hubParts, jarView, luckLabel, playDaysLine, playLine, sureView } from '@/views/pandesal/hubModel';
import '@/views/pandesal/pandesal.css';
import { ht, money, pdlLang, type PdlLang } from '@/views/pandesal/strings';
import TodayCard from '@/views/pandesal/TodayCard';
import type { HubState, LessonQuestion, PandesalClaim } from '@/views/pandesal/types';
import type { RootState } from '@/store/store';

type HubView = 'home' | 'bar' | 'pan' | 'jar' | 'quiz' | 'play' | 'board';

const CK = (
   <svg viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6.5l2.6 2.6L10 3.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
   </svg>
);
const LEAF = (
   <svg viewBox="0 0 22 22" aria-hidden="true">
      <path d="M11 1.6l2.7 5.9 6.4.7-4.8 4.3 1.4 6.3L11 15.6l-5.7 3.2 1.4-6.3L1.9 8.2l6.4-.7z" strokeLinejoin="round" />
   </svg>
);
const CHEV = (
   <svg className="chev" viewBox="0 0 18 18" aria-hidden="true">
      <path d="M7 4l5 5-5 5" fill="none" stroke="#2b2340" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
   </svg>
);
const HEART = (
   <svg className="heart" viewBox="0 0 34 34" aria-hidden="true">
      <path
         d="M17 30C5 21 2 15 2 10.5 2 6 5.5 3 9.5 3c3 0 5.7 1.7 7.5 4.5C18.8 4.7 21.5 3 24.5 3 28.5 3 32 6 32 10.5 32 15 29 21 17 30z"
         fill="#ff8fc0"
         stroke="#fff"
         strokeWidth="2"
      />
   </svg>
);
// Every game that counts toward play days (CHANGES 30): Shark Chomp, the four points games (/play, from the games
// port) and the three Base games played again for fun (/base-games).
const ROLL_ICON = <img src={PDL_ART('roll')} alt="" draggable={false} style={{ width: 26, height: 20, objectFit: 'contain' }} />;
// Shark Chomp as the fifth fiesta game (games switch on): the same look as the four, with its own art from /chomp
// and a "Free to play" note. Games off: its entry below renders exactly as before.
const CHOMP_ICON = <img src="/chomp/chomp-open.webp" alt="" draggable={false} style={{ width: 26, height: 20, objectFit: 'contain' }} />;
const GAMES: {
   id: string;
   key: 'gChomp' | 'gMunch' | 'gBite' | 'gTug' | 'gPin' | 'gBas' | 'gCoin';
   to: string;
   icon: ReactNode;
}[] = [
   { id: 'munch', key: 'gMunch', to: '/play', icon: ROLL_ICON },
   { id: 'bite', key: 'gBite', to: '/play', icon: ROLL_ICON },
   { id: 'tug', key: 'gTug', to: '/play', icon: ROLL_ICON },
   // Bangka Race left the games on 2026-12-01 (owner decision); Shark Chomp below takes its slot.
   {
      id: 'chomp',
      key: 'gChomp',
      to: '/chomp',
      icon: (
         <svg viewBox="0 0 26 26" aria-hidden="true">
            <path d="M3 20c2-9 8-15 14-16-1 3-1 5 0 7 3 1 5 4 6 9z" fill="#7fb6d9" />
            <circle cx="16" cy="14" r="1.3" fill="#2b2340" />
         </svg>
      )
   },
   {
      id: 'pin',
      key: 'gPin',
      to: '/base-games',
      icon: (
         <svg viewBox="0 0 26 26" aria-hidden="true">
            <circle cx="13" cy="13" r="9" fill="#b9a8ff" />
            <circle cx="10" cy="10" r="3" fill="#fff" opacity=".7" />
         </svg>
      )
   },
   {
      id: 'bas',
      key: 'gBas',
      to: '/base-games',
      icon: (
         <svg viewBox="0 0 26 26" aria-hidden="true">
            <path d="M4 11h18l-2.5 11h-13z" fill="#d9a55b" />
            <path d="M7 11c0-4 3-7 6-7s6 3 6 7" fill="none" stroke="#b07a2e" strokeWidth="2.2" />
         </svg>
      )
   },
   {
      id: 'coin',
      key: 'gCoin',
      to: '/base-games',
      icon: (
         <svg viewBox="0 0 26 26" aria-hidden="true">
            <circle cx="13" cy="13" r="9.5" fill="#f2b632" />
            <circle cx="13" cy="13" r="6" fill="none" stroke="#fff3c4" strokeWidth="2" />
         </svg>
      )
   }
];

function Edge() {
   return (
      <svg className="edge" viewBox="0 0 370 20" preserveAspectRatio="none" aria-hidden="true">
         <path d="M0 20V9c40-9 78 7 120 3s80-12 128-6 82 9 122 1v13z" />
      </svg>
   );
}
function Scene({ bg, extra = '', children }: { bg: string; extra?: string; children: ReactNode }) {
   return (
      <div className={`scene ${extra}`} style={{ backgroundImage: `url(${PDL_ART(bg)})` }}>
         {children}
         <Edge />
      </div>
   );
}
function Say({ b, s }: { b: string; s?: string }) {
   return (
      <div className="say">
         <b>{b}</b>
         {s ? <small>{s}</small> : null}
      </div>
   );
}
function Hip({ pose, alt, outfit = null }: { pose: string; alt: string; outfit?: { src: string; alt: string } | null }) {
   // Moodeng's wardrobe: the outfit she wears replaces the pose, except asleep (a missed day keeps its picture).
   if (outfit && pose !== 'sleep') return <img className="hip dressed" src={outfit.src} alt={outfit.alt} draggable={false} />;
   return <img className="hip" src={PDL_ART(`h-${pose}`)} alt={alt} draggable={false} />;
}
function Go({ label, onClick, disabled, testId }: { label: string; onClick: () => void; disabled?: boolean; testId?: string }) {
   return (
      <div className="ft">
         <button type="button" className="go" onClick={onClick} disabled={disabled} data-testid={testId}>
            {label}
         </button>
      </div>
   );
}
function Notches({
   have,
   need,
   big,
   fresh,
   label,
   amount
}: {
   have: number;
   need: number;
   big?: boolean;
   fresh?: number | null;
   label: string;
   amount: number;
}) {
   return (
      <div className={`notches${big ? ' big5' : ''}`} role="img" aria-label={label}>
         {Array.from({ length: need }, (_, i) => (
            <span key={i} className={`nt${i < have ? ' on' : ''}${fresh === i ? ' fresh' : ''}`} data-notch>
               {CK}
            </span>
         ))}
         <span className="gold">+${money(amount)}</span>
      </div>
   );
}
function LuckRow({ luck, lang, center }: { luck: 1 | 2 | 3; lang: PdlLang; center?: boolean }) {
   return (
      <div className={`luck${center ? ' c' : ''}`} data-luck={luck}>
         <span className="lb">{ht(lang, 'luck')}</span>
         <span className="pips" role="img" aria-label={`${ht(lang, 'luck')}: ${luckLabel(lang, luck)}`}>
            {[1, 2, 3].map((i) => (
               <i key={i} className={i <= luck ? 'on' : ''}>
                  {LEAF}
               </i>
            ))}
         </span>
         <span className="lb">{luckLabel(lang, luck)}</span>
      </div>
   );
}

/** The lesson of the week: the server's questions, one at a time, then one answer for the set. */
function Lesson({ lang, onBack, onPassed }: { lang: PdlLang; onBack: () => void; onPassed: () => void }) {
   const api = usePandesalApi();
   const once = useOnce();
   const weekQ = useQuery({ queryKey: ['pandesal', 'lesson'], queryFn: () => api.lessonWeek(), retry: false, staleTime: 0 });
   const [i, setI] = useState(0);
   const [picks, setPicks] = useState<number[]>([]);
   const [result, setResult] = useState<{ passed: boolean; luck: number | null; triesLeft: number | null; asked: LessonQuestion[] } | null>(
      null
   );
   const [failed, setFailed] = useState(false);
   const w = weekQ.data;
   const wrap = (children: ReactNode, pose: string, title?: string) => (
      <div className="ph t-quiz win" data-quiz>
         <Scene bg="bg-earn">
            {title ? <Say b={title} /> : null}
            <Hip pose={pose} alt={ht(lang, 'altM')} />
         </Scene>
         <div className="body">{children}</div>
      </div>
   );
   if (weekQ.isLoading) return wrap(<p className="line sm">{ht(lang, 'busy')}</p>, 'think', ht(lang, 'quizT'));
   // After submitting: only whether the set passed (the server no longer says which answer was right).
   const passed = result?.passed || (w?.ok && w.done && w.passed);
   if (passed) {
      const luck = result?.luck === 1 || result?.luck === 2 || result?.luck === 3 ? result.luck : null;
      return wrap(
         <div data-quizdone="1">
            <h2 className="h1">{ht(lang, 'quizWin')}</h2>
            {luck ? <LuckRow luck={luck} lang={lang} center /> : null}
            <p className="line sm">{ht(lang, 'quizWin2')}</p>
            <Go label={ht(lang, 'ok')} onClick={onBack} />
         </div>,
         'dance'
      );
   }
   if (result && !result.passed) {
      const tries = result.triesLeft ?? 0;
      return wrap(
         <div data-quizfail="1">
            <h2 className="h1">{ht(lang, 'lessonFail')}</h2>
            <p className="line sm">{tries > 0 ? ht(lang, 'lessonTries', { n: tries }) : ht(lang, 'lessonNoTries')}</p>
            {tries > 0 ? (
               <Go
                  label={ht(lang, 'tryAgain')}
                  onClick={() => {
                     setResult(null);
                     setPicks([]);
                     setI(0);
                     void weekQ.refetch();
                  }}
               />
            ) : (
               <Go label={ht(lang, 'ok')} onClick={onBack} />
            )}
         </div>,
         'think'
      );
   }
   if (!w || !w.ok || w.done) {
      return wrap(
         <>
            <p className="line">
               {w && !w.ok && w.reason === 'tries_used'
                  ? ht(lang, 'lessonNoTries')
                  : w && !w.ok && (w.reason === 'too_fast' || w.reason === 'error')
                    ? ht(lang, 'failed')
                    : ht(lang, 'closed')}
            </p>
            <Go label={ht(lang, 'ok')} onClick={onBack} />
         </>,
         'think',
         ht(lang, 'quizT')
      );
   }
   const q: LessonQuestion | undefined = w.questions[i];
   if (!q) return null;
   const last = i === w.questions.length - 1;
   const pick = picks[i];
   const next = () => {
      if (pick === undefined) return;
      if (!last) {
         setI(i + 1);
         return;
      }
      void once.run(async () => {
         setFailed(false);
         const r = await api.lessonAnswer(w.attempt, picks);
         if (!r.ok) {
            setFailed(true);
            return;
         }
         setResult({ ...r, asked: w.questions });
         if (r.passed) onPassed();
      });
   };
   return (
      <div className="ph t-quiz">
         <Scene bg="bg-earn">
            <Say b={ht(lang, 'quizT')} />
            <Hip pose="think" alt={ht(lang, 'altM')} />
         </Scene>
         <div className="body">
            <div className="dots">
               {w.questions.map((_, k) => (
                  <i key={k} className={k <= i ? 'on' : ''} />
               ))}
            </div>
            <h2 className="h1 q" data-q={i}>
               {q.question}
            </h2>
            <div className="opts">
               {q.options.map((o, k) => (
                  <button
                     key={k}
                     type="button"
                     className="opt"
                     aria-pressed={pick === k}
                     onClick={() => setPicks((old) => Object.assign([...old], { [i]: k }))}
                  >
                     {o}
                  </button>
               ))}
            </div>
            {failed ? (
               <p className="fail" role="status">
                  {ht(lang, 'failed')}
               </p>
            ) : null}
            <Go
               label={once.busy ? ht(lang, 'busy') : ht(lang, last ? 'finish' : 'next')}
               onClick={next}
               disabled={pick === undefined || once.busy}
               testId="lesson-next"
            />
            <button type="button" className="lnk" onClick={onBack}>
               {ht(lang, 'back')}
            </button>
         </div>
      </div>
   );
}

export function WaitHubView({ phpRate, initialView, extraTile }: { phpRate: number; initialView?: HubView; extraTile?: ReactNode }) {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const afterLimit = useAfterLimitChange();
   const navigate = useNavigate();
   const location = useLocation();
   const still = useStill();
   const once = useOnce();
   const fromSpin = (location.state as { from?: string } | null)?.from === 'spin';
   const hubQ = useQuery({
      queryKey: PANDESAL_KEYS.hub,
      queryFn: () => api.hub(),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: false
   });
   const summaryQ = useQuery({
      queryKey: PANDESAL_KEYS.summary,
      queryFn: () => api.summary(),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: false
   });
   const [view, setView] = useState<HubView>(initialView ?? (fromSpin ? 'bar' : 'home'));
   const [fx, setFx] = useState<'fed' | 'pan' | 'claim' | null>(null);
   const [failed, setFailed] = useState(false);
   const [claimed, setClaimed] = useState<{ from: number; to: number } | null>(null);
   const [panDone, setPanDone] = useState<{ amount: number; spend: number } | null>(null);
   const [milestone, setMilestone] = useState<PandesalClaim | null>(null);
   const h = hubQ.data ?? null;
   const parts = hubParts(h);
   const fmt = useCallback((usd: number) => `₱${Math.round(Math.max(0, usd) * phpRate).toLocaleString('en-PH')}`, [phpRate]);
   const feedClaim = milestone ?? summaryQ.data?.claims.find((c) => c.kind === 'feed_7') ?? null;
   // Moodeng's wardrobe (switch 'wardrobe'): read only while spending and the bakery are on; null = as before.
   const outfit = useWornOutfitWhen(Boolean(summaryQ.data?.on.spend && summaryQ.data?.on.bakery));

   const setHub = useCallback(
      (fn: (old: HubState) => HubState) => queryClient.setQueryData<HubState | null>(PANDESAL_KEYS.hub, (old) => (old ? fn(old) : old)),
      [queryClient]
   );
   const refresh = useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.hub });
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.summary });
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
      void queryClient.invalidateQueries({ queryKey: ['pandesal', 'limit-claims'] });
   }, [queryClient]);
   // Measurement (screen_event, CHANGES 31).
   useEffect(() => {
      api.event('hub_open', { lang, from_spin: fromSpin });
   }, [api, lang, fromSpin]);
   const open = (v: HubView) => {
      api.event('hub_view', { view: v });
      setFx(null);
      setFailed(false);
      setView(v);
      window.scrollTo?.(0, 0);
   };
   useEffect(() => {
      if (!fx || still) return;
      const t = window.setTimeout(() => setFx((cur) => (cur === 'fed' ? null : cur)), 2200);
      return () => window.clearTimeout(t);
   }, [fx, still]);

   if (hubQ.isLoading) return <div className="pdl-cell" aria-busy="true" style={{ height: 480 }} />;
   if (!h || !parts) {
      return (
         <div className="pdl-cell">
            <div className="ph t-home">
               <div className="body">
                  <p className="line">{ht(lang, 'closed')}</p>
                  <div className="ft">
                     <Link
                        to="/dashboard"
                        className="go"
                        style={{ display: 'block', textAlign: 'center', lineHeight: '40px', textDecoration: 'none' }}
                     >
                        {ht(lang, 'ok')}
                     </Link>
                  </div>
               </div>
            </div>
         </div>
      );
   }

   const feed = h.feed ? feedView(h.feed, lang) : null;
   const sure = h.sure ? sureView(h.sure, h.limitClaims.total, lang, fromSpin) : null;
   const limitNow = h.limit?.now ?? null;
   const jar = h.jar ? jarView(h.jar, lang, fmt) : null;
   const board = boardView(h, lang);

   const doFeed = () =>
      void once.run(async () => {
         setFailed(false);
         const r = await api.feed();
         if (!r.ok) {
            setFailed(true);
            return;
         }
         setHub((old) =>
            old.feed
               ? {
                    ...old,
                    feed: {
                       ...old.feed,
                       streak: r.streak,
                       best: r.best,
                       fedToday: true,
                       week: old.feed.week.map((d, i) => (i === old.feed!.week.length - 1 ? { ...d, fed: true } : d)),
                       toMilestone: old.feed.every ? old.feed.every - (r.streak % old.feed.every) : null
                    }
                 }
               : old
         );
         api.event('hub_feed', { streak: r.streak, already: r.already, milestone: Boolean(r.milestone) });
         if (r.milestone) setMilestone({ id: r.milestone.claimId, kind: 'feed_7', amount: r.milestone.amount });
         if (!r.already) setFx('fed');
         refresh();
      });

   const claimSure = () =>
      void once.run(async () => {
         setFailed(false);
         const r = await api.claimLimit();
         if (!r.ok) {
            setFailed(true);
            refresh();
            return;
         }
         api.event('hub_claim_sure', { amount: r.claimed });
         setClaimed({ from: r.newLimit - r.claimed, to: r.newLimit });
         setFx('claim');
         setHub((old) => ({ ...old, limitClaims: { count: 0, total: 0 } }));
         afterLimit();
         refresh();
      });

   const claimPan = () =>
      void once.run(async () => {
         if (!feedClaim) return;
         setFailed(false);
         const r = await api.claimPandesal(feedClaim.id);
         if (!r.ok) {
            setFailed(true);
            return;
         }
         api.event('hub_claim_pandesal', { item: 'feed_7', amount: r.claimed });
         setPanDone({ amount: r.claimed || feedClaim.amount, spend: r.spend });
         setMilestone(null);
         setFx('pan');
         refresh();
      });

   const fail = failed ? (
      <p className="fail" role="status">
         {ht(lang, 'failed')}
      </p>
   ) : null;
   const back = (
      <button type="button" className="lnk" onClick={() => open('home')}>
         {ht(lang, 'back')}
      </button>
   );

   // ── the bar ──
   if (view === 'bar' && sure) {
      const winning = sure.mode === 'ready' || claimed !== null;
      const a = money(claimed ? claimed.to - claimed.from : h.limitClaims.total || h.sure!.amount);
      if (winning) {
         return (
            <div className="pdl-cell">
               <div className={`ph win t-bar${fx === 'claim' ? ' fx-claim' : ''}`} data-award="up" data-claimed={claimed ? 1 : 0}>
                  <Scene bg="bg-steps">
                     {claimed ? (
                        <LimitSign label={ht(lang, 'limit')} from={still ? null : claimed.from} to={claimed.to} push />
                     ) : limitNow !== null ? (
                        <LimitSign label={ht(lang, 'limit')} from={null} to={limitNow} />
                     ) : (
                        <img className="trophy" src={PDL_ART('gift')} alt="" draggable={false} />
                     )}
                     <span className={`gold plus${claimed ? '' : ' wait'}`}>+${a}</span>
                     <Hip pose="star" alt={ht(lang, 'altM')} />
                  </Scene>
                  <div className="body">
                     <h2 className="h1">
                        <span className="gold">{ht(lang, 'winUp', { a })}</span>
                     </h2>
                     <p className="line">{claimed ? ht(lang, 'winUp2', { n: money(claimed.to) }) : ht(lang, 'winPre')}</p>
                     <Notches
                        have={sure.need}
                        need={sure.need}
                        big
                        amount={h.sure!.amount}
                        label={ht(lang, 'barN', { h: sure.need, n: sure.need })}
                     />
                     {sure.monthLine ? (
                        <p className="month" data-month>
                           {sure.monthLine}
                        </p>
                     ) : null}
                     {claimed ? (
                        <Go label={ht(lang, 'nice')} onClick={() => open('home')} testId="hub-nice" />
                     ) : (
                        <Go
                           label={once.busy ? ht(lang, 'busy') : sure.button.label}
                           onClick={claimSure}
                           disabled={once.busy}
                           testId="hub-claim"
                        />
                     )}
                     {fail}
                  </div>
               </div>
            </div>
         );
      }
      // Saved for next month / kept at the top: the prototype's award screen, without a claim.
      const award = sure.mode === 'saved' || sure.mode === 'kept';
      return (
         <div className="pdl-cell">
            <div className={`ph t-bar${award ? ' win' : ''}`} data-sure={sure.mode}>
               <Scene bg={sure.mode === 'kept' ? 'bg-top' : 'bg-steps'}>
                  {limitNow !== null ? <LimitSign label={ht(lang, 'limit')} from={null} to={limitNow} /> : null}
                  <Hip pose={award ? 'dance' : 'think'} alt={ht(lang, 'altM')} />
               </Scene>
               <div className="body">
                  <h2 className="h1">{award ? sure.tileLine : sure.title}</h2>
                  <Notches
                     have={sure.have}
                     need={sure.need}
                     big
                     amount={h.sure!.amount}
                     fresh={sure.justFilled ? sure.have - 1 : null}
                     label={sure.countLine}
                  />
                  {sure.justFilled ? (
                     <p className="just" data-justfilled>
                        {sure.justFilled}
                     </p>
                  ) : null}
                  {sure.howLine ? <p className="line sm">{sure.howLine}</p> : null}
                  {sure.sources.length && !award ? (
                     <>
                        <p className="q">{ht(lang, 'barFrom')}</p>
                        <ul className="src" data-sources>
                           {sure.sources.map((line, i) => (
                              <li key={i}>
                                 <i>{i + 1}</i>
                                 {line}
                              </li>
                           ))}
                        </ul>
                     </>
                  ) : null}
                  {sure.monthLine ? (
                     <p className="month" data-month>
                        {sure.monthLine}
                     </p>
                  ) : null}
                  {sure.savedLine ? (
                     <p className="savedrow" data-saved>
                        <img src={PDL_ART('gift')} alt="" draggable={false} />
                        <span>
                           {sure.savedLine}
                           {sure.mode === 'saved' ? <small>{ht(lang, 'giftLater')}</small> : null}
                        </span>
                     </p>
                  ) : null}
                  <Go label={ht(lang, 'ok')} onClick={() => open('home')} testId="hub-bar-ok" />
               </div>
            </div>
         </div>
      );
   }

   // ── the feed reward ──
   if (view === 'pan' && (feedClaim || panDone)) {
      const rdy = !panDone;
      return (
         <div className="pdl-cell">
            <div className={`ph win t-home${fx === 'pan' ? ' fx-pan' : ''}${rdy ? '' : ' got'}`} data-panready={rdy ? 1 : 0}>
               <Scene bg="bg-badge">
                  <div className="bask">
                     {[0, 1, 2, 3, 4].map((i) => (
                        <img key={i} className={`br br${i}`} src={PDL_ART('roll')} alt="" draggable={false} />
                     ))}
                     <img className="bk" src={PDL_ART('basket-empty')} alt="" draggable={false} />
                  </div>
                  <Hip pose={rdy ? 'star' : 'eat'} alt={ht(lang, 'altM')} />
               </Scene>
               <div className="body">
                  <h2 className="h1">
                     {rdy ? (
                        h.feed?.every ? (
                           ht(lang, 'panT', { n: h.feed.every })
                        ) : (
                           ht(lang, 'panLine')
                        )
                     ) : (
                        <span className="gold">{ht(lang, 'panDone', { n: panDone?.amount ?? 0 })}</span>
                     )}
                  </h2>
                  <p className="line">{rdy ? ht(lang, 'panLine') : ht(lang, 'panUse')}</p>
                  {panDone ? (
                     <p className="month" data-panbal>
                        {ht(lang, 'panBal', { n: panDone.spend })}
                     </p>
                  ) : null}
                  {rdy && feedClaim ? (
                     <Go
                        label={once.busy ? ht(lang, 'busy') : ht(lang, 'panClaim', { n: feedClaim.amount })}
                        onClick={claimPan}
                        disabled={once.busy}
                        testId="hub-panclaim"
                     />
                  ) : (
                     <Go label={ht(lang, 'ok')} onClick={() => open('home')} />
                  )}
                  {fail}
               </div>
            </div>
         </div>
      );
   }

   // ── the repay jar ──
   if (view === 'jar' && jar && h.jar) {
      const pickDay = (d: string) =>
         void once.run(async () => {
            setFailed(false);
            const r = await api.jarSet(d);
            if (!r.ok) {
               setFailed(true);
               return;
            }
            setHub((old) => ({ ...old, jar: r.jar ?? (old.jar ? { ...old.jar, plannedDay: d } : null) }));
            refresh();
         });
      const tick = () =>
         void once.run(async () => {
            setFailed(false);
            const r = await api.jarTick();
            if (!r.ok) {
               setFailed(true);
               return;
            }
            setHub((old) =>
               old.jar ? { ...old, jar: { ...old.jar, ticks: r.ticks, weeks: r.weeks, full: r.full, tickedThisWeek: true } } : old
            );
            refresh();
         });
      const pc = jar.fill * 100;
      return (
         <div className="pdl-cell">
            <div className="ph t-jar" data-jarfull={jar.full ? 1 : 0}>
               <Scene bg="bg-loan" extra={jar.full ? 'fullj' : ''}>
                  <Say b={ht(lang, 'jarT')} />
                  <Hip pose={jar.full ? 'star' : 'ready'} alt={ht(lang, 'altM')} />
               </Scene>
               <div className="body">
                  <div className="jarrow">
                     <div className="jarcol">
                        <div className="jar" role="img" aria-label={jar.amountLine}>
                           <img className="jb" src={PDL_ART('jar')} alt="" draggable={false} />
                           <img
                              className="jf"
                              src={PDL_ART('jar')}
                              alt=""
                              draggable={false}
                              style={{ clipPath: `inset(${(pc ? Math.max(0, 96 - pc * 0.9) : 100).toFixed(1)}% 0 0 0)` }}
                           />
                        </div>
                        <span className="pc" data-jaramt>
                           {jar.amountLine}
                        </span>
                     </div>
                     <div className="aside">
                        {!jar.picked ? (
                           <small>{jar.aside}</small>
                        ) : jar.full ? (
                           <>
                              <b className="rd">{ht(lang, 'jarReady')}</b>
                              <em>{jar.aside}</em>
                           </>
                        ) : (
                           <>
                              <small>{ht(lang, 'jarWeek')}</small>
                              <b data-aside>{jar.thisWeek}</b>
                              <em>{jar.aside}</em>
                           </>
                        )}
                     </div>
                  </div>
                  <p className="q">{ht(lang, 'jarPick')}</p>
                  <div className="chips" role="group" aria-label={ht(lang, 'jarPick')}>
                     {jar.days.map((d) => (
                        <button
                           key={d.day}
                           type="button"
                           aria-pressed={d.on}
                           disabled={once.busy || jar.full}
                           onClick={() => pickDay(d.day)}
                        >
                           {d.label}
                           {d.due ? <small>{ht(lang, 'due')}</small> : null}
                        </button>
                     ))}
                  </div>
                  {jar.button.kind === 'ok' ? (
                     <Go label={jar.button.label} onClick={() => open('home')} />
                  ) : (
                     <Go label={jar.button.label} onClick={tick} disabled={jar.button.disabled || once.busy} testId="hub-jar-tick" />
                  )}
                  {fail}
                  {jar.full ? null : back}
               </div>
            </div>
         </div>
      );
   }

   if (view === 'quiz' && h.lesson) {
      return (
         <div className="pdl-cell">
            <Lesson
               lang={lang}
               onBack={() => {
                  refresh();
                  open('home');
               }}
               onPassed={() =>
                  setHub((old) => (old.lesson ? { ...old, lesson: { ...old.lesson, doneThisWeek: true, passedThisWeek: true } } : old))
               }
            />
         </div>
      );
   }

   if (view === 'play' && h.play && h.luck) {
      return (
         <div className="pdl-cell">
            <div className="ph t-play">
               <Scene bg="bg-spin-a">
                  <Say b={ht(lang, 'playT')} />
                  <Hip pose="dance" alt={ht(lang, 'altM')} />
               </Scene>
               <div className="body">
                  <h2 className="h1">{playLine(lang, h.play.target)}</h2>
                  {h.play.target ? (
                     <div className="pdays" role="img" aria-label={playDaysLine(lang, h.play.daysThisWeek, h.play.target)}>
                        {Array.from({ length: h.play.target }, (_, i) => (
                           <i key={i} className={i < h.play!.daysThisWeek ? 'on' : ''}>
                              {i + 1}
                           </i>
                        ))}
                     </div>
                  ) : null}
                  <LuckRow luck={h.luck} lang={lang} center />
                  <div className="why">
                     <div>
                        <span>{ht(lang, 'whyDays')}</span>
                        <b data-playdays>{playDaysLine(lang, h.play.daysThisWeek, h.play.target)}</b>
                     </div>
                     {h.lesson ? (
                        <div>
                           <span>{ht(lang, 'whyLesson')}</span>
                           <b>{ht(lang, h.lesson.passedThisWeek ? 'yes' : 'notyet')}</b>
                        </div>
                     ) : null}
                     <div>
                        <span>{ht(lang, 'pan')}</span>
                     </div>
                  </div>
                  <div className="games" role="group">
                     {GAMES.map((g) => {
                        const free = g.id === 'chomp' && h.on.games;
                        return (
                           <Link
                              key={g.id}
                              className="game"
                              to={g.to}
                              style={{ textDecoration: 'none', color: 'inherit' }}
                              {...(free ? { 'data-free': '' } : {})}
                           >
                              {free ? CHOMP_ICON : g.icon}
                              {ht(lang, g.key)}
                              {free ? <small>{ht(lang, 'gFree')}</small> : null}
                           </Link>
                        );
                     })}
                  </div>
                  {back}
               </div>
            </div>
         </div>
      );
   }

   if (view === 'board' && h.feed) {
      return (
         <div className="pdl-cell">
            <div className="ph t-board">
               <Scene bg="bg-top">
                  <Say b={ht(lang, 'boardT')} />
                  <img className="trophy" src={PDL_ART('trophy-cup')} alt="" draggable={false} />
                  <Hip pose={board.rank ? 'star' : 'hungry'} alt={ht(lang, 'altM')} />
               </Scene>
               <div className="body">
                  <h2 className="h1" data-rankline>
                     {board.title}
                  </h2>
                  <p className="line sm">{ht(lang, 'boardHow')}</p>
                  {board.rank ? (
                     <ul className="board">
                        <li className="me" data-me>
                           <span className="rk">#{board.rank}</span>
                           <span className="nm">{ht(lang, 'you')}</span>
                           <span className="dy">{board.daysLine}</span>
                        </li>
                     </ul>
                  ) : null}
                  <Go label={ht(lang, 'ok')} onClick={() => open('home')} />
               </div>
            </div>
         </div>
      );
   }

   // ── home ──
   const waiting = h.limitClaims.total > 0;
   return (
      <div className="pdl-cell">
         <div className={`ph home t-home${fx === 'fed' ? ' fx-fed' : ''}`} data-hubhome>
            <Scene bg="bg-hub">
               <Say b={ht(lang, 'title')} s={ht(lang, 'sub')} />
               {feed ? (
                  feed.missed ? (
                     <div className="chalk zz">
                        <img src={PDL_ART('chalk')} alt="" draggable={false} />
                        <span>
                           <b>{ht(lang, 'zz')}</b>
                        </span>
                     </div>
                  ) : (
                     <div className="chalk">
                        <img src={PDL_ART('chalk')} alt="" draggable={false} />
                        <span>
                           <small>{ht(lang, 'day')}</small>
                           <b data-streak-shown>{feed.streak}</b>
                        </span>
                     </div>
                  )
               ) : null}
               <Hip pose={feed?.pose ?? 'ready'} alt={ht(lang, 'altM')} outfit={outfit} />
               <img className="roll" src={PDL_ART('roll')} alt="" draggable={false} />
               {HEART}
            </Scene>
            <div className="body">
               <div className="today" aria-label={ht(lang, 'today')}>
                  {feed ? (
                     <button
                        type="button"
                        className={feed.fed ? 'dn' : ''}
                        onClick={() => document.querySelector('[data-feedline]')?.scrollIntoView({ block: 'center' })}
                     >
                        <span className="tk">{CK}</span>
                        {ht(lang, 'tFeed')}
                     </button>
                  ) : null}
                  {h.lesson ? (
                     <button type="button" className={h.lesson.passedThisWeek ? 'dn' : ''} onClick={() => open('quiz')}>
                        <span className="tk">{CK}</span>
                        {ht(lang, 'tLesson')}
                     </button>
                  ) : null}
                  {parts.play ? (
                     <button type="button" onClick={() => open('play')}>
                        <span className="tk">{CK}</span>
                        {ht(lang, 'tPlay')}
                     </button>
                  ) : null}
               </div>
               {waiting || feedClaim ? (
                  <div className="gifts">
                     {waiting ? (
                        <button
                           type="button"
                           className="chip goldc"
                           data-chip="limit"
                           // The sure +$1 is claimed on the bar; any other waiting raise on the dashboard's claim card.
                           onClick={() => (sure?.mode === 'ready' ? open('bar') : navigate('/dashboard'))}
                        >
                           <img src={PDL_ART('gift')} alt="" draggable={false} />
                           <span>{ht(lang, 'waiting', { a: money(h.limitClaims.total) })}</span>
                        </button>
                     ) : null}
                     {feedClaim ? (
                        <button type="button" className="chip goldc" data-chip="pan" onClick={() => open('pan')}>
                           <img src={PDL_ART('roll')} alt="" draggable={false} />
                           <span>{ht(lang, 'panClaim', { n: feedClaim.amount })}</span>
                        </button>
                     ) : null}
                  </div>
               ) : null}
               {feed ? (
                  <>
                     <p className="line" data-feedline>
                        {feed.line}
                     </p>
                     {feed.best ? <p className="line sm">{feed.best}</p> : null}
                     <div className="feet" data-feet>
                        {feed.feet.map((f, i) => (
                           <span key={i} className={`ft1${f.on ? ' on' : ''}${f.now ? ' now' : ''}`}>
                              <img src={PDL_ART('foot')} alt="" draggable={false} />
                              {f.label}
                           </span>
                        ))}
                     </div>
                     {feed.milestoneLine ? <p className="feet7">{feed.milestoneLine}</p> : null}
                     <Go
                        label={once.busy ? ht(lang, 'busy') : feed.button.label}
                        onClick={doFeed}
                        disabled={feed.button.disabled || once.busy}
                        testId="hub-feed"
                     />
                     {fail}
                  </>
               ) : null}
               <div className="tiles">
                  {sure ? (
                     <button type="button" className="tile wide" data-tile="bar" onClick={() => open('bar')}>
                        {CHEV}
                        <h3>{sure.title}</h3>
                        <Notches have={sure.have} need={sure.need} amount={h.sure!.amount} label={sure.countLine} />
                        <p data-tileline>{sure.mode === 'ready' ? <span className="gold">{sure.tileLine}</span> : sure.tileLine}</p>
                     </button>
                  ) : null}
                  {jar ? (
                     <button type="button" className="tile pad" data-tile="jar" onClick={() => open('jar')}>
                        {CHEV}
                        <h3>{ht(lang, 'jarT')}</h3>
                        <span className="big">{jar.tileBig}</span>
                        <p>{jar.tileLine}</p>
                        <img className="art" src={PDL_ART('jar')} alt="" draggable={false} />
                     </button>
                  ) : null}
                  {h.lesson ? (
                     <button type="button" className="tile pad" data-tile="quiz" onClick={() => open('quiz')}>
                        {CHEV}
                        <h3>{ht(lang, 'quizT')}</h3>
                        <p>{ht(lang, h.lesson.passedThisWeek ? 'quizTile1' : 'quizTile0')}</p>
                     </button>
                  ) : null}
                  {parts.play && h.play && h.luck ? (
                     <button type="button" className="tile wide" data-tile="play" onClick={() => open('play')}>
                        {CHEV}
                        <h3>
                           {ht(lang, 'playT')} · {playDaysLine(lang, h.play.daysThisWeek, h.play.target)}
                        </h3>
                        <p>{playLine(lang, h.play.target)}</p>
                        <LuckRow luck={h.luck} lang={lang} />
                     </button>
                  ) : null}
                  {feed ? (
                     <button type="button" className="tile pad" data-tile="board" onClick={() => open('board')}>
                        {CHEV}
                        <h3>{ht(lang, 'boardT')}</h3>
                        {board.rank ? (
                           <>
                              <span className="big">#{board.rank}</span>
                              <p>{board.daysLine}</p>
                           </>
                        ) : (
                           <p>{board.title}</p>
                        )}
                        <img className="art" src={PDL_ART('trophy-cup')} alt="" draggable={false} />
                     </button>
                  ) : null}
                  {parts.bakery ? (
                     <button type="button" className="tile stall" data-tile="bakery" onClick={() => navigate('/bakery')}>
                        {CHEV}
                        <h3>{ht(lang, 'bakT')}</h3>
                        <p>{ht(lang, 'bakS')}</p>
                        <img className="art" src={PDL_ART('roll')} alt="" draggable={false} />
                     </button>
                  ) : null}
                  {extraTile}
               </div>
            </div>
         </div>
      </div>
   );
}

/** The /while-you-wait route. */
export default function WaitHubPage() {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const { value: phpRate } = useUsdcRate('php');
   const still = useStill();
   const navigate = useNavigate();
   // "3 things to know before your call" (switch call_lesson): a tile while the switch is on for them.
   const userId = useSelector((state: RootState) => state.auth.user?.id ?? null);
   const { state: callLesson } = useCallLesson(userId);
   const lessonTile =
      callLesson?.on === true ? (
         <button type="button" className="tile wide" data-tile="call-lesson" onClick={() => navigate(`${CALL_LESSON_PATH}?from=hub`)}>
            {CHEV}
            <h3>{ht(lang, 'callLessonT')}</h3>
            <p>{ht(lang, callLesson.done ? 'callLessonDone' : 'callLessonS')}</p>
         </button>
      ) : null;
   return (
      <main className={`pdl-hub${still ? ' still' : ''}`} lang={lang === 'fil' ? 'fil' : 'en'}>
         <div className="top-bar">
            <Link to="/dashboard">← {ht(lang, 'back')}</Link>
         </div>
         {/* The daily loop (spend on only; nothing otherwise). */}
         <TodayCard className="mx-auto mb-3 w-full max-w-[440px]" />
         <WaitHubView extraTile={lessonTile} phpRate={phpRate} />
      </main>
   );
}
