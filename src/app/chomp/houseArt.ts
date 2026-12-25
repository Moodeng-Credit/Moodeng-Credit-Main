// Moodeng's House, the room behind the lesson and the snack shop: a warm wooden room under the water, drawn by code.
// The room is painted once for the size of the screen; a repaint copies it and moves the sea behind the round window,
// the lamp's light, the paper lanterns and a sleeping cat. HouseScene.tsx puts it on the page. Picture only.
import { blot, dither, hash } from '@/app/chomp/lagoonArt';
import { cat, fish } from '@/games/pixel/art/critters';
import { bananaPlant, clayPot, crate, flower, food, hangLanternLit } from '@/games/pixel/art/props';
import { type Frame, frame, Grid, mix, pack, put, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';
import type { Ctx } from '@/games/pixel/stage';

/** Screen units per art pixel of the room and of Moo-Guard. */
export const ROOM_UNIT = 2;
export type Room = { draw: (c: Ctx, sec: number, calm: boolean) => void };

const WALL = ['#f7e3bd', '#f1d6a6', '#e6c48f'];
const PLANK = ['#c98a4f', '#bf7f45', '#d2955a', '#c4864b'];
const RUG = ['#7a63c9', '#f6ead0', '#a58fe0', '#f6ead0', '#f2a7b5'];

const WIN = 27; // the round window's half width
const win = (): Frame =>
   frame(
      'house/window',
      () => {
         const g = new Grid(WIN * 2 + 2, WIN * 2 + 2);
         const m = WIN + 1;
         g.ellipse(m, m, 26, 26, '#7d66bd').ellipse(m - 0.6, m - 0.8, 25, 25, '#a58fe0');
         g.ellipse(m - 8, m - 17, 9, 4, '#c7b6f3', true);
         g.ellipse(m, m, 21, 21, '#b57c1c').ellipse(m, m, 20.4, 20.4, C.gold);
         for (let k = 0; k < 8; k++) {
            const a = ((k + 0.5) / 8) * Math.PI * 2;
            const x = m + Math.cos(a) * 23;
            const y = m + Math.sin(a) * 23;
            g.ellipse(x, y, 1.9, 1.9, '#7d66bd').ellipse(x - 0.4, y - 0.4, 1.3, 1.3, C.goldLight);
         }
         g.outline(shadeOf);
         // the pane itself is cut out: the sea shows through
         g.ellipse(m, m, 18.6, 18.6, null);
         return g;
      },
      WIN + 1,
      WIN + 1
   );

/** The sea behind the window: light from above, a reef at the bottom. */
const pane = (): Frame =>
   frame(
      'house/sea',
      () => {
         const g = new Grid(40, 40);
         const tones = ['#c8f3ee', '#8fdfe6', '#5cc3dd', '#3f9fcb', '#3482b4'].map(pack);
         for (let y = 0; y < 40; y++)
            for (let x = 0; x < 40; x++) {
               if (Math.hypot(x - 19.5, y - 19.5) > 19.6) continue;
               const ray = Math.sin((x + y * 0.5) * 0.34) > 0.72 && y < 26 ? -0.8 : 0;
               const v = (y / 40) * 5 + dither(x, y) * 0.7 + ray;
               g.px[y * 40 + x] = tones[Math.max(0, Math.min(4, Math.floor(v)))];
            }
         const sand = pack('#ecd9a4');
         for (let x = 0; x < 40; x++)
            for (let y = 34 + Math.round(Math.sin(x * 0.3)); y < 40; y++) if (g.has(x, y)) g.px[y * 40 + x] = sand;
         for (const [x, h, c] of [
            [9, 9, '#46a862'],
            [11, 13, '#2c7a52'],
            [13, 8, '#46a862'],
            [27, 8, '#f58fa0'],
            [29, 10, '#e86a7c'],
            [31, 7, '#f58fa0']
         ] as const)
            for (let k = 0; k < h; k++) {
               const px = x + Math.round(Math.sin(k * 0.8 + x) * 0.8);
               if (g.has(px, 36 - k)) g.set(px, 36 - k, c).set(px + 1, 36 - k, c);
            }
         return g;
      },
      20,
      20
   );

const lampPic = (): Frame =>
   frame('house/lamp', () => {
      const g = new Grid(24, 34);
      g.poly(
         [
            [6, 1],
            [18, 1],
            [22, 13],
            [2, 13]
         ],
         '#ffe9b0'
      );
      g.rect(8, 2, 5, 10, '#fff7dc').rect(3, 12, 18, 1, '#f0c770').rect(7, 1, 10, 1, '#f0c770');
      g.rect(11, 14, 2, 3, C.woodDark);
      g.ellipse(12, 24, 7, 7.4, '#a9553a').ellipse(11.4, 23.4, 6, 6.6, '#d07a50').ellipse(9.4, 20.6, 2, 2.4, '#eda176');
      g.rect(8, 31, 8, 2, '#a9553a').rect(6, 25, 12, 1, '#f3d39a').rect(6, 27, 12, 1, '#f3d39a');
      return g.pad(1).outline(shadeOf);
   });

/** A shelf with snacks, a jar and a little plant. */
const shelf = (): Frame =>
   frame(
      'house/shelf',
      () => {
         const g = new Grid(62, 8);
         g.rect(1, 1, 60, 3, C.woodLight).rect(1, 1, 60, 1, '#e0ae70').rect(1, 4, 60, 1, C.woodDark);
         g.rect(8, 5, 3, 3, C.wood).rect(51, 5, 3, 3, C.wood);
         return g.outline(shadeOf);
      },
      31,
      1
   );

/**
 * One room of w x h art pixels whose floor begins at `floor`; null where nothing can be drawn. `view` = how much of it
 * the screen shows at once (the furniture stands there; anything below is more floor).
 */
export function createRoom(w: number, h: number, floor: number, view = h): Room | null {
   let still: HTMLCanvasElement;
   let c0: Ctx | null;
   try {
      still = document.createElement('canvas');
      still.width = w;
      still.height = h;
      c0 = still.getContext('2d');
   } catch {
      return null;
   }
   if (!c0) return null;
   const mid = Math.round(w / 2);
   // on a wide screen the furniture keeps near the column of cards
   const side = Math.min(mid, 150);
   const winX = mid - side + 33;
   const winY = floor - 37;
   const shelfX = mid + side - 33;
   const shelfY = floor - 34;

   const g = new Grid(w, h);
   const wall = WALL.map(pack);
   const beam = pack(C.wood);
   const beamLight = pack(C.woodLight);
   const beamDark = pack(C.woodDark);
   const lampX = mid + side - 24;
   for (let y = 0; y < Math.min(h, floor); y++)
      for (let x = 0; x < w; x++) {
         // woven panels between wooden posts; brighter toward the lamp
         const post = (((x - mid + 32) % 64) + 64) % 64;
         const near = 1 - Math.min(1, Math.hypot((x - lampX) / 110, (y - floor + 20) / 90));
         const weave = ((x >> 2) + (y >> 2)) & 1;
         const v = 1.2 - near * 1.5 + (weave ? 0.35 : 0) + dither(x, y) * 0.5 + (y < 26 ? 0.8 : 0);
         let c = wall[Math.max(0, Math.min(2, Math.floor(v + 0.5)))];
         if (post < 4) c = post === 0 ? beamLight : post === 3 ? beamDark : beam;
         g.px[y * w + x] = c;
      }
   // a beam across the top and a skirting board
   g.rect(0, 12, w, 5, C.wood).rect(0, 12, w, 1, C.woodLight).rect(0, 16, w, 1, C.woodDark);
   g.rect(0, floor - 7, w, 6, '#8d77cf')
      .rect(0, floor - 7, w, 1, '#c7b6f3')
      .rect(0, floor - 1, w, 1, '#5b478f');

   // the floor: planks that get wider toward us, all the way down
   const planks = PLANK.map((c) => [c, mix(c, '#8a5429', 0.22), mix(c, '#ffe0a8', 0.2), mix(c, '#ffe0a8', 0.4)].map(pack));
   const gap = pack('#8a5429');
   let y0 = floor;
   for (let row = 0; y0 < h; row++) {
      const tall = Math.min(17, 5 + Math.round(row * 1.3));
      const long = 46 + row * 7;
      const shift = Math.floor(hash(row, 1, 3) * long);
      for (let y = y0; y < Math.min(h, y0 + tall); y++)
         for (let x = 0; x < w; x++) {
            const n = Math.floor((x + shift) / long);
            const at = (x + shift) % long;
            const tones = planks[Math.floor(hash(n, row, 7) * planks.length)];
            const grain = blot(x * 0.35, y * 2.2, 5, row + n * 3);
            let c = y === y0 ? tones[3] : grain > 0.68 ? tones[1] : grain < 0.2 ? tones[2] : tones[0];
            if (y === y0 + tall - 1 || at === 0) c = gap;
            else if ((at === 3 || at === long - 3) && y === y0 + (tall >> 1)) c = gap;
            g.px[y * w + x] = c;
         }
      y0 += tall;
   }
   // a round rug under Moo-Guard's feet
   const rugY = floor + 17;
   const rugR = Math.min(74, mid - 14);
   g.ellipse(mid, rugY + 1.5, rugR + 1, 15, '#7a4a26');
   RUG.forEach((c, k) => g.ellipse(mid, rugY, rugR - k * (rugR / 6), 14 - k * 2.4, c));
   for (let x = mid - rugR; x < mid + rugR; x += 3)
      for (let y = rugY - 14; y < rugY + 15; y += 2) if (g.at(x, y) === pack('#f6ead0') && hash(x, y, 3) < 0.5) g.set(x, y, '#e2d2ae');
   const cv = g.toCanvas();
   if (!cv) return null;
   c0.drawImage(cv, 0, 0);

   const c = c0;
   const shadow = (x: number, y: number, rx: number) => {
      c.fillStyle = 'rgba(70,34,20,0.25)';
      c.beginPath();
      c.ellipse(x, y, rx, Math.max(1.5, rx * 0.22), 0, 0, Math.PI * 2);
      c.fill();
   };
   const stand = (f: Frame, x: number, y: number, flip = false) => {
      shadow(x, y - 1, f.w * 0.4);
      put(c, f, x, y, flip);
   };
   // on the shelf
   put(c, shelf(), shelfX, shelfY);
   const treats = [food('mango'), food('haloHalo'), food('pandesal')];
   [-20, -3, 16].forEach((dx, i) => put(c, treats[i], shelfX + dx, shelfY - (treats[i].h - treats[i].ay)));
   // on the floor: the lamp on its box, pots, and more things lower down where the screen would be empty
   const lamp = lampPic();
   stand(crate(), lampX, floor + 6);
   put(c, lamp, lampX, floor + 7 - crate().h);
   stand(clayPot(), mid - side + 14, floor + 8);
   put(c, flower('sampaguitaBush'), mid - side + 14, floor + 9 - clayPot().h + 3);
   const low = view - 14;
   const roomy = low - floor > 120;
   if (roomy) {
      stand(crate(), mid + side - 20, low);
      put(c, food('mango'), mid + side - 20, low - crate().h - 3);
      stand(clayPot(), mid - side + 18, low + 4);
      stand(clayPot(), mid + side - 44, low + 4);
      // a low table with a plate of pandesal
      const t = new Grid(76, 24);
      t.ellipse(38, 9, 37, 8, C.woodDark).ellipse(38, 8, 37, 7.4, C.woodLight).ellipse(36, 7, 30, 5, '#d79c5c');
      for (const x of [12, 58]) t.rect(x, 14, 5, 9, C.wood).rect(x + 4, 14, 1, 9, C.woodDark);
      t.ellipse(38, 7.5, 17, 4, '#d9cdb2').ellipse(38, 7, 16, 3.4, '#ffffff');
      const table = t.outline(shadeOf).toCanvas();
      const ty = Math.min(low - 40, floor + 118);
      if (table && ty > floor + 60) {
         shadow(mid, ty + 23, 36);
         c.drawImage(table, mid - 38, ty);
         [-9, 7, -1].forEach((dx, i) => put(c, food('pandesal'), mid + dx, ty + (i === 2 ? -2 : 3)));
      }
   }

   // evening light: warm by the lamp, soft shade in the corners
   const shade = c.createRadialGradient(mid, floor + 20, 40, mid, floor + 20, Math.max(w, h) * 0.75);
   shade.addColorStop(0, 'rgba(74,30,50,0)');
   shade.addColorStop(1, 'rgba(74,30,50,0.34)');
   c.fillStyle = shade;
   c.fillRect(0, 0, w, h);

   const pool = document.createElement('canvas');
   pool.width = 120;
   pool.height = 120;
   const px = pool.getContext('2d');
   if (px) {
      const r = px.createRadialGradient(60, 60, 2, 60, 60, 60);
      r.addColorStop(0, 'rgba(255,160,70,0.34)');
      r.addColorStop(0.45, 'rgba(255,150,70,0.14)');
      r.addColorStop(1, 'rgba(255,180,90,0)');
      px.fillStyle = r;
      px.fillRect(0, 0, 120, 120);
   }
   const plants = [0, 1, 2, 3].map((i) => bananaPlant(i));
   const naps = [0, 1].map((i) => cat(i));
   const lanterns = [0, 1].map((i) => hangLanternLit(i));
   const sea = pane();
   const frameOf = win();
   const swimmers = [0, 1, 2, 3].map((i) => fish(i % 2 ? 'orange' : 'yellow', i));
   const lights = [mid - Math.min(78, side - 10), mid + Math.min(78, side - 10)];

   return {
      draw(x, sec, calm) {
         x.drawImage(still, 0, 0);
         // the sea outside
         put(x, sea, winX, winY);
         const t = calm ? 4 : sec;
         const swim = (t * 5) % 60;
         if (swim > 6 && swim < 54 && Math.abs(swim - 30) < 14)
            put(x, swimmers[calm ? 1 : (Math.floor(t * 6) & 1) * 2 + 1], winX - 30 + swim, winY - 3 + Math.round(Math.sin(t) * 2));
         x.fillStyle = '#eafcff';
         for (let k = 0; k < 7; k++) {
            const u = (t * (0.12 + hash(k, 1, 8) * 0.12) + hash(k, 2, 8)) % 1;
            const bx = winX - 11 + hash(k, 3, 8) * 22 + Math.round(Math.sin(t * 2 + k) * 1);
            const by = winY + 13 - u * 27;
            if (Math.hypot(bx - winX, by - winY) > 16) continue;
            const s = k % 3 ? 1 : 2;
            x.fillRect(Math.round(bx), Math.round(by), s, s);
         }
         put(x, frameOf, winX, winY);
         const f = calm ? 0 : Math.floor(sec * 2) & 3;
         if (roomy) put(x, plants[f], mid - side + 18, low + 6 - clayPot().h);
         put(x, naps[calm ? 0 : Math.floor(sec) & 1], mid + Math.min(52, rugR - 14), rugY + 8);
         for (const lx of lights) put(x, lanterns[calm ? 0 : Math.floor(sec * 4) & 1], lx, 16);
         // light
         x.globalCompositeOperation = 'lighter';
         x.globalAlpha = calm ? 0.8 : 0.76 + 0.07 * Math.sin(sec * 3.1);
         x.drawImage(pool, lampX - 60, floor - 74);
         x.globalAlpha *= 0.55;
         for (const lx of lights) x.drawImage(pool, lx - 34, -10, 68, 68);
         x.globalAlpha = 1;
         x.globalCompositeOperation = 'source-over';
      }
   };
}
