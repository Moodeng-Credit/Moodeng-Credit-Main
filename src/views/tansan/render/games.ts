// The four game pictures, ported from the prototype's draw() functions. Logical width is always 320; H is
// the play area's height in those units. Reduced motion (rm) keeps everything readable and still playable,
// without bobbing, squash, particles or glow. Particles are picture-only (Math.random is fine here).

import { BITE, END_HOLD, RIVALS } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { clamp, cover, type Ctx, FONT, img, label, pill, ready, rr, sprite, stalk } from '@/views/tansan/render/draw';
import type { BangkaSim } from '@/views/tansan/sims/bangka';
import { type BiteSim, GROUND_Y, MOUTH_Y, type Piece, SIM_H, SIM_W } from '@/views/tansan/sims/bite';
import type { MunchSim } from '@/views/tansan/sims/munch';
import type { TugSim } from '@/views/tansan/sims/tug';

export type Words = { go: string; time: string; oops: string; you: string };
/**
 * W × H = the whole canvas in logical units; the 320-wide play field sits at x = ox (W ≥ 320, H ≥ the game's
 * FIELD_H, see fitField). Backgrounds fill all of W; everything that plays happens inside the field.
 * `boxes` = what was drawn this frame (field units), read by the test harness only.
 */
export type Renderer = { draw: (x: Ctx, W: number, H: number, ox: number) => void; onCount?: () => void; boxes: DebugBox[] };

/** The play field is always 320 logical units wide; the shortest height each game is drawn for. */
export const FIELD_W = 320;
export const FIELD_H: Record<'munch' | 'bite' | 'tug' | 'bangka', number> = { munch: 360, bite: SIM_H, tug: 340, bangka: 380 };

/** Scale so the whole field (FIELD_W × FIELD_H) fits the play area; the field is centred left to right. */
export function fitField(cssW: number, cssH: number, minH: number) {
   const w = Math.max(1, cssW);
   const h = Math.max(1, cssH);
   const k = Math.min(w / FIELD_W, h / minH);
   const W = w / k;
   return { k, W, H: h / k, ox: (W - FIELD_W) / 2 };
}

export const GAME_IMAGES = [
   'munch-a.webp',
   'munch-b.webp',
   'hop-1.webp',
   'hop-3.webp',
   'h-open.webp',
   'h-think.webp',
   'h-pull.webp',
   'h-bangka.webp',
   'shark.webp',
   'bg-tug.webp',
   'bg-river.webp',
   'pan-boat.webp',
   'f-loaf.webp',
   'f-bamboo.webp',
   'f-mango.webp',
   'f-kangkong.webp',
   'roll.webp',
   'r-pio.webp',
   'r-kiko.webp',
   'r-tala.webp'
];

type Fx = { x: number; y: number; vx: number; vy: number; t: number; life: number };
const stepFx = (fx: Fx[], dt: number) => {
   for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      f.t += dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += 600 * dt;
      if (f.t > f.life) fx.splice(i, 1);
   }
};

