// Game A, push the BASE sign into Moodeng's big basket (before the first repayment shows the pay-to address).
// 3 BASE catches, then slide to confirm. The physics is sims/basketSim.ts; this shell draws and reads pointers.

import { useEffect, useRef, useState } from 'react';

import { ASSET, type BaseApp, NET, type Net, wrongNets } from '@/views/baseLessons/networks';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { type Basket, createBasket, SH, SW } from '@/views/baseLessons/sims/basketSim';
import { buzz, pop, tone } from '@/views/baseLessons/sound';
import { BaseCard, canvasImg, imgReady, Picker, signItems, Slider, useBaseCopy, useReducedMotion, Yay } from '@/views/baseLessons/ui';

function signBoard(ctx: CanvasRenderingContext2D, net: Net, x: number, y: number, w: number, h: number, rot: number, alpha: number) {
   const t = net.toUpperCase();
   ctx.save();
   ctx.globalAlpha = alpha;
   ctx.translate(x, y);
   ctx.rotate(rot || 0);
   ctx.fillStyle = 'rgba(30,20,50,.28)';
   ctx.beginPath();
   ctx.roundRect(-w / 2 + 1, -h / 2 + 3, w, h, 8);
   ctx.fill();
   ctx.fillStyle = NET[net].c;
   ctx.beginPath();
   ctx.roundRect(-w / 2, -h / 2, w, h, 8);
   ctx.fill();
   ctx.lineWidth = 2.5;
   ctx.strokeStyle = '#fff';
   ctx.stroke();
   const fs = net === 'Base' ? 17 : 12;
   ctx.font = `900 ${fs}px -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif`;
   const mw = ctx.measureText(t).width;
   const mx = w - 12;
   if (mw > mx) ctx.scale(mx / mw, 1);
   ctx.fillStyle = '#fff';
   ctx.textAlign = 'center';
   ctx.textBaseline = 'middle';
   ctx.fillText(t, 0, 1);
   ctx.restore();
}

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
   const rmPref = useReducedMotion();
   const [tapMode, setTapMode] = useState(rmPref);
   const [say, setSay] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: rmPref ? c.basketTapHow : c.basketHow, k: '' });
   const [caught, setCaught] = useState(0);
   const [confirm, setConfirm] = useState(false);
   const [unlocked, setUnlocked] = useState(false);
   const [yay, setYay] = useState({ w: '', n: 0 });
   const [tapRound, setTapRound] = useState(0);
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
            setSay({ t: c.notNetLost(e.net), k: 'bad' });
         } else if (e.type === 'miss') setSay({ t: c.missedTryAgain, k: '' });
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
      const fit = () => {
         const w = scene.clientWidth || 320;
         const h = scene.clientHeight || 330;
         const d = window.devicePixelRatio || 1;
         if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
            canvas.width = Math.round(w * d);
            canvas.height = Math.round(h * d);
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
         ctx.fillStyle = '#e9e0f7';
         ctx.fillRect(0, 0, w, h);
         if (imgReady(bg)) cover(bg, w, h, 0.35);
         ctx.fillStyle = 'rgba(255,255,255,.12)';
         ctx.fillRect(0, 0, w, h);
         // shelf
         const sy = g.shelfY;
         ctx.fillStyle = 'rgba(40,25,10,.25)';
         ctx.fillRect(10, sy + 4, g.shelfEnd - 6, 8);
         const wg = ctx.createLinearGradient(0, sy, 0, sy + 12);
         wg.addColorStop(0, '#c58a4a');
         wg.addColorStop(1, '#8a5a2b');
         ctx.fillStyle = wg;
         ctx.beginPath();
         ctx.roundRect(6, sy, g.shelfEnd - 4, 12, 3);
         ctx.fill();
         ctx.fillStyle = '#6d4421';
         ctx.fillRect(14, sy + 12, 8, 22);
         ctx.fillRect(g.shelfEnd - 30, sy + 12, 8, 22);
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
         for (const s of S.signs) if (s.st !== 'gone' && !s.held) signBoard(ctx, s.net, s.x, s.y, SW, SH, s.rot, s.a);
         for (const s of S.signs) if (s.held) signBoard(ctx, s.net, s.x, s.y - 2, SW * 1.06, SH * 1.06, 0, 1);
         if (!S.touched && !S.won) {
            const s = S.signs.find((s) => s.st === 'shelf');
            if (s) {
               const t = (S.t % 1.6) / 1.6;
               ctx.globalAlpha = 0.85 * (1 - t);
               ctx.fillStyle = '#fff';
               ctx.beginPath();
               ctx.arc(s.x - 10 + t * 50, s.y + SH / 2 + 18, 9, 0, 7);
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
         if (!S.grab(x, y, performance.now())) return;
         pid = e.pointerId;
         try {
            canvas.setPointerCapture(e.pointerId);
         } catch {
            // fine
         }
      };
      const move = (e: PointerEvent) => {
         if (pid !== e.pointerId) return;
         S.dragTo(pos(e)[0], performance.now());
         if (!S.isDragging()) pid = null;
      };
      const up = (e: PointerEvent) => {
         if (pid !== e.pointerId) return;
         pid = null;
         S.release(performance.now());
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

   useEffect(() => {
      if (rmPref) rec.tapVersion();
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   return (
      <BaseCard
         kick={kick ?? c.beforePayBack}
         copy={c}
         className={`bl-ga ${tapMode ? 'rm' : ''} ${confirm ? 'confirm' : ''}`}
         footer={
            <button type="button" className="bl-main" disabled={!unlocked} onClick={onDone}>
               {doneLabel ?? c.showMyAddress}
            </button>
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
               <div className="bl-rmbox">
                  <Picker
                     pickKey="garm"
                     round={tapRound}
                     items={signItems(['Base', ...wrongNets(app)])}
                     onRight={() => {
                        if (caught < 2) pop();
                        S.tapCatch();
                        handle();
                        setTimeout(() => setTapRound((r) => r + 1), 350);
                     }}
                     onWrong={(it) => {
                        S.tapWrong(it.id as Net);
                        rec.wrong(it.id, 'tap');
                        pop('bad');
                        setSay({ t: c.notNetLost(it.id), k: 'bad' });
                     }}
                  />
               </div>
            ) : null}
            <Yay word={yay.w} n={yay.n} />
         </div>
         <div className="bl-pbc">
            <p className={`bl-cs ${say.k}`} aria-live="polite">
               {say.t}
            </p>
            {!tapMode && !confirm ? (
               <button
                  type="button"
                  className="bl-tv"
                  onClick={() => {
                     rec.tapVersion();
                     setTapMode(true);
                     setSay({ t: c.basketTapHow, k: '' });
                  }}
               >
                  {c.tapVersion}
               </button>
            ) : null}
         </div>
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
