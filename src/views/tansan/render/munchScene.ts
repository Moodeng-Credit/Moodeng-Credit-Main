// Bamboo Munch: a bamboo grove beside the fiesta. Moodeng and her three friends each sit on top of their own bamboo
// and eat; every bite takes a piece off it, so whoever has eaten more sits lower. Her frames follow the taps: a tap
// is a bite, quick taps keep her chewing fast, a pause lets her swallow and look at the bamboo again. Each friend
// munches at the speed of their real pace in this race. Picture only: the sim, the score and the trace are never
// touched. Reduced motion: everyone sits still on frame 1, only the bamboos and the numbers change.
import { END_HOLD, MUNCH, RIVALS } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { createSpring } from '@/games/pixel/fx';
import { FONT, label, pill, rr } from '@/views/tansan/render/draw';
import type { Ctx } from '@/views/tansan/render/draw';
import { type Actor, backdrop, type Board, clamp, createActor, createBits, createBoard, easeBack, picture, stamp, type Stamp } from '@/views/tansan/render/felt';
import type { Renderer, Words } from '@/views/tansan/render/games';
import type { MunchSim } from '@/views/tansan/sims/munch';

/** Bites that take a racer from the top of the bamboo to the ground. */
const VIS = 120;
const HER_X = 62;
const METER_X = 124;
const RIVAL_X = [166, 224, 282];
/** From the bottom of the play area up to the ground line (room for the names and the hint). */
const SOIL = 84;
/** What is left of a bamboo that is eaten all the way down. */
const STUMP = 13;
const LEAF = ['#8fbf3f', '#b4d85a', '#6fa335', '#dceca0'] as const;
const BG = 'felt/bg-grove.webp';
const SCORE_FONT = `900 34px ${FONT}`;
/** The fast chew, there and back, and the frames around it (0 = frame 1). */
const CHEW = [5, 6, 7, 8, 9, 8, 7, 6] as const;
const PAUSE = 0.42;

/** A bamboo as the racers sit on it, as tall as it can be: round in the light, pale joints, a cut stem underneath. */
function paintPole(c: Ctx, w: number, h: number): void {
   const g = c.createLinearGradient(0, 0, w, 0);
   g.addColorStop(0, '#5b7433');
   g.addColorStop(0.16, '#869f45');
   g.addColorStop(0.4, '#c4d07c');
   g.addColorStop(0.62, '#98ad52');
   g.addColorStop(1, '#506930');
   c.fillStyle = g;
   c.fillRect(1, 0, w - 2, h);
   // long soft strokes, like the painted bamboo behind it
   for (let i = 0; i < 26; i++) {
      c.globalAlpha = 0.16;
      c.fillStyle = i % 2 ? '#e3efa4' : '#3f5d22';
      const y = (i * 97.3) % h;
      c.fillRect(2 + ((i * 7.7) % (w - 5)), y, 1.4, 24 + ((i * 31) % 40));
   }
   c.globalAlpha = 1;
   const step = w * 1.75;
   for (let y = h - step * 0.55; y > -4; y -= step) {
      c.fillStyle = 'rgba(52,74,26,.45)';
      c.fillRect(1, y + 2.4, w - 2, 2.6);
      const j = c.createLinearGradient(0, 0, w, 0);
      j.addColorStop(0, '#9a8145');
      j.addColorStop(0.4, '#ecdca0');
      j.addColorStop(1, '#8a7240');
      c.fillStyle = j;
      rr(c, 0, y - 1.6, w, 4, 2);
      c.fill();
   }
}

/** The round seat on top: a slice of wood with a woven mat on it. */
function paintSeat(c: Ctx, w: number, h: number): void {
   const ry = h * 0.36;
   const top = ry + 0.5;
   const side = c.createLinearGradient(0, 0, w, 0);
   side.addColorStop(0, '#8a5b31');
   side.addColorStop(0.4, '#c98f55');
   side.addColorStop(1, '#7c4f2a');
   c.fillStyle = side;
   c.beginPath();
   c.ellipse(w / 2, h - ry - 0.5, w / 2 - 0.5, ry, 0, 0, Math.PI);
   c.lineTo(0.5, top);
   c.lineTo(w - 0.5, top);
   c.fill();
   c.fillStyle = '#e5bd84';
   c.beginPath();
   c.ellipse(w / 2, top, w / 2 - 0.5, ry, 0, 0, 6.3);
   c.fill();
   c.fillStyle = '#f3dcae';
   c.beginPath();
   c.ellipse(w / 2, top, w * 0.42, ry * 0.78, 0, 0, 6.3);
   c.fill();
   // where someone sits it is darker
   c.fillStyle = 'rgba(96,58,26,.34)';
   c.beginPath();
   c.ellipse(w / 2, top + ry * 0.05, w * 0.36, ry * 0.6, 0, 0, 6.3);
   c.fill();
}

