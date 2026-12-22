// Peel your cap (prototype view 'cap'): the cap drops in, "Peel it" (or a touch on the cap) asks the server
// what is under it FIRST (peel_cap), then the liner appears; it follows the finger and springs back if let go
// early, and peels itself past ~42%. A tap on the liner peels it too. If peel_cap fails the cap stays closed
// with "Try again": nothing is shown or given. Reduced motion: no drop, no flip, the liner comes straight off.

import { useCallback, useEffect, useRef, useState } from 'react';

import { ASSET } from '@/views/tansan/config';
import { easeInOut, fullLength, grabEdge, passedAuto, PEEL, peelDir, type Pt, startEdge } from '@/views/tansan/sims/peel';
import { tone } from '@/views/tansan/sound';
import { goldCapMark, type TansanT } from '@/views/tansan/strings';
import type { CapRow, PeelResult, TansanApi } from '@/views/tansan/types';

const HUES = [0, 55, 100, 262];
const EMB = ['roll.webp', 'pin.webp', 'foot.webp', 'trophy.webp', 'f-mango.webp'];
/** Which art a design shows (design 1..albumSize, as the prototype's 0-based index + 1). */
export function CapFace({ design, className }: { design: number; className?: string }) {
   const i = Math.max(0, design - 1);
   return (
      <>
         <img className="c" src={ASSET('cap-front.webp')} alt="" style={{ filter: `hue-rotate(${HUES[i % 4]}deg)` }} />
         <img className={`e ${className ?? ''}`} src={ASSET(EMB[Math.floor(i / 4) % 5])} alt="" />
      </>
   );
}

export function Album({ designs, albumSize, fresh, t }: { designs: number[]; albumSize: number; fresh?: number | null; t: TansanT }) {
   const have = new Set(designs);
   return (
      <div className="album" data-album="">
         <h3>
            <span>{t('album')}</span>
            <span data-album-count="">{t('of', { a: have.size, b: albumSize })}</span>
         </h3>
         <div className="algrid">
            {Array.from({ length: albumSize }, (_, k) => {
               const d = k + 1;
               const on = have.has(d);
               return (
                  <div key={d} className={`ac${on ? ' on' : ''}${on && d === fresh ? ' new' : ''}`}>
                     {on ? <CapFace design={d} /> : null}
                  </div>
               );
            })}
         </div>
      </div>
   );
}

const imgCache = new Map<string, HTMLImageElement>();
const pic = (name: string, onLoad: () => void) => {
   let i = imgCache.get(name);
   if (!i) {
      i = new Image();
      i.src = ASSET(name);
      imgCache.set(name, i);
   }
   if (!i.complete) i.addEventListener('load', onLoad, { once: true });
   return i;
};
const ok = (i: HTMLImageElement) => i.complete && i.naturalWidth > 0;

type Fold = { E: Pt; P: Pt; alpha: number } | null;

