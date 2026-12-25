// Picture-only life for the two Base games (2026-12-25): breathing, squash, shadows, sparks, dust, a cached backdrop.
// Nothing in here knows which name is the right one, changes a rule, or makes a tap wait: the games read their sims
// after the fact and only draw. Built for cheap phones: fixed pools, no allocation per frame, no filters, no blur.

export type Spring = { x: number; v: number };
export const spring = (x = 0): Spring => ({ x, v: 0 });

/** One step toward `to` (k = pull, c = drag). Two half steps, so it stays steady at the loops' largest dt (0.05 s). */
export function springTo(s: Spring, to: number, k: number, c: number, dt: number) {
   const h = dt / 2;
   for (let i = 0; i < 2; i++) {
      s.v += (k * (to - s.x) - c * s.v) * h;
      s.x += s.v * h;
   }
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A small four-point glint centred on x,y. The caller sets fillStyle and alpha. */
export function star4(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
   ctx.beginPath();
   ctx.moveTo(x, y - s);
   ctx.quadraticCurveTo(x, y, x + s, y);
   ctx.quadraticCurveTo(x, y, x, y + s);
   ctx.quadraticCurveTo(x, y, x - s, y);
   ctx.quadraticCurveTo(x, y, x, y - s);
   ctx.fill();
}

export const BIT = { spark: 0, puff: 1, dust: 2, leaf: 3, ring: 4 } as const;
export const TINT = { gold: 0, white: 1, lilac: 2, tan: 3, leaf: 4, rose: 5 } as const;
const TINTS = ['#ffce1b', '#ffffff', '#d9cfe8', '#cdb48a', '#7fbf5a', '#f0a9a4'];

export type Bits = ReturnType<typeof createBits>;

/** A fixed pool of small bits (sparks, puffs, dust, leaves, rings). A new bit takes the oldest slot. */
export function createBits(n = 40) {
   const x = new Float32Array(n);
   const y = new Float32Array(n);
   const vx = new Float32Array(n);
   const vy = new Float32Array(n);
   const life = new Float32Array(n);
   const span = new Float32Array(n);
   const size = new Float32Array(n);
   const kind = new Uint8Array(n);
   const tint = new Uint8Array(n);
   let next = 0;
   let live = 0;
   // its own small generator: the same bits every time, and Math.random stays with the sims
   let seed = 0x2f6e2b1;
   const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
   };
   function add(k: number, c: number, px: number, py: number, pvx: number, pvy: number, sec: number, sz: number) {
      const i = next;
      next = (next + 1) % n;
      x[i] = px;
      y[i] = py;
      vx[i] = pvx;
      vy[i] = pvy;
      life[i] = span[i] = sec;
      size[i] = sz;
      kind[i] = k;
      tint[i] = c;
   }
   /** `count` bits thrown from a point (or from anywhere within ±`wide` of it), around `dir` (radians, -PI/2 = up) within ±`spread`. */
   function burst(
      k: number,
      c: number,
      px: number,
      py: number,
      count: number,
      dir: number,
      spread: number,
      speed: number,
      sec: number,
      sz: number,
      wide = 0
   ) {
      for (let j = 0; j < count; j++) {
         const a = dir + (rnd() * 2 - 1) * spread;
         const sp = speed * (0.55 + rnd() * 0.45);
         const at = wide ? px + (rnd() * 2 - 1) * wide : px;
         add(k, c, at, py, Math.cos(a) * sp, Math.sin(a) * sp, sec * (0.7 + rnd() * 0.3), sz * (0.7 + rnd() * 0.6));
      }
   }
   /** A ring that opens from r0 to r1 and fades. */
   function ring(c: number, px: number, py: number, r0: number, r1: number, sec: number) {
      add(BIT.ring, c, px, py, r0, r1, sec, 0);
   }
   function step(dt: number) {
      live = 0;
      for (let i = 0; i < n; i++) {
         if (life[i] <= 0) continue;
         life[i] -= dt;
         if (life[i] <= 0) continue;
         live++;
         const k = kind[i];
         if (k === BIT.ring) continue;
         const drag = k === BIT.spark ? 1.6 : k === BIT.leaf ? 1.2 : 3;
         vy[i] += (k === BIT.spark ? 360 : k === BIT.leaf ? 220 : k === BIT.dust ? 40 : -30) * dt;
         vx[i] -= vx[i] * drag * dt;
         vy[i] -= vy[i] * drag * dt;
         x[i] += vx[i] * dt;
         y[i] += vy[i] * dt;
      }
   }
   function draw(ctx: CanvasRenderingContext2D) {
      if (!live) return;
      for (let i = 0; i < n; i++) {
         if (life[i] <= 0) continue;
         const f = life[i] / span[i];
         const k = kind[i];
         const col = TINTS[tint[i]];
         if (k === BIT.ring) {
            const q = 1 - f * f;
            ctx.globalAlpha = f * 0.9;
            ctx.strokeStyle = col;
            ctx.lineWidth = 1 + 3 * f;
            ctx.beginPath();
            ctx.arc(x[i], y[i], vx[i] + (vy[i] - vx[i]) * q, 0, 7);
            ctx.stroke();
            continue;
         }
         ctx.fillStyle = col;
         if (k === BIT.spark) {
            ctx.globalAlpha = Math.min(1, f * 2.2);
            star4(ctx, x[i], y[i], size[i] * (0.5 + 0.5 * f));
         } else if (k === BIT.leaf) {
            ctx.globalAlpha = Math.min(1, f * 3);
            ctx.beginPath();
            ctx.ellipse(x[i], y[i], size[i], size[i] * 0.45, i + (1 - f) * 5, 0, 7);
            ctx.fill();
         } else {
            // puff and dust: soft dots that grow as they fade
            ctx.globalAlpha = f * (k === BIT.puff ? 0.5 : 0.6);
            ctx.beginPath();
            ctx.arc(x[i], y[i], size[i] * (0.6 + (1 - f) * 1.1), 0, 7);
            ctx.fill();
         }
      }
      ctx.globalAlpha = 1;
   }
   const clear = () => {
      life.fill(0);
      live = 0;
   };
   return { burst, ring, step, draw, clear, live: () => live };
}

