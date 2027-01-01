// Basket (before every repayment shows the pay-to address): drag the Base name into Moodeng's big basket.
// 3 catches, then slide to confirm. The physics is sims/basketSim.ts; this shell draws and reads pointers.

import { useEffect, useRef, useState } from 'react';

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
   restActor,
   spring,
   springTo,
   stepActor,
   TINT,
   vignette
} from '@/views/baseLessons/feel';
import { ASSET, type BaseApp, type Net } from '@/views/baseLessons/networks';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { type Basket, createBasket, SH, type Sign } from '@/views/baseLessons/sims/basketSim';
import { buzz, pop, tone } from '@/views/baseLessons/sound';
import { BaseCard, canvasImg, coinItems, GameFooter, imgReady, Picker, Slider, useBaseCopy, useReducedMotion, useTapAnswer, wrongCoinText, Yay } from '@/views/baseLessons/ui';

/** After the third catch the scene plays out (leaves, three small hops) for this long, then the loop stops. The
 * slide-to-confirm is already there and works from the first moment. */
const TAIL = 1.2;
/** Let go this close (px) to where it was picked up = a tap. */
const TAP_MOVE = 10;
/** How long a caught name is still seen sinking into the basket. */
const SINK = 0.34;

export default function BasketGame({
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
   const [say, setSay] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: c.basketHow, k: '' });
   const [caught, setCaught] = useState(0);
   const [confirm, setConfirm] = useState(false);
   const [unlocked, setUnlocked] = useState(false);
   const [yay, setYay] = useState({ w: '', n: 0 });
   const [tapRound, setTapRound] = useState(0);
   const { sayRef, strays, answerTap } = useTapAnswer();
   const cv = useRef<HTMLCanvasElement>(null);
   const sc = useRef<HTMLDivElement>(null);
   const simRef = useRef<Basket | null>(null);
   if (!simRef.current) simRef.current = createBasket({ app });
   const S = simRef.current;

   const handle = () => {
      for (const e of S.drain()) {
         if (e.type === 'in') {
            buzz(20);
            tone('lane');
            setCaught(e.caught);
            setYay((y) => ({ w: `${e.caught} / 3`, n: y.n + 1 }));
            setSay({ t: c.caughtNofThree(e.caught), k: 'good' });
         } else if (e.type === 'out') {
            tone('low');
            buzz(60);
            rec.wrong(e.net, 'basket');
            setSay({ t: wrongCoinText(c, app, e.net), k: 'bad' });
         } else if (e.type === 'back') setSay({ t: c.basketHow, k: '' });
         else if (e.type === 'won') {
            buzz(20);
            setCaught(3);
            setYay((y) => ({ w: '3 / 3', n: y.n + 1 }));
            setConfirm(true);
            setSay({ t: c.nowConfirm, k: '' });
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
      const bg = canvasImg(ASSET('push-plaza.jpg'), redraw);
      const bask = canvasImg(ASSET('basket.webp'), redraw);
      const MOOD = { hope: canvasImg(ASSET('m-hope.png'), redraw), cheer: canvasImg(ASSET('m-cheer.png'), redraw), oops: canvasImg(ASSET('m-oops.png'), redraw) };
      let fs = 0;
      // Picture-only life (feel.ts), kept per place on the shelf and never per name, so nothing here can tell the
      // names apart. What a drop was is read from the sim after it has answered. None of it runs with motion off.
      const bits = createBits(40);
      const moo = createActor(S.mood);
      const back = createLayer();
      const lift = [spring(), spring(), spring()];
      const tilt = [spring(), spring(), spring()];
      const land = [spring(), spring(), spring()];
      const was = S.signs.map((s) => s.st);
      const falling = [false, false, false];
      const deal = spring();
      const squash = spring();
      const ring = spring();
      const V = { t: 0, tail: 0, round: S.round, held: -1, px: 0, sink: 0, x: 0, y: 0, vy: 0, rot: 0, spin: 1, net: 'Base' as Net, name: 0 };
      const MOO = { hop: 11, gain: 0.45, shadow: null, still: rm };
      let g = S.geo();
      const fit = () => {
         const w = scene.clientWidth || 320;
         const h = scene.clientHeight || 330;
         const d = window.devicePixelRatio || 1;
         if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
            canvas.width = Math.round(w * d);
            canvas.height = Math.round(h * d);
            fs = 0;
         }
         S.setSize(w, h);
         return { w, h, d };
      };
      const cover = (pen: CanvasRenderingContext2D, im: HTMLImageElement, w: number, h: number, fy: number) => {
         const k = Math.max(w / im.naturalWidth, h / im.naturalHeight);
         const iw = im.naturalWidth * k;
         const ih = im.naturalHeight * k;
         pen.drawImage(im, (w - iw) / 2, (h - ih) * fy, iw, ih);
      };
      const baskH = () => (imgReady(bask) ? (g.bw * bask.naturalHeight) / bask.naturalWidth : g.bw * 0.66);
      // the part that never moves: painted once per size, then one copy per frame
      const paintBack = (pen: CanvasRenderingContext2D, w: number, h: number, once: boolean) => {
         pen.fillStyle = '#e9e0f7';
         pen.fillRect(0, 0, w, h);
         if (imgReady(bg)) cover(pen, bg, w, h, 0.35);
         pen.fillStyle = 'rgba(255,255,255,.12)';
         pen.fillRect(0, 0, w, h);
         if (once) {
            // morning sun from the left, corners a little darker, and the basket's shadow on the grass
            glow(pen, w * 0.1, 0, w * 0.7, '255,250,230', 0.3);
            vignette(pen, w, h, '44,40,70', 0.13);
            pen.save();
            pen.translate(g.bx + 6, g.rimY - 14 + baskH() - 5);
            pen.scale(1, 0.2);
            glow(pen, 0, 0, g.bw * 0.56, '38,44,12', 0.62);
            pen.restore();
         }
         // shelf
         const sy = g.shelfY;
         pen.fillStyle = 'rgba(40,25,10,.25)';
         pen.fillRect(10, sy + 4, w - 20, 8);
         const wg = pen.createLinearGradient(0, sy, 0, sy + 12);
         wg.addColorStop(0, '#c58a4a');
         wg.addColorStop(1, '#8a5a2b');
         pen.fillStyle = wg;
         pen.beginPath();
         pen.rect(6, sy, w - 12, 10);
         pen.fill();
         pen.fillStyle = '#6d4421';
         pen.fillRect(16, sy + 10, 8, 18);
         pen.fillRect(w - 24, sy + 10, 8, 18);
      };
      /** Move the picture-only state on by dt. Reads the sim, never writes it. */
      const feel = (dt: number) => {
         V.t += dt;
         let held = -1;
         for (let i = 0; i < 3; i++) {
            const s = S.signs[i];
            if (s.held) held = i;
            if (s.st !== was[i]) {
               if (s.st === 'gone') {
                  // caught: it sinks behind the front of the basket, leaves and a few sparks come up
                  V.sink = SINK;
                  V.x = s.x;
                  V.y = s.y;
                  V.vy = Math.min(s.vy, 230);
                  V.rot = s.rot;
                  V.spin = s.x < g.bx ? 1 : -1;
                  V.net = s.net;
                  V.name = S.round;
                  squash.v -= 2.6;
                  moo.hopT = 0;
                  bits.burst(BIT.leaf, TINT.leaf, g.bx, g.rimY + 10, 8, -Math.PI / 2, 0.8, 250, 0.95, 6, g.bw * 0.36);
                  bits.burst(BIT.spark, TINT.gold, g.bx, g.rimY + 6, 8, -Math.PI / 2, 0.9, 270, 0.75, 7, g.bw * 0.3);
                  bits.burst(BIT.dust, TINT.tan, g.bx - g.bw * 0.36, g.h - 11, 5, Math.PI, 0.6, 95, 0.55, 5, 9);
                  bits.burst(BIT.dust, TINT.tan, g.bx + g.bw * 0.36, g.h - 11, 5, 0, 0.6, 95, 0.55, 5, 9);
               } else if (s.st === 'out') {
                  // it bounced off: a soft puff at the rim
                  squash.v -= 1.5;
                  bits.burst(BIT.puff, TINT.white, s.x, g.rimY + 10, 8, -Math.PI / 2, 1.4, 90, 0.55, 6, g.sw * 0.45);
               } else if (s.st === 'shelf' && was[i] === 'back') {
                  land[i].v -= 2.2;
                  bits.burst(BIT.dust, TINT.white, s.x, g.shelfY - 1, 5, -Math.PI / 2, 1.5, 46, 0.4, 3.5, g.sw * 0.45);
               }
               was[i] = s.st;
            }
            // back from a bounce: it lands on the shelf
            if (falling[i] && !s.drop) land[i].v -= 2.2;
            falling[i] = s.drop > 0;
            springTo(lift[i], s.held ? 1 : 0, 380, 24, dt);
            springTo(land[i], 0, 320, 16, dt);
         }
         // the held name swings with the finger's speed
         let swing = 0;
         if (held >= 0) {
            const x = S.signs[held].x;
            if (held === V.held && dt > 0) swing = clamp(((x - V.px) / dt) * 0.0006, -0.24, 0.24);
            V.px = x;
         }
         V.held = held;
         for (let i = 0; i < 3; i++) springTo(tilt[i], i === held ? swing : 0, 160, 13, dt);
         // the names were laid out again: all three drop in together
         if (S.round !== V.round) {
            V.round = S.round;
            deal.x = -0.14;
            deal.v = 0;
         }
         springTo(deal, 0, 240, 17, dt);
         const over = S.overBasket();
         springTo(squash, over ? 0.035 : 0, 260, 14, dt);
         springTo(ring, over ? 1 : 0, 420, 30, dt);
         // she leans toward the name in the finger, whichever it is
         stepActor(moo, S.mood, held >= 0 ? clamp((S.signs[held].x - g.bx) / g.w, -1, 1) * 0.2 : 0, dt);
         bits.step(dt);
         if (V.sink > 0) {
            V.sink -= dt;
            V.y += V.vy * dt;
            V.rot += V.spin * 1.5 * dt;
         }
      };
      /** Everything at rest: the loop is stopping (3 of 3), or the tab came back after it stopped. */
      const settle = () => {
         bits.clear();
         restActor(moo, S.mood);
         MOO.still = true;
         for (let i = 0; i < 3; i++) lift[i].x = lift[i].v = tilt[i].x = tilt[i].v = land[i].x = land[i].v = 0;
         deal.x = deal.v = squash.x = squash.v = ring.x = ring.v = 0;
         V.sink = 0;
         V.tail = TAIL;
      };
      const sign = (s: Sign) => {
         if (!ctx) return;
         const i = s.slot;
         ctx.save();
         ctx.globalAlpha = s.a;
         if (rm) {
            ctx.translate(s.x, s.y);
            ctx.rotate(s.rot);
            if (s.held) ctx.scale(1.06, 1.06);
         } else {
            // lift / tilt / land belong to place i; the slow bob and deal are one number for all three
            const up = s.st === 'shelf' && !s.held && !s.drop ? 1.1 + 1.1 * Math.sin(V.t * 2) : 0;
            const k = 1 + 0.07 * lift[i].x + deal.x;
            const q = land[i].x;
            if (lift[i].x > 0.02) {
               // its shadow, further away the higher it is held
               const o = lift[i].x;
               ctx.save();
               ctx.translate(s.x + 5 * o, s.y + 13 * o);
               ctx.rotate(s.rot + tilt[i].x);
               ctx.fillStyle = 'rgba(40,24,12,.2)';
               ctx.beginPath();
               if (ctx.roundRect) ctx.roundRect(-g.sw / 2, -SH / 2, g.sw, SH, 11);
               else ctx.rect(-g.sw / 2, -SH / 2, g.sw, SH);
               ctx.fill();
               ctx.restore();
            }
            // it stands on its lower edge: squash and settle from there
            ctx.translate(s.x, s.y - up + SH / 2);
            ctx.scale(k * (1 - q * 0.5), k * (1 + q));
            ctx.translate(0, -SH / 2);
            ctx.rotate(s.rot + tilt[i].x);
         }
         drawCoinCard(ctx, { app, net: s.net, round: S.round, w: g.sw, h: SH, fs, r: 9, mark: S.marks[s.net] });
         ctx.restore();
      };
      function draw() {
         if (!ctx) return;
         const { w, h, d } = fit();
         ctx.setTransform(d, 0, 0, d, 0, 0);
         g = S.geo();
         if (!fs) fs = fitCoinFont(ctx, app, g.sw);
         back.draw(ctx, w, h, d, (imgReady(bg) ? 1 : 0) + (imgReady(bask) ? 2 : 0), paintBack);
         if (!rm) drawMotes(ctx, w, h, V.t, 7, '#fffbe6', 0.75);
         // Moodeng behind, basket in front of her paws
         const mi = MOOD[rm ? S.mood : moo.shown];
         const bw = g.bw;
         const bh = baskH();
         if (imgReady(mi)) drawActor(ctx, mi, g.bx, g.rimY + bw * 0.42, bw * 1.05, moo, MOO);
         const by = g.rimY - 14;
         const sq = rm ? 0 : squash.x;
         ctx.save();
         if (sq) {
            // soft wicker: it gives from the ground up
            ctx.translate(g.bx, by + bh);
            ctx.scale(1 - sq * 0.6, 1 + sq);
            ctx.translate(-g.bx, -by - bh);
         }
         if (imgReady(bask)) ctx.drawImage(bask, g.bx - bw / 2, by, bw, bh);
         else {
            ctx.fillStyle = '#b07a3c';
            ctx.beginPath();
            ctx.ellipse(g.bx, by + bh / 2, bw / 2, bh / 2, 0, 0, 7);
            ctx.fill();
         }
         if (!rm && V.sink > 0) {
            // the caught name goes down inside: hidden by the front of the basket, not drawn over it
            const my = by + bh * 0.3;
            ctx.save();
            ctx.beginPath();
            ctx.rect(g.bx - bw, by - 200, bw * 2, my - by + 200);
            ctx.moveTo(g.bx + bw * 0.44, my);
            ctx.ellipse(g.bx, my, bw * 0.44, bh * 0.27, 0, 0, Math.PI);
            ctx.clip();
            ctx.translate(V.x, V.y);
            ctx.rotate(V.rot);
            const k = 0.9 + 0.1 * (V.sink / SINK);
            ctx.scale(k, k);
            drawCoinCard(ctx, { app, net: V.net, round: V.name, w: g.sw, h: SH, fs, r: 9 });
            ctx.restore();
         }
         // letting go here drops it in: the same gold ring for any name, so it gives nothing away
         const o = rm ? (S.overBasket() ? 1 : 0) : clamp(ring.x, 0, 1);
         if (o > 0.02) {
            ctx.globalAlpha = o;
            ctx.strokeStyle = '#ffce1b';
            ctx.lineWidth = rm ? 4 : 4 + Math.sin(V.t * 6);
            ctx.beginPath();
            ctx.ellipse(g.bx, g.rimY + bh * 0.06, bw * 0.48, bh * 0.2, 0, 0, 7);
            ctx.stroke();
            ctx.globalAlpha = 1;
         }
         ctx.restore();
         for (const s of S.signs) if (s.st !== 'gone' && !s.held) sign(s);
         for (const s of S.signs) if (s.held) sign(s);
         if (!rm) bits.draw(ctx);
         if (!S.touched && !S.won) {
            // how to play: a finger goes from each name in turn to the basket, never only from one
            const s = S.signs[Math.floor(S.t / 1.6) % 3];
            if (s) {
               const t = (S.t % 1.6) / 1.6;
               ctx.globalAlpha = 0.9 * Math.min(1, 2.5 * (1 - t));
               ctx.fillStyle = '#fff';
               ctx.beginPath();
               ctx.arc(s.x + (g.bx - s.x) * t, s.y + (g.rimY - s.y) * t, 10, 0, 7);
               ctx.fill();
               ctx.globalAlpha = 1;
            }
         }
      }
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
            S.step(dt);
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
      // the hint dot moves before the first touch, so the loop runs from the start
      run();
      const onVis = () => {
         if (document.hidden) return;
         if (S.won && !rm && V.tail < TAIL) {
            // the tab was hidden while the last leaves fell: show the scene at rest
            settle();
            draw();
         } else run();
      };
      document.addEventListener('visibilitychange', onVis);
      const pos = (e: PointerEvent) => {
         const r = canvas.getBoundingClientRect();
         return [e.clientX - r.left, e.clientY - r.top];
      };
      let pid: number | null = null;
      let from = [0, 0];
      const down = (e: PointerEvent) => {
         if (S.won) return answerTap();
         e.preventDefault();
         scene.focus({ preventScroll: true });
         run();
         const [x, y] = pos(e);
         if (!S.grab(x, y)) {
            // touched empty space, or while a name still falls: say again what to do, and point at the easier way
            answerTap();
            return;
         }
         pid = e.pointerId;
         from = [x, y];
         try {
            canvas.setPointerCapture(e.pointerId);
         } catch {
            // fine
         }
      };
      const move = (e: PointerEvent) => {
         if (pid !== e.pointerId) return;
         const [x, y] = pos(e);
         S.dragTo(x, y);
      };
      const up = (e: PointerEvent) => {
         if (pid !== e.pointerId) return;
         pid = null;
         const [x, y] = pos(e);
         // put down where it was picked up: a tap on the name, not a drag
         if (e.type === 'pointerup' && Math.hypot(x - from[0], y - from[1]) < TAP_MOVE) answerTap();
         S.release(e.type !== 'pointerup');
      };
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('pointercancel', up);
      canvas.addEventListener('lostpointercapture', up);
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw()) : null;
      ro?.observe(canvas);
      draw();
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

   return (
      <BaseCard
         kick={kick ?? c.beforePayBack}
         copy={c}
         className={`bl-ga ${tapMode ? 'rm' : ''} ${confirm ? 'confirm' : ''}`}
         footer={
            <GameFooter
               copy={c}
               done={unlocked ? { label: doneLabel ?? c.showMyAddress, onClick: onDone } : null}
               nudge={strays}
               onTap={
                  tapMode || confirm
                     ? null
                     : () => {
                          rec.tapVersion();
                          setTapMode(true);
                          setTapRound(S.caught);
                          setSay({ t: c.basketTapHow, k: '' });
                       }
               }
            />
         }
      >
         <div ref={sc} className="bl-sc pg" tabIndex={0} role="group" aria-label={c.basketAria}>
            {tapMode ? null : <canvas ref={cv} />}
            <div className="bl-stars">
               {[0, 1, 2].map((i) => (
                  <i key={i} className={i < caught ? 'on' : ''} />
               ))}
            </div>
            {tapMode && !confirm ? (
               <div className="bl-rows">
                  <Picker
                     pickKey="garm"
                     round={tapRound}
                     cols={1}
                     cls="row"
                     items={coinItems(app, tapRound)}
                     onRight={() => {
                        if (caught < 2) pop();
                        S.tapCatch();
                        handle();
                        setTimeout(() => setTapRound((r) => r + 1), 600);
                     }}
                     onWrong={(it) => {
                        S.tapWrong(it.id as Net);
                        rec.wrong(it.id, 'tap');
                        pop('bad');
                        setSay({ t: wrongCoinText(c, app, it.id as Net), k: 'bad' });
                     }}
                  />
               </div>
            ) : null}
            <Yay word={yay.w} n={yay.n} />
         </div>
         <p className={`bl-cs ${say.k}`} aria-live="polite" ref={sayRef}>
            {say.t}
         </p>
         {confirm ? (
            <div className="bl-slw">
               <Slider
                  copy={c}
                  onDone={() => {
                     setSay({ t: c.alwaysBase, k: 'good' });
                     setYay((y) => ({ w: 'BASE!', n: y.n + 1 }));
                     buzz([18, 40, 18]);
                     pop('win');
                     setUnlocked(true);
                  }}
               />
            </div>
         ) : null}
      </BaseCard>
   );
}
