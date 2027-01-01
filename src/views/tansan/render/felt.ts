// What the three races are drawn with: the felt characters (16 frames each on one sheet), painted
// backgrounds, and a canvas that is only repainted where something moved. Picture only: nothing here reads input or
// touches a sim. Every size and place is in field units (the 320-wide play field); the board turns them into pixels.
import { ASSET } from '@/views/tansan/config';
import { clamp, type Ctx, img, ready } from '@/views/tansan/render/draw';

export { clamp };
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export const easeOut = (u: number) => 1 - (1 - u) * (1 - u);
export const easeIn = (u: number) => u * u;
export const easeBack = (u: number) => 1 + 2.9 * Math.pow(u - 1, 3) + 1.9 * Math.pow(u - 1, 2);

// ── pictures ────────────────────────────────────────────────────────────────────────────────────────────────

/** One character's sheet: 4 x 4 frames of w x h px; (ax, ay) = the spot it stands on, the same in every frame. */
type Sheet = { file: string; w: number; h: number; ax: number; ay: number; /** there is no still of it: nothing is drawn before the sheet is there */ still?: false };
export const SHEETS = {
   /** Moodeng sitting with her bamboo: 1-3 mouth opens, 4-5 the bite, 6-10 chewing, 11-12 swallows, 13-16 back. */
   munch: { file: 'bamboo', w: 175, h: 226, ax: 82, ay: 222 },
   pio: { file: 'pio', w: 122, h: 144, ax: 58, ay: 140 },
   kiko: { file: 'kiko', w: 116, h: 137, ax: 54, ay: 134 },
   tala: { file: 'tala', w: 127, h: 137, ax: 56, ay: 134 },
   /** Moodeng catching food: 1-3 looks up, 4-7 mouth opens wider, 8-9 snaps shut, 10-13 chews, 14-16 settles. */
   bite: { file: 'bite', w: 225, h: 265, ax: 109.4, ay: 262 },
   /** Moodeng pulling to the right: 1-4 leans back, 5-8 is pulled forward, 9-12 heaves with one foot up, 13-16 eases. */
   tug: { file: 'tug', w: 259, h: 259, ax: 108.1, ay: 255.7 },
   /** The shark on the rope: 1-4 dragged, 5-8 resists, 9-12 dragged again, 13-16 settles. (ax, ay) = under his middle. */
   shark: { file: 'shark', w: 317, h: 200, ax: 146.3, ay: 196 },
   /** Moodeng the baker (Morning Rush): 1-4 waits (3 blinks, 4 looks up), 5-8 takes a bread, 9-12 hands it over and cheers, 13-16 oops. */
   baker: { file: 'baker', w: 180, h: 236, ax: 84.3, ay: 235 },
   /** The baker again, as tall: 1-4 gets ready, 5-8 takes a tray out of the oven, 9-12 kneads, 13 worried, 14 jumps, 15 bows, 16 waves. */
   moo2: { file: 'moo2', w: 214, h: 237, ax: 101, ay: 236, still: false }
} as const satisfies Record<string, Sheet>;
export type SheetId = keyof typeof SHEETS;
/** Where the rope meets her paws and the shark's knot, in every frame (px in the cell). */
export const PAWS = [[50, 138], [49, 135], [47, 135], [39, 135], [43, 135], [39, 137], [24, 137], [3, 141], [7, 142], [29, 139], [44, 131], [54, 123], [52, 132], [46, 136], [42, 136], [50, 137]] as const;
export const KNOT = [[273, 165], [270, 164], [265, 165], [255, 167], [252, 169], [242, 172], [235, 174], [238, 173], [237, 174], [248, 171], [251, 167], [249, 166], [258, 166], [264, 166], [272, 167], [275, 166]] as const;

export const sheetUrl = (id: SheetId) => `felt/${SHEETS[id].file}.webp`;
export const stillUrl = (id: SheetId) => `felt/${SHEETS[id].file}-1.webp`;

/** A picture that can be drawn at once, with its own size in px. */
export type Picture = { src: CanvasImageSource; w: number; h: number };
const PICTURES = new Map<string, Picture | null>();
/**
 * A picture once it can be drawn without holding up a frame: the browser unpacks it beside the page where it can
 * (createImageBitmap), else it comes as an ordinary image. Null until then; the first call asks for it.
 */
