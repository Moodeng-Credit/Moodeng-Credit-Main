// One race on a full-screen layer (prototype openGame): HUD, the canvas, the hint, the Tap version switch
// (Tug of War, only before Go, so a race can never be restarted) and Bangka's two pads. Nothing on the layer
// scrolls, zooms or opens a menu while playing; the page scroll is locked and given back on unmount.
// A hidden tab pauses the clock. The race was already started on the server (game_start) before this opens:
// switching to the tap version reuses that same play, it never starts another.

import { useEffect, useRef, useState } from 'react';

import { biteInput } from '@/views/tansan/biteInput';
import { DT, type GameId, RACES } from '@/views/tansan/config';
import { debugHook } from '@/views/tansan/debug';
import { clamp, preload } from '@/views/tansan/render/draw';
import { bangkaRenderer, biteRenderer, GAME_IMAGES, munchRenderer, type Renderer, tugRenderer, type Words } from '@/views/tansan/render/games';
import { createBangka, type Side } from '@/views/tansan/sims/bangka';
import { createBite } from '@/views/tansan/sims/bite';
import { createMunch } from '@/views/tansan/sims/munch';
import type { RaceCore, TraceEntry } from '@/views/tansan/sims/race';
import type { BiteTrace } from '@/views/tansan/trace';
import { createTug } from '@/views/tansan/sims/tug';
import { tone } from '@/views/tansan/sound';
import { SoundButton } from '@/views/tansan/SoundButton';
import { GAME_HINT, GAME_TITLE, type TansanT, UNIT_KEY } from '@/views/tansan/strings';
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
      const r = biteRenderer(s, rm, w);
      const inp = biteInput(s);
      // screen y does not matter: she only slides left and right
      return { sim: s, bite: () => ({ swallowed: s.S.swallowed.slice(), landed: s.S.landedPerSec.slice() }), core: s.core, step: s.step, renderer: r, down: inp.down, move: inp.move, up: inp.up, cues: inp.cues };
   }
   if (g === 'tug') {
      const s = createTug(rivals, { tapMode });
      const r = tugRenderer(s, rm, w);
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

/** How long a hidden tab may pause a race before it is given up (the server's window is duration + 90 s). */
export const hiddenGiveUpMs = (start: { windowS: number; durationS: number }) => Math.max(20, (start.windowS || start.durationS + 90) - start.durationS - 20) * 1000;

export default function GameLayer({
   start,
   t,
   rm,
   onDone,
   onTapVersion,
   onHiddenTooLong,
   finals = null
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
}) {
   const game = start.game;
   const rules = RACES[game];
   const [tapMode, setTapMode] = useState(false);
   const [beforeGo, setBeforeGo] = useState(true);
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

   useEffect(() => {
      const layer = layerRef.current;
      const cv = cvRef.current;
      const wrap = wrapRef.current;
      if (!layer || !cv || !wrap) return;
      const x = cv.getContext('2d');
      const words: Words = { go: t('gogo'), time: t('time'), oops: t('oops'), you: t('you') };
      const live = makeLive(start, tapMode, rm, words);
      liveRef.current = live;
      debugHook({ game, core: live.core, sim: live.sim });
      let W = 320;
      let H = 480;
      let sc = 1;
      let raf = 0;
      let lastT = 0;
      let acc = 0;
      let finished = false;
      let reported = false;
      let shownSecs = -1;
      let shownScore = -1;
      const size = () => {
         const r = wrap.getBoundingClientRect();
         const dpr = Math.min(2, window.devicePixelRatio || 1);
         cv.width = Math.max(1, Math.round(r.width * dpr));
         cv.height = Math.max(1, Math.round(r.height * dpr));
         sc = (r.width || 320) / 320;
         W = 320;
         H = (r.height || 480) / sc;
         x?.setTransform(dpr * sc, 0, 0, dpr * sc, 0, 0);
      };
      size();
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
         if (x) live.renderer.draw(x, W, H);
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
      const pt = (e: PointerEvent): [number, number] => {
         const r = cv.getBoundingClientRect();
         return [(e.clientX - r.left) / sc, (e.clientY - r.top) / sc];
      };
      const down = (e: PointerEvent) => {
         e.preventDefault();
         try {
            cv.setPointerCapture(e.pointerId);
         } catch {
            // fine
         }
         const [px, py] = pt(e);
         live.down(e.pointerId, px, py, e.clientX, e.timeStamp);
      };
      const move = (e: PointerEvent) => {
         const [px, py] = pt(e);
         live.move(e.pointerId, px, py, e.clientX, e.timeStamp);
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
         liveRef.current = null;
      };
      // a new sim only when switching to the tap version (before Go)
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [tapMode]);

   useEffect(() => {
      if (finals) liveRef.current?.core.setFinals(finals, performance.now(), rm);
   }, [finals, rm]);

   const pad = (side: Side) => ({
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
         e.preventDefault();
         liveRef.current?.stroke?.(side);
         e.currentTarget.classList.add('dn');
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
         <div className="gwrap" ref={wrapRef}>
            <div className="tbar" ref={barRef} />
            <canvas ref={cvRef} data-cv="" aria-label={t('gameAria')} />
            <div className="gfoot">
               <span className="ghint">{t(tapMode ? 'hTugTap' : GAME_HINT[game])}</span>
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
               <button type="button" className="pad" data-pad="L" {...pad('L')}>
                  <Paddle />
                  <span>{t('left')}</span>
               </button>
               <button type="button" className="pad" data-pad="R" {...pad('R')}>
                  <Paddle />
                  <span>{t('right')}</span>
               </button>
            </div>
         ) : null}
      </div>
   );
}
