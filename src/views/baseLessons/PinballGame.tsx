// Game B, pinball (before the first cash-out). The physics is sims/pinballSim.ts; this shell draws it, reads
// pointers (left half = left flipper, right half = right flipper, the plunger lane pulls down, two fingers work),
// keys, pauses on a hidden tab, and offers the tap version (automatic with reduced motion).

import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';

import { ASSET, type BaseApp, jeepDataUrl, type Net, wrongNets } from '@/views/baseLessons/networks';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { createPinball, FL, LANE_Y, type Pinball, R, SLINGS, TH, TW, type Wall, WALLS } from '@/views/baseLessons/sims/pinballSim';
import { buzz, pop, tone } from '@/views/baseLessons/sound';
import { BaseCard, canvasImg, imgReady, netItems, Picker, useBaseCopy, useReducedMotion, Yay } from '@/views/baseLessons/ui';

export default function PinballGame({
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
   const [say, setSay] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: c.pinballHow, k: '' });
   const [won, setWon] = useState(false);
   const [ready, setReady] = useState(true);
   const [yay, setYay] = useState({ w: '', n: 0 });
   const [taps, setTaps] = useState(0);
   const [holdLaunch, setHoldLaunch] = useState(false);
   const cv = useRef<HTMLCanvasElement>(null);
   const sc = useRef<HTMLDivElement>(null);
   const simRef = useRef<Pinball | null>(null);
   if (!simRef.current) simRef.current = createPinball({ app });
   const S = simRef.current;
   const hint = c.tap;

   const finishWin = () => {
      setWon(true);
      setSay({ t: c.alwaysBase, k: 'good' });
      buzz([18, 40, 18]);
      pop('win');
   };

   // events from the sim -> words, sound, buzz, recorder
   const handle = () => {
      for (const e of S.drain()) {
         if (e.type === 'bump') tone('bump');
         else if (e.type === 'launch') tone('tick');
         else if (e.type === 'wrong') {
            tone('low');
            buzz(60);
            rec.wrong(e.net, 'lane');
            setSay({ t: c.jeepIsLost(e.net), k: 'bad' });
         } else if (e.type === 'scored') {
            tone('lane');
            buzz(20);
            setYay((y) => ({ w: `${e.score} / 2`, n: y.n + 1 }));
            setSay({ t: c.pinballOneOfTwo, k: 'good' });
         } else if (e.type === 'won') {
            setYay((y) => ({ w: '2 / 2', n: y.n + 1 }));
            finishWin();
         } else if (e.type === 'drain') setSay({ t: c.drained, k: '' });
         else if (e.type === 'relaunch') setSay({ t: c.launchAgain, k: '' });
      }
      const r = S.state === 'ready';
      setReady((p) => (p === r ? p : r));
   };

   // ---- drawing (ported from the prototype) ----
   useEffect(() => {
      const canvas = cv.current;
      if (!canvas || tapMode) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      let raf = 0;
      let running = false;
      let last = 0;
      let scale = 1;
      let dpr = 1;
      const redraw = () => draw();
      const coin = canvasImg(ASSET('sprite-coin.webp'), redraw);
      const floor = canvasImg(ASSET('pb-table.jpg'), redraw);
      const MOOD = { hope: canvasImg(ASSET('m-hope.png'), redraw), cheer: canvasImg(ASSET('m-cheer.png'), redraw), oops: canvasImg(ASSET('m-oops.png'), redraw) };
      const jeeps = new Map<Net, HTMLImageElement | null>();
      for (const n of ['Base', ...wrongNets(app)] as Net[]) jeeps.set(n, canvasImg(jeepDataUrl(n), redraw));
      const size = () => {
         const w = canvas.clientWidth || TW;
         dpr = window.devicePixelRatio || 1;
         scale = w / TW;
         canvas.width = Math.round(w * dpr);
         canvas.height = Math.round(((w * TH) / TW) * dpr);
      };
      const rr = (x: number, y: number, w: number, h: number, r: number) => {
         ctx.beginPath();
         ctx.moveTo(x + r, y);
         ctx.arcTo(x + w, y, x + w, y + h, r);
         ctx.arcTo(x + w, y + h, x, y + h, r);
         ctx.arcTo(x, y + h, x, y, r);
         ctx.arcTo(x, y, x + w, y, r);
         ctx.closePath();
      };
      function draw() {
         if (!canvas || !ctx || !canvas.clientWidth) return;
         if (Math.abs(canvas.width - canvas.clientWidth * dpr) > 2) size();
         ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
         ctx.fillStyle = '#4a3d86';
         ctx.fillRect(0, 0, TW, TH);
         if (imgReady(floor)) ctx.drawImage(floor, 0, 0, TW, TH);
         ctx.fillStyle = 'rgba(30,20,60,.18)';
         ctx.fillRect(286, 150, 28, 270);
         // lanes: a jeep with its signboard and a lamp under it
         for (const l of S.lanes) {
            const w = l.x1 - l.x0;
            const cx = (l.x0 + l.x1) / 2;
            const base = l.net === 'Base';
            const g = ctx.createLinearGradient(0, 6, 0, 90);
            g.addColorStop(0, base ? 'rgba(0,82,255,.38)' : 'rgba(25,18,50,.5)');
            g.addColorStop(1, base ? 'rgba(0,82,255,.08)' : 'rgba(25,18,50,.12)');
            ctx.fillStyle = g;
            ctx.fillRect(l.x0, 6, w, 84);
            let up = 0;
            if ((S.state === 'scored' || S.state === 'done') && S.hitLane === l) up = Math.min(1, (1.2 - Math.max(0, S.timer)) / 0.9);
            const ji = jeeps.get(l.net) ?? null;
            const jw = Math.min(w - 8, base ? 84 : 62);
            const jh = jw * 0.75;
            ctx.save();
            ctx.beginPath();
            ctx.rect(l.x0, 6, w, 84);
            ctx.clip();
            if (imgReady(ji)) ctx.drawImage(ji, cx - jw / 2, 10 - up * 80, jw, jh);
            if ((up > 0 && S.state !== 'done') || (S.state === 'done' && S.hitLane === l)) {
               if (imgReady(coin)) ctx.drawImage(coin, cx - 9, 10 - up * 80 + jh * 0.42, 18, 18);
            }
            ctx.restore();
            const red = S.redT > 0 && S.red === l.net;
            const lit = base || red;
            const pulse = 0.5 + 0.5 * Math.sin(S.t * 5);
            ctx.beginPath();
            ctx.arc(cx, LANE_Y + 4, red ? 7 : 6, 0, 7);
            if (lit) {
               const lg = ctx.createRadialGradient(cx, LANE_Y + 4, 1, cx, LANE_Y + 4, red ? 18 : 16);
               const col = red ? '255,80,70' : '60,140,255';
               lg.addColorStop(0, `rgba(${col},.95)`);
               lg.addColorStop(0.45, `rgba(${col},${0.35 + 0.2 * pulse})`);
               lg.addColorStop(1, `rgba(${col},0)`);
               ctx.fillStyle = lg;
               ctx.fillRect(cx - 20, LANE_Y - 16, 40, 40);
               ctx.beginPath();
               ctx.arc(cx, LANE_Y + 4, 5, 0, 7);
               ctx.fillStyle = red ? '#ffd6d2' : '#d6e6ff';
               ctx.fill();
            } else {
               ctx.fillStyle = 'rgba(255,255,255,.25)';
               ctx.fill();
            }
         }
         // cabinet rim and walls
         ctx.lineCap = 'round';
         ctx.lineJoin = 'round';
         const wall = (w: Wall) => {
            ctx.beginPath();
            ctx.moveTo(w[0], w[1]);
            ctx.lineTo(w[2], w[3]);
            ctx.stroke();
         };
         const rim = [...WALLS.slice(0, 5), ...WALLS.slice(7, 20)];
         ctx.strokeStyle = '#241a3d';
         ctx.lineWidth = 8;
         rim.forEach(wall);
         ctx.strokeStyle = 'rgba(200,185,255,.55)';
         ctx.lineWidth = 2;
         rim.forEach(wall);
         ctx.strokeStyle = '#241a3d';
         ctx.lineWidth = 7;
         wall(WALLS[5]);
         wall(WALLS[6]);
         ctx.strokeStyle = 'rgba(200,185,255,.6)';
         ctx.lineWidth = 2;
         wall(WALLS[5]);
         wall(WALLS[6]);
         ctx.strokeStyle = '#241a3d';
         ctx.lineWidth = 7;
         S.posts.forEach(wall);
         ctx.strokeStyle = 'rgba(255,255,255,.6)';
         ctx.lineWidth = 2;
         S.posts.forEach(wall);
         // slingshots
         SLINGS.forEach(([a, b, cc]) => {
            const hot = S.slingT && S.t - S.slingT < 0.12 && Math.abs(S.slingAt[0] - a[0]) < 60;
            ctx.beginPath();
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
            ctx.lineTo(cc[0], cc[1]);
            ctx.closePath();
            ctx.fillStyle = hot ? '#ffe07a' : '#ff8fb4';
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#fff';
            ctx.stroke();
         });
         // bumpers: gold with a white ring, flash + squash on hit
         for (const k of S.bumpers) {
            const f = k.f / 0.22;
            const sq = 1 - 0.18 * f;
            ctx.save();
            ctx.translate(k.x, k.y);
            if (f > 0) {
               const an = Math.atan2(k.ny || 0, k.nx || 1);
               ctx.rotate(an);
               ctx.scale(sq, 1 / sq);
               ctx.rotate(-an);
               ctx.beginPath();
               ctx.arc(0, 0, k.r + 10 * f, 0, 7);
               ctx.fillStyle = `rgba(255,220,120,${0.45 * f})`;
               ctx.fill();
            }
            ctx.beginPath();
            ctx.arc(0, 3, k.r, 0, 7);
            ctx.fillStyle = 'rgba(20,10,40,.35)';
            ctx.fill();
            const bg = ctx.createRadialGradient(-6, -7, 2, 0, 0, k.r);
            bg.addColorStop(0, f ? '#fff6c4' : '#ffe38a');
            bg.addColorStop(1, f ? '#ffc21a' : '#e9a514');
            ctx.beginPath();
            ctx.arc(0, 0, k.r, 0, 7);
            ctx.fillStyle = bg;
            ctx.fill();
            ctx.lineWidth = 4;
            ctx.strokeStyle = '#fff';
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, 0, k.r * 0.42, 0, 7);
            ctx.fillStyle = '#fff8dd';
            ctx.fill();
            ctx.restore();
         }
         // flippers: thick, rounded, purple with a light edge
         for (const f of S.flippers) {
            const co = Math.cos(f.a);
            const si = Math.sin(f.a);
            const tx = f.px + FL * co;
            const ty = f.py + FL * si;
            const r0 = 10;
            const r1 = 6.5;
            ctx.beginPath();
            ctx.moveTo(f.px - si * r0, f.py + co * r0);
            ctx.lineTo(tx - si * r1, ty + co * r1);
            ctx.arc(tx, ty, r1, f.a + Math.PI / 2, f.a - Math.PI / 2, true);
            ctx.lineTo(f.px + si * r0, f.py - co * r0);
            ctx.arc(f.px, f.py, r0, f.a - Math.PI / 2, f.a + Math.PI / 2, true);
            ctx.closePath();
            ctx.fillStyle = '#6b55f7';
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = '#d9d0ff';
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(f.px, f.py, 3.5, 0, 7);
            ctx.fillStyle = '#fff';
            ctx.fill();
         }
         // first-time hints: tap zones fade after the first flip
         const ha = S.flipped ? Math.max(0, 1 - (S.t - S.flipped) / 0.6) : 1;
         if (ha > 0 && !S.won) {
            ctx.globalAlpha = ha * 0.9;
            ctx.font = "800 12px -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";
            ctx.fillStyle = '#fff';
            ctx.textAlign = 'center';
            ctx.fillText('◀ ' + hint, 40, 412);
            ctx.fillText(hint + ' ▶', 176, 412);
            ctx.globalAlpha = 1;
         }
         // plunger: head under the ball, spring below; pulling moves both down; power meter beside it
         const pull = S.state === 'ready' ? S.pull : 0;
         const hy = 392 + pull * 18;
         ctx.fillStyle = 'rgba(20,12,40,.5)';
         ctx.fillRect(288, 392, 24, 28);
         ctx.strokeStyle = '#cfc4ff';
         ctx.lineWidth = 2;
         ctx.beginPath();
         const nn = 7;
         for (let i = 0; i <= nn; i++) ctx.lineTo(i % 2 ? 293 : 307, hy + 4 + (i * (418 - hy - 4)) / nn);
         ctx.stroke();
         rr(290, hy - 3, 20, 7, 3);
         ctx.fillStyle = '#ffce1b';
         ctx.fill();
         if (S.state === 'ready') {
            rr(292, 262, 16, 86, 6);
            ctx.fillStyle = 'rgba(20,12,40,.55)';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(255,255,255,.6)';
            ctx.stroke();
            if (pull > 0) {
               const ph2 = 80 * pull;
               const mg = ctx.createLinearGradient(0, 345, 0, 265);
               mg.addColorStop(0, '#4fd1ff');
               mg.addColorStop(1, '#ffce1b');
               rr(295, 345 - ph2, 10, ph2, 4);
               ctx.fillStyle = mg;
               ctx.fill();
            }
         }
         // progress coins + Moodeng in the corner above the plunger lane
         for (let i = 0; i < 2; i++) {
            ctx.beginPath();
            ctx.arc(272 + i * 24, 20, 8, 0, 7);
            ctx.fillStyle = i < S.score ? '#0052ff' : 'rgba(255,255,255,.3)';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.setLineDash(i < S.score ? [] : [3, 3]);
            ctx.strokeStyle = '#fff';
            ctx.stroke();
            ctx.setLineDash([]);
         }
         const mi = MOOD[S.mood];
         if (imgReady(mi)) {
            const h = 56;
            const w = (h * mi.naturalWidth) / mi.naturalHeight;
            const hop = S.mood === 'cheer' ? Math.abs(Math.sin(S.t * 9)) * 7 : 0;
            ctx.drawImage(mi, 284 - w / 2, 32 - hop, w, h);
         }
         // the coin, with a short trail
         const b = S.ball;
         if (S.state === 'play') {
            S.trail.forEach((p, i) => {
               ctx.beginPath();
               ctx.arc(p[0], p[1], R * (0.35 + (0.5 * i) / S.trail.length), 0, 7);
               ctx.fillStyle = `rgba(120,190,255,${0.08 + (0.3 * i) / S.trail.length})`;
               ctx.fill();
            });
         }
         if (S.state === 'play' || S.state === 'ready') {
            const by = b.y + (S.state === 'ready' ? pull * 18 : 0);
            ctx.beginPath();
            ctx.arc(b.x, by + 2, R, 0, 7);
            ctx.fillStyle = 'rgba(10,5,30,.35)';
            ctx.fill();
            if (imgReady(coin)) ctx.drawImage(coin, b.x - R - 2, by - R - 2, 2 * R + 4, 2 * R + 4);
            else {
               ctx.beginPath();
               ctx.arc(b.x, by, R, 0, 7);
               ctx.fillStyle = '#2775ca';
               ctx.fill();
            }
         }
      }
      // ---- loop: runs only while playing and visible; stops on win, unmount or hidden tab ----
      const frame = (now: number) => {
         if (!running) return;
         if (document.hidden) {
            running = false;
            return;
         }
         const dt = Math.min(0.05, (now - last) / 1000);
         last = now;
         S.frameStep(dt);
         handle();
         draw();
         if (S.state === 'done') {
            running = false;
            return;
         }
         raf = requestAnimationFrame(frame);
      };
      const run = () => {
         if (running || S.state === 'done') return;
         running = true;
         last = performance.now();
         raf = requestAnimationFrame(frame);
      };
      const onVis = () => {
         if (!document.hidden) run();
      };
      document.addEventListener('visibilitychange', onVis);
      // ---- input ----
      const toT = (e: PointerEvent) => {
         const r = canvas.getBoundingClientRect();
         return [((e.clientX - r.left) / r.width) * TW, ((e.clientY - r.top) / r.height) * TH];
      };
      const ptr = new Map<number, { plunger?: boolean; y0?: number; side?: 'L' | 'R' }>();
      const down = (e: PointerEvent) => {
         if (S.won) return;
         e.preventDefault();
         sc.current?.focus({ preventScroll: true });
         run();
         try {
            canvas.setPointerCapture(e.pointerId);
         } catch {
            // fine
         }
         const [x, y] = toT(e);
         if (S.state === 'ready' && x > 270 && y > 250) {
            ptr.set(e.pointerId, { plunger: true, y0: y });
            S.pull = 0;
            return;
         }
         const side = x < 146 ? 'L' : 'R';
         ptr.set(e.pointerId, { side });
         if (!S.hold[side].size && !S.key[side]) tone('tick');
         S.press(side, e.pointerId);
      };
      const move = (e: PointerEvent) => {
         const p = ptr.get(e.pointerId);
         if (!p || !p.plunger) return;
         const [, y] = toT(e);
         S.pull = Math.max(0, Math.min(1, (y - (p.y0 ?? y)) / 50));
      };
      const rel = (e: PointerEvent) => {
         const p = ptr.get(e.pointerId);
         if (!p) return;
         ptr.delete(e.pointerId);
         if (p.plunger) {
            if (e.type !== 'pointercancel' && S.pull > 0.08) S.launch();
            else S.pull = 0;
         } else if (p.side) S.release(p.side, e.pointerId);
         handle();
      };
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', rel);
      canvas.addEventListener('pointercancel', rel);
      canvas.addEventListener('lostpointercapture', rel);
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => (size(), draw())) : null;
      ro?.observe(canvas);
      size();
      draw();
      (S as unknown as { run: () => void }).run = run;
      return () => {
         running = false;
         cancelAnimationFrame(raf);
         document.removeEventListener('visibilitychange', onVis);
         canvas.removeEventListener('pointerdown', down);
         canvas.removeEventListener('pointermove', move);
         canvas.removeEventListener('pointerup', rel);
         canvas.removeEventListener('pointercancel', rel);
         canvas.removeEventListener('lostpointercapture', rel);
         ro?.disconnect();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [tapMode]);

   const run = () => (S as unknown as { run?: () => void }).run?.();
   const launchDown = (e: ReactPointerEvent) => {
      if (S.state !== 'ready') return;
      e.preventDefault();
      run();
      try {
         (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
         // fine
      }
      S.pull = 0;
      S.charging = true;
      setHoldLaunch(true);
   };
   const launchUp = (e: ReactPointerEvent) => {
      if (!S.charging) return;
      S.charging = false;
      setHoldLaunch(false);
      if (e.type === 'pointercancel') {
         S.pull = 0;
         return;
      }
      S.launch();
      handle();
   };
   const onKeyDown = (e: ReactKeyboardEvent) => {
      if (S.won || tapMode) return;
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
         e.preventDefault();
         run();
         const s = k === 'ArrowLeft' ? 'L' : 'R';
         if (!S.key[s] && !S.hold[s].size) tone('tick');
         S.key[s] = true;
         if (!S.flipped) S.flipped = S.t || 0.001;
      } else if ((k === ' ' || k === 'ArrowDown') && S.state === 'ready') {
         e.preventDefault();
         run();
         if (!e.repeat) {
            S.pull = 0;
            S.charging = true;
         }
      }
   };
   const onKeyUp = (e: ReactKeyboardEvent) => {
      const k = e.key;
      if (k === 'ArrowLeft') S.key.L = false;
      else if (k === 'ArrowRight') S.key.R = false;
      else if ((k === ' ' || k === 'ArrowDown') && S.charging) {
         S.charging = false;
         S.launch();
         handle();
      }
   };

   const startTap = () => {
      rec.tapVersion();
      setTapMode(true);
      setSay({ t: c.pinballTapHow, k: '' });
   };
   useEffect(() => {
      if (rmPref) {
         rec.tapVersion();
         setSay({ t: c.pinballTapHow, k: '' });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   return (
      <BaseCard
         kick={kick ?? c.beforeCashOut}
         copy={c}
         className={`bl-gb ${tapMode ? 'rm' : ''} ${won ? 'won' : ''} ${ready ? 'ready' : ''}`}
         footer={
            <button type="button" className="bl-main" disabled={!won} onClick={onDone}>
               {doneLabel ?? c.continueToCashOut}
            </button>
         }
      >
         <div
            ref={sc}
            className="bl-sc pb"
            tabIndex={0}
            role="group"
            aria-label={c.pinballAria}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
            onBlur={() => {
               S.key.L = S.key.R = false;
            }}
         >
            {tapMode ? (
               <div className="bl-rmbox">
                  {won ? null : (
                     <Picker
                        pickKey="gbrm"
                        round={taps}
                        items={netItems(['Base', ...wrongNets(app)])}
                        onRight={() => {
                           const t = taps + 1;
                           S.score = t;
                           buzz(20);
                           setYay((y) => ({ w: `${t} / 2`, n: y.n + 1 }));
                           if (t >= 2) {
                              S.won = true;
                              finishWin();
                           } else {
                              pop();
                              setSay({ t: c.pinballOneOfTwo, k: 'good' });
                              setTimeout(() => setTaps(t), 350);
                           }
                        }}
                        onWrong={(it) => {
                           rec.wrong(it.id, 'tap');
                           pop('bad');
                           setSay({ t: c.jeepIsLost(it.id), k: 'bad' });
                        }}
                     />
                  )}
               </div>
            ) : (
               <>
                  <canvas ref={cv} width={320} height={420} />
                  <button
                     type="button"
                     className={`bl-launch ${holdLaunch ? 'hold' : ''}`}
                     onPointerDown={launchDown}
                     onPointerUp={launchUp}
                     onPointerCancel={launchUp}
                     onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                           e.preventDefault();
                           run();
                           S.pull = 0.6;
                           S.launch();
                           handle();
                        }
                     }}
                  >
                     {c.holdToLaunch}
                  </button>
               </>
            )}
            <Yay word={yay.w} n={yay.n} />
         </div>
         <div className="bl-pbc">
            <p className={`bl-cs ${say.k}`} aria-live="polite">
               {say.t}
            </p>
            {!tapMode && !won ? (
               <button type="button" className="bl-tv" onClick={startTap}>
                  {c.tapVersion}
               </button>
            ) : null}
         </div>
      </BaseCard>
   );
}
