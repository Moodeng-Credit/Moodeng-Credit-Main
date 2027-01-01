// The picture of a level: the shop window at dawn, who stands at the counter, what they want and how long they will
// still wait, and Moodeng between them and her table. Picture only: it reads the sim and its cues and changes nothing.
// The trays and the breads in flight are page elements over the table (Level.tsx); everything here is in field units
// (the 320-wide play field) on one canvas that ends where the table begins.
import type { Ctx } from '@/views/tansan/render/draw';
import {
   type Actor,
   clamp,
   createActor,
   createBits,
   createBoard,
   easeOut,
   keepPictures,
   lerp,
   type Picture,
   picture,
   SHEETS,
   sheetUrl,
   type Stamp,
   stamp,
   stillUrl
} from '@/views/tansan/render/felt';
import { BIT, BITS, LIKELY, lookAhead, MOO2, MORE, there } from '@/views/tansan/rush/more';
import { fedAt, GUEST, guestFrame, guestSheet, HAPPY, LATE, WORRIED } from '@/views/tansan/rush/poses';
import { FLAME } from '@/views/tansan/rush/streak';
import { type Bread, BREADS, type Cue, type Guest, type Rush, starsFor, THANKS, TICKS, WALK, type Who } from '@/views/tansan/rush/sim';

export const CUSTOMERS = 'rush/customers.webp';
export const THINGS = 'rush/things.webp';
export const SHOP = 'rush/shop.webp';
/** What a level cannot be played without, then the rest. */
export const NEEDED = [THINGS, CUSTOMERS] as const;
export const PICTURES = [...NEEDED, SHOP, stillUrl('baker'), sheetUrl('baker'), FLAME] as const;
/**
 * Ask for the level's pictures (the street does, while they look at it). With motion off her moving frames are never asked
 * for. The frames of the customers come behind all that, in the order of `who`; no level waits for them.
 */
export const openShop = (rm: boolean, who: readonly Who[] = LIKELY) => {
   const list = PICTURES.filter((p) => !rm || p !== sheetUrl('baker'));
   keepPictures([...list, ...MORE]);
   list.forEach(picture);
   lookAhead(who, () => list.every((n) => picture(n)));
};
export const shopReady = () => NEEDED.every((n) => picture(n));

/** customers.webp: 6 x 3 cells of 155 x 171, each of them waiting and then happy, feet on the cell's last row. */
const CELL = { w: 155, h: 171, ax: 77 };
const CAST: Record<Who, { at: number; tall: number }> = {
   pio: { at: 0, tall: 156 },
   kiko: { at: 2, tall: 159 },
   tala: { at: 4, tall: 151 },
   hen: { at: 6, tall: 161 },
   pup: { at: 8, tall: 106 },
   cat: { at: 10, tall: 152 },
   maya: { at: 12, tall: 150 },
   gecko: { at: 14, tall: 148 },
   shark: { at: 16, tall: 167 }
};
/** things.webp: cells of 104; the six breads on top, then the tray (two wide), the bag, the star and the empty star. */
const THING = 104;
/** Until the picture is there (or if it never comes) a bread is a plain shape of its own colour. */
export const BREAD_TINT: Record<Bread, string> = {
   pandesal: '#dd9a4b',
   ensaymada: '#f6dc84',
   spanish: '#8a5426',
   ube: '#8d4fb5',
   coco: '#5b2a14',
   monay: '#efe3d0'
};
const WHO_TINT: Record<Who, string> = {
   pio: '#9dad72',
   kiko: '#6a5145',
   tala: '#dc9a3b',
   hen: '#efe2cc',
   pup: '#d8a566',
   cat: '#4d484b',
   maya: '#8a5b3c',
   gecko: '#5cb9b2',
   shark: '#7289a1'
};

export type Layout = {
   /** Page px per field unit, the field's size, and how far it stands from the left edge. */
   k: number;
   W: number;
   H: number;
   ox: number;
   /** Where the table begins. */
   table: number;
   sill: number;
   /** How tall a grown customer is, and Moodeng. */
   guest: number;
   moo: number;
   slots: number[];
   trays: { x: number; y: number; w: number; h: number }[];
};
/** Of a customer, this much stands over the sill; of Moodeng, over the table. */
const OVER = 0.86;
const MOO_OVER = 0.8;