export function munchRenderer(sim: MunchSim, rm: boolean, w: Words): Renderer {
   const VIS = 120;
   const fx: Fx[] = [];
   let last = sim.core.R.t;
   const boxes: DebugBox[] = [];
   return {
      boxes,
      onCount: () => {
         if (rm) return;
         for (let i = 0; i < 2; i++) fx.push({ x: 70 + (Math.random() * 40 - 20), y: 0, vx: Math.random() * 160 - 80, vy: -120 - Math.random() * 90, t: 0, life: 0.5 });
      },
      draw(x, W, H, ox) {
         const R = sim.core.R;
         boxes.length = 0;
         stepFx(fx, Math.max(0, R.t - last));
         last = R.t;
         const Gy = H - 64;
         const Y0 = 70;
         const g = x.createLinearGradient(0, 0, 0, H);
         g.addColorStop(0, '#d7f1e3');
         g.addColorStop(0.7, '#f3f7d4');
         g.addColorStop(1, '#e9dfa6');
         x.fillStyle = g;
         x.fillRect(0, 0, W, H);
         x.fillStyle = '#c9b46a';
         x.fillRect(0, Gy, W, H - Gy);
         x.fillStyle = '#b7dd86';
         x.fillRect(0, Gy - 6, W, 10);
         x.save();
         x.translate(ox, 0);
         x.fillStyle = 'rgba(255,255,255,.5)';
         rr(x, 4, Y0 - 34, 134, Gy - Y0 + 50, 18);
         x.fill();
         const LX = [176, 226, 276];
         R.rivals.forEach((r, i) => {
            const cx = LX[i] ?? 276;
            const rs = sim.core.rivalNow(r);
            const ch = 46;
            const top = Y0 + clamp(rs / VIS, 0, 1) * (Gy - Y0 - ch);
            stalk(x, cx, top + ch * 0.6, Gy, 12);
            const im = img(RIVALS[r.id].img);
            const bob = R.running && !rm ? Math.sin(R.t * 18 + i * 2) * 1.5 : 0;
            if (ready(im)) sprite(x, im, cx, top + ch + bob, ch);
            else {
               x.fillStyle = '#8a8f98';
               x.beginPath();
               x.arc(cx, top + ch / 2, 18, 0, 7);
               x.fill();
            }
            pill(x, String(rs), cx, top - 8, 13, 'rgba(255,255,255,.92)', '#4b4760');
            label(x, RIVALS[r.id].short, cx, Gy + 14, 11, '#5a4a22');
            boxes.push({ n: `rival-${r.id}`, x: cx - 22, y: top - 18, w: 44, h: Gy + 22 - (top - 18) });
         });
         const ch = 118;
         const top = Y0 + clamp(R.score / VIS, 0, 1) * (Gy - Y0 - ch);
         const bite = R.t - R.lastHit < 0.09;
         const im = img(bite ? 'munch-b.webp' : 'munch-a.webp');
         const sq = bite && !rm ? 0.96 : 1;
         stalk(x, 70, top + ch * 0.5, Gy, 22);
         if (ready(im)) sprite(x, im, 70, top + ch, ch, 1 / sq, sq);
         else sprite(x, img('hop-1.webp'), 70, top + ch, ch);
         label(x, w.you, 70, Gy + 14, 12, '#4a35c9');
         const hot = sim.hot();
         if (hot && !rm) {
            x.save();
            x.globalAlpha = 0.35 + 0.25 * Math.sin(R.t * 20);
            x.strokeStyle = '#f2b632';
            x.lineWidth = 6;
            rr(x, 7, Y0 - 31, 128, Gy - Y0 + 44, 16);
            x.stroke();
            x.restore();
         }
         label(x, String(R.score), 70, top - 20, 34, hot ? '#b97a06' : '#2b2340', '#fff');
         x.fillStyle = 'rgba(43,35,64,.12)';
         rr(x, 144, Y0 - 30, 8, Gy - Y0 + 20, 4);
         x.fill();
         const mh = clamp(sim.core.rate() / sim.core.c.capRate, 0, 1) * (Gy - Y0 + 20);
         x.fillStyle = hot ? '#f2b632' : '#6b55f7';
         rr(x, 144, Gy - 10 - mh, 8, mh, 4);
         if (mh > 2) x.fill();
         for (const f of fx) {
            x.globalAlpha = 1 - f.t / f.life;
            x.fillStyle = '#5fa53c';
            x.save();
            x.translate(f.x, top + ch * 0.45 + f.y);
            x.rotate(f.t * 9);
            x.beginPath();
            x.ellipse(0, 0, 6, 2.6, 0, 0, 7);
            x.fill();
            x.restore();
            x.globalAlpha = 1;
         }
         boxes.push({ n: 'you', x: 20, y: top - 40, w: 100, h: ch + 40 });
         x.restore();
      }
   };
}

function food(x: Ctx, p: Piece, cx: number, cy: number, t: number, squash: boolean) {
   x.save();
   x.translate(cx, cy);
   if (squash) x.scale(1.06, 0.72);
   const d = (src: string, w: number, h: number, rot = 0) => {
      const im = img(src);
      x.save();
      if (rot) x.rotate(rot);
      if (ready(im)) x.drawImage(im, -w / 2, -h / 2, w, h);
      else {
         x.fillStyle = '#e0a554';
         rr(x, -w / 2, -h / 2, w, h, 10);
         x.fill();
      }
      x.restore();
   };
   if (p.type === 'pandesal') {
      if (p.bonus) {
         x.fillStyle = 'rgba(242,182,50,.5)';
         x.beginPath();
         x.arc(0, 0, 30, 0, 7);
         x.fill();
      }
      d('f-loaf.webp', 50, 41);
      if (p.bonus) label(x, '★', 20, -17, 18, '#f2b632', '#7a5200');
   } else if (p.type === 'bamboo') d('f-bamboo.webp', 52, 45);
   else if (p.type === 'mango') {
      x.translate(-27, 0);
      d('f-mango.webp', 50, 50, -0.06);
      x.translate(54, 2);
      d('f-mango.webp', 50, 50, 0.08);
   } else if (p.type === 'kangkong') {
      x.translate(-40, 0);
      d('f-kangkong.webp', 92, 84, 0.74);
      x.translate(80, 0);
      x.scale(-1, 1);
      d('f-kangkong.webp', 92, 84, 0.74);
   } else {
      x.rotate(Math.sin(t * 9) * 0.2);
      x.strokeStyle = '#6fae2e';
      x.lineWidth = 11;
      x.lineCap = 'round';
      x.beginPath();
      x.moveTo(-14, -10);
      x.quadraticCurveTo(6, -8, 14, 12);
      x.stroke();
      x.strokeStyle = '#3d7a22';
      x.lineWidth = 4;
      x.beginPath();
      x.moveTo(-16, -12);
      x.lineTo(-22, -18);
      x.stroke();
   }
   x.restore();
}

