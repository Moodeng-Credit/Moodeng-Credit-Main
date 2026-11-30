// Coin toss, for fun only (Play list). Not part of the loan application. Hold the coin, let go, land it in the
// BASE jeep's window as the jeeps drive past. Physics: sims/tossSim.ts.

import { useEffect, useRef, useState } from 'react';

import { ASSET, type BaseApp, jeepDataUrl, type Net, wrongNets } from '@/views/baseLessons/networks';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { createToss, FLY, type Toss, TOL } from '@/views/baseLessons/sims/tossSim';
import { buzz, pop, tone } from '@/views/baseLessons/sound';
import { BaseCard, canvasImg, imgReady, netItems, Picker, useBaseCopy, useReducedMotion } from '@/views/baseLessons/ui';

export default function CoinTossGame({ app, rec, onAgain }: { app: BaseApp | null; rec: BaseRecorder; onAgain: () => void }) {
   const c = useBaseCopy();
   const rmPref = useReducedMotion();
   const [tapMode, setTapMode] = useState(rmPref);
   const [fb, setFb] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: rmPref ? c.tapBaseJeep : c.tossHow, k: '' });
   const [won, setWon] = useState(false);
   const cv = useRef<HTMLCanvasElement>(null);
   const sc = useRef<HTMLDivElement>(null);
   const simRef = useRef<Toss | null>(null);
   if (!simRef.current) simRef.current = createToss({ app });
   const S = simRef.current;

   const win = () => {
      setWon(true);
      buzz([18, 40, 18]);
      pop('win');
      setFb({ t: c.yesOnlyBaseStops, k: 'good' });
   };
   const handle = () => {
      for (const e of S.drain()) {
         if (e.type === 'toss') tone('tick');
         else if (e.type === 'won') win();
         else if (e.type === 'wrong') {
            tone('low');
            buzz(60);
            rec.wrong(e.net, 'toss');
            setFb({ t: c.jeepIsLost(e.net), k: 'bad' });
         } else if (e.type === 'miss') setFb({ t: e.why === 'gap' ? c.tossGap : e.why === 'high' ? c.tossHigh : c.tossLow, k: '' });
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
      const street = canvasImg(ASSET('toss-street.jpg'), redraw);
      const coinI = canvasImg(ASSET('sprite-coin.webp'), redraw);
      const jeeps = new Map<Net, HTMLImageElement | null>();
      for (const n of S.jeeps) jeeps.set(n, canvasImg(jeepDataUrl(n), redraw));
      const fit = () => {
         const w = scene.clientWidth || 320;
         const h = scene.clientHeight || 214;
         const d = window.devicePixelRatio || 1;
         if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
            canvas.width = Math.round(w * d);
            canvas.height = Math.round(h * d);
         }
         S.setSize(w, h);
         return { w, h, d };
      };
      function draw() {
         if (!ctx) return;
         const { w, h, d } = fit();
         ctx.setTransform(d, 0, 0, d, 0, 0);
         const g = S.geo();
         ctx.fillStyle = '#cfe3ef';
         ctx.fillRect(0, 0, w, h);
         if (imgReady(street)) {
            const k = Math.max(w / street.naturalWidth, h / street.naturalHeight);
            const iw = street.naturalWidth * k;
            const ih = street.naturalHeight * k;
            ctx.drawImage(street, (w - iw) / 2, (h - ih) * 0.62, iw, ih);
         }
         const coin = S.coin;
         S.jeeps.forEach((n, i) => {
            const x = S.jx(i);
            const ji = jeeps.get(n) ?? null;
            const bounce = S.win && n === 'Base' ? Math.abs(Math.sin(S.t * 10)) * 3 : Math.abs(Math.sin(S.t * 8 + i)) * 1.2;
            if (imgReady(ji)) ctx.drawImage(ji, x, g.jy - bounce, g.jw, g.jh);
            if (coin && coin.inJeep === i && imgReady(coinI)) ctx.drawImage(coinI, x + g.jw * 0.38, g.winY - 9 - bounce, 18, 18);
         });
         // the coin in your hand, or in the air
         if (coin && coin.inJeep == null) {
            const k = Math.min(1, coin.t / FLY);
            const y0 = g.cy;
            const yt = g.cy - coin.p * (g.cy - 12);
            let y: number;
            let sz: number;
            if (!coin.fall || k < 1) {
               y = y0 + (yt - y0) * (1 - (1 - k) * (1 - k));
               sz = g.cs - (g.cs - 20) * k;
            } else {
               const f = (coin.t - FLY) / 0.55;
               y = yt + f * f * (g.h - yt + 30);
               sz = 22;
            }
            ctx.save();
            ctx.translate(g.cx, y);
            ctx.rotate(coin.t * 9);
            if (imgReady(coinI)) ctx.drawImage(coinI, -sz / 2, -sz / 2, sz, sz);
            ctx.restore();
         } else if (!S.done) {
            const sz = g.cs + (S.charging ? S.p * 6 : 0);
            ctx.beginPath();
            ctx.ellipse(g.cx, g.cy + g.cs * 0.5, g.cs * 0.45, 5, 0, 0, 7);
            ctx.fillStyle = 'rgba(0,0,0,.18)';
            ctx.fill();
            if (imgReady(coinI)) ctx.drawImage(coinI, g.cx - sz / 2, g.cy - sz / 2 - (S.charging ? 0 : Math.abs(Math.sin(S.t * 3)) * 4), sz, sz);
         }
         // power bar with the window zone marked
         if (!S.done) {
            const bh = Math.min(70, g.cy - g.jy - g.jh - 14);
            const bx = g.cx + g.cs * 0.5 + 22;
            const bt = g.cy + g.cs * 0.5 - bh;
            const wz = S.want();
            ctx.fillStyle = 'rgba(30,20,50,.55)';
            ctx.beginPath();
            ctx.roundRect(bx, bt, 14, bh, 6);
            ctx.fill();
            ctx.fillStyle = 'rgba(0,82,255,.9)';
            const z0 = bt + bh * (1 - Math.min(1, wz + TOL));
            const z1 = bt + bh * (1 - Math.max(0, wz - TOL));
            ctx.fillRect(bx + 1, z0, 12, z1 - z0);
            // a little jeep window next to the blue zone: "let go here"
            const iy = (z0 + z1) / 2;
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.roundRect(bx + 18, iy - 8, 22, 16, 3);
            ctx.fill();
            ctx.fillStyle = '#d9ecff';
            ctx.strokeStyle = '#3b2f4a';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.roundRect(bx + 20, iy - 6, 8, 12, 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.roundRect(bx + 30, iy - 6, 8, 12, 2);
            ctx.fill();
            ctx.stroke();
            if (S.charging || coin) {
               const pv = coin ? coin.p : S.p;
               ctx.fillStyle = '#ffce1b';
               ctx.fillRect(bx - 3, bt + bh * (1 - pv) - 2, 20, 4);
            }
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(255,255,255,.85)';
            ctx.beginPath();
            ctx.roundRect(bx, bt, 14, bh, 6);
            ctx.stroke();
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
         if (S.win && S.win.t > 3) {
            running = false;
            return;
         }
         raf = requestAnimationFrame(frame);
      };
      const run = () => {
         if (running) return;
         running = true;
         last = performance.now();
         raf = requestAnimationFrame(frame);
      };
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
         run();
         const g = S.geo();
         const [x, y] = pos(e);
         if (Math.hypot(x - g.cx, y - g.cy) > g.cs + 20) return;
         e.preventDefault();
         if (S.startCharge()) {
            pid = e.pointerId;
            try {
               canvas.setPointerCapture(pid);
            } catch {
               // fine
            }
         }
      };
      const up = (e: PointerEvent) => {
         if (e.pointerId !== pid) return;
         pid = null;
         if (e.type === 'pointercancel') {
            S.cancel();
            return;
         }
         S.toss();
         handle();
      };
      const keyDown = (e: KeyboardEvent) => {
         if (e.key === ' ' && !e.repeat) {
            e.preventDefault();
            run();
            S.startCharge();
         }
      };
      const keyUp = (e: KeyboardEvent) => {
         if (e.key === ' ') {
            S.toss();
            handle();
         }
      };
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('pointercancel', up);
      canvas.addEventListener('lostpointercapture', up);
      scene.addEventListener('keydown', keyDown);
      scene.addEventListener('keyup', keyUp);
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw()) : null;
      ro?.observe(canvas);
      draw();
      return () => {
         running = false;
         cancelAnimationFrame(raf);
         document.removeEventListener('visibilitychange', onVis);
         canvas.removeEventListener('pointerdown', down);
         canvas.removeEventListener('pointerup', up);
         canvas.removeEventListener('pointercancel', up);
         canvas.removeEventListener('lostpointercapture', up);
         scene.removeEventListener('keydown', keyDown);
         scene.removeEventListener('keyup', keyUp);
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
         kick={c.play}
         copy={c}
         className={`bl-lr ${tapMode ? 'rm' : ''} ${won ? 'won' : ''}`}
         footer={
            <button type="button" className="bl-main" disabled={!won} onClick={onAgain}>
               {c.playAgain}
            </button>
         }
      >
         <div className="bl-bd">
            <h1 className="bl-t">{c.tossTitle}</h1>
            <div ref={sc} className="bl-sc ts" tabIndex={0} role="group" aria-label={c.tossAria}>
               {tapMode ? (
                  won ? null : (
                     <div className="bl-tossopts">
                        <Picker
                           pickKey="lr"
                           items={netItems(['Base', ...wrongNets(app)])}
                           onRight={() => win()}
                           onWrong={(it) => {
                              rec.wrong(it.id, 'tap');
                              pop('bad');
                              setFb({ t: c.jeepIsLost(it.id), k: 'bad' });
                           }}
                        />
                     </div>
                  )
               ) : (
                  <canvas ref={cv} />
               )}
               {!tapMode && !won ? (
                  <button
                     type="button"
                     className="bl-tv over"
                     onClick={() => {
                        rec.tapVersion();
                        setTapMode(true);
                        setFb({ t: c.tapBaseJeep, k: '' });
                     }}
                  >
                     {c.tapVersion}
                  </button>
               ) : null}
            </div>
            <p className={`bl-fb ${fb.k}`} aria-live="polite">
               {fb.t}
            </p>
            <div className="bl-lost">{c.lost}</div>
         </div>
      </BaseCard>
   );
}
