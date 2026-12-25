// The bangka race as a pixel scene: a river in the morning, Moodeng and her three friends paddling their
// outrigger boats, pandesal floating by. The banks are painted once; water, boats and spray are drawn over
// them each frame. Boats, pickups and names stand exactly where the sim puts them (K units a stroke).
// Picture only: nothing here reads input or changes the race.
import { sparkle, splash } from '@/games/pixel/art/effects';
import { food, lanternPostLit } from '@/games/pixel/art/props';
import { friendAt } from '@/games/pixel/chars/friends';
import { moodeng, moodengAt, mooOar } from '@/games/pixel/chars/moodeng';
import type { MooOar } from '@/games/pixel/chars/moodengParts';
import { clamp, createBits, createSpring } from '@/games/pixel/fx';
import { type Frame, frame, Grid, mix, put, shadeOf } from '@/games/pixel/grid';
import { createLighting, type Light, MOODS, type Sky } from '@/games/pixel/light';
import { C } from '@/games/pixel/palette';
import { createStage, type Ctx, putSoft } from '@/games/pixel/stage';
import { type RivalId, RIVALS } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { pill } from '@/views/tansan/render/draw';
import { drawFlags, fieldX, fitScene, kept, newFit, paintString, U } from '@/views/tansan/render/eatArt';
import type { Renderer, Words } from '@/views/tansan/render/games';
import { bangka, bushes, cloud, type CloudTone, dither, hash, hash2, palmCrown, palmTrunk } from '@/views/tansan/render/raceArt';
import type { BangkaSim } from '@/views/tansan/sims/bangka';

const FIELD_W = 320;
const AIR: Sky = { edge: 0.22 };
/** Screen units a boat moves for one stroke. */
const K = 3;
const LANES = [0.1, 0.29, 0.48];
/** Her oar's length below her lower fist, and where along her boat the blade goes in (art pixels). */
const OAR = 25;
const DIP = 18;
const ME = 96;

const SKY = ['#79b9e6', '#a5d5ee', '#cdeaf0', '#f6efd0'];
const WATER = ['#d9f0dc', '#a5dcdb', '#76c3d2', '#54a8c8', '#418fb8', '#3479a6'];
const CLOUD: CloudTone = { rim: '#d5e6f4', mid: '#f4f7f8', glow: '#fffdf0' };
const SPRAY = ['#ffffff', '#cdeefc', '#8fd0ee'];
const HULL: Record<RivalId, string> = { pio: '#d8452b', kiko: '#f2b632', tala: '#8f6fd6' };

/** A nipa hut on stilts by the bank. */
const hut = (): Frame =>
   frame(
      'bangka:hut',
      () => {
         const g = new Grid(34, 30);
         for (const x of [5, 12, 21, 28]) g.rect(x, 20, 1, 9, '#5e3b1c');
         g.rect(3, 19, 28, 2, '#8a5a2b').rect(6, 11, 22, 8, '#c79a5c').rect(6, 11, 22, 1, '#7a5230');
         for (let x = 8; x < 27; x += 3) g.rect(x, 12, 1, 7, '#ad7f45');
         g.rect(14, 13, 5, 6, '#5a3a24').rect(22, 13, 3, 3, '#ffd27a');
         g.poly(
            [
               [1, 12],
               [10, 1],
               [24, 1],
               [33, 12]
            ],
            '#d9a95a'
         ).poly(
            [
               [18, 1],
               [24, 1],
               [33, 12],
               [22, 12]
            ],
            '#b9863f'
         );
         for (let x = 3; x < 32; x += 2) g.set(x, 12, '#8f642d');
         return g.pad(1).outline(shadeOf);
      },
      18,
      31
   );

/** A lily pad cluster. */
const lily = kept((i) =>
   frame(
      `bangka:lily:${i}`,
      () => {
         const g = new Grid(26, 11);
         for (const [x, y, r] of i
            ? [
                 [7, 6, 6],
                 [18, 4, 5]
              ]
            : [
                 [6, 4, 5],
                 [15, 7, 7],
                 [22, 3, 3]
              ]) {
            g.ellipse(x, y + 0.8, r, r * 0.42, '#2f7a4a')
               .ellipse(x, y, r, r * 0.42, '#6fb54a')
               .ellipse(x - 1, y - 0.4, r * 0.6, r * 0.2, '#9bd35a');
            g.set(x + r - 2, y, null).set(x + r - 1, y, null);
         }
         if (i) g.rect(8, 3, 3, 2, '#f7b9cc').set(9, 2, '#ffe3ec').set(9, 4, '#f2b632');
         return g;
      },
      13,
      6
   )
);