/** How long a chili knocks her over (sim seconds). GameLayer holds her aims for the same time. */
export const BITE_TUMBLE = 0.6;
/** Points swallowed at which she is as full as she gets. */
const FULL_AT = 32;
const CHOMP = 0.34;
const POP_FONT = `900 18px ${FONT}`;
const CRUMB: Record<string, string[]> = {
   pandesal: ['#d9a35a', '#f3d39a', '#b97a2e'],
   bamboo: ['#7cc24a', '#a8d86b', '#4f9a32'],
   mango: ['#f2a531', '#f7c95a', '#7cc24a'],
   kangkong: ['#4f9a32', '#7cc24a', '#a8d86b'],
   chili: ['#d8452b', '#6fae2e', '#f2a531']
};
const DUST = ['#d8c99a', '#c9b46a', '#e8dcb5'];

/** One reusable particle: a crumb/leaf (falls, spins) or a dust puff (drifts, grows). */
type Bit = { on: boolean; dust: boolean; x: number; y: number; vx: number; vy: number; t: number; life: number; r: number; c: string };
/** One floating "+1" / "+2 ★" / "−2". */
type Pop = { on: boolean; x: number; y: number; t: number; s: string; c: string; k: string };

const easeOut = (u: number) => 1 - (1 - u) * (1 - u);
const easeBack = (u: number) => {
   const c = 1.9;
   return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
};

/** A once-made reddish copy of a pose, for the chili flash (no ctx.filter: WebKit lacks it). */
const TINTS = new Map<HTMLImageElement, HTMLCanvasElement | null>();
function tinted(im: HTMLImageElement): HTMLCanvasElement | null {
   if (TINTS.has(im)) return TINTS.get(im) ?? null;
   let cv: HTMLCanvasElement | null = null;
   if (typeof document !== 'undefined') {
      cv = document.createElement('canvas');
      const k = Math.min(1, 240 / im.naturalHeight);
      cv.width = Math.max(1, Math.round(im.naturalWidth * k));
      cv.height = Math.max(1, Math.round(im.naturalHeight * k));
      const c = cv.getContext('2d');
      if (c) {
         c.drawImage(im, 0, 0, cv.width, cv.height);
         c.globalCompositeOperation = 'source-atop';
         c.fillStyle = 'rgba(232,70,40,.6)';
         c.fillRect(0, 0, cv.width, cv.height);
      } else cv = null;
   }
   TINTS.set(im, cv);
   return cv;
}

/** Five-point star path around (cx, cy). */
function star(x: Ctx, cx: number, cy: number, r: number) {
   x.beginPath();
   for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr2 = i % 2 ? r * 0.45 : r;
      if (i) x.lineTo(cx + Math.cos(a) * rr2, cy + Math.sin(a) * rr2);
      else x.moveTo(cx + Math.cos(a) * rr2, cy + Math.sin(a) * rr2);
   }
   x.closePath();
}

/**
 * Big Bite draws its fixed 320 × SIM_H field scaled to fit the width, standing on the bottom; any extra
 * height above is sky. `toSim` turns a screen x (logical 320 units) into a sim x — the same since both are 320.
 * Game feel is picture-only: she grows fuller with points swallowed, chomps with crumbs and a "+1", tumbles
 * when a chili hits and falls over when three pieces land. Collision, timing and the trace stay the sim's.
 * Particles and pops live in fixed pools, so a frame allocates nothing new.
 */
