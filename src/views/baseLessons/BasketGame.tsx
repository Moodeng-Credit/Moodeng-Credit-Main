// Basket (before every repayment shows the pay-to address): drag the Base name into Moodeng's big basket.
// 3 catches, then slide to confirm. The physics is sims/basketSim.ts; this shell draws and reads pointers.

import { useEffect, useRef, useState } from 'react';

import { drawCoinCard, fitCoinFont } from '@/views/baseLessons/coinCard';
import { ASSET, type BaseApp, type Net } from '@/views/baseLessons/networks';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { type Basket, createBasket, SH, type Sign } from '@/views/baseLessons/sims/basketSim';
import { buzz, pop, tone } from '@/views/baseLessons/sound';
import { BaseCard, canvasImg, coinItems, GameFooter, imgReady, Picker, Slider, useBaseCopy, wrongCoinText, Yay } from '@/views/baseLessons/ui';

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
   const [tapMode, setTapMode] = useState(false);
   const [say, setSay] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: c.basketHow, k: '' });
   const [caught, setCaught] = useState(0);
   const [confirm, setConfirm] = useState(false);
   const [unlocked, setUnlocked] = useState(false);
   const [yay, setYay] = useState({ w: '', n: 0 });
   const [tapRound, setTapRound] = useState(0);
   const [strays, setStrays] = useState(0);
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
      const cover = (im: HTMLImageElement, w: number, h: number, fy: number) => {
         const k = Math.max(w / im.naturalWidth, h / im.naturalHeight);
         const iw = im.naturalWidth * k;
         const ih = im.naturalHeight * k;
         ctx.drawImage(im, (w - iw) / 2, (h - ih) * fy, iw, ih);
      };
      function draw() {
         if (!ctx) return;
         const { w, h, d } = fit();
         ctx.setTransform(d, 0, 0, d, 0, 0);
         const g = S.geo();
         if (!fs) fs = fitCoinFont(ctx, app, g.sw);
         ctx.fillStyle = '#e9e0f7';
         ctx.fillRect(0, 0, w, h);
         if (imgReady(bg)) cover(bg, w, h, 0.35);
         ctx.fillStyle = 'rgba(255,255,255,.12)';
         ctx.fillRect(0, 0, w, h);
         // shelf
         const sy = g.shelfY;
         ctx.fillStyle = 'rgba(40,25,10,.25)';
         ctx.fillRect(10, sy + 4, w - 20, 8);
         const wg = ctx.createLinearGradient(0, sy, 0, sy + 12);
         wg.addColorStop(0, '#c58a4a');
         wg.addColorStop(1, '#8a5a2b');
         ctx.fillStyle = wg;
         ctx.beginPath();
         ctx.rect(6, sy, w - 12, 10);
         ctx.fill();
         ctx.fillStyle = '#6d4421';
         ctx.fillRect(16, sy + 10, 8, 18);
         ctx.fillRect(w - 24, sy + 10, 8, 18);
         // Moodeng behind, basket in front of her paws
         const mi = MOOD[S.mood];
         const bw = g.bw;
         const bh = imgReady(bask) ? (bw * bask.naturalHeight) / bask.naturalWidth : bw * 0.66;
         if (imgReady(mi)) {
            const mh = bw * 1.05;
            const mw = (mh * mi.naturalWidth) / mi.naturalHeight;
            const hop = S.mood === 'cheer' ? Math.abs(Math.sin(S.t * 9)) * 8 : 0;
            ctx.drawImage(mi, g.bx - mw / 2, g.rimY - mh * 0.6 - hop, mw, mh);
         }
         const by = g.rimY - 14;
         if (imgReady(bask)) ctx.drawImage(bask, g.bx - bw / 2, by, bw, bh);
         else {
            ctx.fillStyle = '#b07a3c';
            ctx.beginPath();
            ctx.ellipse(g.bx, by + bh / 2, bw / 2, bh / 2, 0, 0, 7);
            ctx.fill();
         }
         // letting go here drops it in: the same gold ring for any name, so it gives nothing away
         if (S.overBasket()) {
            ctx.strokeStyle = '#ffce1b';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.ellipse(g.bx, g.rimY + bh * 0.06, bw * 0.48, bh * 0.2, 0, 0, 7);
            ctx.stroke();
         }
         const sign = (s: Sign) => {
            ctx.save();
            ctx.globalAlpha = s.a;
            ctx.translate(s.x, s.y);
            ctx.rotate(s.rot);
            if (s.held) ctx.scale(1.06, 1.06);
            drawCoinCard(ctx, { app, net: s.net, round: S.round, w: g.sw, h: SH, fs, r: 9, mark: S.marks[s.net] });
            ctx.restore();
         };
         for (const s of S.signs) if (s.st !== 'gone' && !s.held) sign(s);
         for (const s of S.signs) if (s.held) sign(s);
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
         S.step(dt);
         handle();
         draw();
         if (S.won) {
            running = false;
            return;
         }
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
         if (!document.hidden) run();
      };
      document.addEventListener('visibilitychange', onVis);
      const pos = (e: PointerEvent) => {
         const r = canvas.getBoundingClientRect();
         return [e.clientX - r.left, e.clientY - r.top];
      };
      let pid: number | null = null;
      const down = (e: PointerEvent) => {
         if (S.won) return;
         e.preventDefault();
         scene.focus({ preventScroll: true });
         run();
         const [x, y] = pos(e);
         if (!S.grab(x, y)) {
            // touched empty space, often to scroll: the second time, point at the easier way
            if (y > S.geo().shelfY + 12) setStrays((n) => n + 1);
            return;
         }
         pid = e.pointerId;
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
               nudge={strays >= 2}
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
         <p className={`bl-cs ${say.k}`} aria-live="polite">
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