export function picture(name: string): Picture | null {
   const have = PICTURES.get(name);
   if (have) return have;
   if (have === undefined) {
      PICTURES.set(name, null);
      if (typeof createImageBitmap === 'function' && typeof fetch === 'function')
         fetch(ASSET(name))
            .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
            .then((b) => createImageBitmap(b))
            .then((b) => void PICTURES.set(name, { src: b, w: b.width, h: b.height }))
            .catch(() => void PLAIN.add(name));
      else PLAIN.add(name);
   }
   if (!PLAIN.has(name)) return null;
   const i = img(name);
   if (!ready(i)) return null;
   const p = { src: i, w: i.naturalWidth, h: i.naturalHeight };
   PICTURES.set(name, p);
   return p;
}
/** Let go of every unpacked picture but these: one race's worth at a time is enough on a small phone. */
export function keepPictures(names: readonly string[]): void {
   for (const [name, p] of PICTURES) {
      if (!p || names.includes(name)) continue;
      PICTURES.delete(name);
      if (typeof ImageBitmap === 'function' && p.src instanceof ImageBitmap) p.src.close();
   }
}
/** Pictures that come as an ordinary image. */
const PLAIN = new Set<string>();

const canvas = (w: number, h: number): [HTMLCanvasElement, Ctx] | null => {
   if (typeof document === 'undefined') return null;
   const cv = document.createElement('canvas');
   cv.width = Math.max(1, Math.round(w));
   cv.height = Math.max(1, Math.round(h));
   const c = cv.getContext('2d');
   return c ? [cv, c] : null;
};

// ── when the phone empties a canvas ──
// A page that comes back from the background, or a phone short of memory, can lose what was drawn: on the play canvas and
// on every ready-made drawing. Each of them remembers the round it was made in; a new round makes them all again, once.

let round = 0;
/** Everything is painted again in the next frame. */
export const repaint = () => void round++;
/** Paint again whenever the page is shown again or the canvas gets its memory back. Returns the undo. */
export function watchCanvas(cv: HTMLCanvasElement): () => void {
   const shown = () => {
      if (!document.hidden) repaint();
   };
   document.addEventListener('visibilitychange', shown);
   window.addEventListener('pageshow', repaint);
   cv.addEventListener('contextrestored', repaint);
   return () => {
      document.removeEventListener('visibilitychange', shown);
      window.removeEventListener('pageshow', repaint);
      cv.removeEventListener('contextrestored', repaint);
   };
}

// ── the board ───────────────────────────────────────────────────────────────────────────────────────────────

const TILE = 48;
export type Board = {
   /** Pixels per field unit. */
   s: () => number;
   /** Start a frame: put the background back where the last frame drew. `key` changes when the background does. */
   begin: (x: Ctx, W: number, H: number, ox: number, oy: number, key: string, paint: (c: Ctx, W: number, H: number) => void) => void;
   end: () => void;
   ctx: () => Ctx;
   /** Something was drawn here (field units): the next frame puts the background back. Everything drawn must be marked. */
   mark: (x: number, y: number, w: number, h: number) => void;
   /** A ready-made picture, unscaled, its top left on the nearest whole pixel. */
   blit: (cv: HTMLCanvasElement, x: number, y: number) => void;
};

/**
 * The play canvas. The painted background is kept in a second canvas of the same size; a frame copies back only the
 * tiles the last frame drew on, so a phone without a graphics chip never fills the whole screen again.
 */