export function biteRenderer(sim: BiteSim, rm: boolean): Renderer & { offsetY: (H: number) => number; live: () => number } {
   const offsetY = (H: number) => H - SIM_H;
   const boxes: DebugBox[] = [];
   const bits: Bit[] = [];
   for (let i = 0; i < 36; i++) bits.push({ on: false, dust: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1, r: 1, c: '#fff' });
   const pops: Pop[] = [];
   for (let i = 0; i < 5; i++) pops.push({ on: false, x: 0, y: 0, t: 0, s: '', c: '', k: '' });
   let last = sim.core.R.t;
   let seenHits = 0;
   let seenChili = 0;
   let seenSw = 0;
   let seenScore = 0;
   let gulpAt = -9;
   let chiliAt = -9;
   let outAt = -9;
   let full = 0;
   let dusted = -9;
   let nearType = 'pandesal';
   const bit = (dust: boolean, px: number, py: number, vx: number, vy: number, life: number, r: number, c: string) => {
      let b = bits[0];
      for (let i = 0; i < bits.length; i++) {
         if (!bits[i].on) {
            b = bits[i];
            break;
         }
         if (bits[i].t / bits[i].life > b.t / b.life) b = bits[i];
      }
      b.on = true;
      b.dust = dust;
      b.x = px;
      b.y = py;
      b.vx = vx;
      b.vy = vy;
      b.t = 0;
      b.life = life;
      b.r = r;
      b.c = c;
   };
   const pop = (px: number, py: number, s: string, c: string, k: string) => {
      let p = pops[0];
      for (let i = 0; i < pops.length; i++) {
         if (!pops[i].on) {
            p = pops[i];
            break;
         }
         if (pops[i].t > p.t) p = pops[i];
      }
      p.on = true;
      p.x = px;
      p.y = py;
      p.t = 0;
      p.s = s;
      p.c = c;
      p.k = k;
   };
   const puff = (px: number, py: number, n: number) => {
      for (let i = 0; i < n; i++) {
         const a = (i / n) * Math.PI;
         bit(
            true,
            px + Math.cos(a) * 18,
            py - 2,
            Math.cos(a) * (50 + Math.random() * 30),
            -12 - Math.random() * 18,
            0.5 + Math.random() * 0.15,
            5 + Math.random() * 3,
            DUST[i % 3]
         );
      }
   };
   return {
      offsetY,
      boxes,
      /** Particles in flight (tests: the pools never grow). */
      live: () => {
         let n = 0;
         for (let i = 0; i < bits.length; i++) if (bits[i].on) n++;
         return n;
      },
      draw(x, W, H, ox) {
         const S = sim.S;
         const R = sim.core.R;
         boxes.length = 0;
         const oy = offsetY(H);
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;
         // make the red flash copies during the countdown, not on the frame a chili lands
         if (R.t < 0) {
            const a = img('h-open.webp');
            const b = img('h-think.webp');
            if (ready(a)) tinted(a);
            if (ready(b)) tinted(b);
         }
         const g = x.createLinearGradient(0, 0, 0, H);
         g.addColorStop(0, '#cfeaf7');
         g.addColorStop(0.8, '#eef7dc');
         x.fillStyle = g;
         x.fillRect(0, 0, W, H);
         x.fillStyle = '#c9b46a';
         x.fillRect(0, oy + GROUND_Y, W, SIM_H - GROUND_Y);
         x.fillStyle = '#b7dd86';
         x.fillRect(0, oy + GROUND_Y - 5, W, 9);
         x.save();
         x.translate(ox, oy);
         for (let i = 0; i < BITE.cols; i++) {
            x.fillStyle = i % 2 ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.12)';
            x.fillRect(BITE.x0 + i * BITE.colW, -oy, BITE.colW, GROUND_Y - 5 + oy);
         }
         for (const p of S.blocks) food(x, p, p.x, GROUND_Y - 12, R.t, true);

         // what happened since the last frame, read off the sim (the cues stay GameLayer's, for sound)
         let sw = 0;
         for (let i = 0; i < S.swallowed.length; i++) sw += S.swallowed[i];
         const popX = clamp(S.hx, 26, SIM_W - 26);
         // just above her hat, however full she is
         const popY = GROUND_Y - BITE.hippoH * 1.12 - 12;
         if (R.hits.length > seenHits) {
            const bonus = sw - seenSw > R.hits.length - seenHits;
            gulpAt = R.lastHit;
            pop(popX, popY, bonus ? '+2 ★' : '+1', bonus ? '#f2b632' : '#4a35c9', bonus ? '#7a5200' : '#fff');
            if (!rm) {
               const cols = CRUMB[nearType] ?? CRUMB.pandesal;
               for (let i = 0; i < 7; i++)
                  bit(
                     false,
                     S.hx + Math.random() * 24 - 12,
                     MOUTH_Y + 6,
                     (Math.random() * 2 - 1) * 120,
                     -150 - Math.random() * 120,
                     0.45 + Math.random() * 0.15,
                     3 + Math.random() * 2.5,
                     cols[i % 3]
                  );
            }
         }
         if (S.chili > seenChili) {
            chiliAt = S.gulp;
            // what the chili really took (the score never goes below 0)
            const lost = seenScore + (sw - seenSw) - R.score;
            if (lost >= 2) pop(popX, popY, '−2', '#d8452b', '#fff');
            else if (lost === 1) pop(popX, popY, '−1', '#d8452b', '#fff');
         }
         seenHits = R.hits.length;
         seenChili = S.chili;
         seenSw = sw;
         seenScore = R.score;
         if (R.out && R.over && outAt < -1) outAt = R.endAt - END_HOLD;
         let near = 9999;
         for (const p of S.pieces) {
            if (p.missed || Math.abs(p.x - S.hx) >= BITE.colW) continue;
            const d = MOUTH_Y - p.y;
            if (d < near) {
               near = d;
               nearType = p.type;
            }
         }

         // fuller with every point swallowed (a chili never shrinks her), eased in
         full += (easeOut(clamp(sw / FULL_AT, 0, 1)) - full) * Math.min(1, dt * 5);
         for (const b of bits) {
            if (!b.on) continue;
            b.t += dt;
            if (b.t >= b.life) {
               b.on = false;
               continue;
            }
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            if (b.dust) b.vx *= 1 - Math.min(1, dt * 3);
            else b.vy += 600 * dt;
         }
         for (const p of pops) {
            if (!p.on) continue;
            p.t += dt;
            if (p.t > 0.75) p.on = false;
         }

         const ga = R.t - gulpAt;
         const ca = R.t - chiliAt;
         const la = outAt > -1 ? R.t - outAt : -1;
         // she tips over toward the middle so she never lies off the field
         const dir = S.hx < SIM_W / 2 ? 1 : -1;
         const quarter = Math.PI / 2;
         let im: HTMLImageElement | null;
         let sc = 1;
         let sx = 1 + 0.25 * full;
         let sy = 1 + 0.1 * full;
         let rot = 0;
         let lift = 0;
         let tint = 0;
         let stars = 0;
         let impact = -9;
         if (la >= 0) {
            // three on the ground: over she goes, dust and stars, then she sits up looking sheepish (inside END_HOLD)
            if (rm) {
               im = img('h-think.webp');
               tint = clamp(1 - la / 0.45, 0, 1) * 0.55;
            } else if (la < 0.3) {
               const u = la / 0.3;
               im = img('h-open.webp');
               rot = dir * quarter * u * u;
            } else if (la < 0.75) {
               im = img('h-open.webp');
               rot = dir * quarter;
               impact = outAt;
               const k = (la - 0.3) / 0.16;
               if (k < 1) {
                  const s = Math.sin(k * Math.PI);
                  sx *= 1 + 0.08 * s;
                  sy *= 1 - 0.12 * s;
               }
               stars = 1;
            } else {
               const u = clamp((la - 0.75) / 0.3, 0, 1);
               im = img('h-think.webp');
               rot = dir * (quarter - (quarter + 0.07) * easeOut(u));
               if (la > 1.05 && la < 1.2) lift = Math.sin(((la - 1.05) / 0.15) * Math.PI) * 3;
               stars = clamp((1.0 - la) / 0.2, 0, 1);
            }
         } else if (ca >= 0 && ca < BITE_TUMBLE) {
            // a chili: a red flash, and (with motion) a tumble with stars, back up after BITE_TUMBLE
            tint = clamp(1 - ca / 0.35, 0, 1) * 0.7;
            im = img(ca < 0.36 ? 'h-open.webp' : 'h-think.webp');
            if (!rm) {
               if (ca < 0.14) rot = dir * quarter * easeBack(ca / 0.14);
               else if (ca < 0.36) {
                  rot = dir * quarter;
                  impact = chiliAt;
                  const k = (ca - 0.14) / 0.12;
                  if (k < 1) {
                     const s = Math.sin(k * Math.PI);
                     sx *= 1 + 0.1 * s;
                     sy *= 1 - 0.12 * s;
                  }
               } else {
                  const u = (ca - 0.36) / (BITE_TUMBLE - 0.36);
                  rot = dir * quarter * (1 - easeOut(u));
                  lift = Math.sin(u * Math.PI) * 8;
               }
               stars = ca > 0.1 ? clamp((BITE_TUMBLE - ca) / 0.15, 0, 1) : 0;
            }
         } else if (!S.touched && R.t > 0) im = img('h-think.webp');
         else if (ga >= 0 && ga < CHOMP) {
            // the chomp: cheeks puff (squash), then stretch, with a little hop
            im = img('munch-b.webp');
            if (!rm) {
               const u = ga / CHOMP;
               const s = Math.sin(u * Math.PI * 2) * (1 - u);
               sx *= 1 + 0.13 * s;
               sy *= 1 - 0.09 * s;
               if (ga < 0.22) lift = Math.sin((ga / 0.22) * Math.PI) * 7;
            }
         } else if (near < 170) {
            im = img('h-open.webp');
            sc = rm ? 1.06 : 1.02 + 0.16 * (1 - clamp(near / 170, 0, 1));
         } else im = img('hop-1.webp');
         // the belly wobbles for a moment after each gulp
         if (!rm && la < 0 && ga >= 0 && ga < 0.7) {
            const wb = Math.sin(ga * 30) * Math.exp(-ga * 6) * (0.03 + 0.05 * full);
            sx *= 1 + wb;
            sy *= 1 - wb * 0.6;
         }
         if (impact > -9 && dusted !== impact) {
            dusted = impact;
            puff(S.hx, GROUND_Y, 7);
         }

         const tip = Math.abs(Math.sin(rot));
         // her drawn extent this frame (grown, squashed, tipped over) for the harness's debug box
         let you = { x: S.hx - 40, y: GROUND_Y - BITE.hippoH * 1.2, w: 80, h: BITE.hippoH * 1.2 };
         x.fillStyle = 'rgba(40,50,20,.2)';
         x.beginPath();
         x.ellipse(S.hx, GROUND_Y + 2, 38 * sx * (1 + 0.4 * tip), 7, 0, 0, 7);
         x.fill();
         if (ready(im)) {
            const hh = BITE.hippoH * sc;
            const iw = (hh * im.naturalWidth) / im.naturalHeight;
            const c = Math.cos(rot);
            const s = Math.sin(rot);
            // turned about her middle and lifted so her lowest point stays on the ground
            const half = ((hh * sy) / 2) * Math.abs(c) + ((iw * sx) / 2) * Math.abs(s);
            const len = ((hh * sy) / 2) * tip;
            const cx = S.hx + (clamp(S.hx, len + 4, SIM_W - len - 4) - S.hx) * tip;
            const cy = GROUND_Y - lift - half;
            const halfW = ((iw * sx) / 2) * Math.abs(c) + ((hh * sy) / 2) * Math.abs(s);
            you = { x: cx - halfW, y: cy - half, w: halfW * 2, h: half * 2 };
            x.save();
            x.translate(cx, cy);
            if (rot) x.rotate(rot);
            x.scale(sx, sy);
            x.drawImage(im, -iw / 2, -hh / 2, iw, hh);
            if (tint > 0.01) {
               const tc = tinted(im);
               if (tc) {
                  x.globalAlpha = tint;
                  x.drawImage(tc, -iw / 2, -hh / 2, iw, hh);
                  x.globalAlpha = 1;
               }
            }
            x.restore();
            if (stars > 0.01) {
               // dizzy stars circling just above her head (head ≈ upper middle of the pose, turned with her)
               const lx = iw * 0.04 * sx;
               const ly = -hh * 0.3 * sy;
               const hx = cx + lx * c - ly * s;
               const hy = cy + lx * s + ly * c - 16;
               x.globalAlpha = stars;
               x.fillStyle = '#f2b632';
               x.strokeStyle = '#7a5200';
               x.lineWidth = 1.2;
               for (let k = 0; k < 3; k++) {
                  const a = R.t * 7 + k * 2.094;
                  star(x, hx + Math.cos(a) * 20, hy + Math.sin(a) * 6, 5.5 + Math.sin(a));
                  x.fill();
                  x.stroke();
               }
               x.globalAlpha = 1;
            }
         }
         for (const b of bits) {
            if (!b.on) continue;
            const u = b.t / b.life;
            x.globalAlpha = b.dust ? 0.75 * (1 - u) : 1 - u * u;
            x.fillStyle = b.c;
            x.beginPath();
            if (b.dust) x.arc(b.x, b.y, b.r * (1 + u * 1.6), 0, 7);
            else x.ellipse(b.x, b.y, b.r, b.r * 0.55, b.t * 9 + b.r, 0, 7);
            x.fill();
         }
         x.globalAlpha = 1;
         for (const p of S.pieces) food(x, p, p.x, p.y - 14, rm ? 0 : R.t, false);
         boxes.push({ n: 'you', x: you.x, y: oy + you.y, w: you.w, h: you.h });
         x.font = POP_FONT;
         x.textAlign = 'center';
         x.textBaseline = 'middle';
         x.lineJoin = 'round';
         x.lineWidth = 4;
         for (const p of pops) {
            if (!p.on) continue;
            const u = p.t / 0.75;
            const k = rm ? 1 : u < 0.15 ? 0.6 + (u / 0.15) * 0.5 : 1.1 - Math.min(0.1, u - 0.15);
            x.globalAlpha = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
            x.save();
            x.translate(p.x, p.y - (rm ? 0 : easeOut(u) * 34));
            x.scale(k, k);
            x.strokeStyle = p.k;
            x.strokeText(p.s, 0, 0);
            x.fillStyle = p.c;
            x.fillText(p.s, 0, 0);
            x.restore();
         }
         x.globalAlpha = 1;
         x.restore();
         x.save();
         x.translate(ox, 0);
         for (let k = 0; k < BITE.maxLanded; k++) {
            x.fillStyle = k < S.landed ? '#e58a2b' : 'rgba(255,255,255,.85)';
            x.strokeStyle = 'rgba(43,35,64,.25)';
            x.lineWidth = 1.5;
            x.beginPath();
            x.arc(FIELD_W - 22 - k * 20, 16, 7, 0, 7);
            x.fill();
            x.stroke();
         }
         R.rivals.forEach((r, i) => {
            const fx = 18 + i * 52;
            const im2 = img(RIVALS[r.id].img);
            if (ready(im2)) sprite(x, im2, fx, 28, 22);
            pill(x, String(sim.core.rivalNow(r)), fx + 24, 17, 11, 'rgba(255,255,255,.9)', '#4b4760');
            boxes.push({ n: `rival-${r.id}`, x: fx - 12, y: 6, w: 52, h: 24 });
         });
         x.restore();
      }
   };
}

