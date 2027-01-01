// The picture of a level: the shop window at dawn, who stands at the counter, what they want and how long they will
// still wait, and Moodeng between them and her table. Picture only: it reads the sim and its cues and changes nothing.
// The trays and the breads in flight are page elements over the table (Level.tsx); everything here is in field units
// (the 320-wide play field) on one canvas that ends where the table begins.
import type { Ctx } from '@/views/tansan/render/draw';
import {
   clamp,
   createActor,
   createBits,
   createBoard,
   easeOut,
   keepPictures,
   lerp,
   type Picture,
   picture,
   sheetUrl,
   type Stamp,
   stamp,
   stillUrl
} from '@/views/tansan/render/felt';
import { type Bread, BREADS, type Cue, type Guest, type Rush, THANKS, TICKS, WALK, type Who } from '@/views/tansan/rush/sim';

export const CUSTOMERS = 'rush/customers.webp';
export const THINGS = 'rush/things.webp';
export const SHOP = 'rush/shop.webp';
/** What a level cannot be played without, then the rest. */
export const NEEDED = [THINGS, CUSTOMERS] as const;
export const PICTURES = [...NEEDED, SHOP, stillUrl('baker'), sheetUrl('baker')] as const;
/** Ask for the level's pictures (the street does, while they look at it). With motion off her moving frames are never asked for. */
export const openShop = (rm: boolean) => {
   const list = PICTURES.filter((p) => !rm || p !== sheetUrl('baker'));
   keepPictures(list);
   list.forEach(picture);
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

type Seen = {
   g: Guest;
   x: number;
   from: number;
   /** ticks at which each bread is in their hands */ landed: number[];
   gone: number;
   bubble: Stamp;
   thanked: boolean;
};

export function createScene(rush: Rush, rm: boolean) {
   const board = createBoard();
   const moo = createActor('baker', rm);
   const bits = createBits(24);
   const people = new Map<number, Seen>();
   const casts = new Map<string, Stamp>();
   let lay = layoutShop(390, 700, rush.level.counter, rush.level.breads);
   let baker: { kind: 'idle' | 'give' | 'cheer' | 'oops'; since: number; side: number } = { kind: 'idle', since: 0, side: 1 };
   let mooX = 160;
   let clock = 0;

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
               const has = landed[i] <= rush.S.tick;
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
         () => `${g.want.map((_, i) => (landed[i] <= rush.S.tick ? 1 : 0)).join('')}${picture(THINGS) ? 1 : 0}`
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
      // a light veil behind them, so that everyone stands out from the houses
      const veil = c.createLinearGradient(0, y1, 0, lay.sill);
      veil.addColorStop(0, 'rgba(255,246,232,0)');
      veil.addColorStop(0.5, 'rgba(255,246,232,.34)');
      veil.addColorStop(1, 'rgba(255,246,232,.34)');
      c.fillStyle = veil;
      const post = (18 * W) / 1024;
      c.fillRect(post, y1, W - post * 2, lay.sill - y1);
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
      const happy = g.state === 'served' && tick >= Math.max(...p.landed);
      const leaving = g.state === 'served' ? tick - Math.max(...p.landed) - Math.round(0.42 * TICKS) : g.state === 'missed' ? age - 10 : -1;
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
            const u = (tick - Math.max(...p.landed)) / TICKS;
            up = Math.max(0, Math.sin(u * 15)) * 10;
            squash = 1 + Math.sin(u * 15) * 0.04;
         } else if (g.state === 'wait') {
            const left = g.left / g.patience;
            // calm, then shifting about, then hopping: who is in a hurry shows in how they stand, not only in the ring
            if (left < 0.3) up = Math.abs(Math.sin(clock * 11 + g.id)) * 5;
            else squash = 1 + Math.sin(clock * (left < 0.55 ? 5.5 : 2.6) + g.id) * 0.018;
            const fed = tick - Math.max(-99, ...p.landed.filter((l) => l <= tick));
            if (fed < 12) up = Math.sin((fed / 12) * Math.PI) * 6;
         } else if (g.state === 'missed') squash = 0.95;
      }
      const c = board.ctx();
      const kk = lay.guest / 160;
      const tall = CAST[g.who].tall * kk;
      const cv = cast(g.who, happy)(board);
      const y0 = lay.sill - OVER * tall * squash - up;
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
         const u = rm ? 1 : clamp((tick - Math.max(...p.landed)) / 8, 0, 1);
         const size = 36 * (0.5 + 0.5 * u);
         drawThing(c, b, 2, 1, x + 14, lay.sill - size + 1 - up, size);
         board.mark(x + 12, lay.sill - size - 1 - up, size + 4, size + 4);
      }
   };

   const bubble = (p: Seen, tick: number) => {
      const { g } = p;
      const all = Math.max(...p.landed);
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

   const mooFrame = (): number => {
      const u = clock - baker.since;
      if (baker.kind === 'give') {
         const n = Math.floor(u / 0.05);
         if (n < 7) return 4 + n;
         if (u < 0.5) return 10;
      } else if (baker.kind === 'cheer' && u < 0.6) return 11;
      else if (baker.kind === 'oops' && u < 0.66) return 12 + Math.min(3, Math.floor(u / 0.16));
      if (baker.kind !== 'idle') baker = { ...baker, kind: 'idle', since: clock };
      const w = (clock - baker.since) % 4.4;
      return w < 1.2 ? 0 : w < 2.2 ? 1 : w < 2.34 ? 2 : w < 3.1 ? 0 : w < 4 ? 3 : 1;
   };

   return {
      layout: () => lay,
      resize(cw: number, ch: number) {
         lay = layoutShop(cw, ch, rush.level.counter, rush.level.breads);
         for (const p of people.values()) p.x = lay.slots[p.g.slot];
      },
      spot,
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
               thanked: false
            });
         } else if (c.k === 'give') {
            const p = people.get(c.guest.id);
            if (p) p.landed[c.item] = rush.S.tick + (rm ? 0 : FLIGHT);
            baker = { kind: 'give', since: clock - (baker.kind === 'give' ? 0.1 : 0), side: lay.slots[c.guest.slot] < mooX - 20 ? -1 : 1 };
         } else if (c.k === 'served') {
            const p = people.get(c.guest.id);
            if (!p) return;
            p.gone = Math.max(...p.landed) + (rm ? THANKS - FLIGHT : Math.round(0.42 * TICKS) + LEAVE);
         } else if (c.k === 'missed') {
            const p = people.get(c.guest.id);
            if (p) p.gone = rush.S.tick + 10 + LEAVE;
         } else if (c.k === 'oops') baker = { kind: 'oops', since: clock, side: baker.side };
      },
      draw(x: Ctx, dt: number) {
         const tick = rush.S.tick;
         clock += dt;
         board.begin(x, lay.W, lay.table, lay.ox, 0, `${picture(SHOP) ? 1 : 0}|${lay.sill.toFixed(1)}`, paint);
         const list = [...people.values()];
         for (const p of list) if (tick > p.gone || (rm && p.g.state === 'served' && tick > p.g.since + THANKS)) people.delete(p.g.id);
         // who is going passes behind who is staying
         for (const p of list) if (p.g.state === 'served' || p.g.state === 'missed') person(p, tick);
         for (const p of list) if (p.g.state === 'walk' || p.g.state === 'wait') person(p, tick);
         for (const p of list) {
            bubble(p, tick);
            if (!rm && !p.thanked && p.g.state === 'served' && tick >= Math.max(...p.landed)) {
               p.thanked = true;
               baker = { kind: 'cheer', since: clock, side: baker.side };
               for (let i = 0; i < 7; i++)
                  bits.add(
                     'paper',
                     p.x - 18 + i * 6,
                     top(p.g.who) - 4,
                     (i - 3) * 26,
                     -95 - (i % 3) * 26,
                     0.8,
                     3.4,
                     ['#f2b632', '#fff3c9', '#b9a8ff'][i % 3]
                  );
            }
         }
         // she steps toward the one she is serving
         const aim = rm || baker.kind === 'idle' ? 160 : 160 + baker.side * 26;
         mooX += (aim - mooX) * Math.min(1, dt * 9);
         const breathe = rm ? 1 : 1 + Math.sin(clock * 2.6) * 0.008;
         moo.draw(board, rm ? 0 : mooFrame(), mooX, lay.table + lay.moo * (1 - MOO_OVER), lay.moo, {
            sy: breathe,
            flip: baker.side < 0 && baker.kind !== 'idle'
         });
         moo.warm(board, lay.moo);
         if (!rm) {
            bits.step(dt);
            bits.draw(board);
         }
         board.end();
      },
      people
   };
}
export type Scene = ReturnType<typeof createScene>;