export function createBoard(): Board {
   let back: HTMLCanvasElement | null = null;
   let backKey = '';
   let cols = 0;
   let rows = 0;
   let dirty = new Uint8Array(0);
   let all = true;
   let x!: Ctx;
   let s = 2;
   let ox = 0;
   let oy = 0;
   return {
      s: () => s,
      ctx: () => x,
      begin(ctx, W, H, ofx, ofy, key, paint) {
         x = ctx;
         const pw = ctx.canvas?.width || Math.round(W * 2);
         const ph = ctx.canvas?.height || Math.round(H * 2);
         s = pw / W;
         ox = ofx;
         oy = ofy;
         const k = `${key}|${pw}x${ph}|${round}`;
         if (k !== backKey) {
            backKey = k;
            all = true;
            cols = Math.ceil(pw / TILE);
            rows = Math.ceil(ph / TILE);
            dirty = new Uint8Array(cols * rows);
            const made = back && back.width === pw && back.height === ph ? ([back, back.getContext('2d')] as const) : canvas(pw, ph);
            const c = made?.[1];
            back = made && c ? made[0] : null;
            if (c) {
               c.setTransform(s, 0, 0, s, 0, 0);
               paint(c, W, H);
            }
         }
         x.save();
         x.setTransform(1, 0, 0, 1, 0, 0);
         if (back) {
            if (all) x.drawImage(back, 0, 0);
            else
               for (let r = 0; r < rows; r++)
                  for (let c0 = 0; c0 < cols; c0++) {
                     if (!dirty[r * cols + c0]) continue;
                     let c1 = c0;
                     while (c1 < cols && dirty[r * cols + c1]) c1++;
                     const px = c0 * TILE;
                     const py = r * TILE;
                     const w = Math.min(pw, c1 * TILE) - px;
                     const h = Math.min(ph, py + TILE) - py;
                     x.drawImage(back, px, py, w, h, px, py, w, h);
                     c0 = c1;
                  }
         }
         all = !back;
         dirty.fill(0);
         x.setTransform(s, 0, 0, s, ox * s, oy * s);
         x.imageSmoothingEnabled = true;
      },
      end() {
         x.restore();
      },
      mark(mx, my, w, h) {
         const c0 = Math.max(0, Math.floor(((mx + ox) * s - 2) / TILE));
         const c1 = Math.min(cols - 1, Math.floor(((mx + w + ox) * s + 2) / TILE));
         const r0 = Math.max(0, Math.floor(((my + oy) * s - 2) / TILE));
         const r1 = Math.min(rows - 1, Math.floor(((my + h + oy) * s + 2) / TILE));
         for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) dirty[r * cols + c] = 1;
      },
      blit(cv, bx, by) {
         x.setTransform(1, 0, 0, 1, 0, 0);
         x.drawImage(cv, Math.round((bx + ox) * s), Math.round((by + oy) * s));
         x.setTransform(s, 0, 0, s, ox * s, oy * s);
         this.mark(bx, by, cv.width / s, cv.height / s);
      }
   };
}

/** A drawing made once at the size it is shown, then only copied. Made again when the size changes. */
export type Stamp = (b: Board) => HTMLCanvasElement | null;
export function stamp(w: number, h: number, draw: (c: Ctx) => void, key: () => string = () => ''): Stamp {
   let made: HTMLCanvasElement | null = null;
   let k = '';
   return (b) => {
      const now = `${b.s()}|${key()}|${round}`;
      if (now !== k) {
         k = now;
         const cv = canvas(w * b.s(), h * b.s());
         made = cv?.[0] ?? null;
         if (cv) {
            cv[1].scale(b.s(), b.s());
            cv[1].imageSmoothingQuality = 'high';
            draw(cv[1]);
         }
      }
      return made;
   };
}

/** Lay a painted background over W x H so that its row `line` (0..1 of the picture) lies on y = `at`. */
export function backdrop(c: Ctx, name: string, W: number, H: number, line: number, at: number, plain: readonly [string, string, string]): void {
   const i = picture(name);
   if (!i) {
      // until it arrives: its own sky and ground, flat
      c.fillStyle = plain[0];
      c.fillRect(0, 0, W, H);
      c.fillStyle = plain[1];
      c.fillRect(0, at * 0.72, W, H);
      c.fillStyle = plain[2];
      c.fillRect(0, at, W, H);
      return;
   }
   const k = Math.max(W / i.w, at / (i.h * line), (H - at) / (i.h * (1 - line)));
   c.drawImage(i.src, (W - i.w * k) / 2, at - i.h * line * k, i.w * k, i.h * k);
}

// ── the characters ──────────────────────────────────────────────────────────────────────────────────────────