export function tugRenderer(sim: TugSim, rm: boolean): Renderer {
   const boxes: DebugBox[] = [];
   return {
      boxes,
      draw(x, W, H, ox) {
         const R = sim.core.R;
         boxes.length = 0;
         const Gy = Math.round(H * 0.74);
         const f = sim.flag();
         const win = R.over && sim.S.shark === true;
         const lose = R.over && sim.S.shark === false;
         const lz = sim.S.lurch * (rm ? 0 : 1);
         if (!cover(x, img('bg-tug.webp'), W, H, 0.9)) {
            x.fillStyle = '#cfeaf7';
            x.fillRect(0, 0, W, H);
            x.fillStyle = '#7fc4de';
            x.fillRect(0, Gy - 10, ox + 170, H);
            x.fillStyle = '#d9c68c';
            x.fillRect(ox + 170, Gy - 10, W - ox - 170, H);
         }
         x.save();
         x.translate(ox, 0);
         const sh = img('shark.webp');
         const sx = 74 + f * 40 - lz * 5;
         const my = Gy + 4;
         const mx = 252 + f * 14 + lz * 6;
         if (win) sprite(x, sh, 214, Gy + 26, 62, -1, 1, rm ? 0.2 : 0.2 + Math.sin(R.t * 14) * 0.16);
         else {
            sprite(x, sh, sx, Gy + 34, 66, -1, 1, -0.04);
            x.fillStyle = 'rgba(96,170,196,.62)';
            x.beginPath();
            x.moveTo(sx - 80, Gy + 16);
            for (let k = 0; k <= 8; k++) x.lineTo(sx - 80 + k * 20, Gy + 16 + (rm ? 0 : Math.sin(R.t * 5 + k) * 2));
            x.lineTo(sx + 80, Gy + 44);
            x.lineTo(sx - 80, Gy + 44);
            x.closePath();
            x.fill();
            const ax = sx + 62;
            const ay = Gy + 4;
            const bx = mx - 70;
            const by = my - 62;
            x.strokeStyle = '#b08d57';
            x.lineWidth = 4.5;
            x.lineCap = 'round';
            x.beginPath();
            x.moveTo(ax, ay);
            x.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + 6 - lz * 6, bx, by);
            x.stroke();
            const fx = (ax + bx) / 2;
            const fy = (ay + by) / 2 + 3;
            x.fillStyle = '#6b55f7';
            x.beginPath();
            x.moveTo(fx - 6, fy);
            x.lineTo(fx + 7, fy);
            x.lineTo(fx + 0.5, fy + 19);
            x.closePath();
            x.fill();
         }
         x.strokeStyle = 'rgba(255,255,255,.75)';
         x.setLineDash([4, 5]);
         x.lineWidth = 2;
         x.beginPath();
         x.moveTo(166, Gy - 74);
         x.lineTo(166, Gy + 2);
         x.stroke();
         x.setLineDash([]);
         if (win) sprite(x, img('hop-3.webp'), mx, my, 104);
         else if (lose) sprite(x, img('h-think.webp'), mx + 6, my, 100);
         else sprite(x, img('h-pull.webp'), mx - 22, my, 92, 1, 1, lz * 0.05);
         if (lose) {
            const k = rm ? 0.6 : clamp((R.t - (R.endAt - 1.3)) / 1.0, 0, 1);
            for (let d = 0; d < 11; d++) {
               const a = (d / 10) * Math.PI;
               const r = 20 + k * 70;
               x.fillStyle = `rgba(120,196,230,${1 - k * 0.7})`;
               x.beginPath();
               x.arc(mx - Math.cos(a) * r, my - 70 - Math.sin(a) * r * 0.8 + k * k * 40, 5 - (d % 3), 0, 7);
               x.fill();
            }
         }
         label(x, String(R.score), FIELD_W / 2, 50, 40, '#2b2340', '#fff');
         R.rivals.forEach((r, i) => {
            const fx2 = 62 + i * 98;
            const im2 = img(RIVALS[r.id].img);
            if (ready(im2)) sprite(x, im2, fx2 - 14, 106, 26);
            pill(x, String(sim.core.rivalNow(r)), fx2 + 14, 94, 12, 'rgba(255,255,255,.92)', '#4b4760');
            boxes.push({ n: `rival-${r.id}`, x: fx2 - 30, y: 80, w: 62, h: 28 });
         });
         boxes.push({ n: 'you', x: mx - 70, y: my - 100, w: 100, h: 100 });
         x.restore();
      }
   };
}