export type Mood = 'hope' | 'cheer' | 'oops';
/** How Moodeng's picture is shown right now. `shown` trails the sim's mood by a blink (the squash before the swap). */
export type Actor = { shown: Mood; next: Mood; swapIn: number; sq: Spring; lean: Spring; hopT: number; t: number };
export const createActor = (mood: Mood = 'hope'): Actor => ({
   shown: mood,
   next: mood,
   swapIn: 0,
   sq: spring(),
   lean: spring(),
   hopT: 9,
   t: 0
});

const HOP = 0.34;
const HOPS = 3;

/** Follow the sim's mood: a short squash down, the new picture, a stretch back up. `leanTo` in radians. */
export function stepActor(a: Actor, mood: Mood, leanTo: number, dt: number) {
   a.t += dt;
   a.hopT += dt;
   if (mood !== a.next) {
      a.next = mood;
      a.swapIn = 0.07;
      a.sq.v -= 2.4;
   }
   if (a.swapIn > 0) {
      a.swapIn -= dt;
      if (a.swapIn <= 0) {
         a.shown = a.next;
         a.sq.v += 5;
         if (a.shown === 'cheer') a.hopT = 0;
         if (a.shown === 'oops') a.lean.v -= 0.9;
      }
   }
   springTo(a.sq, 0, 240, 15, dt);
   springTo(a.lean, leanTo, 70, 13, dt);
}

/** Put her at rest in the sim's mood (the loop is about to stop, or motion is off). */
export function restActor(a: Actor, mood: Mood) {
   a.shown = a.next = mood;
   a.swapIn = 0;
   a.sq.x = a.sq.v = a.lean.x = a.lean.v = 0;
   a.hopT = 9;
}

/** Draw her standing on feetY, centred on cx, h tall. `still` = no breathing, lean, squash or hop. */
export function drawActor(
   ctx: CanvasRenderingContext2D,
   img: HTMLImageElement,
   cx: number,
   feetY: number,
   h: number,
   a: Actor,
   o: { hop: number; gain: number; shadow: string | null; still: boolean }
) {
   const w = (h * img.naturalWidth) / img.naturalHeight;
   let up = 0;
   let sy = 1;
   let lean = 0;
   if (!o.still) {
      if (a.shown === 'cheer' && a.hopT < HOP * HOPS) {
         const f = (a.hopT % HOP) / HOP;
         const air = 4 * f * (1 - f);
         up = air * o.hop * (1 - 0.22 * Math.floor(a.hopT / HOP));
         // soft body: flat as she touches down, long on the way up
         sy += 0.05 * air - 0.07 * Math.max(0, 1 - 7 * Math.min(f, 1 - f));
      }
      sy += a.sq.x * o.gain + Math.sin(a.t * 2.3) * 0.012;
      lean = a.lean.x;
   }
   if (o.shadow) {
      const k = 1 - (0.3 * up) / Math.max(1, o.hop);
      ctx.fillStyle = o.shadow;
      ctx.beginPath();
      ctx.ellipse(cx, feetY - 1, w * 0.4 * k, Math.max(2, h * 0.06) * k, 0, 0, 7);
      ctx.fill();
   }
   ctx.save();
   ctx.translate(cx, feetY - up);
   if (lean) ctx.rotate(lean);
   if (sy !== 1) ctx.scale(1 - (sy - 1) * 0.7, sy);
   ctx.drawImage(img, -w / 2, -h, w, h);
   ctx.restore();
}