type Spot = { x: number; pole: number; seatW: number; seatH: number; poleArt: Stamp; seatArt: Stamp };

export function createMunchScene(sim: MunchSim, rm: boolean, w: Words): Renderer {
   const boxes: DebugBox[] = [];
   const board = createBoard();
   const bits = createBits(36);
   const R = sim.core.R;
   const n = Math.min(R.rivals.length, RIVAL_X.length);
   const her = createActor('munch', rm);
   const friends: Actor[] = R.rivals.slice(0, n).map((r) => createActor(r.id, rm));

   let gy = 0;
   const spot = (x: number, pole: number, seatW: number): Spot => ({
      x,
      pole,
      seatW,
      seatH: seatW * 0.2,
      poleArt: stamp(pole, 640, (c) => paintPole(c, pole, 640)),
      seatArt: stamp(seatW, seatW * 0.2, (c) => paintSeat(c, seatW, seatW * 0.2))
   });
   const mine = spot(HER_X, 34, 92);
   const theirs = RIVAL_X.slice(0, n).map((x) => spot(x, 21, 54));

   const squash = createSpring(0, 620, 20);
   const pop = createSpring(0, 500, 16);
   // her: what she is doing and where in her 16 frames she is
   let doing: 'rest' | 'bite' | 'chew' | 'swallow' = 'rest';
   let pos = 0;
   let run = 0;
   let low = 0;
   let meter = 0;
   let last = R.t;
   let seen = 0;
   let lastCount = 9;
   // a friend's loop: how fast, from the pace this race gave them (the turtle about 7 frames a second, the tarsier 22)
   const fps = R.rivals.map((r) => clamp(16 * Math.pow(r.target / R.secs / 8.2, 1.9), 4, 26));
   const loop = R.rivals.map((_, i) => i * 5.3);
   const lowR = R.rivals.map(() => 0);
   const now = R.rivals.map(() => 0);
   const ahead = R.rivals.map(() => false);
   const passed = R.rivals.map(() => -9);

   const back = (c: Ctx, W: number, H: number) => {
      const ox = (W - 320) / 2;
      backdrop(c, BG, W, H, 0.842, gy, ['#cfe5e0', '#dfe9a8', '#dba56c']);
      c.save();
      c.translate(ox, 0);
      for (const s of [mine, ...theirs]) {
         // where each bamboo stands, and the name under it
         c.fillStyle = 'rgba(74,47,28,.26)';
         c.beginPath();
         c.ellipse(s.x + 3, gy + 6, s.seatW * 0.46, 5, 0, 0, 6.3);
         c.fill();
      }
      const name = (s: string, x: number, wide: number, me: boolean) => {
         c.fillStyle = me ? '#6b55f7' : '#fffaf0';
         rr(c, x - wide / 2, gy + 17, wide, 20, 10);
         c.fill();
         label(c, s, x, gy + 27.5, me ? 13 : 12, me ? '#fff' : '#5a4a22');
      };
      name(w.you, HER_X, 58, true);
      for (let i = 0; i < n; i++) name(RIVALS[R.rivals[i].id].short, RIVAL_X[i], 46, false);
      // the track of her tapping speed, with the mark where it turns gold
      c.fillStyle = 'rgba(255,255,255,.62)';
      rr(c, METER_X - 5, TOP_METER, 10, gy - TOP_METER - 4, 5);
      c.fill();
      const hotY = gy - 7 - (MUNCH.comboAt / sim.core.c.capRate) * (gy - TOP_METER - 10);
      c.fillStyle = '#b07a12';
      c.fillRect(METER_X - 8, hotY - 1, 3, 2);
      c.fillRect(METER_X + 5, hotY - 1, 3, 2);
      c.restore();
   };
   const TOP_METER = 62;

   /** A bamboo with its seat; returns nothing, draws from the seat down to the ground. */
   const stand = (b: Board, s: Spot, seat: number) => {
      const c = b.ctx();
      const art = s.poleArt(b);
      const long = gy + 5 - seat;
      if (art && long > 0) {
         const k = b.s();
         c.drawImage(art, 0, Math.max(0, art.height - long * k), art.width, Math.min(art.height, long * k), s.x - s.pole / 2, seat, s.pole, long);
         b.mark(s.x - s.pole / 2, seat, s.pole, long);
      }
      const top = s.seatArt(b);
      if (top) b.blit(top, s.x - s.seatW / 2, seat - s.seatH * 0.36);
   };

   const bite = (k: number, x: number, y: number) => {
      for (let i = 0; i < k; i++)
         bits.add('leaf', x + Math.random() * 14 - 5, y + Math.random() * 6, Math.random() * 130 - 10, -60 - Math.random() * 110, 0.6 + Math.random() * 0.25, 3.2 + Math.random() * 1.8, LEAF[i % LEAF.length]);
   };

   return {
      boxes,
      // the bites are read off the sim in draw(), so a counted tap needs nothing more here
      onCount: () => {},
      draw(x, W, H, ox) {
         boxes.length = 0;
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;
         gy = H - SOIL;
         const h = clamp(H * 0.215, 88, 126);
         const fh = h * 0.6;
         const from = 62 + h;
         const range = gy - STUMP - from;
         const seatAt = (bites: number) => from + clamp(bites / VIS, 0, 1) * range;

         // ── her ──
         const rate = sim.core.rate();
         const hot = sim.hot();
         const fresh = R.hits.length - seen;
         seen = R.hits.length;
         low = rm ? seatAt(R.score) : low ? low + (seatAt(R.score) - low) * Math.min(1, dt * 16) : seatAt(R.score);
         const mouthY = low - h * 0.44;
         if (fresh > 0) {
            if (doing === 'rest' || doing === 'swallow') {
               doing = 'bite';
               pos = 2;
               run = 0;
            } else if (doing === 'chew' && ++run % 5 === 0) {
               // now and then a big one in the middle of the chewing
               doing = 'bite';
               pos = 3;
            }
            if (!rm) {
               squash.kick(-1.5);
               pop.kick(3);
               bite(Math.min(3, fresh) + (hot ? 1 : 0), HER_X + 22, mouthY);
            }
         }
         if (doing === 'bite') {
            pos += dt * (20 + rate * 1.5);
            if (pos >= 5) {
               doing = 'chew';
               pos = 0;
            }
         } else if (doing === 'chew') {
            pos += dt * (11 + rate * 1.9);
            if (R.t - R.lastHit > PAUSE) {
               doing = 'swallow';
               pos = 10;
            }
         } else if (doing === 'swallow') {
            pos += dt * 12;
            if (pos >= 16) {
               doing = 'rest';
               pos = 0;
            }
         }
         let frame = doing === 'chew' ? CHEW[Math.floor(pos) % CHEW.length] : Math.floor(pos);
         // on "1" she opens her mouth and waits for Go
         if (R.t < 0) frame = R.t > -0.3 ? 2 : R.t > -0.8 ? 1 : 0;
         const count = R.t < 0 ? Math.min(3, Math.ceil(-R.t / 0.8)) : 0;
         if (count !== lastCount) {
            if (!rm && lastCount !== 9) squash.kick(count === 0 ? 2 : -1.2);
            lastCount = count;
         }
         const want = clamp(rate / sim.core.c.capRate, 0, 1);
         meter = rm ? want : meter + (want - meter) * Math.min(1, dt * 12);
         squash.step(dt);
         pop.step(dt);
         bits.step(dt);

         // ── the picture ──
         board.begin(x, W, H, ox, 0, `${picture(BG) ? 1 : 0}|${gy.toFixed(1)}`, back);
         let best = true;
         const wall = R.t - R.endAt + END_HOLD;
         for (let i = 0; i < n; i++) {
            const v = sim.core.rivalNow(R.rivals[i]);
            if (v > R.score) {
               best = false;
               ahead[i] = true;
            } else if (v < R.score) {
               if (ahead[i] && R.running) passed[i] = R.t;
               ahead[i] = false;
            }
            now[i] = v;
         }
         const top = Math.max(0, ...now);
         for (let i = 0; i < n; i++) {
            const s = theirs[i];
            lowR[i] = rm ? seatAt(now[i]) : lowR[i] ? lowR[i] + (seatAt(now[i]) - lowR[i]) * Math.min(1, dt * 12) : seatAt(now[i]);
            const was = loop[i];
            if (R.running) loop[i] = (loop[i] + dt * fps[i]) % 16;
            else if (R.over && loop[i] > 0) loop[i] = loop[i] + dt * 14 >= 16 ? 0 : loop[i] + dt * 14;
            else if (R.t < 0) loop[i] = 0;
            if (!rm && R.running && was < 3 && loop[i] >= 3) bits.add('leaf', s.x - 6, lowR[i] - fh * 0.42, -20 - Math.random() * 40, -30 - Math.random() * 40, 0.5, 2.6, LEAF[i]);
            const won = R.over && !best && now[i] === top;
            const hop = !rm && won ? Math.abs(Math.sin(wall * 8)) * 7 * clamp(1.5 - wall, 0, 1) : 0;
            stand(board, s, lowR[i]);
            friends[i].draw(board, loop[i], s.x, lowR[i] + 1.5 - hop, fh);
         }
         stand(board, mine, low);
         const sq = rm ? 0 : clamp(squash.v, -0.06, 0.05);
         const hop = !rm && R.over && best ? Math.abs(Math.sin(wall * 8)) * 9 * clamp(1.5 - wall, 0, 1) : 0;
         if (R.over && best && !rm) frame = 12 + (Math.floor(Math.max(0, wall) * 9) % 4);
         her.draw(board, frame, HER_X, low + 3 - hop, h, Math.abs(sq) < 0.004 ? undefined : { sx: 1 - sq * 0.7, sy: 1 + sq });

         const c = board.ctx();
         const mh = meter * (gy - TOP_METER - 10);
         if (mh > 3) {
            c.fillStyle = hot ? '#f2b632' : '#6b55f7';
            rr(c, METER_X - 3, gy - 7 - mh, 6, mh, 3);
            c.fill();
            board.mark(METER_X - 3, gy - 7 - mh, 6, mh);
         }
         bits.draw(board);

         // ── numbers ──
         for (let i = 0; i < n; i++) {
            const cx = RIVAL_X[i];
            const y = lowR[i] - fh - 11;
            const since = R.t - passed[i];
            const k = !rm && since >= 0 && since < 0.35 ? 0.7 + 0.3 * easeBack(since / 0.35) : 1;
            c.save();
            c.translate(cx, y);
            c.scale(k, k);
            pill(c, String(now[i]), 0, 0, 14, '#fffdf8', '#4b4760');
            c.restore();
            board.mark(cx - 26, y - 15, 52, 30);
            boxes.push({ n: `rival-${R.rivals[i].id}`, x: cx - 27, y: y - 10, w: 54, h: gy + 38 - (y - 10) });
         }
         const ny = low - h - (R.over && best ? 22 : 15);
         const k = rm ? 1 : 1 + clamp(pop.v, -0.06, 0.2);
         c.save();
         c.translate(HER_X, ny);
         c.scale(k, k);
         c.font = SCORE_FONT;
         c.textAlign = 'center';
         c.textBaseline = 'middle';
         c.lineJoin = 'round';
         c.lineWidth = 6;
         c.strokeStyle = '#fffdf8';
         c.strokeText(String(R.score), 0, 0);
         c.fillStyle = hot ? '#a85f00' : '#2b2340';
         c.fillText(String(R.score), 0, 0);
         c.restore();
         board.mark(HER_X - 50, ny - 26, 100, 52);
         boxes.push({ n: 'you', x: HER_X - 46, y: ny - 20, w: 96, h: low - ny + 20 });
         // one more frame made ready, never many at once
         if (!her.warm(board, h)) friends.some((f) => f.warm(board, fh));
         board.end();
      }
   };
}
