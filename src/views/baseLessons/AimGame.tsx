// Aim the coin (stored kind: 'pinball', which it replaced on 2026-12-23): before the first cash-out and the first
// repayment. Drag from the coin toward a name, let go, and the coin flies exactly there. The rules are
// sims/aimSim.ts; this shell draws them, reads pointers and keys, pauses on a hidden tab, and offers the tap version.

import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import { drawCoinCard, fitCoinFont } from '@/views/baseLessons/coinCard';
import {
   BIT,
   clamp,
   createActor,
   createBits,
   createLayer,
   drawActor,
   drawMotes,
   glow,
   glowSprite,
   restActor,
   spring,
   springTo,
   star4,
   stepActor,
   TINT,
   vignette
} from '@/views/baseLessons/feel';
import { ASSET, type BaseApp, coinLabel, type Net } from '@/views/baseLessons/networks';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { type Aim, AIM, aimLayout, createAim } from '@/views/baseLessons/sims/aimSim';
import { buzz, pop, tone } from '@/views/baseLessons/sound';
import { BaseCard, canvasImg, coinItems, GameFooter, imgReady, Picker, useBaseCopy, useReducedMotion, useTapAnswer, wrongCoinText, Yay } from '@/views/baseLessons/ui';

/** Moodeng in the corner: how tall, and where her middle is. */
const MOO_H = 74;
const MOO_X = 36;
/** After the winning shot the scene plays out (sparks, three small hops) for this long, then the loop stops. */
const TAIL = 1.3;
/** How long the landed coin is still seen flattening on the name. */
const GHOST = 0.16;
/** The lanterns in pb-table.jpg, in the picture's own pixels (x, y pairs). */
const LAMPS = [55, 150, 190, 100, 460, 105, 580, 140, 55, 695, 595, 690];