type Crown = { x: number; y: number; r: number; ph: number };

function paintRiver(g: Grid, top: number, crowns: Crown[]): void {
   const w = g.w;
   const h = g.h;
   const fx = fieldX(w);
   for (let y = 0; y < top; y++) {
      const v = (y / top) * (SKY.length - 1) * 3;
      for (let x = 0; x < w; x++) {
         const k = Math.min((SKY.length - 1) * 3, Math.floor(v) + (dither(x, y, (v % 1) * 1.6 - 0.6) ? 1 : 0));
         const s = Math.min(SKY.length - 2, Math.floor(k / 3));
         g.set(x, y, mix(SKY[s], SKY[s + 1], (k - s * 3) / 3));
      }
   }
   g.blit(
      cloud(
         92,
         52,
         [
            [18, 42, 16, 11],
            [36, 30, 19, 17],
            [54, 20, 16, 15],
            [68, 34, 18, 13],
            [82, 42, 9, 7]
         ],
         CLOUD,
         47
      ),
      fx + 74,
      Math.max(-14, top - 62)
   );
   g.blit(
      cloud(
         60,
         28,
         [
            [12, 20, 10, 7],
            [26, 13, 13, 11],
            [44, 19, 12, 8]
         ],
         CLOUD,
         25
      ),
      fx - 6,
      Math.max(-6, top - 50)
   );
   // the river opens toward us, brightest where the sky lies on it
   for (let y = top; y < h; y++) {
      const v0 = Math.pow((y - top) / Math.max(1, h - top), 0.7) * (WATER.length - 1);
      for (let x = 0; x < w; x++) {
         const shine = Math.max(0, 1 - Math.abs(x - fx - 84) / (16 + (y - top) * 0.5)) * 1.1;
         const v = clamp(v0 - shine + (hash2((x + y * 3) >> 5, y >> 2) - 0.5) * 0.34, 0, WATER.length - 1);
         const k = Math.floor(v);
         g.set(x, y, WATER[Math.min(WATER.length - 1, dither(x, y, (v - k - 0.4) / 0.6) ? k + 1 : k)]);
      }
   }
   // both banks: palms, huts on stilts, mangrove, and their dark shapes on the water
   for (let x = fx + 62; x < fx + 104; x++) g.rect(x, top - 3 - hash(x >> 1) * 2, 1, 4, '#8fbf9a');
   const palm = (x: number, y: number, tall: number, lean: number, r: number) => {
      const [tx, ty] = palmTrunk(g, x, y, tall, lean);
      crowns.push({ x: tx, y: ty, r, ph: x * 0.7 });
   };
   const high = Math.max(20, Math.min(40, top - 22));
   bushes(g, -8, fx + 62, top + 1, 6, 10, 21, true);
   bushes(g, fx + 104, w + 12, top + 1, 6, 10, 33, true);
   palm(fx + 10, top, high, 7, 13);
   palm(fx + 34, top - 1, high * 0.72, -5, 10);
   palm(fx + 146, top, high, -8, 14);
   palm(fx + 120, top - 1, high * 0.66, 5, 10);
   for (let x = fx + 190; x < w + 10; x += 44) palm(x, top, high * 0.9, -4, 13);
   for (let x = fx - 34; x > -10; x -= 44) palm(x, top, high * 0.9, 5, 13);
   bushes(g, -8, fx + 24, top + 4, 4, 8, 7);
   bushes(g, fx + 142, w + 12, top + 4, 4, 8, 9);
   for (let x = 0; x < w; x++) {
      const bank = x < fx + 62 ? fx + 62 - x : x > fx + 104 ? x - fx - 104 : 0;
      if (!bank) continue;
      const deep = Math.min(9, 2 + bank * 0.12) + hash(x >> 1) * 2;
      for (let y = top + 4; y < top + 4 + deep; y++) if (hash2(x >> 2, y) < 0.8) g.set(x, y, '#3f8f86');
      if (hash(x * 3) < 0.3) g.rect(x, top + 3, 1, 3 + hash(x) * 2, '#5b4a34');
   }
   paintString(g, fx + 16, fx + 140, top - high + 8, top - high + 8, 11, '#6e5a4a');
}
/** The two huts, from the field's left edge. */
const HUTS = [44, 122];