export function layoutShop(cw: number, ch: number, places: number, trays: number): Layout {
   const k = Math.min(cw / 320, ch / 372);
   const W = cw / k;
   const H = ch / k;
   const cols = trays <= 2 ? 2 : trays === 4 ? 2 : 3;
   const rows = Math.ceil(trays / cols);
   const gap = 8;
   const w = Math.min(132, (320 - 20 - gap * (cols - 1)) / cols);
   const h = rows === 1 ? clamp(H * 0.2, 80, 100) : clamp(H * 0.155, 64, 84);
   const tableH = rows * h + (rows - 1) * 7 + 20;
   const table = H - tableH;
   const moo = clamp(table * 0.44, 80, 176);
   const sill = table - MOO_OVER * moo - 4;
   // as tall as the window lets them be, and never so wide that two neighbours stand in each other
   const guest = clamp((sill - 52) / OVER, 72, [200, 168, 128][places - 1]);
   const at = Array.from({ length: trays }, (_, i) => {
      const r = Math.floor(i / cols);
      const inRow = Math.min(cols, trays - r * cols);
      const c = i - r * cols;
      return { x: 160 + (c - inRow / 2) * (w + gap) + gap / 2, y: table + 9 + r * (h + 7), w, h };
   });
   return {
      k,
      W,
      H,
      ox: (W - 320) / 2,
      table,
      sill,
      guest,
      moo,
      slots: places === 1 ? [160] : places === 2 ? [88, 232] : [54, 160, 266],
      trays: at
   };
}

/** A bread flies this long (ticks) before it is in the customer's hands: the tick and the smile wait for it. */
export const FLIGHT = Math.round(0.3 * TICKS);
const LEAVE = Math.round(0.6 * TICKS);
const ICON = 27;
const BUB_H = 38;
const bubbleW = (n: number) => n * ICON + (n - 1) * 2 + 12;

function pathBubble(c: Ctx, w: number, h: number, r: number) {
   // from the top middle, clockwise: the ring empties from there
   c.beginPath();
   c.moveTo(w / 2, 0);
   c.arcTo(w, 0, w, h, r);
   c.arcTo(w, h, 0, h, r);
   c.arcTo(0, h, 0, 0, r);
   c.arcTo(0, 0, w, 0, r);
   c.closePath();
}

export function drawThing(c: Ctx, p: Picture | null, col: number, row: number, x: number, y: number, s: number, bread?: Bread) {
   if (p) {
      c.drawImage(p.src, col * THING, row * THING, THING, THING, x, y, s, s);
      return;
   }
   if (!bread) return;
   c.fillStyle = BREAD_TINT[bread];
   c.beginPath();
   c.ellipse(x + s / 2, y + s / 2, s * 0.44, s * (bread === 'spanish' ? 0.24 : 0.36), bread === 'spanish' ? -0.5 : 0, 0, 6.3);
   c.fill();
}

/** A small picture on its way: a heart, a sweat drop, crumbs, flour. `t` below 0 = not yet. */
type Fly = {
   cell: number;
   size: number;
   x: number;
   y: number;
   vx: number;
   vy: number;
   g: number;
   t: number;
   life: number;
   grow: number;
   /** in front of Moodeng, not behind her */ front: boolean;
};
/** Rows of shop.webp (of 725): where the awning ends, and where a low sun stands just over the roofs. */
const AWNING = 95;
const ROOFS = 436;
/** The morning goes by in this many steps of light. */
const DAWNS = 5;
/** The sun's size (field units). */
const SUN = 36;

type Seen = {
   g: Guest;
   x: number;
   from: number;
   /** ticks at which each bread is in their hands */ landed: number[];
   gone: number;
   bubble: Stamp;
   thanked: boolean;
   /** the sweat drop has fallen */ sweat: boolean;
   /** breads whose crumbs have fallen */ crumbs: number;
};

