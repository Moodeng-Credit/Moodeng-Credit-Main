// One race on a full-screen layer (prototype openGame): HUD, the canvas, the hint, the Tap version switch
// (Tug of War, only before Go, so a race can never be restarted) and Bangka's two pads. Nothing on the layer
// scrolls, zooms or opens a menu while playing; the page scroll is locked and given back on unmount.
// A hidden tab pauses the clock. The race was already started on the server (game_start) before this opens:
// switching to the tap version reuses that same play, it never starts another.

import { useEffect, useRef, useState } from 'react';

import { ASSET, DT, type GameId, RACES, RIVALS } from '@/views/tansan/config';
import { debugHook } from '@/views/tansan/debug';
import { clamp, preload } from '@/views/tansan/render/draw';
import { bangkaRenderer, biteRenderer, FIELD_H, fitField, GAME_IMAGES, munchRenderer, type Renderer, tugRenderer, type Words } from '@/views/tansan/render/games';
import { createBangka, type Side } from '@/views/tansan/sims/bangka';
import { createBite } from '@/views/tansan/sims/bite';
import { createMunch } from '@/views/tansan/sims/munch';
import type { RaceCore, TraceEntry } from '@/views/tansan/sims/race';
import type { BiteTrace } from '@/views/tansan/trace';
import { createTug } from '@/views/tansan/sims/tug';
import { tone } from '@/views/tansan/sound';
import { SoundButton } from '@/views/tansan/SoundButton';
import { GAME_HINT, GAME_TITLE, type TansanKey, type TansanT, UNIT_KEY } from '@/views/tansan/strings';
import type { GameStart } from '@/views/tansan/types';

export type RaceOutcome = { score: number; perSecond: number[]; bite: BiteTrace | null; trace: TraceEntry[]; tapMode: boolean; raw: number; dropped: number; out: boolean };
type Started = Extract<GameStart, { ok: true }>;

type Live = {
   sim: unknown;
   bite?: () => BiteTrace;
   core: RaceCore;
   step: (dt?: number) => void;
   renderer: Renderer;
   down: (id: number, x: number, y: number, clientX: number, ms: number) => void;
   move: (id: number, x: number, y: number, clientX: number, ms: number) => void;
   up: (id: number) => void;
   act?: () => void;
   stroke?: (side: Side) => void;
   cues: () => string[];
};

function makeLive(start: Started, tapMode: boolean, rm: boolean, w: Words): Live {
   const rivals = start.rivals;
   const g: GameId = start.game;
   if (g === 'munch') {
      const s = createMunch(rivals);
      const r = munchRenderer(s, rm, w);
      return {
         sim: s,
         core: s.core,
         step: s.step,
         renderer: r,
         down: () => {
            if (s.tap()) {
               tone('tick');
               r.onCount?.();
            }
         },
         move: () => {},
         up: () => {},
         cues: () => []
      };
   }
   if (g === 'bite') {
      const s = createBite(rivals, { seed: start.seed });
      const r = biteRenderer(s, rm);
      // screen y does not matter: she only slides left and right
      return { sim: s, bite: () => ({ swallowed: s.S.swallowed.slice(), landed: s.S.landedPerSec.slice() }), core: s.core, step: s.step, renderer: r, down: (id, x) => s.down(id, x), move: (id, x) => s.move(id, x), up: (id) => s.up(id), cues: s.drainCues };
   }
   if (g === 'tug') {
      const s = createTug(rivals, { tapMode });
      const r = tugRenderer(s, rm);
      return {
         sim: s,
         core: s.core,
         step: s.step,
         renderer: r,
         down: (id, _x, _y, cx, ms) => s.down(id, cx, ms),
         move: (id, _x, _y, cx, ms) => {
            if (s.move(id, cx, ms)) tone('tick');
         },
         up: (id) => s.up(id),
         act: () => {
            if (s.act()) tone('tick');
         },
         cues: () => []
      };
   }
   const s = createBangka(rivals);
   const r = bangkaRenderer(s, rm, w);
   return {
      sim: s,
      core: s.core,
      step: s.step,
      renderer: r,
      down: () => {},
      move: () => {},
      up: () => {},
      stroke: (side) => {
         if (s.stroke(side)) tone('tick');
      },
      cues: () => []
   };
}

const Paddle = () => (
   <svg viewBox="0 0 24 40" aria-hidden="true">
      <path d="M12 2v20" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="12" cy="30" rx="6" ry="9" fill="currentColor" />
   </svg>
);