export default function AimGame({
   app,
   rec,
   onDone,
   doneLabel,
   kick
}: {
   app: BaseApp | null;
   rec: BaseRecorder;
   onDone: () => void;
   doneLabel?: string;
   kick?: string;
}) {
   const c = useBaseCopy();
   const rm = useReducedMotion();
   const [tapMode, setTapMode] = useState(false);
   const [say, setSay] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: c.aimHow, k: '' });
   const [score, setScore] = useState(0);
   const [won, setWon] = useState(false);
   const { sayRef, strays, answerTap } = useTapAnswer();
   const [yay, setYay] = useState({ w: '', n: 0 });
   const [round, setRound] = useState(0);
   // Short phones get a lower scene, so the button under it stays on the screen. Decided once: browser bars come and go.
   const short = useMemo(() => typeof window !== 'undefined' && window.innerHeight < 640, []);
   const [height, setHeight] = useState(320);
   const cv = useRef<HTMLCanvasElement>(null);
   const sc = useRef<HTMLDivElement>(null);
   const runRef = useRef<() => void>(() => {});
   const simRef = useRef<Aim | null>(null);
   if (!simRef.current) simRef.current = createAim({ app });
   const S = simRef.current;

   const showRight = (n: number) => {
      buzz(20);
      pop();
      setScore(n);
      setYay((y) => ({ w: `${n} / ${AIM.ROUNDS}`, n: y.n + 1 }));
      setSay({ t: app === 'PDAX' ? c.aimOne(coinLabel(app, 'Base').name) : c.aimOneGc, k: 'good' });
   };
   const showWon = () => {
      setScore(AIM.ROUNDS);
      setWon(true);
      setYay((y) => ({ w: 'BASE!', n: y.n + 1 }));
      setSay({ t: c.yesBaseOnly, k: 'good' });
      buzz([18, 40, 18]);
      pop('win');
   };
   const showWrong = (net: Net, at: 'aim' | 'tap') => {
      rec.wrong(net, at);
      buzz(60);
      pop('bad');
      setSay({ t: wrongCoinText(c, app, net), k: 'bad' });
   };

   // events from the sim -> words, sound, buzz, recorder
   const handle = () => {
      for (const e of S.drain()) {
         if (e.type === 'launch') tone('tick');
         else if (e.type === 'right') showRight(e.score);
         else if (e.type === 'won') showWon();
         else if (e.type === 'wrong') showWrong(e.net, 'aim');
         else if (e.type === 'nolock') {
            setSay({ t: c.aimNoLock, k: '' });
            answerTap();
         } else if (e.type === 'stray') {
            setSay({ t: c.aimStart, k: '' });
            answerTap();
         }
      }
   };

   useEffect(() => {
      const canvas = cv.current;
      const scene = sc.current;
      if (!canvas || !scene || tapMode) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      let raf = 0;
      let running = false;
      let last = 0;
      const redraw = () => draw();
      const bg = canvasImg(ASSET('pb-table.jpg'), redraw);
      const coin = canvasImg(ASSET('sprite-coin.webp'), redraw);
      const MOOD = { hope: canvasImg(ASSET('m-hope.png'), redraw), cheer: canvasImg(ASSET('m-cheer.png'), redraw), oops: canvasImg(ASSET('m-oops.png'), redraw) };
      const make = () => aimLayout(scene.clientWidth || 320, app === 'PDAX', short);
      let L = make();
      let fs = 14;
      let dpr = 1;
      // Picture-only life (feel.ts), kept per place on the screen and never per name, so nothing here can tell the
      // names apart. What a pick was is read from the sim after the coin has landed. None of it runs with motion off.
      const bits = createBits(40);
      const moo = createActor(S.mood);
      const back = createLayer();
      const lit = [spring(), spring(), spring()];
      const bump = [spring(), spring(), spring()];
      const deal = spring();
      const coinK = spring();
      const V = { t: 0, tail: 0, flew: -1, state: S.state, round: S.round, ghost: 0, gx: 0, gy: 0 };
      const MOO = { hop: 6, gain: 1, shadow: 'rgba(14,6,34,.34)', still: rm };
      const lamps = new Float32Array(LAMPS.length);
      const lampGlow = rm ? null : glowSprite('255,214,150');
      let lampR = 0;
      const size = () => {
         L = make();
         setHeight(L.h);
         const d = window.devicePixelRatio || 1;
         dpr = d;
         canvas.width = Math.round(L.w * d);
         canvas.height = Math.round(L.h * d);
         ctx.setTransform(d, 0, 0, d, 0, 0);
         fs = fitCoinFont(ctx, app, L.cards[0].w);
      };
      // the part that never moves: painted once per size, then one copy per frame
      const paintBack = (g: CanvasRenderingContext2D, w: number, h: number, once: boolean) => {
         g.fillStyle = '#3a2d63';
         g.fillRect(0, 0, w, h);
         lampR = 0;
         if (imgReady(bg)) {
            const k = Math.max(w / bg.naturalWidth, h / bg.naturalHeight);
            const ox = (w - bg.naturalWidth * k) / 2;
            const oy = (h - bg.naturalHeight * k) / 2;
            g.drawImage(bg, ox, oy, bg.naturalWidth * k, bg.naturalHeight * k);
            for (let i = 0; i < LAMPS.length; i += 2) {
               lamps[i] = ox + LAMPS[i] * k;
               lamps[i + 1] = oy + LAMPS[i + 1] * k;
            }
            lampR = 46 * k;
         }
         g.fillStyle = 'rgba(30,20,60,.28)';
         g.fillRect(0, 0, w, h);
         if (!once) return;
         // a warm pool where the coin waits and darker corners: the eye goes to the coin and the names
         glow(g, w / 2, h - 58, Math.min(w, h) * 0.46, '255,214,160', 0.14);
         vignette(g, w, h, '16,8,36', 0.4);
      };
      const dots = (x1: number, y1: number, alpha: number) => {
         const dx = x1 - L.ball.x;
         const dy = y1 - L.ball.y;
         const n = Math.floor(Math.hypot(dx, dy) / 15);
         ctx.fillStyle = '#fff';
         ctx.globalAlpha = alpha;
         if (rm) {
            for (let i = 2; i <= n; i++) {
               ctx.beginPath();
               ctx.arc(L.ball.x + (dx * i) / n, L.ball.y + (dy * i) / n, 3.5, 0, 7);
               ctx.fill();
            }
         } else {
            // the dots walk toward where the coin will go: the same walk for any name, or for none
            const off = ((V.t * 26) % 15) / 15;
            for (let i = 2; i < n; i++) {
               const f = (i + off) / n;
               ctx.globalAlpha = alpha * (i === 2 ? off : i === n - 1 ? 1 - off : 1);
               ctx.beginPath();
               ctx.arc(L.ball.x + dx * f, L.ball.y + dy * f, 3.5, 0, 7);
               ctx.fill();
            }
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(x1, y1, 3.5, 0, 7);
            ctx.fill();
         }
         ctx.globalAlpha = 1;
      };
      /** Move the picture-only state on by dt. Reads the sim, never writes it. */
      const feel = (dt: number) => {
         V.t += dt;
         if (V.flew >= 0 && !S.fly) {
            // the coin has just landed on place V.flew; only now is it known what that name was
            const card = L.cards[V.flew];
            const hit = S.marks[S.order[V.flew]];
            bump[V.flew].v -= 1.4;
            V.ghost = GHOST;
            V.gx = card.cx;
            V.gy = card.cy;
            if (hit === 'yes') {
               bits.ring(TINT.gold, card.cx, card.cy, 14, 48, 0.45);
               bits.burst(BIT.spark, TINT.gold, card.cx, card.cy, 7, -Math.PI / 2, Math.PI, 170, 0.65, 5.5);
               bits.burst(BIT.spark, TINT.white, card.cx, card.cy, 3, -Math.PI / 2, Math.PI, 120, 0.5, 4);
            } else {
               bits.ring(TINT.rose, card.cx, card.cy, 12, 34, 0.4);
               bits.burst(BIT.puff, TINT.lilac, card.cx, card.cy + card.h / 2 - 4, 6, Math.PI / 2, 1.3, 46, 0.55, 5);
            }
         }
         V.flew = S.fly ? S.fly.i : -1;
         // the coin is back for the next shot: it pops in (the touch area is there from the first moment)
         if (S.state === 'ready' && V.state !== 'ready') coinK.x = -0.45;
         V.state = S.state;
         // the names were laid out again: all three settle in together
         if (S.round !== V.round) {
            V.round = S.round;
            deal.x = -0.08;
         }
         const lock = S.line ? S.line.lock : S.kb;
         for (let i = 0; i < 3; i++) {
            springTo(lit[i], lock === i ? 1 : 0, 420, 26, dt);
            springTo(bump[i], 0, 300, 16, dt);
         }
         springTo(deal, 0, 260, 18, dt);
         springTo(coinK, S.line ? 0.1 : 0, 300, 17, dt);
         // she leans toward where the coin is going (the line, then the flight), whichever name is there
         const tx = S.fly ? L.cards[S.fly.i].cx : S.line ? S.line.ex : -1;
         stepActor(moo, S.mood, tx < 0 ? 0 : clamp((tx - MOO_X) / L.w, -1, 1) * 0.13, dt);
         bits.step(dt);
         if (V.ghost > 0) V.ghost -= dt;
      };
      /** Everything at rest: the loop is stopping (won), or the tab came back after it stopped. */
      const settle = () => {
         bits.clear();
         restActor(moo, S.mood);
         MOO.still = true;
         for (let i = 0; i < 3; i++) lit[i].x = lit[i].v = bump[i].x = bump[i].v = 0;
         deal.x = deal.v = coinK.x = coinK.v = 0;
         V.ghost = 0;
         V.tail = TAIL;
      };
      function draw() {
         if (!ctx) return;
         const B = L.ball;
         back.draw(ctx, L.w, L.h, dpr, imgReady(bg) ? 1 : 0, paintBack);
         if (!rm) {
            if (lampR && lampGlow) {
               // the lanterns breathe a little
               for (let i = 0; i < lamps.length; i += 2) {
                  ctx.globalAlpha = 0.2 + 0.14 * Math.sin(V.t * 1.3 + i * 1.9);
                  ctx.drawImage(lampGlow, lamps[i] - lampR, lamps[i + 1] - lampR, 2 * lampR, 2 * lampR);
               }
               ctx.globalAlpha = 1;
            }
            drawMotes(ctx, L.w, L.h, V.t, 7, '#ffe2a8', 0.6);
         }
         const line = S.line ?? (S.kb >= 0 ? { lock: S.kb, ex: L.cards[S.kb].cx, ey: L.cards[S.kb].cy } : null);
         if (line) dots(line.ex, line.ey, line.lock >= 0 ? 1 : 0.4);
         else if (!S.touched && S.t > 1.5) {
            // how to play, before the first touch: a finger sweeps past all three names and never rests on one
            const a = rm ? 0 : Math.sin(((S.t - 1.5) / 2.6) * 2 * Math.PI) * 0.5;
            const hx = B.x + Math.sin(a) * 96;
            const hy = B.y - Math.cos(a) * 96;
            dots(hx, hy, 0.45);
            ctx.fillStyle = 'rgba(255,255,255,.8)';
            ctx.beginPath();
            ctx.arc(hx, hy, 11, 0, 7);
            ctx.fill();
         }
         L.cards.forEach((card, i) => {
            const net = S.order[i];
            const on = line?.lock === i;
            const e = S.shake?.net === net ? S.shake.t / 0.35 : 1;
            ctx.save();
            ctx.translate(card.cx + (e < 1 && !rm ? Math.sin(e * Math.PI * 4) * 6 * (1 - e) : 0), card.cy);
            // lit[i] / bump[i] belong to place i and deal to all three: the same for whichever name sits there
            const k = rm ? (on ? 1.04 : 1) : 1 + 0.04 * lit[i].x + bump[i].x + deal.x;
            if (k !== 1) ctx.scale(k, k);
            drawCoinCard(ctx, { app, net, round: S.round, w: card.w, h: card.h, fs, r: 12, mark: S.marks[net], lit: on, icon: true });
            ctx.restore();
         });
         const mi = MOOD[rm ? S.mood : moo.shown];
         if (imgReady(mi)) drawActor(ctx, mi, MOO_X, L.h - 8, MOO_H, moo, MOO);
         if (S.state === 'ready' || S.state === 'fly') {
            let x = B.x;
            let y = B.y;
            let stretch = 0;
            let ang = 0;
            if (S.fly) {
               const goal = L.cards[S.fly.i];
               const q = 1 - (1 - S.fly.p) ** 2;
               x += (goal.cx - B.x) * q;
               y += (goal.cy - B.y) * q;
               if (!rm && imgReady(coin)) {
                  // where it was a moment ago, fainter and smaller; then the coin itself, stretched along its way
                  for (let j = 3; j >= 1; j--) {
                     const pj = S.fly.p - j * 0.07;
                     if (pj <= 0) continue;
                     const qj = 1 - (1 - pj) ** 2;
                     const sj = 40 * (1 - j * 0.13);
                     ctx.globalAlpha = 0.36 - j * 0.09;
                     ctx.drawImage(coin, B.x + (goal.cx - B.x) * qj - sj / 2, B.y + (goal.cy - B.y) * qj - sj / 2, sj, sj);
                  }
                  ctx.globalAlpha = 1;
                  stretch = 0.3 * (1 - S.fly.p);
                  ang = Math.atan2(goal.cy - B.y, goal.cx - B.x);
               }
            } else {
               ctx.strokeStyle = 'rgba(255,255,255,.55)';
               ctx.lineWidth = 2;
               ctx.setLineDash([4, 5]);
               if (!rm) ctx.lineDashOffset = -V.t * 7;
               ctx.beginPath();
               ctx.arc(B.x, B.y, 30, 0, 7);
               ctx.stroke();
               ctx.setLineDash([]);
               ctx.lineDashOffset = 0;
               // its shadow on the ground; the coin floats a little above it while it waits
               ctx.fillStyle = 'rgba(14,6,34,.3)';
               ctx.beginPath();
               ctx.ellipse(B.x + 2, B.y + 5, 18, 17, 0, 0, 7);
               ctx.fill();
               if (!rm && !S.line) y += Math.sin(V.t * 2.1) * 1.5 - 1;
            }
            const s = 40 * (rm ? 1 : 1 + coinK.x);
            if (!imgReady(coin)) {
               ctx.fillStyle = '#2775ca';
               ctx.beginPath();
               ctx.arc(x, y, B.r, 0, 7);
               ctx.fill();
            } else if (stretch) {
               ctx.save();
               ctx.translate(x, y);
               ctx.rotate(ang);
               ctx.scale(1 + stretch, 1 - stretch * 0.45);
               ctx.rotate(-ang);
               ctx.drawImage(coin, -s / 2, -s / 2, s, s);
               ctx.restore();
            } else ctx.drawImage(coin, x - s / 2, y - s / 2, s, s);
            if (!rm && !S.fly) {
               // a glint on the coin every few seconds
               const g = (V.t % 2.8) / 0.55;
               if (g < 1) {
                  const a = Math.sin(g * Math.PI);
                  ctx.globalAlpha = a * 0.95;
                  ctx.fillStyle = '#fff';
                  star4(ctx, x + 9, y - 10, 2 + 5 * a);
                  ctx.globalAlpha = 1;
               }
            }
         } else if (!rm && V.ghost > 0 && imgReady(coin)) {
            // the coin flattens onto the name it hit and is gone
            const f = 1 - V.ghost / GHOST;
            const s = 40 * (1 + 0.4 * f);
            ctx.globalAlpha = (1 - f) * 0.85;
            ctx.drawImage(coin, V.gx - s / 2, V.gy - (s * (1 - 0.3 * f)) / 2, s, s * (1 - 0.3 * f));
            ctx.globalAlpha = 1;
         }
         if (!rm) bits.draw(ctx);
      }
      // runs only while playing and visible; stops on win (after the last sparks: TAIL), unmount or hidden tab
      const frame = (now: number) => {
         if (!running) return;
         if (document.hidden) {
            running = false;
            return;
         }
         const dt = Math.min(0.05, (now - last) / 1000);
         last = now;
         if (S.won) V.tail += dt;
         else {
            S.step(rm && S.fly ? AIM.FLY : dt);
            handle();
         }
         if (!rm) feel(dt);
         if (S.won && (rm || V.tail >= TAIL)) {
            if (!rm) settle();
            draw();
            running = false;
            return;
         }
         draw();
         raf = requestAnimationFrame(frame);
      };
      const run = () => {
         if (running || S.won) return;
         running = true;
         last = performance.now();
         raf = requestAnimationFrame(frame);
      };
      runRef.current = run;
      const onVis = () => {
         if (document.hidden) return;
         if (S.won && !rm && V.tail < TAIL) {
            // the tab was hidden while the last sparks played: show the scene at rest
            settle();
            draw();
         } else run();
      };
      document.addEventListener('visibilitychange', onVis);
      const pos = (e: PointerEvent) => {
         const r = canvas.getBoundingClientRect();
         return { x: ((e.clientX - r.left) * L.w) / (r.width || L.w), y: ((e.clientY - r.top) * L.h) / (r.height || L.h) };
      };
      let pid: number | null = null;
      const down = (e: PointerEvent) => {
         if (S.won) return answerTap();
         if (pid !== null) return;
         e.preventDefault();
         scene.focus({ preventScroll: true });
         run();
         if (!S.press(pos(e), L)) return;
         pid = e.pointerId;
         try {
            canvas.setPointerCapture(e.pointerId);
         } catch {
            // fine
         }
      };
      const move = (e: PointerEvent) => {
         if (pid === e.pointerId) S.drag(pos(e), L);
      };
      const up = (e: PointerEvent) => {
         if (pid !== e.pointerId) return;
         pid = null;
         if (e.type === 'pointerup') S.release(pos(e), L);
         else S.cancel();
         handle();
      };
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('pointercancel', up);
      canvas.addEventListener('lostpointercapture', up);
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => scene.clientWidth !== L.w && (size(), draw())) : null;
      ro?.observe(scene);
      size();
      draw();
      run();
      return () => {
         running = false;
         cancelAnimationFrame(raf);
         document.removeEventListener('visibilitychange', onVis);
         canvas.removeEventListener('pointerdown', down);
         canvas.removeEventListener('pointermove', move);
         canvas.removeEventListener('pointerup', up);
         canvas.removeEventListener('pointercancel', up);
         canvas.removeEventListener('lostpointercapture', up);
         ro?.disconnect();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [tapMode]);

   const onKeyDown = (e: ReactKeyboardEvent) => {
      if (tapMode || won) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') S.arrow(e.key === 'ArrowRight' ? 1 : -1);
      else if ((e.key === 'Enter' || e.key === ' ') && S.kb >= 0) S.fire(S.kb);
      else return;
      e.preventDefault();
      runRef.current();
   };

   return (
      <BaseCard
         kick={kick ?? c.beforeCashOut}
         copy={c}
         className={`bl-gb ${tapMode ? 'rm' : ''}`}
         footer={
            <GameFooter
               copy={c}
               done={won ? { label: doneLabel ?? c.continueToCashOut, onClick: onDone } : null}
               nudge={strays}
               onTap={
                  tapMode
                     ? null
                     : () => {
                          rec.tapVersion();
                          setTapMode(true);
                          setRound(S.score);
                          setSay({ t: c.aimTapHow, k: '' });
                       }
               }
            />
         }
      >
         <div
            ref={sc}
            className="bl-sc pb"
            style={tapMode ? undefined : { height }}
            tabIndex={tapMode ? undefined : 0}
            role="group"
            aria-label={c.aimAria}
            onKeyDown={onKeyDown}
         >
            {tapMode ? (
               won ? null : (
                  <Picker
                     pickKey="gbrm"
                     round={round}
                     cols={1}
                     cls="row"
                     items={coinItems(app, round)}
                     onRight={() => {
                        const n = round + 1;
                        S.score = n;
                        if (n >= AIM.ROUNDS) {
                           S.won = true;
                           showWon();
                        } else {
                           showRight(n);
                           setTimeout(() => setRound(n), 900);
                        }
                     }}
                     onWrong={(it) => showWrong(it.id as Net, 'tap')}
                  />
               )
            ) : (
               <canvas ref={cv} />
            )}
            <div className="bl-stars">
               {Array.from({ length: AIM.ROUNDS }, (_, i) => (
                  <i key={i} className={i < score ? 'on' : ''} />
               ))}
            </div>
            <Yay word={yay.w} n={yay.n} />
         </div>
         <p className={`bl-cs ${say.k}`} aria-live="polite" ref={sayRef}>
            {say.t}
         </p>
      </BaseCard>
   );
}