export function createScene(rush: Rush, rm: boolean) {
   const board = createBoard();
   const moo = createActor('baker', rm);
   let moo2: Actor | null = null;
   const bits = createBits(24);
   const flies: Fly[] = [];
   const people = new Map<number, Seen>();
   const casts = new Map<string, Stamp>();
   let lay = layoutShop(390, 700, rush.level.counter, rush.level.breads);
   type Doing = 'idle' | 'give' | 'cheer' | 'oops' | 'open' | 'oven' | 'closed';
   let baker: { kind: Doing; since: number; side: number } = { kind: 'idle', since: 0, side: 1 };
   /** A tray came out of the oven while her hands were full: the side it is on, and until when she still turns to it. */
   let oven = { side: 0, until: 0 };
   let mooX = 160;
   let clock = 0;
   /** The sim stops when the last one is served; whoever is still on the way out goes on walking. */
   let extra = 0;
   const time = () => rush.S.tick + Math.floor(extra * TICKS);
   /** Nobody at the counter for this long (s), and how far she has stepped up to her board (0..1). */
   let empty = 0;
   let board2 = 0;
   /** How much of the morning is over, 0..1: the sun goes after it. */
   const over = () => clamp((rush.S.served + rush.S.missed) / rush.level.n, 0, 1);
   const dawn = () => Math.min(DAWNS - 1, Math.floor(over() * DAWNS));
   let sun = 0;
   let bird = { from: 4, y: 0 };

   const cast = (who: Who, happy: boolean): Stamp => {
      const id = `${who}${happy ? 1 : 0}`;
      let s = casts.get(id);
      if (!s) {
         const n = CAST[who].at + (happy ? 1 : 0);
         // one cell, cut at the sill, at the size it is shown
         s = (b) =>
            stampOf(id, CELL.w * (lay.guest / 160), CELL.h * (lay.guest / 160), (c, w, h) => {
               const p = picture(CUSTOMERS);
               if (p) c.drawImage(p.src, (n % 6) * CELL.w, Math.floor(n / 6) * CELL.h, CELL.w, CELL.h, 0, 0, w, h);
               else {
                  // someone is there, also before their picture is
                  const tall = (h * CAST[who].tall) / CELL.h;
                  c.fillStyle = WHO_TINT[who];
                  c.beginPath();
                  c.ellipse(w / 2, h - tall * 0.66, tall * 0.34, tall * 0.33, 0, 0, 6.3);
                  c.ellipse(w / 2, h - tall * 0.2, tall * 0.3, tall * 0.28, 0, 0, 6.3);
                  c.fill();
               }
            })(b);
         casts.set(id, s);
      }
      return s;
   };
   const made = new Map<string, { size: number; s: Stamp }>();
   const stampOf = (id: string, w: number, h: number, draw: (c: Ctx, w: number, h: number) => void): Stamp => {
      const have = made.get(id);
      if (have && Math.abs(have.size - w) < 0.01) return have.s;
      const s = stamp(
         w,
         h,
         (c) => draw(c, w, h),
         () => (picture(CUSTOMERS) ? '1' : '0')
      );
      made.set(id, { size: w, s });
      return s;
   };

   const makeBubble = (g: Guest, landed: number[]): Stamp => {
      const w = bubbleW(g.want.length);
      return stamp(
         w + 8,
         BUB_H + 16,
         (c) => {
            c.translate(4, 4);
            // the little tail first, then the bubble over it
            c.fillStyle = '#fffaf0';
            c.beginPath();
            c.moveTo(w / 2 - 7, BUB_H - 4);
            c.lineTo(w / 2, BUB_H + 9);
            c.lineTo(w / 2 + 7, BUB_H - 4);
            c.fill();
            pathBubble(c, w, BUB_H, 14);
            c.fill();
            c.lineWidth = 4;
            c.strokeStyle = '#e6dcc8';
            c.stroke();
            const p = picture(THINGS);
            g.want.forEach((b, i) => {
               const x = 6 + i * (ICON + 2);
               const has = landed[i] <= time();
               c.globalAlpha = has ? 0.35 : 1;
               drawThing(c, p, BREADS.indexOf(b), 0, x, (BUB_H - ICON) / 2, ICON, b);
               c.globalAlpha = 1;
               if (!has) return;
               c.strokeStyle = '#fffaf0';
               c.lineCap = c.lineJoin = 'round';
               for (const [lw, col] of [
                  [7, '#fffaf0'],
                  [3.6, '#2f7a3a']
               ] as const) {
                  c.lineWidth = lw;
                  c.strokeStyle = col;
                  c.beginPath();
                  c.moveTo(x + 7, BUB_H / 2 + 1);
                  c.lineTo(x + 12, BUB_H / 2 + 6);
                  c.lineTo(x + 21, BUB_H / 2 - 6);
                  c.stroke();
               }
            });
         },
         () => `${g.want.map((_, i) => (landed[i] <= time() ? 1 : 0)).join('')}${picture(THINGS) ? 1 : 0}`
      );
   };

   const paint = (c: Ctx, W: number, H: number) => {
      const p = picture(SHOP);
      if (!p) {
         c.fillStyle = '#bcdcf7';
         c.fillRect(0, 0, W, lay.sill * 0.5);
         c.fillStyle = '#fbdcc8';
         c.fillRect(0, lay.sill * 0.5, W, lay.sill * 0.5);
         c.fillStyle = '#f6e3bf';
         c.fillRect(0, lay.sill, W, H);
         c.fillStyle = '#d99b52';
         c.fillRect(0, lay.sill, W, 18);
         return;
      }
      // the picture in four bands: the awning with its lamp, the sky (this one gives way), the houses, and the wall
      const s = Math.min(W, 420) / p.w;
      const rows = [0, 141, 337, 515, 553, 725].map((r) => (r * p.h) / 725);
      const shrink = Math.min(1, (lay.sill - 6) / ((rows[1] + rows[3] - rows[2]) * s));
      const y1 = (rows[1] - rows[0]) * s * shrink;
      const y2 = lay.sill - (rows[3] - rows[2]) * s * shrink;
      const y4 = lay.sill + (rows[4] - rows[3]) * s;
      const ys = [0, y1, y2, lay.sill, y4, H];
      for (let i = 0; i < 5; i++) c.drawImage(p.src, 0, rows[i], p.w, rows[i + 1] - rows[i], 0, ys[i], W, ys[i + 1] - ys[i] + 0.5);
      const post = (18 * W) / 1024;
      morning(c, W, y1, y2, post);
      // a light veil behind them, so that everyone stands out from the houses
      const veil = c.createLinearGradient(0, y1, 0, lay.sill);
      veil.addColorStop(0, 'rgba(255,246,232,0)');
      veil.addColorStop(0.5, 'rgba(255,246,232,.34)');
      veil.addColorStop(1, 'rgba(255,246,232,.34)');
      c.fillStyle = veil;
      c.fillRect(post, y1, W - post * 2, lay.sill - y1);
   };
   /** Where a row of shop.webp lies on the field: the awning's band and the houses' band are drawn at different heights. */
   const rowY = (row: number, y1: number, y2: number) =>
      row <= 141 ? (y1 * row) / 141 : row >= 337 ? y2 + ((lay.sill - y2) * (row - 337)) / 178 : y1 + ((y2 - y1) * (row - 141)) / 196;
   let sky = { top: 0, low: 0, left: 0, right: 0 };
   /** The light of this step: dawn colours that fade, then a clear day. The sun itself is drawn apart (it moves), so the painted one goes. */
   const morning = (c: Ctx, W: number, y1: number, y2: number, post: number) => {
      const top = rowY(AWNING, y1, y2);
      const q = dawn() / (DAWNS - 1);
      sky = { top, low: rowY(ROOFS, y1, y2), left: post, right: W - post };
      const sx = W / 640;
      const px = 160 * sx;
      const py = rowY(438, y1, y2);
      /** A soft round light, drawn as the picture is stretched and never outside the window (or, for the lamp, its corner). */
      const glow = (x: number, y: number, rx: number, ry: number, from: number, stops: readonly [number, string][]) => {
         c.save();
         c.beginPath();
         c.rect(0, 0, W, lay.sill);
         c.clip();
         c.translate(x, y);
         c.scale(rx, ry);
         const g = c.createRadialGradient(0, 0, from, 0, 0, 1);
         stops.forEach(([at, col]) => g.addColorStop(at, col));
         c.fillStyle = g;
         c.fillRect(-1, -1, 2, 2);
         c.restore();
      };
      // (until the felt sun is there, the painted one stays)
      if (there(BITS))
         glow(px, py, 40 * sx, 40 * ((lay.sill - y2) / 178), 0, [
            [0, 'rgba(249,216,196,1)'],
            [0.42, 'rgba(249,216,196,.96)'],
            [1, 'rgba(249,216,196,0)']
         ]);
      const light = (stops: readonly [number, string][], how: GlobalCompositeOperation) => {
         const g = c.createLinearGradient(0, top, 0, lay.sill);
         stops.forEach(([at, col]) => g.addColorStop(at, col));
         c.globalCompositeOperation = how;
         c.fillStyle = g;
         // it comes in softly under the awning: a hard edge there would show between the scallops
         c.fillRect(post, top, W - post * 2, lay.sill - top);
         c.globalCompositeOperation = 'source-over';
      };
      const a = 1 - q;
      if (a > 0)
         light(
            [
               [0, `rgba(150,128,205,${0.2 * a})`],
               [0.3, `rgba(168,140,205,${0.45 * a})`],
               [0.55, `rgba(255,178,150,${0.5 * a})`],
               [1, `rgba(255,168,104,${0.55 * a})`]
            ],
            'multiply'
         );
      if (q > 0)
         light(
            [
               [0, 'rgba(120,196,250,0)'],
               [0.16, `rgba(120,196,250,${0.25 * q})`],
               [1, `rgba(176,222,252,${0.3 * q})`]
            ],
            'source-over'
         );
      // the lamp: lit while it is early, off from the middle of the level on
      const lx = 70 * sx;
      const ly = rowY(100, y1, y2);
      const rx = 38 * sx;
      const ry = rowY(134, y1, y2) - rowY(66, y1, y2);
      if (dawn() < DAWNS / 2 - 0.5) {
         glow(lx, ly, rx * 2, ry, 0.3, [
            [0, 'rgba(255,214,120,.1)'],
            [0.25, 'rgba(255,214,120,.42)'],
            [1, 'rgba(255,214,120,0)']
         ]);
      } else {
         c.globalCompositeOperation = 'multiply';
         c.fillStyle = '#d9d0c6';
         c.beginPath();
         c.ellipse(lx, ly, rx, ry / 2, 0, 0, 6.3);
         c.fill();
         c.globalCompositeOperation = 'source-over';
      }
   };

   const small = new Map<string, Stamp>();
   /** One of the small pictures at its size; null until they are there. */
   const bit = (cell: number, size: number): HTMLCanvasElement | null => {
      if (!there(BITS)) return null;
      const id = `${cell}|${size}`;
      let s = small.get(id);
      if (!s) {
         s = stamp(size, size, (c) => {
            const p = there(BITS);
            if (p) c.drawImage(p.src, (cell % 4) * BIT.px, (cell >> 2) * BIT.px, BIT.px, BIT.px, 0, 0, size, size);
         });
         small.set(id, s);
      }
      return s(board);
   };
   const fling = (cell: number, size: number, x: number, y: number, o: Partial<Fly> = {}) => {
      if (flies.length < 30) flies.push({ cell, size, x, y, vx: 0, vy: 0, g: 0, t: 0, life: 1, grow: 1, front: false, ...o });
   };
   const fliesDraw = (dt: number, front: boolean) => {
      const c = board.ctx();
      for (let i = flies.length - 1; i >= 0; i--) {
         const f = flies[i];
         if (f.front !== front) continue;
         f.t += dt;
         if (f.t >= f.life) {
            flies.splice(i, 1);
            continue;
         }
         if (f.t < 0) continue;
         f.vy += f.g * dt;
         f.x += f.vx * dt;
         f.y += f.vy * dt;
         const cv = bit(f.cell, f.size);
         if (!cv) continue;
         const u = f.t / f.life;
         // it pops up, grows to its size (or past it) and fades in its last third
         const q = f.size * (f.grow > 1 ? lerp(0.6, f.grow, easeOut(u)) : Math.min(1, 0.4 + f.t * 6));
         c.globalAlpha = u < 0.66 ? 1 : (1 - u) / 0.34;
         c.drawImage(cv, f.x - q / 2, f.y - q / 2, q, q);
         c.globalAlpha = 1;
         board.mark(f.x - q / 2 - 1, f.y - q / 2 - 1, q + 2, q + 2);
      }
   };

   /** Sun, clouds and now and then a sparrow: in front of the painted sky, behind everyone. */
   const skyDraw = (dt: number) => {
      if (!there(BITS) || !picture(SHOP)) return;
      const { top, low, left, right } = sky;
      sun = rm ? over() : sun + (over() - sun) * Math.min(1, dt * 1.4);
      const c = board.ctx();
      c.save();
      c.beginPath();
      c.rect(left - lay.ox, top, right - left, lay.sill - top);
      c.clip();
      const room = low - top;
      if (room > 50) {
         const on = rm ? 0 : clock;
         for (const [size, y, v, from] of [
            [50, 0.1, 3.2, 40],
            [34, 0.42, 5, 230]
         ] as const) {
            const cv = bit(BIT.cloud, size);
            if (cv) board.blit(cv, ((from + on * v) % (lay.W + size)) - size - lay.ox, top + room * y - size * 0.2);
         }
         if (!rm && clock > bird.from) {
            const u = (clock - bird.from) * 62;
            if (u > lay.W + 40) bird = { from: clock + 9 + Math.random() * 6, y: Math.random() };
            else {
               const cv = bit(BIT.bird + (Math.floor(clock / 0.14) % 2), 22);
               if (cv) board.blit(cv, u - 30 - lay.ox, top + room * (0.2 + bird.y * 0.3) + Math.sin(u / 26) * 5);
            }
         }
      }
      // in front of the clouds: how high it stands says how much of the rush is left
      const s = bit(BIT.sun, SUN);
      // beside whoever stands there: one place = left of them, else between the first two
      const x = lay.slots.length === 1 ? 78 : (lay.slots[0] + lay.slots[1]) / 2;
      if (s) board.blit(s, x - SUN / 2, lerp(low, Math.min(low, top + SUN / 2 + 5), sun) - SUN / 2);
      c.restore();
   };

   /** The middle of item i in this guest's bubble, in field units: where a bread flies to. */
   const spot = (g: Guest, i: number) => {
      const t = top(g.who);
      return { x: lay.slots[g.slot] - bubbleW(g.want.length) / 2 + 6 + i * (ICON + 2) + ICON / 2, y: t - BUB_H / 2 - 6 };
   };
   const top = (who: Who) => lay.sill - OVER * lay.guest * (CAST[who].tall / 160);

   const person = (p: Seen, tick: number) => {
      const { g } = p;
      const age = tick - g.since;
      const all = fedAt(p.landed);
      const happy = g.state === 'served' && tick >= all;
      const leaving = g.state === 'served' ? tick - all - HAPPY : g.state === 'missed' ? age - 10 : -1;
      const frames = there(guestSheet(g.who));
      const frame = guestFrame(g, p.landed, tick, rm);
      let x = p.x;
      let up = 0;
      let squash = 1;
      if (!rm) {
         if (g.state === 'walk') {
            const u = Math.min(1, age / WALK);
            x = lerp(p.from, p.x, easeOut(u));
            up = Math.abs(Math.sin(u * 9.4)) * 7 * (1 - u * 0.6);
         } else if (leaving > 0) {
            const u = leaving / LEAVE;
            x = lerp(p.x, p.from, u * u * 0.9 + u * 0.1);
            up = Math.abs(Math.sin(u * 9.4)) * (g.state === 'missed' ? 2 : 7);
         } else if (happy) {
            const u = (tick - all) / TICKS;
            if (!frames) {
               up = Math.max(0, Math.sin(u * 15)) * 10;
               squash = 1 + Math.sin(u * 15) * 0.04;
            } else if (frame === 11) up = Math.sin(Math.min(1, (HAPPY / TICKS - u) / 0.27) * Math.PI) * 12;
         } else if (g.state === 'wait') {
            const left = g.left / g.patience;
            // calm, then shifting about, then hopping: who is in a hurry shows in how they stand, not only in the ring
            if (left < LATE) up = Math.abs(Math.sin(clock * 11 + g.id)) * (frames ? 2 : 5);
            else squash = 1 + Math.sin(clock * (left < WORRIED ? 5.5 : 2.6) + g.id) * (frames ? 0.008 : 0.018);
            const fed = tick - Math.max(-99, ...p.landed.filter((l) => l <= tick));
            if (fed < 12) up = Math.sin((fed / 12) * Math.PI) * 6;
         } else if (g.state === 'missed') squash = 0.95;
      }
      const c = board.ctx();
      const kk = lay.guest / 160;
      const tall = CAST[g.who].tall * kk;
      const y0 = lay.sill - OVER * tall * squash - up;
      if (frames) {
         // the same size and the same feet as the still, cut at the sill
         const f = GUEST[g.who];
         const cellTop = y0 + (tall - f.h * kk) * squash;
         const show = clamp((lay.sill + 1 - cellTop) / (f.h * kk * squash), 0, 1);
         const px = frames.w / (f.w * 4);
         const rows = f.h * show;
         if (rm && g.state === 'missed') c.globalAlpha = 0.5;
         c.drawImage(
            frames.src,
            (frame % 4) * f.w * px,
            (frame >> 2) * f.h * px,
            f.w * px,
            rows * px,
            x - f.ax * kk,
            cellTop,
            f.w * kk,
            rows * kk * squash
         );
         c.globalAlpha = 1;
         board.mark(x - f.ax * kk - 1, cellTop - 1, f.w * kk + 2, lay.sill - cellTop + 3);
         return;
      }
      const cv = cast(g.who, happy)(board);
      if (cv) {
         // only what stands over the sill: the rest of the cell is behind the board
         const s = board.s();
         const cellTop = y0 - (CELL.h * kk - tall) * squash;
         const show = clamp((lay.sill + 1 - cellTop) / (CELL.h * kk * squash), 0, 1);
         if (rm && g.state === 'missed') c.globalAlpha = 0.5;
         c.drawImage(
            cv,
            0,
            0,
            cv.width,
            Math.max(1, Math.round(cv.height * show)),
            x - CELL.ax * kk,
            cellTop,
            cv.width / s,
            (Math.round(cv.height * show) / s) * squash
         );
         c.globalAlpha = 1;
         board.mark(x - CELL.ax * kk - 1, cellTop - 1, CELL.w * kk + 2, lay.sill - cellTop + 3);
      }
      if (happy) {
         // the bag they take home
         const b = picture(THINGS);
         const u = rm ? 1 : clamp((tick - all) / 8, 0, 1);
         const size = 36 * (0.5 + 0.5 * u);
         drawThing(c, b, 2, 1, x + 14, lay.sill - size + 1 - up, size);
         board.mark(x + 12, lay.sill - size - 1 - up, size + 4, size + 4);
      }
   };

   /** Beside the head: a drop when they begin to worry, a storm while they are about to leave. Under the bubble, never on it. */
   const temper = (p: Seen) => {
      const { g } = p;
      if (g.state !== 'wait') return;
      const left = g.left / g.patience;
      const tall = (CAST[g.who].tall * lay.guest) / 160;
      // on the outer side: between two of them is where the sun goes up
      const out = p.x < 140 ? -1 : 1;
      const x = clamp(p.x + out * tall * 0.4, 12 - lay.ox, 308 + lay.ox);
      const y = top(g.who);
      if (left <= WORRIED && !p.sweat) {
         p.sweat = true;
         if (!rm && left > LATE) fling(BIT.sweat, 15, x - out * 2, y + tall * 0.16, { vx: out * 5, vy: 4, g: 46, life: 0.9 });
      }
      if (left > LATE) return;
      const cv = bit(BIT.storm, 24);
      if (cv) board.blit(cv, x - 12 + (rm ? 0 : Math.sin(clock * 9) * 1.5), y - 1 + (rm ? 0 : Math.sin(clock * 5) * 1.5));
   };

   const bubble = (p: Seen, tick: number) => {
      const { g } = p;
      const all = fedAt(p.landed);
      if (g.state === 'walk' || g.state === 'missed' || (g.state === 'served' && tick >= all)) return;
      const left = clamp(g.left / g.patience, 0, 1);
      const cv = p.bubble(board);
      if (!cv) return;
      const w = bubbleW(g.want.length);
      const late = left < 0.3 && g.state === 'wait';
      const age = tick - g.since;
      const pop = rm || g.state !== 'wait' ? 1 : clamp(age / 9, 0, 1);
      const x = clamp(p.x - w / 2, 3 - lay.ox, 317 + lay.ox - w) + (late && !rm ? Math.sin(clock * 34) * 1.6 : 0);
      const y = top(g.who) - BUB_H - 7;
      const c = board.ctx();
      if (pop < 1) {
         const q = 0.5 + 0.5 * easeOut(pop);
         c.drawImage(cv, x - 4 + (w / 2) * (1 - q), y - 4 + BUB_H * (1 - q), (cv.width / board.s()) * q, (cv.height / board.s()) * q);
      } else board.blit(cv, x - 4, y - 4);
      c.save();
      c.translate(x, y);
      pathBubble(c, w, BUB_H, 14);
      const around = 2 * (w + BUB_H) - 8 * 14 + 2 * Math.PI * 14;
      c.setLineDash([around * left, around + 9]);
      c.lineWidth = late ? 6 : 4.5;
      c.lineCap = 'butt';
      c.strokeStyle = left > 0.55 ? '#4aa564' : left > 0.3 ? '#eda51f' : '#df4630';
      c.stroke();
      c.restore();
      board.mark(x - 7, y - 7, w + 14, BUB_H + 20);
   };

   /** Who is about to leave first: she looks at them when her hands are free. */
   const leaver = (): Guest | null => {
      let who: Guest | null = null;
      for (const g of rush.slots) if (g?.state === 'wait' && g.left / g.patience < LATE && (!who || g.left < who.left)) who = g;
      return who;
   };
   type Pose = { n: number; second?: boolean; up?: number; side?: number; knead?: boolean };
   const mooPose = (): Pose => {
      const two = Boolean(moo2?.moving());
      if (baker.kind === 'closed') {
         const u = clock - baker.since;
         const stars = starsFor(rush.S.served, rush.level.n);
         if (rm || stars < 3) return two ? { n: stars === 3 ? 13 : stars ? 14 : 15, second: true } : { n: 0 };
         const w = u % 0.62;
         return two && w < 0.36 ? { n: 13, second: true, up: Math.sin((w / 0.36) * Math.PI) * lay.moo * 0.1 } : { n: 11 };
      }
      if (!rm) {
         const u = clock - baker.since;
         if (baker.kind === 'give') {
            const n = Math.floor(u / 0.05);
            if (n < 7) return { n: 4 + n, side: baker.side };
            if (u < 0.5) return { n: 10, side: baker.side };
         } else if (baker.kind === 'cheer' && u < 0.6) return { n: 11, side: baker.side };
         else if (baker.kind === 'oops' && u < 0.66) return { n: 12 + Math.min(3, Math.floor(u / 0.16)), side: baker.side };
         else if (two && baker.kind === 'oven' && u < 0.48) return { n: 4 + Math.floor(u / 0.12), second: true, side: baker.side };
         else if (two && baker.kind === 'open' && u < 1.2) return { n: Math.min(3, Math.floor(u / 0.29)), second: true };
         if (baker.kind !== 'idle') baker = { ...baker, kind: 'idle', since: clock };
         if (oven.side && clock < oven.until && two) {
            baker = { kind: 'oven', since: clock, side: oven.side };
            oven = { side: 0, until: 0 };
            return { n: 4, second: true, side: baker.side };
         }
      }
      const g = two ? leaver() : null;
      if (g) return { n: 12, second: true, side: lay.slots[g.slot] < 150 ? -1 : 1 };
      if (rm) return { n: 0 };
      if (two && empty > 1) return { n: 8 + (Math.floor((empty - 1) / 0.2) % 4), second: true, knead: true };
      const w = (clock - baker.since) % 4.4;
      return { n: w < 1.2 ? 0 : w < 2.2 ? 1 : w < 2.34 ? 2 : w < 3.1 ? 0 : w < 4 ? 3 : 1 };
   };

   return {
      layout: () => lay,
      resize(cw: number, ch: number) {
         lay = layoutShop(cw, ch, rush.level.counter, rush.level.breads);
         for (const p of people.values()) p.x = lay.slots[p.g.slot];
      },
      spot,
      /** The top of this guest's head: a star they bring sets off there. */
      head: (g: Guest) => ({ x: lay.slots[g.slot], y: top(g.who) }),
      /** Where her paw is when she hands something over: a bread passes it on its way. */
      paw: () => ({ x: mooX + baker.side * lay.moo * 0.3, y: lay.table - lay.moo * 0.42 }),
      cue(c: Cue) {
         if (c.k === 'come') {
            const x = lay.slots[c.guest.slot];
            // the one on the left comes from the left, the others from the right
            const side = x < 140 ? -1 : 1;
            const landed = c.guest.want.map(() => Infinity);
            people.set(c.guest.id, {
               g: c.guest,
               x,
               from: side < 0 ? -lay.ox - 70 : 320 + lay.ox + 70,
               landed,
               gone: Infinity,
               bubble: makeBubble(c.guest, landed),
               thanked: false,
               sweat: false,
               crumbs: 0
            });
         } else if (c.k === 'give') {
            const p = people.get(c.guest.id);
            if (p) p.landed[c.item] = rush.S.tick + (rm ? 0 : FLIGHT);
            baker = { kind: 'give', since: clock - (baker.kind === 'give' ? 0.1 : 0), side: lay.slots[c.guest.slot] < mooX - 20 ? -1 : 1 };
         } else if (c.k === 'served') {
            const p = people.get(c.guest.id);
            if (!p) return;
            p.gone = fedAt(p.landed) + (rm ? THANKS - FLIGHT : HAPPY + LEAVE);
         } else if (c.k === 'missed') {
            const p = people.get(c.guest.id);
            if (p) p.gone = rush.S.tick + 10 + LEAVE;
         } else if (c.k === 'oops') baker = { kind: 'oops', since: clock, side: baker.side };
         else if (c.k === 'open') {
            baker = { kind: 'open', since: clock, side: 1 };
            // the flour flies when she claps
            if (!rm) fling(BIT.flour, 30, 160, lay.table - lay.moo * 0.26, { t: -0.62, life: 0.6, grow: 1.7, vy: -10, front: true });
         } else if (c.k === 'baked') {
            const r = lay.trays[c.tray];
            oven = { side: r.x + r.w / 2 < 158 ? -1 : 1, until: clock + 0.7 };
         } else if (c.k === 'closed') baker = { kind: 'closed', since: clock, side: 1 };
      },
      draw(x: Ctx, dt: number) {
         clock += dt;
         if (rush.S.done && !rm) extra += dt;
         const tick = time();
         if (!moo2 && there(MOO2)) moo2 = createActor('moo2', false);
         const light = `${dawn()}${there(BITS) ? 1 : 0}`;
         board.begin(x, lay.W, lay.table, lay.ox, 0, `${picture(SHOP) ? 1 : 0}|${light}|${lay.sill.toFixed(1)}`, paint);
         skyDraw(dt);
         const list = [...people.values()];
         for (const p of list) if (tick > p.gone || (rm && p.g.state === 'served' && tick > p.g.since + THANKS)) people.delete(p.g.id);
         // who is going passes behind who is staying
         for (const p of list) if (p.g.state === 'served' || p.g.state === 'missed') person(p, tick);
         for (const p of list) if (p.g.state === 'walk' || p.g.state === 'wait') person(p, tick);
         for (const p of list) {
            temper(p);
            const { g } = p;
            if (rm) continue;
            const got = p.landed.filter((l) => l <= tick).length;
            if (got > p.crumbs) {
               p.crumbs = got;
               const at = spot(g, Math.max(0, p.landed.indexOf(Math.max(...p.landed.filter((l) => l <= tick)))));
               fling(BIT.crumbs, 20, at.x, at.y + BUB_H / 2 + 9, { vy: 12, g: 130, life: 0.5 });
            }
            if (p.thanked || g.state !== 'served' || tick < fedAt(p.landed)) continue;
            p.thanked = true;
            if (baker.kind !== 'closed') baker = { kind: 'cheer', since: clock, side: baker.side };
            const y = top(g.who) - 4;
            if (there(BITS)) {
               // three hearts for who was served in good time, one for who had begun to worry
               const n = g.left / g.patience > WORRIED ? 3 : 1;
               for (let i = 0; i < n; i++) {
                  const side = n === 1 ? 0 : i - 1;
                  fling(BIT.heart, 24 - Math.abs(side) * 5, p.x + side * 19, y + Math.abs(side) * 9, {
                     vx: side * 7,
                     vy: -30,
                     t: -0.16 * i,
                     life: 1.25
                  });
               }
            } else
               for (let i = 0; i < 7; i++)
                  bits.add(
                     'paper',
                     p.x - 18 + i * 6,
                     y,
                     (i - 3) * 26,
                     -95 - (i % 3) * 26,
                     0.8,
                     3.4,
                     ['#f2b632', '#fff3c9', '#b9a8ff'][i % 3]
                  );
         }
         if (!rm) fliesDraw(dt, false);
         // (the rings are how they read who is in a hurry: nothing is drawn over them)
         for (const p of list) bubble(p, tick);
         empty = rush.S.done || rush.slots.some((g) => g?.state === 'walk' || g?.state === 'wait') ? 0 : empty + dt;
         const pose = mooPose();
         // she steps toward the one she is serving
         const aim = rm || !pose.side ? 160 : 160 + pose.side * (pose.second && baker.kind === 'idle' ? 12 : 26);
         mooX += (aim - mooX) * Math.min(1, dt * 9);
         // kneading she stands up at her board, so that the dough lies on the table's edge
         board2 = clamp(board2 + (pose.knead ? dt * 6 : -dt * 40), 0, 1);
         const y = lay.table + lay.moo * (1 - MOO_OVER) - easeOut(board2) * lay.moo * 0.185 - (pose.up ?? 0);
         const how = { sy: rm ? 1 : 1 + Math.sin(clock * 2.6) * 0.008, flip: (pose.side ?? 1) < 0 };
         if (pose.second && moo2) moo2.draw(board, pose.n, mooX, y, (lay.moo * SHEETS.moo2.h) / SHEETS.baker.h, how);
         else moo.draw(board, rm ? 0 : pose.n, mooX, y, lay.moo, how);
         if (!moo.warm(board, lay.moo)) moo2?.warm(board, (lay.moo * SHEETS.moo2.h) / SHEETS.baker.h);
         if (!rm) {
            fliesDraw(dt, true);
            bits.step(dt);
            bits.draw(board);
         }
         board.end();
      },
      people
   };
}
export type Scene = ReturnType<typeof createScene>;
