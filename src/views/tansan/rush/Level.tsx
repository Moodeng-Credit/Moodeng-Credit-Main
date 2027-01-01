// One level on a full-screen layer, the races' way (GameLayer.tsx): the page under it does not scroll, the layer covers
// what the phone shows, a hidden tab stops the clock. The canvas is the shop (scene.ts); the trays are real buttons on
// the table under it, and a bread in flight is a page element between the two. The run was started on the server before
// this opens; when everyone has gone, `onDone` gets the count once.
import { useEffect, useMemo, useRef, useState } from 'react';

import { useTansanCopy } from '@/views/tansan/context';
import { debugHook } from '@/views/tansan/debug';
import { Hand } from '@/views/tansan/Felt';
import { picture, watchCanvas } from '@/views/tansan/render/felt';
import type { RushTrace } from '@/views/tansan/rush/api';
import { BITS, there } from '@/views/tansan/rush/more';
import { BreadPic, StarPic } from '@/views/tansan/rush/Pic';
import { arrivalOrder, type Fate } from '@/views/tansan/rush/poses';
import { createScene, NEEDED, openShop, shopReady, THINGS } from '@/views/tansan/rush/scene';
import { BAKE, BREADS, createRush, type Cue, type Guest, RUSH_DT, type RushLevel, starMarks, TRAY } from '@/views/tansan/rush/sim';
import { flameSize, STREAK_STEPS, streakAfter } from '@/views/tansan/rush/streak';
import { breadName, type RushT } from '@/views/tansan/rush/strings';
import { hit, tone } from '@/views/tansan/sound';
import { SoundButton } from '@/views/tansan/SoundButton';
import { useVisualViewportFit } from '@/views/tansan/viewportFit';

/** `fates`: who came and how it ended for them, for the card only. */
export type RushOutcome = { served: number; missed: number; trace: RushTrace; fates: Fate[] };
/** The level waits this long for the pictures it needs; then it starts with plain shapes. */
const WAIT_MS = 8000;
/** "Closed!" stays this long before the result. */
const CLOSED_MS = 1100;
/** A star sets off when the bread is in their hands, flies, and only then the mark is gold. */
const STAR_MS = { wait: 320, fly: 560 };
/** Fresh bread steams this long. */
const STEAM_MS = 2000;
/** Where the four breads lie on a tray (left, top in % of it), the back ones first. */
const ON_TRAY: readonly [number, number][] = [
   [14, 0],
   [48, 0],
   [9, 29],
   [51, 29]
];

const Back = () => (
   <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
   </svg>
);
const Flame = () => (
   <svg className="flame" viewBox="0 0 24 28" aria-hidden="true">
      <path d="M12 1c1 5 8 8 8 16a8 8 0 01-16 0c0-4 2-6 3.400-8 .6 2 1.400 3 2.600 3.600C9.600 8 10 4 12 1z" fill="#f08a24" />
      <path
         d="M12 13c.6 3 4 4 4 7.400a4 4 0 01-8 0c0-2.400 1.400-3.400 2-4.800.6.8 1 1.200 1.600 1.400-.2-1.600 0-2.800.4-4z"
         fill="#ffe08a"
      />
   </svg>
);