export type Pose = { sx?: number; sy?: number; rot?: number; flip?: boolean; red?: number; /** rows shown, from the top (0..1): standing in water */ cut?: number };
export type Actor = {
   /** Draw frame 0..15 standing on (x, y), `h` tall. Before the sheet is there (and with motion off) frame 1 stands still. */
   draw: (b: Board, frame: number, x: number, y: number, h: number, pose?: Pose) => void;
   /** Make one more frame ready; called once a frame so that no single frame has to make many. */
   warm: (b: Board, h: number) => boolean;
   moving: () => boolean;
};
export function createActor(id: SheetId, rm: boolean): Actor {
   const a = SHEETS[id];
   const cells: (HTMLCanvasElement | null)[] = new Array(17).fill(null);
   const reds = new Map<number, HTMLCanvasElement | null>();
   let at = 0;
   let made = round;
   // ask for both at once: the small still first
   const still = () => ('still' in a ? null : picture(stillUrl(id)));
   still();
   if (!rm) picture(sheetUrl(id));
   const sheet = () => (rm ? null : picture(sheetUrl(id)));
   const size = (b: Board, h: number) => {
      const k = (h * b.s()) / a.h;
      if (Math.abs(k - at) < 0.0005 && made === round) return;
      at = k;
      made = round;
      cells.fill(null);
      reds.clear();
   };
   const make = (k: number, n: number): HTMLCanvasElement | null => {
      const src = n === 16 ? still() : sheet();
      if (!src) return null;
      const cv = canvas(a.w * k, a.h * k);
      if (!cv) return null;
      cv[1].imageSmoothingQuality = 'high';
      const q = n === 16 ? 0 : n;
      cv[1].drawImage(src.src, (q % 4) * a.w, (q >> 2) * a.h, a.w, a.h, 0, 0, cv[0].width, cv[0].height);
      return (cells[n] = cv[0]);
   };
   const get = (frame: number) => {
      const n = ((Math.floor(frame) % 16) + 16) % 16;
      return cells[n] ?? make(at, n) ?? cells[16] ?? make(at, 16);
   };
   return {
      moving: () => Boolean(sheet()),
      warm(b, h) {
         size(b, h);
         if (!cells[16] && !('still' in a)) return Boolean(make(at, 16));
         if (!sheet()) return false;
         for (let n = 0; n < 16; n++) if (!cells[n]) return Boolean(make(at, n));
         return false;
      },
      draw(b, frame, x, y, h, pose) {
         size(b, h);
         let cv = get(frame);
         if (!cv) return;
         const k = h / a.h;
         const { sx = 1, sy = 1, rot = 0, flip = false, red = 0, cut = 1 } = pose ?? {};
         const plain = cv;
         if (sx === 1 && sy === 1 && !rot && !flip && cut === 1 && !red) {
            b.blit(cv, x - a.ax * k, y - a.ay * k);
            return;
         }
         const c = b.ctx();
         c.save();
         c.translate(x, y);
         if (rot) c.rotate(rot);
         c.scale(flip ? -sx : sx, sy);
         const put = (p: HTMLCanvasElement) => {
            if (cut === 1) c.drawImage(p, -a.ax * k, -a.ay * k, a.w * k, h);
            else c.drawImage(p, 0, 0, p.width, Math.max(1, p.height * cut), -a.ax * k, -a.ay * k, a.w * k, h * cut);
         };
         put(cv);
         if (red > 0.01) {
            const n = ((Math.floor(frame) % 16) + 16) % 16;
            cv = reds.get(n) ?? null;
            if (!cv) {
               const t = canvas(plain.width, plain.height);
               if (t) {
                  t[1].drawImage(plain, 0, 0);
                  t[1].globalCompositeOperation = 'source-atop';
                  t[1].fillStyle = '#e8462a';
                  t[1].fillRect(0, 0, plain.width, plain.height);
                  reds.set(n, (cv = t[0]));
               }
            }
            if (cv) {
               c.globalAlpha = red;
               put(cv);
               c.globalAlpha = 1;
            }
         }
         c.restore();
         const r = rot ? Math.hypot(a.w * k, h) * 1.1 : 0;
         if (rot) b.mark(x - r, y - r, r * 2, r * 2);
         else b.mark(x - Math.max(a.ax, a.w - a.ax) * k * sx - 1, y - a.ay * k * sy - 1, Math.max(a.ax, a.w - a.ax) * 2 * k * sx + 2, h * sy + 2);
      }
   };
}

/** One of the app's other felt pictures (Moodeng cheering, thinking), standing on (x, y). */
export function drawPicture(b: Board, name: string, x: number, y: number, h: number, sx = 1, sy = 1, cut = 1): boolean {
   const i = picture(name);
   if (!i) return false;
   const w = (h * i.w) / i.h;
   const c = b.ctx();
   c.drawImage(i.src, 0, 0, i.w, i.h * cut, x - (w * sx) / 2, y - h * sy, w * sx, h * sy * cut);
   b.mark(x - (w * sx) / 2, y - h * sy, w * sx, h * sy);
   return true;
}

const HEADS = { you: 0, pio: 1, kiko: 2, tala: 3 } as const;
export type HeadId = keyof typeof HEADS;
/** The four faces share one small picture. */
export const HEADS_URL = 'felt/heads.webp';
export const headAt = (id: HeadId) => HEADS[id];
/** A face is this much wider than it is tall (ears and horns). */
export const HEAD_WIDE = 118 / 96;
export function paintHead(c: Ctx, id: HeadId, x: number, y: number, tall: number): void {
   const i = picture(HEADS_URL);
   if (i) c.drawImage(i.src, (HEADS[id] * i.w) / 4, 0, i.w / 4, i.h, x, y, tall * HEAD_WIDE, tall);
}