export function createBangkaScene(sim: BangkaSim, rm: boolean, w: Words): Renderer {
   const R = sim.core.R;
   const S = sim.S;
   const boxes: DebugBox[] = [];
   const stage = createStage();
   const lighting = createLighting();
   const bits = createBits(56);
   const fit = newFit();
   const crowns: Crown[] = [];
   const cam = createSpring(0, 90, 19); // the river slides by smoothly between strokes
   const heave = createSpring(0, 300, 15);
   const sun: Light = { x: 0, y: 0, r: 200, color: '#fff0b8', power: 0.8 };
   const lights = [sun];
   const rx = [ME, ME, ME];
   const ry = [0, 0, 0];
   const rowed = [0, 0, 0];
   const tag = ['', '', ''];
   const tagN = [-1, -1, -1];
   const got = S.picks.map((p) => p.got);
   const mine = bangka(86, '#2f9c95');
   const breadBoat = bangka(74, C.wood, C.goldLight);
   const theirs = R.rivals.map((r) => bangka(48, HULL[r.id]));
   let gotAt = -9;
   let youTag = '';
   let youN = -1;
   let last = R.t;
   let seen = R.hits.length;
   let top = 0; // screen units: where the river starts
   let LH = 0;
   let py = 0;

   const ax = (v: number) => fit.fx + v / U;
   const ay = (v: number) => fit.fy + v / U;

   const back = (c: Ctx, bw: number, bh: number) => {
      const g = new Grid(bw, bh);
      crowns.length = 0;
      paintRiver(g, Math.round(ay(top)), crowns);
      const cv = g.toCanvas();
      if (cv) c.drawImage(cv, 0, 0);
      HUTS.forEach((x, i) => put(c, hut(), fieldX(bw) + x, Math.round(ay(top)) + 7, i === 1));
   };

   /** The rest of her oar, from under her lower fist down to the blade; (x, y) = the point between her feet. */
   const oarBlade = (c: Ctx, o: MooOar, x: number, y: number) => {
      const dx = o.low[0] - o.top[0];
      const dy = o.low[1] - o.top[1];
      const n = Math.hypot(dx, dy);
      const rows = Math.round((OAR * dy) / n);
      for (let pass = 0; pass < 2; pass++)
         for (let j = 2; j <= rows; j++) {
            const px = Math.round(x + o.low[0] + (dx * j) / dy);
            const half = j > rows * 0.62 ? 3 : 1;
            c.fillStyle = pass ? (half > 1 ? '#e0a45c' : C.woodLight) : '#4a2c1c';
            c.fillRect(px - half - (pass ? 0 : 1), y + o.low[1] + j + (pass ? 0 : 1), half * 2 + (pass ? 1 : 3), 1);
            if (pass && half > 1) {
               c.fillStyle = '#f3c98a';
               c.fillRect(px - half, y + o.low[1] + j, 1, 1);
            }
         }
   };

   /** White water at the bow and the trail behind. */
   const wake = (c: Ctx, x: number, y: number, half: number, t: number, speed: number) => {
      const n = 3 + Math.round(speed * 4);
      c.fillStyle = '#e9fbff';
      c.fillRect(Math.round(x - half * 0.72), y, Math.round(half * 1.3), 1);
      c.fillRect(Math.round(x + half * 0.6), y - 1, 4 + Math.round(speed * 3), 1);
      for (let i = 0; i < n; i++) {
         const k = rm ? i / n : (t * 1.6 + i / n) % 1;
         c.globalAlpha = 0.8 * (1 - k);
         c.fillRect(
            Math.round(x - half * 0.8 - k * (14 + speed * 22)),
            y + (i % 3) - 1 + Math.round(k * 3) * (i % 2 ? 1 : -1),
            7 - Math.round(k * 4),
            1
         );
      }
      c.globalAlpha = 1;
   };

   const paint = (c: Ctx, sw: number, sh: number) => {
      const t = rm ? 1.2 : R.t + 2.4;
      const fx = fit.fx;
      const t0 = Math.round(ay(top));
      const bg = stage.layer('river', sw, sh, back);
      if (bg) c.drawImage(bg, 0, 0);
      else {
         c.fillStyle = SKY[2];
         c.fillRect(0, 0, sw, t0);
         c.fillStyle = WATER[3];
         c.fillRect(0, t0, sw, sh);
      }
      for (let i = 0; i < crowns.length; i++) {
         const k = crowns[i];
         put(c, palmCrown(k.r, rm ? 0 : Math.round(Math.sin(t * 1.1 + k.ph) * 1.2)), k.x, k.y);
      }
      const high = Math.max(20, Math.min(40, t0 - 22));
      drawFlags(c, fx + 16, fx + 140, t0 - high + 8, t0 - high + 8, 11, t, rm, 9);

      // streaks on the water run past with every stroke, faster the nearer they are
      const run = cam.v / U;
      for (let i = 0; i < 40; i++) {
         const u = hash(i * 7 + 2);
         const y = Math.round(t0 + 9 + u * (sh - t0 - 10));
         const near = 0.45 + u * 0.75;
         const span = sw + 40;
         const x = (((hash(i * 13) * span - run * near - (rm ? 0 : t * 2.5 * near)) % span) + span) % span;
         const len = Math.round((5 + hash(i * 3) * 12) * near);
         c.fillStyle = i % 4 === 0 ? '#ffffff' : i % 4 === 1 ? '#2f6f9f' : '#c9eef2';
         c.globalAlpha = i % 4 === 1 ? 0.4 : 0.6;
         c.fillRect(Math.round(x) - 20, y, len, 1);
         if (u > 0.5) c.fillRect(Math.round(x) - 17, y + 1, len >> 1, 1);
      }
      c.globalAlpha = 1;
      for (let i = 0; i < 4; i++) {
         const span = sw + 60;
         const x = (((hash(i + 40) * span + i * 50 - run * (i % 2 ? 1.25 : 0.55)) % span) + span) % span;
         put(c, lily(i & 1), x - 30, i % 2 ? sh - 9 - i * 3 : t0 + 16 + i * 4);
      }

      // the pandesal boat comes to meet them at the end
      if (R.t > R.secs - 2.8 || R.over) {
         const u = rm ? 1 : clamp((R.t - (R.secs - 2.8)) / 2.4, 0, 1);
         const bx = ax(FIELD_W + 110 - u * 190);
         const by = Math.round(ay(top + LH * 0.5)) - 4 + (rm ? 0 : Math.round(Math.sin(t * 2)));
         const roll = food('pandesal');
         for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) put(c, roll, bx - 17 + r * 6 + i * 12, by - 4 - r * 7);
         put(c, breadBoat, bx, by);
         put(c, lanternPostLit(rm ? 0 : Math.floor(t * 4) % 2), bx - 29, by - 2);
         wake(c, bx, by + 5, 34, t, 0.2);
      }

      for (let i = 0; i < R.rivals.length; i++) {
         const r = R.rivals[i];
         const x = ax(rx[i]);
         const y = Math.round(ay(ry[i])) + 4 + (rm ? 0 : Math.round(Math.sin(t * 3 + i * 1.7) * 0.9));
         const ahead = tagN[i] > R.score;
         wake(c, x, y + 4, 24, t + i * 0.3, R.running ? 0.6 : 0.1);
         const f = friendAt(r.id, R.running ? 'paddle' : R.over && ahead ? 'cheer' : 'idle', rm ? 0 : R.running ? rowed[i] : t + i);
         put(c, f, x - 2, y);
         put(c, theirs[i], x, y);
      }

      for (let i = 0; i < S.picks.length; i++) {
         const p = S.picks[i];
         if (p.got) continue;
         const x = ME + (p.at - R.score) * K + 56 + (R.score * K - cam.v);
         if (x < -20 || x > FIELD_W + 20) continue;
         const y = Math.round(ay(py)) + (rm ? 0 : Math.round(Math.sin(t * 4 + p.at)));
         c.fillStyle = 'rgba(30,70,110,.3)';
         c.fillRect(Math.round(ax(x)) - 6, y + 1, 13, 2);
         put(c, food('pandesal', true), ax(x), y);
         if (!rm && (i + Math.floor(t * 3)) % 3 === 0) put(c, sparkle('small', Math.floor(t * 10) % 4), ax(x) + 5, y - 10);
      }

      // Moodeng: seated in the hull with both arms on the oar, one stroke on the side the borrower just tapped
      const since = R.t - S.padT;
      const row = since < 0.26 && since >= 0 ? since / 0.26 : 1;
      const wob = S.wob > 0 ? (rm ? 1 : Math.round(Math.sin(R.t * 40) * 1.6)) : 0;
      const mx = ax(ME) + wob;
      const my = Math.round(ay(py)) + 2 + (rm ? 0 : Math.round(Math.sin(t * 3.2) * 1.1 + heave.v));
      const best = R.score >= tagN[0] && R.score >= tagN[1] && R.score >= tagN[2];
      const cheer = R.over && best;
      wake(c, mx, my + 7, 40, t, R.running ? clamp(sim.core.rate() / 9, 0, 1) : 0.05);
      const farSide = S.lastSide === 'L';
      const stroke = (farSide ? 4 : 0) + (row < 1 ? Math.min(3, Math.floor(row * 4)) : 3);
      const oar = mooOar(stroke, 'L');
      if (!cheer && farSide) oarBlade(c, oar, mx - 6, my + 1);
      putSoft(
         c,
         cheer ? moodengAt('side', 'cheer', rm ? 0 : t, 'L') : moodeng('side', 'paddle', stroke, 'L'),
         mx - 6,
         my + 1,
         1,
         1,
         rm ? 0 : wob
      );
      put(c, mine, mx, my);
      if (!cheer && !farSide) oarBlade(c, oar, mx - 6, my + 1);
      if (!rm && since >= 0.05 && since < 0.4)
         put(c, splash(Math.min(5, Math.floor((since - 0.05) * 15))), mx + DIP, my + (farSide ? 4 : 13));
      if (!rm && R.t - gotAt < 0.4 && R.t >= gotAt) put(c, sparkle('large', Math.floor((R.t - gotAt) * 10)), mx + 26, my - 14);
      bits.draw(c);
   };

   return {
      boxes,
      draw(x, W, H, ox) {
         boxes.length = 0;
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;
         fitScene(fit, ox, 0);
         top = Math.round(H * 0.33);
         LH = H - top;
         py = top + LH * 0.86;
         cam.to = R.score * K;
         if (rm) cam.set(cam.to);
         else cam.step(dt);
         heave.step(dt);
         for (let i = 0; i < R.rivals.length; i++) {
            const r = R.rivals[i];
            const n = sim.core.rivalNow(r);
            if (n !== tagN[i]) {
               tagN[i] = n;
               tag[i] = `${RIVALS[r.id].short} ${n}`;
            }
            // a boat far ahead or behind stays at the edge of the field (its pill still says how far)
            const want = clamp(ME + (n - R.score) * K, 40, FIELD_W - 40);
            rx[i] = rm ? want : rx[i] + (want - rx[i]) * Math.min(1, dt * 9);
            ry[i] = top + LH * (LANES[i] ?? 0.48);
            rowed[i] += dt * 1.1;
         }
         if (R.score !== youN) {
            youN = R.score;
            youTag = `${w.you} ${youN}`;
         }
         for (let i = 0; i < S.picks.length; i++)
            if (S.picks[i].got && !got[i]) {
               got[i] = true;
               gotAt = R.t;
               if (!rm) bits.burst(2, ax(ME + 52), ay(py) - 8, 8, 60, 0.4, 3, [C.goldLight, C.gold, C.white]);
            }
         if (R.hits.length > seen) {
            seen = R.hits.length;
            if (!rm) {
               heave.kick(14);
               const bx = ax(ME) + DIP;
               const by = ay(py) + (S.lastSide === 'L' ? 4 : 13);
               for (let i = 0; i < 5; i++)
                  bits.spawn(
                     0,
                     bx + Math.random() * 6,
                     by,
                     -20 - Math.random() * 50,
                     -30 - Math.random() * 50,
                     0.35,
                     i % 2 ? 1 : 2,
                     SPRAY[i % 3]
                  );
            }
         }
         bits.step(dt);

         x.save();
         x.translate(fit.sx, fit.sy);
         stage.scene(x, W - fit.sx, H - fit.sy, U, (c, cw, ch) => {
            paint(c, cw, ch);
            sun.x = ox + 170;
            sun.y = top - 20;
            // lit while it is still small: a phone without a graphics chip fills the screen only once
            c.save();
            c.scale(1 / U, 1 / U);
            c.translate(-fit.sx, -fit.sy);
            lighting.draw(c, W, H, MOODS.morning, lights, AIR);
            c.restore();
         });
         x.restore();

         x.save();
         x.translate(ox, 0);
         for (let i = 0; i < R.rivals.length; i++) {
            // the name rides beside the boat's own friend, on whichever side has room
            pill(x, tag[i], rx[i] + (rx[i] > 224 ? -52 : 52), ry[i] - 16, 11, 'rgba(255,255,255,.94)', '#4b4760');
            boxes.push({ n: `rival-${R.rivals[i].id}`, x: rx[i] - 30, y: ry[i] - 46, w: 60, h: 64 });
         }
         // you: a purple name tag by your own boat (the rivals' tags are white)
         pill(x, youTag, ME + 88, py - 72, 16, '#6b55f7', '#fff');
         boxes.push({ n: 'you', x: 46, y: py - 110, w: 100, h: 120 });
         x.restore();
      }
   };
}