function paint(cv: HTMLCanvasElement, r: PeelResult, f: Fold, t: TansanT, redraw: () => void) {
   const x = cv.getContext('2d');
   if (!x) return;
   const { c, R, capR } = PEEL;
   const gold = r.kind === 'gold';
   x.setTransform(1, 0, 0, 1, 0, 0);
   x.clearRect(0, 0, PEEL.size, PEEL.size);
   const under = pic(gold ? 'cap-gold-under.webp' : 'cap-under.webp', redraw);
   if (ok(under)) x.drawImage(under, c - capR, c - capR, capR * 2, capR * 2);
   else {
      x.fillStyle = gold ? '#e9c15a' : '#c9ced6';
      x.beginPath();
      for (let i = 0; i < 42; i++) {
         const a = (i / 42) * 6.2832;
         const rr = capR - (i % 2 ? 0 : 14);
         x.lineTo(c + rr * Math.cos(a), c + rr * Math.sin(a));
      }
      x.fill();
   }
   // the print under the liner: the server's answer
   x.save();
   x.beginPath();
   x.arc(c, c, R, 0, 7);
   x.clip();
   const g = x.createRadialGradient(c - 30, c - 40, 10, c, c, R);
   g.addColorStop(0, gold ? '#fffbe6' : '#fffdf6');
   g.addColorStop(1, gold ? '#ffe08a' : '#f6e7c8');
   x.fillStyle = g;
   x.fillRect(c - R, c - R, 2 * R, 2 * R);
   x.strokeStyle = gold ? '#d9a520' : '#d9b98a';
   x.lineWidth = 4;
   x.setLineDash([3, 10]);
   x.lineCap = 'round';
   x.beginPath();
   x.arc(c, c, R - 14, 0, 7);
   x.stroke();
   x.setLineDash([]);
   x.textAlign = 'center';
   x.textBaseline = 'middle';
   x.fillStyle = gold ? '#9a6400' : '#7a4a12';
   const fam = 'ui-rounded,"SF Pro Rounded","Nunito","Segoe UI",system-ui,sans-serif';
   if (gold) {
      x.font = `900 104px ${fam}`;
      x.fillText(goldCapMark(r.golden), c, c - 16);
      x.font = `800 34px ${fam}`;
      x.fillText(t('goldPrint'), c, c + 62);
   } else {
      x.font = `900 124px ${fam}`;
      x.fillText(`+${r.pts}`, c, c - 22);
      const rl = pic('roll.webp', redraw);
      if (ok(rl)) x.drawImage(rl, c - 92, c + 42, 56, 43);
      x.font = `800 32px ${fam}`;
      x.textAlign = 'left';
      x.fillText(t('pandesal'), c - 28, c + 66);
   }
   x.restore();
   if (!f) return;
   const { E, P } = f;
   const dx = P[0] - E[0];
   const dy = P[1] - E[1];
   const L = Math.hypot(dx, dy) || 0.001;
   const nx = dx / L;
   const ny = dy / L;
   const mx = (E[0] + P[0]) / 2;
   const my = (E[1] + P[1]) / 2;
   const tx = -ny;
   const ty = nx;
   const B = 900;
   const flat = L < 2;
   const far = () => {
      if (flat) return;
      x.beginPath();
      x.moveTo(mx + tx * B, my + ty * B);
      x.lineTo(mx - tx * B, my - ty * B);
      x.lineTo(mx - tx * B + nx * B, my - ty * B + ny * B);
      x.lineTo(mx + tx * B + nx * B, my + ty * B + ny * B);
      x.closePath();
      x.clip();
   };
   // the liner still stuck down
   x.save();
   far();
   x.beginPath();
   x.arc(c, c, R + 2, 0, 7);
   x.clip();
   const lg = x.createRadialGradient(c - 40, c - 50, 10, c, c, R);
   lg.addColorStop(0, '#f4f5f2');
   lg.addColorStop(0.8, '#dcdfdb');
   lg.addColorStop(1, '#c6cac6');
   x.fillStyle = lg;
   x.fillRect(c - R - 4, c - R - 4, 2 * R + 8, 2 * R + 8);
   x.strokeStyle = 'rgba(120,128,124,.5)';
   x.lineWidth = 3;
   x.beginPath();
   x.arc(c, c, R - 16, 0, 7);
   x.stroke();
   x.restore();
   if (flat) return;
   // the curled-back flap: the lifted part mirrored over the fold
   const k = (c - mx) * nx + (c - my) * ny;
   const cx2 = c - 2 * k * nx;
   const cy2 = c - 2 * k * ny;
   x.save();
   x.globalAlpha = f.alpha;
   far();
   x.shadowColor = 'rgba(30,40,36,.4)';
   x.shadowBlur = 22;
   x.shadowOffsetX = nx * 10;
   x.shadowOffsetY = ny * 10 + 6;
   const fg = x.createLinearGradient(mx, my, mx + nx * Math.max(30, L * 0.55), my + ny * Math.max(30, L * 0.55));
   fg.addColorStop(0, '#8f9692');
   fg.addColorStop(0.12, '#f7f8f6');
   fg.addColorStop(0.5, '#e4e7e3');
   fg.addColorStop(1, '#cfd3cf');
   x.fillStyle = fg;
   x.beginPath();
   x.arc(cx2, cy2, R + 2, 0, 7);
   x.fill();
   x.restore();
}