// ── small things that fly ───────────────────────────────────────────────────────────────────────────────────

/** 'leaf' turns as it falls, 'crumb' is a round bit, 'puff' a cloud that grows and fades, 'drop' water, 'paper' confetti. */
export type BitKind = 'leaf' | 'crumb' | 'puff' | 'drop' | 'paper';
type Bit = { on: boolean; kind: BitKind; x: number; y: number; vx: number; vy: number; g: number; t: number; life: number; r: number; c: string; a: number; w: number };
export function createBits(n: number) {
   const pool: Bit[] = Array.from({ length: n }, () => ({ on: false, kind: 'crumb', x: 0, y: 0, vx: 0, vy: 0, g: 0, t: 0, life: 1, r: 1, c: '#fff', a: 0, w: 0 }));
   const G: Record<BitKind, number> = { leaf: 260, crumb: 520, puff: 0, drop: 560, paper: 240 };
   return {
      add(kind: BitKind, x: number, y: number, vx: number, vy: number, life: number, r: number, c: string) {
         let b = pool[0];
         for (const q of pool) {
            if (!q.on) {
               b = q;
               break;
            }
            if (q.t / q.life > b.t / b.life) b = q;
         }
         Object.assign(b, { on: true, kind, x, y, vx, vy, g: G[kind], t: 0, life, r, c, a: Math.random() * 6.28, w: Math.random() * 14 - 7 });
      },
      step(dt: number) {
         for (const b of pool) {
            if (!b.on) continue;
            b.t += dt;
            if (b.t >= b.life) {
               b.on = false;
               continue;
            }
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.vy += b.g * dt;
            b.a += b.w * dt;
            const drag = b.kind === 'puff' ? 3.2 : b.kind === 'leaf' || b.kind === 'paper' ? 1.6 : 0;
            if (drag) {
               b.vx *= 1 - Math.min(1, dt * drag);
               b.vy *= 1 - Math.min(1, dt * drag * 0.6);
            }
         }
      },
      draw(board: Board) {
         const c = board.ctx();
         for (const b of pool) {
            if (!b.on) continue;
            const u = b.t / b.life;
            const r = b.kind === 'puff' ? b.r * (0.7 + u * 1.3) : b.r;
            c.globalAlpha = b.kind === 'puff' ? 0.55 * (1 - u) : u < 0.7 ? 1 : (1 - u) / 0.3;
            c.fillStyle = b.c;
            c.beginPath();
            if (b.kind === 'leaf') c.ellipse(b.x, b.y, r, r * 0.42, b.a, 0, 6.3);
            else if (b.kind === 'paper') c.ellipse(b.x, b.y, r, Math.max(0.4, Math.abs(Math.cos(b.a * 2)) * r), b.a, 0, 6.3);
            else if (b.kind === 'puff') c.ellipse(b.x, b.y, r, r * 0.72, 0, 0, 6.3);
            else c.ellipse(b.x, b.y, r, r, 0, 0, 6.3);
            c.fill();
            board.mark(b.x - r, b.y - r, r * 2, r * 2);
         }
         c.globalAlpha = 1;
      },
      live: () => pool.reduce((k, b) => k + (b.on ? 1 : 0), 0)
   };
}

/** A soft shadow on the ground. */
export function shadow(b: Board, x: number, y: number, rx: number, alpha = 0.2, color = '#4a2f1c'): void {
   const c = b.ctx();
   c.fillStyle = color;
   for (let i = 0; i < 2; i++) {
      c.globalAlpha = alpha * (i ? 0.6 : 0.5);
      c.beginPath();
      c.ellipse(x, y, rx * (i ? 0.78 : 1), rx * (i ? 0.15 : 0.2), 0, 0, 6.3);
      c.fill();
   }
   c.globalAlpha = 1;
   b.mark(x - rx, y - rx * 0.2, rx * 2, rx * 0.4);
}

/** A five-pointed star, for a dizzy head and the double loaf. */
export function star(c: Ctx, x: number, y: number, r: number, turn: number, fill: string): void {
   c.beginPath();
   for (let i = 0; i < 10; i++) {
      const a = turn - Math.PI / 2 + (i * Math.PI) / 5;
      const q = i % 2 ? r * 0.5 : r;
      c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
   }
   c.closePath();
   c.lineJoin = 'round';
   c.lineWidth = r * 0.45;
   c.strokeStyle = fill;
   c.fillStyle = fill;
   c.stroke();
   c.fill();
}
