// Aim the coin (stored kind: 'pinball', which it replaced on 2026-12-23): before the first cash-out and the first
// repayment. Drag from the coin toward a name, let go, and the coin flies exactly there. The rules are
// sims/aimSim.ts; this shell draws them, reads pointers and keys, pauses on a hidden tab, and offers the tap version.

import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import { drawCoinCard, fitCoinFont } from '@/views/baseLessons/coinCard';
import { ASSET, type BaseApp, coinLabel, type Net } from '@/views/baseLessons/networks';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { type Aim, AIM, aimLayout, createAim } from '@/views/baseLessons/sims/aimSim';
import { buzz, pop, tone } from '@/views/baseLessons/sound';
import { BaseCard, canvasImg, coinItems, GameFooter, imgReady, Picker, useBaseCopy, useReducedMotion, wrongCoinText, Yay } from '@/views/baseLessons/ui';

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
   const [strays, setStrays] = useState(0);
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
         else if (e.type === 'nolock') setSay({ t: c.aimNoLock, k: '' });
         else if (e.type === 'stray') {
            setSay({ t: c.aimStart, k: '' });
            setStrays((n) => n + 1);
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
      const size = () => {
         L = make();
         setHeight(L.h);
         const d = window.devicePixelRatio || 1;
         canvas.width = Math.round(L.w * d);
         canvas.height = Math.round(L.h * d);
         ctx.setTransform(d, 0, 0, d, 0, 0);
         fs = fitCoinFont(ctx, app, L.cards[0].w);
      };
      const dots = (x1: number, y1: number, alpha: number) => {
         const dx = x1 - L.ball.x;
         const dy = y1 - L.ball.y;
         const n = Math.floor(Math.hypot(dx, dy) / 15);
         ctx.fillStyle = '#fff';
         ctx.globalAlpha = alpha;
         for (let i = 2; i <= n; i++) {
            ctx.beginPath();
            ctx.arc(L.ball.x + (dx * i) / n, L.ball.y + (dy * i) / n, 3.5, 0, 7);
            ctx.fill();
         }
         ctx.globalAlpha = 1;
      };
      function draw() {
         if (!ctx) return;
         const B = L.ball;
         ctx.fillStyle = '#3a2d63';
         ctx.fillRect(0, 0, L.w, L.h);
         if (imgReady(bg)) {
            const k = Math.max(L.w / bg.naturalWidth, L.h / bg.naturalHeight);
            ctx.drawImage(bg, (L.w - bg.naturalWidth * k) / 2, (L.h - bg.naturalHeight * k) / 2, bg.naturalWidth * k, bg.naturalHeight * k);
         }
         ctx.fillStyle = 'rgba(30,20,60,.28)';
         ctx.fillRect(0, 0, L.w, L.h);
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
            const lit = line?.lock === i;
            const e = S.shake?.net === net ? S.shake.t / 0.35 : 1;
            ctx.save();
            ctx.translate(card.cx + (e < 1 && !rm ? Math.sin(e * Math.PI * 4) * 6 * (1 - e) : 0), card.cy);
            if (lit) ctx.scale(1.04, 1.04);
            drawCoinCard(ctx, { app, net, round: S.round, w: card.w, h: card.h, fs, r: 12, mark: S.marks[net], lit, icon: true });
            ctx.restore();
         });
         const mi = MOOD[S.mood];
         if (imgReady(mi)) ctx.drawImage(mi, 10, L.h - 72, (64 * mi.naturalWidth) / mi.naturalHeight, 64);
         if (S.state !== 'ready' && S.state !== 'fly') return;
         let x = B.x;
         let y = B.y;
         if (S.fly) {
            const q = 1 - (1 - S.fly.p) ** 2;
            x += (L.cards[S.fly.i].cx - B.x) * q;
            y += (L.cards[S.fly.i].cy - B.y) * q;
         } else {
            ctx.strokeStyle = 'rgba(255,255,255,.55)';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 5]);
            ctx.beginPath();
            ctx.arc(B.x, B.y, 30, 0, 7);
            ctx.stroke();
            ctx.setLineDash([]);
         }
         if (imgReady(coin)) ctx.drawImage(coin, x - 20, y - 20, 40, 40);
         else {
            ctx.fillStyle = '#2775ca';
            ctx.beginPath();
            ctx.arc(x, y, B.r, 0, 7);
            ctx.fill();
         }
      }
      // runs only while playing and visible; stops on win, unmount or hidden tab
      const frame = (now: number) => {
         if (!running) return;
         if (document.hidden) {
            running = false;
            return;
         }
         const dt = Math.min(0.05, (now - last) / 1000);
         last = now;
         S.step(rm && S.fly ? AIM.FLY : dt);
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
      runRef.current = run;
      const onVis = () => {
         if (!document.hidden) run();
      };
      document.addEventListener('visibilitychange', onVis);
      const pos = (e: PointerEvent) => {
         const r = canvas.getBoundingClientRect();
         return { x: ((e.clientX - r.left) * L.w) / (r.width || L.w), y: ((e.clientY - r.top) * L.h) / (r.height || L.h) };
      };
      let pid: number | null = null;
      const down = (e: PointerEvent) => {
         if (pid !== null || S.won) return;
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
               nudge={strays >= 2}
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
         <p className={`bl-cs ${say.k}`} aria-live="polite">
            {say.t}
         </p>
      </BaseCard>
   );
}