export function bangkaRenderer(sim: BangkaSim, rm: boolean, w: Words): Renderer {
   const K = 3;
   const boat = (x: Ctx, cx: number, cy: number, s: number, im: HTMLImageElement | null, rh: number) => {
      x.save();
      x.translate(cx, cy);
      x.scale(s, s);
      if (ready(im)) sprite(x, im, -2, 2, rh);
      x.fillStyle = '#7fbfb5';
      x.beginPath();
      x.moveTo(-44, -6);
      x.lineTo(46, -6);
      x.quadraticCurveTo(40, 12, 22, 14);
      x.lineTo(-26, 14);
      x.quadraticCurveTo(-40, 10, -44, -6);
      x.fill();
      x.fillStyle = '#fff3cf';
      x.fillRect(-42, -6, 86, 5);
      x.strokeStyle = '#c79a4d';
      x.lineWidth = 4;
      x.lineCap = 'round';
      x.beginPath();
      x.moveTo(-36, 20);
      x.lineTo(36, 20);
      x.stroke();
      x.restore();
   };
   const boxes: DebugBox[] = [];
   return {
      boxes,
      draw(x, W, H, ox) {
         const R = sim.core.R;
         const S = sim.S;
         boxes.length = 0;
         const top = Math.round(H * 0.33);
         if (!cover(x, img('bg-river.webp'), W, H, 0)) {
            x.fillStyle = '#d7f1e3';
            x.fillRect(0, 0, W, top);
            x.fillStyle = '#7fc4de';
            x.fillRect(0, top, W, H - top);
         }
         const LH = H - top;
         x.strokeStyle = 'rgba(255,255,255,.4)';
         x.lineWidth = 1.5;
         x.setLineDash([6, 8]);
         for (const a of [0.2, 0.39, 0.58]) {
            x.beginPath();
            x.moveTo(0, top + LH * a);
            x.lineTo(W, top + LH * a);
            x.stroke();
         }
         x.setLineDash([]);
         x.save();
         x.translate(ox, 0);
         const lanes = [0.1, 0.29, 0.48];
         const py = top + LH * 0.86;
         const cam = R.score * K;
         x.fillStyle = 'rgba(255,255,255,.5)';
         for (let i = 0; i < 16; i++) {
            const wx = ((((i * 57 - cam) % 456) + 456) % 456) - 60;
            const wy = top + 12 + ((i * 37) % Math.max(60, LH - 24));
            rr(x, wx, wy, 20, 3, 1.5);
            x.fill();
         }
         if (R.t > R.secs - 2.8 || R.over) {
            const u = rm ? 1 : clamp((R.t - (R.secs - 2.8)) / 2.4, 0, 1);
            const bx = FIELD_W + 110 - u * 190;
            const by = top + LH * 0.5 + (rm ? 0 : Math.sin(R.t * 2) * 2);
            const pb = img('pan-boat.webp');
            if (ready(pb)) sprite(x, pb, bx, by, 104, -1, 1);
            else {
               x.fillStyle = '#8a5a2a';
               rr(x, bx - 70, by - 28, 140, 28, 10);
               x.fill();
            }
         }
         R.rivals.forEach((r, i) => {
            const rs = sim.core.rivalNow(r);
            // a boat far ahead or behind stays at the edge of the field (its pill still says how far)
            const rx = clamp(96 + (rs - R.score) * K, 40, FIELD_W - 40);
            const cy = top + LH * (lanes[i] ?? 0.48) + (rm ? 0 : Math.sin(R.t * 3 + i) * 1.5);
            boat(x, rx, cy, 0.62, img(RIVALS[r.id].img), 40);
            pill(x, `${RIVALS[r.id].short} ${rs}`, clamp(rx, 36, FIELD_W - 36), cy - 36, 10, 'rgba(255,255,255,.92)', '#4b4760');
            boxes.push({ n: `rival-${r.id}`, x: rx - 30, y: cy - 46, w: 60, h: 64 });
         });
         for (const p of S.picks) {
            if (p.got) continue;
            const rx = 96 + (p.at - R.score) * K + 56;
            if (rx < -20 || rx > FIELD_W + 20) continue;
            const rl = img('roll.webp');
            if (ready(rl)) x.drawImage(rl, rx - 11, py - 16 + (rm ? 0 : Math.sin(R.t * 4 + p.at) * 2), 22, 17);
         }
         const wob = S.wob > 0 && !rm ? Math.sin(R.t * 40) * 0.12 : S.wob > 0 ? 0.09 : 0;
         const bob = rm ? 0 : Math.sin(R.t * 3.2) * 2;
         const dip = R.t - S.padT < 0.1 && !rm ? 2 : 0;
         const hb = img('h-bangka.webp');
         if (ready(hb)) sprite(x, hb, 96, py + 10 + bob + dip, 96, 1, 1, wob);
         else boat(x, 96, py + bob, 1.05, img('hop-1.webp'), 60);
         if (R.t - S.padT < 0.18) {
            x.fillStyle = 'rgba(255,255,255,.55)';
            rr(x, 96 + (S.lastSide === 'L' ? -58 : 40), py + 6, 22, 4, 2);
            x.fill();
         }
         // you: a purple name tag over your own boat (the rivals' tags are white)
         pill(x, `${w.you} ${R.score}`, 96, py - 98, 16, '#6b55f7', '#fff');
         boxes.push({ n: 'you', x: 46, y: py - 110, w: 100, h: 120 });
         x.restore();
      }
   };
}