const CF = ['#6b55f7', '#f2b632', '#3fb8a9', '#f39ac1', '#8fd3f4', '#b6e37a'];
function Confetti({ n }: { n: number }) {
   const [bits] = useState(() =>
      Array.from({ length: n }, (_, i) => {
         const a = Math.random() * 6.283;
         const r = 70 + Math.random() * (n > 30 ? 170 : n > 12 ? 130 : 90);
         return { i, x: Math.cos(a) * r, y: Math.sin(a) * r * 0.8 + 40, rot: Math.random() * 720 - 360, d: Math.random() * 0.15 };
      })
   );
   return (
      <>
         {bits.map((b) => (
            <i
               key={b.i}
               className="cf"
               style={{ background: CF[b.i % CF.length], ['--x' as string]: `${b.x.toFixed(0)}px`, ['--y' as string]: `${b.y.toFixed(0)}px`, ['--r' as string]: `${b.rot.toFixed(0)}deg`, animationDelay: `${b.d.toFixed(2)}s` }}
            />
         ))}
      </>
   );
}

export type Opened = { result: PeelResult; how: 'drag' | 'tap' | 'button' };

/**
 * The cap stage + the body under it until the cap is open. `onOpened` gets the server's answer; the parent
 * then shows what was won (the stage stays, open, with rays and confetti).
 */