/** The big hint over the controls before Go and in the first second (#games-phone-fix). */
const COACH: Record<GameId, TansanKey> = { munch: 'coachMunch', bite: 'coachBite', tug: 'coachTug', bangka: 'coachBangka' };
/** The coach goes away 1.5 s after Go, or as soon as the first action counted (after the Go banner). */
const COACH_UNTIL = 1.5;
type BannerKey = ReturnType<RaceCore['banner']>;
export type FinishCard = { place: number; pay: number; dailyFull: boolean };

/** How long a hidden tab may pause a race before it is given up (the server's window is duration + 90 s). */
export const hiddenGiveUpMs = (start: { windowS: number; durationS: number }) => Math.max(20, (start.windowS || start.durationS + 90) - start.durationS - 20) * 1000;

export default function GameLayer({
   start,
   t,
   rm,
   onDone,
   onTapVersion,
   onHiddenTooLong,
   finals = null,
   finish = null
}: {
   start: Started;
   t: TansanT;
   rm: boolean;
   onDone: (o: RaceOutcome) => void;
   onTapVersion?: () => void;
   /** The tab stayed hidden past hiddenGiveUpMs: the page gives the race back (game_abandon). */
   onHiddenTooLong?: () => void;
   /** game_finish's rival totals: the counters ease to them (#33). */
   finals?: { id: string; score: number }[] | null;
   /** game_finish's place (0 = first) and Pandesal: the finish card before the result board. */
   finish?: FinishCard | null;
}) {
   const game = start.game;
   const rules = RACES[game];
   const [tapMode, setTapMode] = useState(false);
   const [beforeGo, setBeforeGo] = useState(true);
   const [coach, setCoach] = useState(true);
   const banRef = useRef<HTMLDivElement>(null);
   const placeRef = useRef<HTMLSpanElement>(null);
   const dotRefs = useRef(new Map<string, HTMLSpanElement>());
   const layerRef = useRef<HTMLDivElement>(null);
   const wrapRef = useRef<HTMLDivElement>(null);
   const cvRef = useRef<HTMLCanvasElement>(null);
   const scoreRef = useRef<HTMLSpanElement>(null);
   const timeRef = useRef<HTMLSpanElement>(null);
   const barRef = useRef<HTMLDivElement>(null);
   const liveRef = useRef<Live | null>(null);
   const doneRef = useRef(onDone);
   doneRef.current = onDone;
   const hiddenRef = useRef(onHiddenTooLong);
   hiddenRef.current = onHiddenTooLong;

   // the page under the layer must not scroll while playing (given back on unmount, also mid-race)
   useEffect(() => {
      const el = document.documentElement;
      const prev = el.style.overflow;
      el.style.overflow = 'hidden';
      preload(GAME_IMAGES);
      return () => {
         el.style.overflow = prev;
      };
   }, []);

   // The layer covers exactly what the phone SHOWS (the visual viewport), never the layout viewport: when the
   // page was zoomed in (an iPhone double-tap on the picker, or a pinch) a plain `inset:0` layer is wider and
   // taller than the screen, so the race, the rivals and the Right pad end up off the edge, and the layer's
   // touch-action:none then stops the player from zooming back out. Counter-scaled, it looks unzoomed.
   useEffect(() => {
      const vv = window.visualViewport;
      const el = layerRef.current;
      if (!vv || !el) return;
      const fit = () => {
         const s = vv.scale || 1;
         // also when the layout viewport grew past the screen (Chrome on Android widens it when anything on the
         // page is wider than the phone): then scale is 1 but the visual viewport is narrower than inset:0
         const zoomed =
            Math.abs(s - 1) > 0.01 ||
            Math.abs(vv.offsetLeft) > 0.5 ||
            Math.abs(vv.offsetTop) > 0.5 ||
            vv.width < window.innerWidth - 1 ||
            vv.height < window.innerHeight - 1;
         const st = el.style;
         if (!zoomed) {
            st.left = st.top = st.width = st.height = st.right = st.bottom = st.transform = st.transformOrigin = '';
            return;
         }
         st.left = `${vv.offsetLeft}px`;
         st.top = `${vv.offsetTop}px`;
         st.right = st.bottom = 'auto';
         st.width = `${vv.width * s}px`;
         st.height = `${vv.height * s}px`;
         st.transformOrigin = '0 0';
         st.transform = `scale(${1 / s})`;
      };
      fit();
      vv.addEventListener('resize', fit);
      vv.addEventListener('scroll', fit);
      return () => {
         vv.removeEventListener('resize', fit);
         vv.removeEventListener('scroll', fit);
      };
   }, []);

   useEffect(() => {
      const layer = layerRef.current;
      const cv = cvRef.current;
      const wrap = wrapRef.current;
      if (!layer || !cv || !wrap) return;
      const x = cv.getContext('2d');
      const words: Words = { go: t('gogo'), time: t('time'), oops: t('oops'), you: t('you') };
      const live = makeLive(start, tapMode, rm, words);
      liveRef.current = live;
      debugHook({
         game,
         core: live.core,
         sim: live.sim,
         boxes: () => live.renderer.boxes.slice(),
         fit: () => ({ ox, oy: 0, k: sc * (cv.getBoundingClientRect().width / (cv.clientWidth || 1)) })
      });
      let W = 320;
      let H = 480;
      let ox = 0;
      let sc = 1;
      let dpr = 1;
      let raf = 0;
      let lastT = 0;
      let acc = 0;
      let finished = false;
      let reported = false;
      let shownSecs = -1;
      let shownScore = -1;
      let shownBanner: BannerKey | undefined;
      let coachOn = true;
      let shownPlace = 0;
      // the whole field fits the play area (width AND height); untransformed CSS size, so a counter-scaled
      // layer (zoomed page) still gets a sharp canvas
      const size = () => {
         const cw = wrap.clientWidth || 320;
         const ch = wrap.clientHeight || 480;
         dpr = Math.min(2, window.devicePixelRatio || 1);
         cv.width = Math.max(1, Math.round(cw * dpr));
         cv.height = Math.max(1, Math.round(ch * dpr));
         const f = fitField(cw, ch, FIELD_H[game]);
         sc = f.k;
         W = f.W;
         H = f.H;
         ox = f.ox;
      };
      size();
      const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null;
      ro?.observe(wrap);
      const hud = () => {
         const R = live.core.R;
         if (R.score !== shownScore && scoreRef.current) {
            shownScore = R.score;
            scoreRef.current.textContent = String(R.score);
         }
         const s = Math.max(0, Math.ceil(R.secs - Math.max(0, R.t)));
         if (s !== shownSecs && timeRef.current) {
            shownSecs = s;
            timeRef.current.textContent = String(s);
         }
         if (barRef.current) barRef.current.style.width = `${clamp(100 * (1 - Math.max(0, R.t) / R.secs), 0, 100)}%`;
         // the course: everyone's count along one line to the finish flag (display only; the server places)
         const now = R.rivals.map((r) => ({ id: r.id, v: live.core.rivalNow(r) }));
         const far = Math.max(1, R.score, ...now.map((r) => r.v), ...R.rivals.map((r) => r.target)) * 1.08;
         const put = (id: string, v: number) => {
            const el = dotRefs.current.get(id);
            if (el) el.style.left = `${clamp((100 * v) / far, 0, 100).toFixed(2)}%`;
         };
         now.forEach((r) => put(r.id, r.v));
         put('you', R.score);
         const place = 1 + now.filter((r) => r.v > R.score).length;
         if (place !== shownPlace && placeRef.current) {
            shownPlace = place;
            placeRef.current.textContent = `${t('you')} #${place}`;
         }
         // 3, 2, 1, Go!, Time! as a big DOM banner (restarts its pop on every change)
         const b = live.core.banner();
         const ban = banRef.current;
         if (b !== shownBanner && ban) {
            shownBanner = b;
            ban.textContent = b === 'n3' ? '3' : b === 'n2' ? '2' : b === 'n1' ? '1' : b === 'go' ? t('gogo') : b === 'time' ? t('time') : b === 'oops' ? t('oops') : '';
            ban.dataset.b = b ?? '';
            ban.classList.remove('on');
            if (b) {
               void ban.offsetWidth;
               ban.classList.add('on');
            }
         }
         if (coachOn && (R.t >= COACH_UNTIL || R.over || (R.t >= 0.6 && R.score > 0))) {
            coachOn = false;
            setCoach(false);
         }
      };
      const cue = (c: string) => {
         if (c === 'go') tone('pop');
         else if (c === 'gulp') tone('tick');
         else if (c === 'bonus') tone('grab');
         else if (c === 'chili') tone('low');
         else if (c === 'thud') tone('thud');
      };
      const frame = (now: number) => {
         if (finished) return;
         if (!lastT) lastT = now;
         const d = Math.min(0.1, (now - lastT) / 1000);
         lastT = now;
         acc += d;
         // after the race the clock stops; the frame keeps drawing for the photo finish (setFinals)
         while (acc >= DT && !live.core.R.done) {
            live.step(DT);
            acc -= DT;
         }
         if (live.core.R.done) acc = 0;
         live.core.tickWall(now);
         for (const c of live.core.drainCues()) cue(c);
         for (const c of live.cues()) cue(c);
         const R = live.core.R;
         if (R.t >= 0) setBeforeGo(false);
         if (x) {
            x.setTransform(dpr * sc, 0, 0, dpr * sc, 0, 0);
            live.renderer.draw(x, W, H, ox);
         }
         hud();
         if (R.done && !reported) {
            reported = true;
            doneRef.current({ score: R.score, perSecond: R.perSec.slice(), bite: live.bite?.() ?? null, trace: R.trace.slice(), tapMode, raw: R.raw, dropped: R.dropped, out: R.out });
         }
         raf = requestAnimationFrame(frame);
      };
      const run = () => {
         cancelAnimationFrame(raf);
         lastT = 0;
         raf = requestAnimationFrame(frame);
      };
      run();
      let giveUp = 0;
      const onVis = () => {
         window.clearTimeout(giveUp);
         if (document.hidden) {
            cancelAnimationFrame(raf);
            giveUp = window.setTimeout(() => {
               if (finished || reported) return;
               finished = true;
               hiddenRef.current?.();
            }, hiddenGiveUpMs(start));
         } else if (!finished) run();
      };
      document.addEventListener('visibilitychange', onVis);
      // screen point → field units (u undoes a counter-scaled layer); Tug measures its swipe in unzoomed px
      const unzoom = () => (cv.clientWidth || 1) / (cv.getBoundingClientRect().width || 1);
      const pt = (e: PointerEvent): [number, number] => {
         const r = cv.getBoundingClientRect();
         const u = unzoom();
         return [((e.clientX - r.left) * u) / sc - ox, ((e.clientY - r.top) * u) / sc];
      };
      const down = (e: PointerEvent) => {
         e.preventDefault();
         try {
            cv.setPointerCapture(e.pointerId);
         } catch {
            // fine
         }
         const [px, py] = pt(e);
         live.down(e.pointerId, px, py, e.clientX * unzoom(), e.timeStamp);
      };
      const move = (e: PointerEvent) => {
         const [px, py] = pt(e);
         live.move(e.pointerId, px, py, e.clientX * unzoom(), e.timeStamp);
      };
      const up = (e: PointerEvent) => live.up(e.pointerId);
      cv.addEventListener('pointerdown', down);
      cv.addEventListener('pointermove', move);
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      const stop = (e: Event) => e.preventDefault();
      const kinds = ['contextmenu', 'dblclick', 'gesturestart', 'selectstart'];
      kinds.forEach((k) => layer.addEventListener(k, stop));
      layer.addEventListener('touchmove', stop, { passive: false });
      window.addEventListener('resize', size);
      return () => {
         finished = true;
         cancelAnimationFrame(raf);
         window.clearTimeout(giveUp);
         document.removeEventListener('visibilitychange', onVis);
         cv.removeEventListener('pointerdown', down);
         cv.removeEventListener('pointermove', move);
         cv.removeEventListener('pointerup', up);
         cv.removeEventListener('pointercancel', up);
         kinds.forEach((k) => layer.removeEventListener(k, stop));
         layer.removeEventListener('touchmove', stop);
         window.removeEventListener('resize', size);
         ro?.disconnect();
         liveRef.current = null;
      };
      // a new sim only when switching to the tap version (before Go)
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [tapMode]);

   useEffect(() => {
      if (finals) liveRef.current?.core.setFinals(finals, performance.now(), rm);
   }, [finals, rm]);

   const coachText = t(tapMode ? 'hTugTap' : COACH[game]);
   const finishCard = finish ? (
      <div className="gfin" data-fin="" data-place={finish.place + 1} role="status">
         <div className="card">
            <img src={ASSET(finish.place === 0 ? 'h-star.webp' : 'hop-1.webp')} alt="" />
            <b className={`pl p${Math.min(finish.place + 1, 4)}`}>#{finish.place + 1}</b>
            <strong>{t('finPlace', { p: finish.place + 1 })}</strong>
            {finish.pay > 0 ? (
               <span className="got">
                  <img src={ASSET('roll.webp')} alt="" />
                  {t('got', { n: finish.pay })}
               </span>
            ) : (
               <span className="sub">{finish.dailyFull ? t('dailyFull') : t('tryH')}</span>
            )}
         </div>
      </div>
   ) : null;

   const pad = (side: Side) => ({
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
         e.preventDefault();
         liveRef.current?.stroke?.(side);
         const el = e.currentTarget;
         el.classList.add('dn');
         // a splash ring on every press (restarted each time)
         el.classList.remove('hit');
         void el.offsetWidth;
         el.classList.add('hit');
      },
      onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => e.currentTarget.classList.remove('dn'),
      onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => e.currentTarget.classList.remove('dn'),
      onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => e.currentTarget.classList.remove('dn')
   });

   return (
      <div ref={layerRef} className="glayer" data-game={game} data-tap={tapMode ? 1 : 0} data-testid="tansan-game">
         <div className="ghud">
            <b>{t(GAME_TITLE[game])}</b>
            <span className="gtime" ref={timeRef} aria-label={t('secsLeft')} data-gtime="">
               {rules.secs}
            </span>
            <span className="won">
               <span ref={scoreRef} data-gwon="">
                  0
               </span>{' '}
               <small>{t(UNIT_KEY[rules.unit])}</small>
            </span>
            <SoundButton t={t} />
         </div>
         <div className="gtrack" data-track="" aria-hidden="true">
            <span className="gplace" ref={placeRef} data-gplace="">
               {t('you')} #1
            </span>
            <div className="rail">
               <i className="fin" title={t('finishLine')} />
               {start.rivals.map((r, i) => (
                  <span
                     key={r.id}
                     className={`dot r${i}`}
                     data-dot={r.id}
                     ref={(el) => {
                        if (el) dotRefs.current.set(r.id, el);
                     }}
                  >
                     <img src={ASSET(RIVALS[r.id].img)} alt="" />
                  </span>
               ))}
               <span
                  className="dot me"
                  data-dot="you"
                  ref={(el) => {
                     if (el) dotRefs.current.set('you', el);
                  }}
               >
                  <img src={ASSET('hop-1.webp')} alt="" />
               </span>
            </div>
         </div>
         <div className="gwrap" ref={wrapRef}>
            <div className="tbar" ref={barRef} />
            <canvas ref={cvRef} data-cv="" aria-label={t('gameAria')} />
            <div className="gban" ref={banRef} data-gban="" aria-live="polite" />
            {coach ? (
               <div className="coach" data-coach={game} data-tapmode={tapMode ? 1 : 0}>
                  <b>{coachText}</b>
                  {game !== 'bangka' && !tapMode ? (
                     <span className="finger" aria-hidden="true">
                        👆
                     </span>
                  ) : null}
               </div>
            ) : null}
            <div className="gfoot">
               <span className="ghint" hidden={Boolean(coach && !tapMode)}>
                  {t(tapMode ? 'hTugTap' : GAME_HINT[game])}
               </span>
               {game === 'tug' && !tapMode && beforeGo ? (
                  <>
                     <br />
                     <button
                        type="button"
                        className="lnk"
                        data-tapver=""
                        onClick={() => {
                           onTapVersion?.();
                           setTapMode(true);
                        }}
                     >
                        {t('tapver')}
                     </button>
                  </>
               ) : null}
               {tapMode ? (
                  <button
                     type="button"
                     className="go gbig"
                     data-gact=""
                     onPointerDown={(e) => {
                        e.preventDefault();
                        liveRef.current?.act?.();
                     }}
                  >
                     {t('aTug')}
                  </button>
               ) : null}
            </div>
         </div>
         {game === 'bangka' ? (
            <div className="pads">
               {(['L', 'R'] as const).map((side) => (
                  <button key={side} type="button" className={`pad${coach ? ' cue' : ''}`} data-pad={side} {...pad(side)}>
                     {coach ? (
                        <em className="cuetag" aria-hidden="true">
                           👆 {t('tapIt')}
                        </em>
                     ) : null}
                     <Paddle />
                     <span>{t(side === 'L' ? 'left' : 'right')}</span>
                  </button>
               ))}
            </div>
         ) : null}
         {finishCard}
      </div>
   );
}