export default function Level({
   level,
   seed,
   title,
   t,
   rm,
   onDone,
   onLeave
}: {
   level: RushLevel;
   seed: number;
   title: string;
   t: RushT;
   rm: boolean;
   onDone: (o: RushOutcome) => void;
   onLeave: () => void;
}) {
   const { t: tt } = useTansanCopy();
   const layerRef = useRef<HTMLDivElement>(null);
   const wrapRef = useRef<HTMLDivElement>(null);
   const cvRef = useRef<HTMLCanvasElement>(null);
   const tableRef = useRef<HTMLDivElement>(null);
   const fillRef = useRef<HTMLElement>(null);
   const countRef = useRef<HTMLSpanElement>(null);
   const streakRef = useRef<HTMLSpanElement>(null);
   const banRef = useRef<HTMLDivElement>(null);
   const handRef = useRef<HTMLDivElement>(null);
   const trayRefs = useRef<(HTMLButtonElement | null)[]>([]);
   const markRefs = useRef<(HTMLElement | null)[]>([]);
   const tapRef = useRef<(i: number) => void>(() => {});
   /** Everyone has gone: the result is on its way, so the way back waits for it. */
   const overRef = useRef(false);
   const doneRef = useRef(onDone);
   doneRef.current = onDone;
   const marks = useMemo(() => starMarks(level.n), [level.n]);
   const [waiting, setWaiting] = useState(() => !shopReady());

   useVisualViewportFit(layerRef);
   useEffect(() => {
      const el = document.documentElement;
      const prev = el.style.overflow;
      el.style.overflow = 'hidden';
      return () => {
         el.style.overflow = prev;
      };
   }, []);

   useEffect(() => {
      const layer = layerRef.current;
      const wrap = wrapRef.current;
      const cv = cvRef.current;
      const table = tableRef.current;
      if (!layer || !wrap || !cv || !table) return;
      const x = cv.getContext('2d', { alpha: false });
      const rush = createRush(level, seed);
      // now it is known who comes: their frames in that order, behind what the level needs
      openShop(rm, arrivalOrder(rush.plan));
      const scene = createScene(rush, rm);
      debugHook({ game: 'rush', core: scene, sim: rush });
      const timers: number[] = [];
      let raf = 0;
      let last = 0;
      let acc = 0;
      let over = false;
      let gone = false;
      let hidden = false;
      let go = shopReady();
      const asked = performance.now();

      const size = () => {
         const cw = wrap.clientWidth || 320;
         const ch = wrap.clientHeight || 480;
         const dpr = Math.min(2, window.devicePixelRatio || 1);
         scene.resize(cw, ch);
         const l = scene.layout();
         cv.style.height = `${l.table * l.k}px`;
         // (setting a canvas's size empties it, also when it is the same: the board would then only fill in where things move)
         const pw = Math.max(1, Math.round(cw * dpr));
         const ph = Math.max(1, Math.round(l.table * l.k * dpr));
         if (cv.width !== pw) cv.width = pw;
         if (cv.height !== ph) cv.height = ph;
         table.style.top = `${l.table * l.k}px`;
         l.trays.forEach((r, i) => {
            const el = trayRefs.current[i];
            if (!el) return;
            Object.assign(el.style, {
               left: `${(r.x + l.ox) * l.k}px`,
               top: `${(r.y - l.table) * l.k}px`,
               width: `${r.w * l.k}px`,
               height: `${r.h * l.k}px`
            });
            el.style.setProperty('--pan', `${Math.min(r.w, r.h * 1.55) * l.k}px`);
         });
      };
      size();
      const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null;
      ro?.observe(wrap);
      const unwatch = watchCanvas(cv);

      const banner = (word: string, kind: string) => {
         const b = banRef.current;
         if (!b) return;
         b.textContent = word;
         b.dataset.b = kind;
         b.classList.add('on');
         if (kind === 'go') timers.push(window.setTimeout(() => b.classList.remove('on'), 850));
      };
      /** A bread goes from its tray over Moodeng's paw into the bubble it is for. */
      const fly = (tray: number, to: { x: number; y: number }) => {
         const l = scene.layout();
         const r = l.trays[tray];
         const el = document.createElement('span');
         const s = 46 * l.k;
         el.className = `bd fly b-${BREADS[tray]}`;
         el.style.cssText = `width:${s}px;height:${s}px;background-position:${tray * 20}% 0`;
         const at = (p: { x: number; y: number }, scale: number, rot: number) =>
            `translate(${(p.x + l.ox) * l.k - s / 2}px,${p.y * l.k - s / 2}px) scale(${scale}) rotate(${rot}deg)`;
         wrap.appendChild(el);
         const a = el.animate?.(
            [
               { transform: at({ x: r.x + r.w / 2, y: r.y + r.h * 0.4 }, 1, 0) },
               { transform: at(scene.paw(), 1.05, 60), offset: 0.45, easing: 'ease-out' },
               { transform: at(to, 0.6, 200) }
            ],
            { duration: 300, easing: 'ease-in', fill: 'forwards' }
         );
         const end = () => el.remove();
         if (a) a.onfinish = end;
         timers.push(window.setTimeout(end, a ? 400 : 0));
      };
      const restart = (el: HTMLElement, cls: string) => {
         el.classList.remove(cls);
         void el.offsetWidth;
         el.classList.add(cls);
      };
      /** Steam over a tray whose bread is fresh. Gone by itself; a tap goes through it. */
      const steam = (i: number) => {
         const pan = trayRefs.current[i]?.firstElementChild;
         if (rm || !pan || !there(BITS)) return;
         pan.querySelectorAll('.steam').forEach((e) => e.remove());
         for (const left of [24, 54]) {
            const el = document.createElement('span');
            el.className = 'steam';
            el.style.left = `${left}%`;
            el.appendChild(document.createElement('i'));
            pan.appendChild(el);
            timers.push(window.setTimeout(() => el.remove(), STEAM_MS + 400));
         }
      };
      /** The star this customer brought: from over their head to its mark on the bar. */
      const flyStar = (i: number, g: Guest, land: () => void) => {
         const mark = markRefs.current[i];
         const el = document.createElement('span');
         el.className = 'bd st-on fstar';
         if (rm || !mark || typeof el.animate !== 'function') return land();
         timers.push(
            window.setTimeout(() => {
               const l = scene.layout();
               const o = layer.getBoundingClientRect();
               const w = wrap.getBoundingClientRect();
               const m = mark.getBoundingClientRect();
               const h = scene.head(g);
               const a = { x: w.left - o.left + (h.x + l.ox) * l.k, y: w.top - o.top + h.y * l.k };
               const b = { x: m.left - o.left + m.width / 2, y: m.top - o.top + m.height / 2 };
               const at = (p: { x: number; y: number }, scale: number, rot: number) =>
                  `translate(${p.x - 22}px,${p.y - 22}px) scale(${scale}) rotate(${rot}deg)`;
               layer.appendChild(el);
               el.animate(
                  [
                     { transform: at(a, 0.3, -50), opacity: 0, easing: 'ease-out' },
                     {
                        transform: at({ x: a.x + (b.x - a.x) * 0.12, y: a.y - 14 }, 1.15, -12),
                        opacity: 1,
                        offset: 0.28,
                        easing: 'cubic-bezier(.5,0,.7,1)'
                     },
                     { transform: at(b, 0.66, 360), opacity: 1 }
                  ],
                  { duration: STAR_MS.fly, fill: 'forwards' }
               );
               timers.push(
                  window.setTimeout(() => {
                     el.remove();
                     land();
                     for (let k = 0; there(BITS) && k < 3; k++) {
                        const s = document.createElement('span');
                        s.className = 'bit spark';
                        layer.appendChild(s);
                        const t0 = (p: number, q: number) =>
                           `translate(${b.x - 8 + [-20, 4, 21][k] * p}px,${b.y - 8 + [9, -19, 11][k] * p}px) scale(${q}) rotate(${p * 60}deg)`;
                        s.animate(
                           [
                              { transform: t0(0.3, 0.3), opacity: 1 },
                              { transform: t0(0.9, 1), opacity: 1, offset: 0.45 },
                              { transform: t0(1.1, 0.5), opacity: 0 }
                           ],
                           { duration: 420 + k * 60, easing: 'ease-out', fill: 'forwards' }
                        );
                        timers.push(window.setTimeout(() => s.remove(), 620));
                     }
                  }, STAR_MS.fly)
               );
            }, STAR_MS.wait)
         );
      };
      const fates: Fate[] = [];
      const showTray = (i: number) => {
         const el = trayRefs.current[i];
         const tr = rush.trays[i];
         if (!el || !tr) return;
         const n = tr.bakeAt ? 0 : tr.n;
         el.dataset.n = String(n);
         el.dataset.state = tr.bakeAt ? 'baking' : n ? 'full' : 'empty';
         const bread = breadName(tr.bread);
         el.setAttribute('aria-label', tr.bakeAt ? t('trayBaking', { bread }) : n ? bread : t('trayEmpty', { bread }));
      };
      /** Served in a row: a flame beside the count from 3 on. Only shown; the sim knows nothing of it. */
      let row = 0;
      const streak = (c: Cue) => {
         const n = streakAfter(row, c);
         const el = streakRef.current;
         if (n === null || !el) return;
         const was = flameSize(row);
         row = n;
         const big = flameSize(n);
         el.dataset.size = String(big);
         if (big) {
            (el.children[1] as HTMLElement).textContent = String(n);
            (el.children[2] as HTMLElement).textContent = t('inRow', { n });
            if (big > was) {
               restart(el, 'up');
               // after the customer's own sound
               if ((STREAK_STEPS as readonly number[]).includes(n)) timers.push(window.setTimeout(() => tone('pop'), 150));
            }
            return;
         }
         if (!was) return;
         (el.children[2] as HTMLElement).textContent = '';
         if (rm || !there(BITS)) return;
         const puff = document.createElement('span');
         puff.className = 'bit puff';
         el.appendChild(puff);
         puff.animate?.(
            [
               { transform: 'scale(.45)', opacity: 1, easing: 'ease-out' },
               { transform: 'scale(1)', opacity: 1, offset: 0.4 },
               { transform: 'translateY(-5px) scale(1.15)', opacity: 0 }
            ],
            { duration: 520, fill: 'forwards' }
         );
         timers.push(window.setTimeout(() => puff.remove(), 560));
      };
      const onWay = new Set<number>();
      const count = (by?: Guest) => {
         const { served, missed } = rush.S;
         if (countRef.current) countRef.current.textContent = t('served', { n: served, m: level.n });
         if (fillRef.current) fillRef.current.style.transform = `scaleX(${served / level.n})`;
         marks.forEach((m, i) => {
            const el = markRefs.current[i];
            if (!el) return;
            const s = served >= m ? 'on' : level.n - missed < m ? 'lost' : 'wait';
            if (el.dataset.s === s || onWay.has(i)) return;
            if (s !== 'on' || !by) {
               el.dataset.s = s;
               return;
            }
            onWay.add(i);
            flyStar(i, by, () => {
               tone('pop');
               el.dataset.s = 'on';
            });
         });
      };
      rush.trays.forEach((_, i) => showTray(i));
      count();

      const cues = () => {
         for (const c of rush.drain()) {
            scene.cue(c);
            streak(c);
            if (c.k === 'open') {
               banner(t('open'), 'go');
               tone('pop');
               rush.trays.forEach((_, i) => steam(i));
            } else if (c.k === 'give') {
               if (!rm) fly(c.tray, scene.spot(c.guest, c.item));
               showTray(c.tray);
               const el = trayRefs.current[c.tray];
               if (el) {
                  el.classList.remove('no');
                  restart(el, 'hop');
               }
               hit('bite');
            } else if (c.k === 'served') {
               tone('grab');
               fates.push({ who: c.guest.who, happy: true });
               count(c.guest);
            } else if (c.k === 'missed') {
               tone('thud');
               fates.push({ who: c.guest.who, happy: false });
               count();
            } else if (c.k === 'oops') {
               const el = trayRefs.current[c.tray];
               if (el) {
                  el.classList.remove('hop');
                  restart(el, 'no');
               }
               tone('low');
            } else if (c.k === 'bake' || c.k === 'baked') {
               showTray(c.tray);
               if (c.k === 'baked') steam(c.tray);
               tone(c.k === 'bake' ? 'tick' : 'pop');
            } else if (c.k === 'closed' && !over) {
               over = true;
               overRef.current = true;
               banner(t('closed'), 'time');
               const { served, missed, tick, taps, oops, bakes } = rush.S;
               timers.push(
                  window.setTimeout(() => {
                     banRef.current?.classList.remove('on');
                     doneRef.current({
                        served,
                        missed,
                        fates,
                        trace: { v: 1, ms: Math.round(tick * RUSH_DT * 1000), taps, oops, bakes, hidden, still: rm }
                     });
                  }, CLOSED_MS)
               );
            }
         }
      };
      tapRef.current = (i) => {
         if (!go || gone) return;
         rush.tap(i);
         cues();
      };

      /** On the very first level a hand shows the bread for the first two customers. */
      let handAt = -2;
      const hand = () => {
         const el = handRef.current;
         if (!el) return;
         const g = rush.slots.find((s) => s && s.id < 2 && s.state === 'wait');
         const i = g ? rush.trays.findIndex((tr) => tr.bread === g.want[g.got.indexOf(false)]) : -1;
         if (i === handAt) return;
         handAt = i;
         el.hidden = i < 0;
         const l = scene.layout();
         const r = l.trays[i];
         if (r) el.style.transform = `translate(${(r.x + l.ox + r.w * 0.56) * l.k}px,${(r.y + r.h * 0.42) * l.k}px)`;
      };

      const frame = (now: number) => {
         if (gone) return;
         if (!last) last = now;
         const d = Math.min(0.1, (now - last) / 1000);
         last = now;
         if (!go) {
            // the pictures of the breads and of the customers, or (on a very bad line) plain shapes after a while
            NEEDED.forEach(picture);
            if (shopReady() || performance.now() - asked > WAIT_MS) {
               go = true;
               setWaiting(false);
            }
         } else {
            acc += d;
            while (acc >= RUSH_DT && !rush.S.done) {
               rush.step();
               acc -= RUSH_DT;
            }
            if (rush.S.done) acc = 0;
            cues();
            rush.trays.forEach((tr, i) => {
               if (!tr.bakeAt) return;
               const el = trayRefs.current[i];
               const p = Math.floor((1 - (tr.bakeAt - rush.S.tick) / BAKE) * 24) / 24;
               if (el && el.dataset.p !== String(p)) {
                  el.dataset.p = String(p);
                  el.style.setProperty('--p', String(p));
               }
            });
            if (level.level === 1) hand();
         }
         // no picture of the breads yet: plain shapes in their colours on the trays too
         const plain = go && !picture(THINGS) ? '1' : undefined;
         if (layer.dataset.plain !== plain) {
            if (plain) layer.dataset.plain = plain;
            else delete layer.dataset.plain;
         }
         if (x) scene.draw(x, d);
         raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      const onVis = () => {
         cancelAnimationFrame(raf);
         if (document.hidden) hidden = true;
         else {
            last = 0;
            raf = requestAnimationFrame(frame);
         }
      };
      document.addEventListener('visibilitychange', onVis);
      const stop = (e: Event) => e.preventDefault();
      const kinds = ['contextmenu', 'dblclick', 'gesturestart', 'selectstart'];
      kinds.forEach((k) => layer.addEventListener(k, stop));
      layer.addEventListener('touchmove', stop, { passive: false });
      window.addEventListener('resize', size);
      return () => {
         gone = true;
         cancelAnimationFrame(raf);
         timers.forEach((id) => window.clearTimeout(id));
         document.removeEventListener('visibilitychange', onVis);
         kinds.forEach((k) => layer.removeEventListener(k, stop));
         layer.removeEventListener('touchmove', stop);
         window.removeEventListener('resize', size);
         ro?.disconnect();
         unwatch();
      };
      // one run, from mount to unmount
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   return (
      <div ref={layerRef} className="glayer rush-layer" data-testid="rush-level" data-level={level.level}>
         <div className="ghud rhud">
            <button type="button" className="rback" aria-label={t('all')} onClick={() => !overRef.current && onLeave()}>
               <Back />
            </button>
            <b>{title}</b>
            <span className="streak" ref={streakRef} data-size="0">
               <i aria-hidden="true" />
               <em aria-hidden="true" />
               <span className="vh" />
            </span>
            <span className="rcount" ref={countRef} data-rcount="" />
            <SoundButton t={tt} />
         </div>
         <div className="rtrack" aria-hidden="true">
            <div className="rrail">
               <i ref={fillRef} />
               {marks.map((m, i) => (
                  <em
                     key={i}
                     data-s="wait"
                     style={{ left: `${(100 * m) / level.n}%` }}
                     ref={(el) => {
                        markRefs.current[i] = el;
                     }}
                  >
                     <StarPic on={false} />
                     <StarPic on />
                  </em>
               ))}
            </div>
         </div>
         <div className="gwrap rwrap" ref={wrapRef}>
            <canvas ref={cvRef} aria-label={tt('gameAria')} />
            <div className="rtable" ref={tableRef}>
               {BREADS.slice(0, level.breads).map((b, i) => (
                  <button
                     key={b}
                     type="button"
                     className="tray"
                     data-tray={b}
                     data-n={TRAY}
                     ref={(el) => {
                        trayRefs.current[i] = el;
                     }}
                     // on the press itself (a click comes later); a click without a press is a keyboard or a screen reader
                     onPointerDown={(e) => {
                        e.preventDefault();
                        tapRef.current(i);
                     }}
                     onClick={(e) => {
                        if (e.detail === 0) tapRef.current(i);
                     }}
                  >
                     <span className="pan">
                        {ON_TRAY.map(([left, top], k) => (
                           <BreadPic key={k} b={b} style={{ left: `${left}%`, top: `${top}%` }} />
                        ))}
                        <Flame />
                        <span className="bar">
                           <i />
                        </span>
                     </span>
                  </button>
               ))}
            </div>
            {level.level === 1 ? (
               <div className="rhand" ref={handRef} hidden>
                  <Hand />
               </div>
            ) : null}
            {waiting ? <span className="rwait" aria-hidden="true" /> : null}
            <div className="gban" ref={banRef} data-gban="" aria-live="polite" />
         </div>
      </div>
   );
}
