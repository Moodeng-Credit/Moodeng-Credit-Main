// Game feel helpers shared by the pixel games: a fixed pool of particles, a screen shake that dies away,
// a short "hit stop", springs for things that should wobble, and easing. Picture only: nothing here may feed
// back into a game's rules. Pools never grow, so a frame allocates nothing.

import type { Ctx } from '@/games/pixel/stage';

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = {
   out: (u: number) => 1 - (1 - u) * (1 - u),
   in: (u: number) => u * u,
   inOut: (u: number) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2),
   /** Overshoots a little past 1 and settles: for things that pop in. */
   back: (u: number) => {
      const c = 1.9;
      return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
   },
   /** A bounce that rings out: for landings. */
   spring: (u: number) => 1 - Math.cos(u * Math.PI * 3.5) * Math.exp(-u * 5)
};

/** Shape of a particle: 0 = square pixel(s), 1 = dust puff (grows, fades, no gravity), 2 = spark (a short streak). */
export type BitKind = 0 | 1 | 2;
type Bit = { on: boolean; kind: BitKind; x: number; y: number; vx: number; vy: number; g: number; t: number; life: number; s: number; c: string };
export type Bits = {
   spawn: (kind: BitKind, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, gravity?: number) => void;
   /** n particles thrown out from a point, evenly round a half or full circle (picture-only randomness). */
   burst: (kind: BitKind, x: number, y: number, n: number, speed: number, life: number, size: number, colors: readonly string[], up?: boolean) => void;
   step: (dt: number) => void;
   /** Draw in art pixels (whole pixels, no smoothing). */
   draw: (c: Ctx) => void;
   live: () => number;
   clear: () => void;
};

export function createBits(n: number): Bits {
   const pool: Bit[] = [];
   for (let i = 0; i < n; i++) pool.push({ on: false, kind: 0, x: 0, y: 0, vx: 0, vy: 0, g: 0, t: 0, life: 1, s: 1, c: '#fff' });
   const take = (): Bit => {
      let b = pool[0];
      for (let i = 0; i < pool.length; i++) {
         if (!pool[i].on) return pool[i];
         if (pool[i].t / pool[i].life > b.t / b.life) b = pool[i];
      }
      return b;
   };
   const spawn: Bits['spawn'] = (kind, x, y, vx, vy, life, size, color, gravity) => {
      const b = take();
      b.on = true;
      b.kind = kind;
      b.x = x;
      b.y = y;
      b.vx = vx;
      b.vy = vy;
      b.g = gravity ?? (kind === 1 ? 0 : 260);
      b.t = 0;
      b.life = Math.max(0.05, life);
      b.s = size;
      b.c = color;
   };
   return {
      spawn,
      burst(kind, x, y, count, speed, life, size, colors, up = false) {
         for (let i = 0; i < count; i++) {
            const a = up ? Math.PI + (Math.PI * (i + 0.5)) / count : (Math.PI * 2 * i) / count + Math.random() * 0.5;
            const v = speed * (0.6 + Math.random() * 0.6);
            spawn(kind, x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.75 + Math.random() * 0.5), size, colors[i % colors.length]);
         }
      },
      step(dt) {
         for (let i = 0; i < pool.length; i++) {
            const b = pool[i];
            if (!b.on) continue;
            b.t += dt;
            if (b.t >= b.life) {
               b.on = false;
               continue;
            }
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.vy += b.g * dt;
            if (b.kind === 1) {
               b.vx *= 1 - Math.min(1, dt * 3);
               b.vy *= 1 - Math.min(1, dt * 3);
            }
         }
      },
      draw(c) {
         for (let i = 0; i < pool.length; i++) {
            const b = pool[i];
            if (!b.on) continue;
            const u = b.t / b.life;
            c.fillStyle = b.c;
            if (b.kind === 1) {
               c.globalAlpha = 0.7 * (1 - u);
               const r = Math.max(1, Math.round(b.s * (1 + u * 1.5)));
               c.fillRect(Math.round(b.x) - r, Math.round(b.y) - Math.max(1, r - 1), r * 2, Math.max(1, r - 1) * 2);
               c.fillRect(Math.round(b.x) - Math.max(1, r - 1), Math.round(b.y) - r, Math.max(1, r - 1) * 2, r * 2);
            } else if (b.kind === 2) {
               c.globalAlpha = 1 - u * u;
               const len = Math.max(1, Math.round(b.s * (1 - u)));
               const dx = Math.sign(b.vx) || 0;
               const dy = Math.sign(b.vy) || 0;
               for (let k = 0; k <= len; k++) c.fillRect(Math.round(b.x) - dx * k, Math.round(b.y) - dy * k, 1, 1);
            } else {
               c.globalAlpha = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
               const s = Math.max(1, Math.round(b.s * (1 - u * 0.5)));
               c.fillRect(Math.round(b.x), Math.round(b.y), s, s);
            }
         }
         c.globalAlpha = 1;
      },
      live() {
         let k = 0;
         for (let i = 0; i < pool.length; i++) if (pool[i].on) k++;
         return k;
      },
      clear() {
         for (let i = 0; i < pool.length; i++) pool[i].on = false;
      }
   };
}