/** The part of a scene that never moves, painted once per size and copied each frame (one draw instead of a scaled
 * photo plus a wash). `paint` gets once = true then. Without a second canvas it paints straight onto the scene every
 * frame, as the games did before, with once = false: leave the gradients out in that case. */
export function createLayer() {
   let cv: HTMLCanvasElement | null = null;
   let c2: CanvasRenderingContext2D | null = null;
   let kw = -1;
   let kh = -1;
   let kd = -1;
   let ks = -1;
   let tried = false;
   return {
      draw(
         ctx: CanvasRenderingContext2D,
         w: number,
         h: number,
         d: number,
         stamp: number,
         paint: (c: CanvasRenderingContext2D, w: number, h: number, once: boolean) => void
      ) {
         if (!tried) {
            tried = true;
            try {
               cv = typeof document === 'undefined' ? null : document.createElement('canvas');
               c2 = cv ? cv.getContext('2d') : null;
            } catch {
               c2 = null;
            }
         }
         if (!cv || !c2 || c2 === ctx) {
            paint(ctx, w, h, false);
            return;
         }
         if (w !== kw || h !== kh || d !== kd || stamp !== ks) {
            kw = w;
            kh = h;
            kd = d;
            ks = stamp;
            cv.width = Math.round(w * d);
            cv.height = Math.round(h * d);
            c2.setTransform(d, 0, 0, d, 0, 0);
            paint(c2, w, h, true);
         }
         ctx.drawImage(cv, 0, 0, w, h);
      }
   };
}

/** A small soft dot of light to stamp with drawImage (made once). null where a second canvas is not to be had. */
export function glowSprite(rgb: string, px = 64): HTMLCanvasElement | null {
   try {
      const cv = typeof document === 'undefined' ? null : document.createElement('canvas');
      const c = cv ? cv.getContext('2d') : null;
      if (!cv || !c) return null;
      cv.width = cv.height = px;
      glow(c, px / 2, px / 2, px / 2, rgb, 1);
      return cv;
   } catch {
      return null;
   }
}

/** Darker toward the corners. Paint-once work: call it from a layer's paint, not every frame. */
export function vignette(c: CanvasRenderingContext2D, w: number, h: number, rgb: string, alpha: number) {
   const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.6);
   g.addColorStop(0, `rgba(${rgb},0)`);
   g.addColorStop(1, `rgba(${rgb},${alpha})`);
   c.fillStyle = g;
   c.fillRect(0, 0, w, h);
}

/** A soft pool of light. Paint-once work, like vignette. */
export function glow(c: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, alpha: number) {
   const g = c.createRadialGradient(x, y, 0, x, y, r);
   g.addColorStop(0, `rgba(${rgb},${alpha})`);
   g.addColorStop(1, `rgba(${rgb},0)`);
   c.fillStyle = g;
   c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

/** A few slow specks of light drifting up. Their places come from the clock alone: no state, nothing to allocate. */
export function drawMotes(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, n: number, color: string, alpha: number) {
   ctx.fillStyle = color;
   for (let i = 0; i < n; i++) {
      const u = (i * 0.618034 + 0.13) % 1;
      const rise = (t * (0.016 + 0.005 * (i % 3)) + i * 0.37) % 1;
      const tw = 0.5 + 0.5 * Math.sin(t * (0.9 + 0.13 * i) + i * 2.1);
      // fade in at the bottom and out at the top, so none pops
      const edge = Math.min(1, rise * 6, (1 - rise) * 6);
      ctx.globalAlpha = alpha * tw * edge;
      ctx.beginPath();
      ctx.arc(u * w + Math.sin(t * (0.21 + 0.05 * i) + i * 1.7) * 14, h + 6 - rise * (h + 12), 1.1 + (i % 3) * 0.5, 0, 7);
      ctx.fill();
   }
   ctx.globalAlpha = 1;
}