export function CapStage({ cap, api, t, rm, opened, onOpened }: { cap: CapRow; api: TansanApi; t: TansanT; rm: boolean; opened: PeelResult | null; onOpened: (o: Opened) => void }) {
   const cvRef = useRef<HTMLCanvasElement>(null);
   const [phase, setPhase] = useState<'closed' | 'asking' | 'liner' | 'failed'>('closed');
   const [flip, setFlip] = useState(false);
   const resRef = useRef<PeelResult | null>(null);
   const st = useRef({ E: startEdge(), P: startEdge(), busy: false, done: false, alpha: 1 });
   const wantAuto = useRef(false);

   const redraw = useCallback(() => {
      const cv = cvRef.current;
      const r = resRef.current ?? opened;
      if (!cv || !r) return;
      const s = st.current;
      paint(cv, r, opened || s.done ? null : { E: s.E, P: s.P, alpha: s.alpha }, t, redraw);
   }, [opened, t]);

   const finish = useCallback(
      (how: Opened['how']) => {
         const r = resRef.current;
         if (!r || st.current.done) return;
         st.current.done = true;
         tone(r.kind === 'gold' ? 'gold' : r.kind === 'big' ? 'win' : 'grab');
         onOpened({ result: r, how });
      },
      [onOpened]
   );

   const autoPeel = useCallback(
      (how: Opened['how']) => {
         const s = st.current;
         if (s.busy || s.done || !resRef.current) return;
         s.busy = true;
         if (rm) {
            finish(how);
            return;
         }
         const E = s.E;
         const P0 = s.P.slice() as Pt;
         const L0 = Math.hypot(P0[0] - E[0], P0[1] - E[1]);
         const dir = peelDir(E, P0);
         const end = fullLength(E, dir);
         const t0 = performance.now();
         const step = (now: number) => {
            const p = Math.min(1, (now - t0) / PEEL.autoMs);
            const L = L0 + (end - L0) * easeInOut(p);
            s.P = [E[0] + dir[0] * L, E[1] + dir[1] * L];
            s.alpha = p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1;
            redraw();
            tone('peel');
            if (p < 1) requestAnimationFrame(step);
            else finish(how);
         };
         requestAnimationFrame(step);
      },
      [finish, redraw, rm]
   );

   /** "Peel it" / first touch: ask the server what is under it, then show the liner. */
   const begin = useCallback(
      async (auto: boolean) => {
         if (phase === 'liner') {
            autoPeel('button');
            return;
         }
         if (phase === 'asking') return;
         wantAuto.current = auto && rm;
         setPhase('asking');
         tone('tick');
         if (!rm) setFlip(true);
         const [r] = await Promise.all([api.peelCap(cap.id), new Promise((res) => setTimeout(res, rm ? 0 : 320))]);
         if (!r) {
            setFlip(false);
            setPhase('failed');
            return;
         }
         resRef.current = r;
         st.current.E = startEdge();
         st.current.P = startEdge();
         setPhase('liner');
      },
      [api, autoPeel, cap.id, phase, rm]
   );

   useEffect(() => {
      if (phase !== 'liner' && !opened) return;
      redraw();
      if (phase === 'liner' && wantAuto.current) {
         wantAuto.current = false;
         autoPeel('button');
      }
   }, [phase, opened, redraw, autoPeel]);

   // the liner follows the finger
   useEffect(() => {
      const cv = cvRef.current;
      if (!cv || phase !== 'liner' || opened) return;
      let drag: { id: number; x: number; y: number; moved: number } | null = null;
      const pos = (e: PointerEvent): Pt => {
         const r = cv.getBoundingClientRect();
         return [((e.clientX - r.left) * PEEL.size) / r.width, ((e.clientY - r.top) * PEEL.size) / r.height];
      };
      const s = st.current;
      const down = (e: PointerEvent) => {
         if (s.busy || s.done) return;
         e.preventDefault();
         try {
            cv.setPointerCapture(e.pointerId);
         } catch {
            // fine
         }
         const p = pos(e);
         s.E = grabEdge(p, s.E);
         s.P = s.E.slice() as Pt;
         drag = { id: e.pointerId, x: p[0], y: p[1], moved: 0 };
      };
      const move = (e: PointerEvent) => {
         if (!drag || e.pointerId !== drag.id || s.busy) return;
         const p = pos(e);
         drag.moved = Math.max(drag.moved, Math.hypot(p[0] - drag.x, p[1] - drag.y));
         if (drag.moved < PEEL.tapPx) return;
         s.P = p;
         redraw();
         tone('peel');
         if (passedAuto(s.E, p)) {
            drag = null;
            autoPeel('drag');
         }
      };
      const up = (e: PointerEvent) => {
         if (!drag || e.pointerId !== drag.id) return;
         const tap = drag.moved < PEEL.tapPx;
         drag = null;
         if (s.busy || s.done) return;
         if (tap) {
            autoPeel('tap');
            return;
         }
         // let go too early: the liner settles back
         const E = s.E;
         const P0 = s.P.slice() as Pt;
         if (rm) {
            s.P = E.slice() as Pt;
            redraw();
            return;
         }
         const t0 = performance.now();
         const back = (now: number) => {
            if (s.busy || s.done) return;
            const p = Math.min(1, (now - t0) / PEEL.backMs);
            s.P = [P0[0] + (E[0] - P0[0]) * p, P0[1] + (E[1] - P0[1]) * p];
            redraw();
            if (p < 1) requestAnimationFrame(back);
         };
         requestAnimationFrame(back);
      };
      cv.addEventListener('pointerdown', down);
      cv.addEventListener('pointermove', move);
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      return () => {
         cv.removeEventListener('pointerdown', down);
         cv.removeEventListener('pointermove', move);
         cv.removeEventListener('pointerup', up);
         cv.removeEventListener('pointercancel', up);
      };
   }, [phase, opened, redraw, autoPeel, rm]);

   const shown = opened ?? null;
   const gold = shown?.kind === 'gold';
   const open = Boolean(shown);
   return (
      <>
         <div className={`capstage${gold && open ? ' gold' : ''}${open ? ' open' : ''}`} data-stage="" data-state={open ? 'open' : phase}>
            <div className="rays" />
            {!open && phase !== 'liner' ? (
               <button type="button" className={`capfront${flip ? ' flip' : ''}`} aria-label={t('peel')} onClick={() => void begin(false)}>
                  <CapFace design={cap.design} />
               </button>
            ) : null}
            <canvas ref={cvRef} className="peel" width={PEEL.size} height={PEEL.size} hidden={!open && phase !== 'liner'} aria-label={t('capHint')} data-peel="" />
            <img className="caphip" src={ASSET(gold || shown?.kind === 'big' ? 'h-star.webp' : 'h-dance.webp')} alt="" />
            {!open ? (
               <div className="peelhint" data-hint="">
                  {t('capHint')}
               </div>
            ) : null}
            {open && !rm ? <Confetti n={gold ? 44 : shown?.kind === 'big' ? 22 : 8} /> : null}
         </div>
         {!open ? (
            <div className="body">
               <h2 className="h1">{t('capH')}</h2>
               <p className="line">{phase === 'failed' ? t('peelFailed') : t('capL')}</p>
               <div className="ft">
                  <button type="button" className="go" data-act="peel" disabled={phase === 'asking'} onClick={() => void begin(true)}>
                     {phase === 'failed' ? t('tryAgain') : t('peel')}
                  </button>
               </div>
            </div>
         ) : null}
      </>
   );
}