/** A shake that dies away. kick(4) = about four art pixels at its strongest. Off entirely with reduced motion. */
export type Shake = { kick: (amount: number) => void; step: (dt: number) => void; x: () => number; y: () => number };
export function createShake(rm: boolean, max = 5): Shake {
   let power = 0;
   let t = 0;
   return {
      kick: (a) => {
         if (!rm) power = Math.min(max, Math.max(power, a));
      },
      step: (dt) => {
         t += dt;
         power = power < 0.05 ? 0 : power * Math.exp(-dt * 9);
      },
      x: () => Math.round(Math.sin(t * 71) * power),
      y: () => Math.round(Math.cos(t * 53) * power * 0.7)
   };
}

/**
 * A spring that chases a target and overshoots: belly wobble, a hat that lags behind, a number that pops.
 * stiffness about 120 to 300, damping about 8 to 20.
 */
export type Spring = { v: number; vel: number; to: number; step: (dt: number) => number; kick: (impulse: number) => void; set: (v: number) => void };
export function createSpring(value = 0, stiffness = 180, damping = 12): Spring {
   const s: Spring = {
      v: value,
      vel: 0,
      to: value,
      step(dt) {
         // two half steps keep it stable on a slow frame
         const h = Math.min(0.05, dt) / 2;
         for (let i = 0; i < 2; i++) {
            s.vel += ((s.to - s.v) * stiffness - s.vel * damping) * h;
            s.v += s.vel * h;
         }
         return s.v;
      },
      kick(impulse) {
         s.vel += impulse;
      },
      set(v) {
         s.v = v;
         s.to = v;
         s.vel = 0;
      }
   };
   return s;
}

/** Floating score words ("+1", "nom!") with a fixed pool; drawn on the SCREEN canvas so the letters stay sharp. */
type Pop = { on: boolean; x: number; y: number; t: number; s: string; fill: string; line: string; size: number };
export type Pops = { add: (x: number, y: number, s: string, fill: string, line: string, size?: number) => void; step: (dt: number) => void; draw: (x: Ctx, font: string, rm: boolean) => void };
export function createPops(n = 6, life = 0.8): Pops {
   const pool: Pop[] = [];
   for (let i = 0; i < n; i++) pool.push({ on: false, x: 0, y: 0, t: 0, s: '', fill: '', line: '', size: 18 });
   return {
      add(x, y, s, fill, line, size = 18) {
         let p = pool[0];
         for (let i = 0; i < pool.length; i++) {
            if (!pool[i].on) {
               p = pool[i];
               break;
            }
            if (pool[i].t > p.t) p = pool[i];
         }
         p.on = true;
         p.x = x;
         p.y = y;
         p.t = 0;
         p.s = s;
         p.fill = fill;
         p.line = line;
         p.size = size;
      },
      step(dt) {
         for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            if (!p.on) continue;
            p.t += dt;
            if (p.t > life) p.on = false;
         }
      },
      draw(x, font, rm) {
         x.textAlign = 'center';
         x.textBaseline = 'middle';
         x.lineJoin = 'round';
         for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            if (!p.on) continue;
            const u = p.t / life;
            const k = rm ? 1 : u < 0.18 ? 0.5 + ease.back(u / 0.18) * 0.5 : 1;
            x.globalAlpha = u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
            x.save();
            x.translate(p.x, p.y - (rm ? 0 : ease.out(u) * p.size * 1.8));
            x.scale(k, k);
            x.font = `900 ${p.size}px ${font}`;
            x.lineWidth = Math.max(3, p.size / 5);
            x.strokeStyle = p.line;
            x.strokeText(p.s, 0, 0);
            x.fillStyle = p.fill;
            x.fillText(p.s, 0, 0);
            x.restore();
         }
         x.globalAlpha = 1;
      }
   };
}
