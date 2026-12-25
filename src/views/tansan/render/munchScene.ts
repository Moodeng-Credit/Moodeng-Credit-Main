// Bamboo Munch as a pixel scene: a bamboo grove on a hillside at golden hour. Moodeng and her three friends
// each cling to their own stalk and eat it down from the top; whoever has eaten more hangs lower.
// The scene is drawn in whole art pixels (2 logical units each) through the pixel stage, the light is laid
// over it smoothly, and every number and name is drawn afterwards on the screen canvas so it stays sharp.
// Picture only: the sim, the score and the trace are never touched. Reduced motion keeps every pose change
// that tells the player something, without sway, squash, drifting bits or pulsing light.
import { clamp, createBits, createSpring, ease } from '@/games/pixel/fx';
import { frame, Grid, put } from '@/games/pixel/grid';
import { createLighting, type Light, type Mood, type Sky } from '@/games/pixel/light';
import { C } from '@/games/pixel/palette';
import { createStage, type Ctx, putSoft } from '@/games/pixel/stage';
import { MUNCH, RIVALS } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { FONT, label, pill } from '@/views/tansan/render/draw';
import {
   bang,
   bird,
   blob,
   drawFlags,
   drawHens,
   fieldX,
   fitScene,
   friend,
   FRIEND_H,
   type FriendClip,
   groundShadow,
   hash,
   hippo,
   HIPPO_H,
   type HippoClip,
   kept,
   newFit,
   paintRidge,
   paintSky,
   paintSpray,
   paintString,
   sweat,
   U
} from '@/views/tansan/render/eatArt';
import type { Renderer, Words } from '@/views/tansan/render/games';
import type { MunchSim } from '@/views/tansan/sims/munch';

/** Bites that take a racer from the top of the stalk to the ground. */
const VIS = 120;
/** Field art columns: her stalk, the tap meter, the friends' stalks. */
const LANE = 30;
const METER = 57;
const RIVAL_X = [81, 111, 141];
/** Where she stands beside her stalk (her feet's middle, the stalk's middle). */
const HER_X = 22;
const HER_STALK = 41;
/** Art rows from the top of the canvas to the top of a racer at 0 bites. */
const TOP = 35;
/** Art rows from the bottom of the scene up to the ground line (room for the name plates). */
const SOIL = 33;
/** How far above her feet the stalk is bitten off (her mouth), and the same for a friend. */
const MOUTH = 28;
const FRIEND_MOUTH = 13;

const SKY = ['#8ea6dc', '#c3b0d9', '#f2c0a4', '#ffd992'] as const;
const FAR_TONES = ['#86a56f', '#9bb97f', '#b9d196'] as const;
const NEAR_TONES = ['#3f7a2a', '#5a9a3a', '#86c058'] as const;
/** Golden hour, kept light enough that the racers stay bright. */
const EVENING: Mood = { tint: '#5a2a4a', dark: 0.06, warm: 0.2 };
const AIR: Sky = { edge: 0.26 };
const STALK_LINE = '#2f5d2b';
const CUT = '#eef6c0';
const LEAVES = [C.leaf, C.leafLight, C.bambooLight, C.leafDark] as const;
const SPARKS = [C.gold, C.goldLight, '#fff6d0'] as const;
/** Seconds into her chomp clip where the mouth is shut tight, and where it is wide open. */
const SNAP = 0.26;
const OPEN = 0.18;
const SCORE_FONT = `900 34px ${FONT}`;

type Crown = { x: number; y: number; k: number; ph: number };

/** A leafy bamboo top (it sways as one piece), anchored where it joins its stalk. */
const crown = kept((k) =>
   frame(
      `munch:crown:${k}`,
      () => {
         const g = new Grid(40, 34);
         const lean = k % 2 ? 1 : -1;
         for (let j = 0; j < 22; j++) {
            const x = 20 + Math.round(((j * j) / 90) * lean);
            const y = 33 - j;
            g.rect(x, y, j < 8 ? 3 : j < 15 ? 2 : 1, 1, NEAR_TONES[1]);
            if (j < 15) g.set(x, y, NEAR_TONES[2]);
            if (j % 7 === 3) g.rect(x, y, 3, 1, NEAR_TONES[0]);
            if (j % 4 === 1) paintSpray(g, x + (j % 8 === 1 ? 2 : 0), y, j % 8 === 1 ? 1 : -1, k * 31 + j, NEAR_TONES, 1.25);
         }
         paintSpray(g, 20 + Math.round((21 * 21 * lean) / 90), 11, lean, k * 31 + 77, NEAR_TONES, 1.1);
         return g;
      },
      21,
      34
   )
);

/** The grove, painted once per canvas size. Returns where the swaying tops go. */
function paintBack(g: Grid, crowns: Crown[]): void {
   const w = g.w;
   const h = g.h;
   const fx = fieldX(w);
   const gy = h - SOIL;
   const hy = gy - 48;
   crowns.length = 0;

   paintSky(g, 0, hy + 4, SKY, 3);
   g.rect(0, hy + 4, w, h, SKY[3]);
   // the low sun and its glow
   const sunX = fx + 118;
   const sunY = hy - 24;
   g.ellipse(sunX, sunY, 21, 21, '#ffe2ad', true);
   g.ellipse(sunX, sunY, 15, 15, '#ffeec4', true);
   g.ellipse(sunX, sunY, 10, 10, '#fffbe6', true);
   // long evening clouds
   for (let i = 0; i < 6; i++) {
      const y = 12 + Math.floor(hash(i, 1) * Math.max(8, hy - 60));
      const x = Math.floor(hash(i, 2) * (w + 30)) - 20;
      const len = 18 + Math.floor(hash(i, 3) * 30);
      g.rect(x + 3, y - 1, len - 8, 1, '#ffe9d6');
      g.rect(x, y, len, 1, '#ffd6c2');
      g.rect(x + 5, y + 1, len - 9, 1, '#f3b6aa');
   }
   // far mountains, then a terraced hill with a hut
   paintRidge(g, (x) => hy - 22 + 9 * Math.sin((x - fx) * 0.035 + 1) + 4 * Math.sin((x - fx) * 0.09 + 2.2), '#b89ec6', '#d3badb', gy);
   const hill = (x: number) => hy - 7 + 6 * Math.sin((x - fx) * 0.05 + 4) + 3 * Math.sin((x - fx) * 0.13);
   paintRidge(g, hill, '#a7b077', '#cfd28c', gy);
   for (let x = 0; x < w; x++) {
      const y0 = Math.round(hill(x));
      for (let y = y0 + 3; y < gy; y += 4) if ((x + y) % 9 !== 0) g.set(x, y, '#959f69');
      if (hash(x, 40) < 0.05) g.rect(x, y0 - 2, 2, 2, '#8c9a62');
   }
   const hutX = fx + 60;
   const hutY = Math.round(hill(hutX + 4)) + 1;
   g.poly(
      [
         [hutX - 2, hutY - 4],
         [hutX + 5, hutY - 9],
         [hutX + 12, hutY - 4]
      ],
      C.strawDark
   );
   g.rect(hutX, hutY - 4, 10, 4, C.woodLight);
   g.rect(hutX + 4, hutY - 3, 2, 2, C.goldLight);
   g.rect(hutX + 1, hutY, 1, 2, C.woodDark);
   g.rect(hutX + 8, hutY, 1, 2, C.woodDark);

   // the grove's own slope, behind the flat track
   const slope = (x: number) => {
      const u = clamp((x - fx + 30) / 220, 0, 1);
      return gy - 7 - 20 * (1 - u) * (1 - u) + Math.sin(x * 0.21) * 1.2;
   };
   // far bamboo, hazy in the evening light
   const nFar = Math.ceil(w / 6);
   for (let i = 0; i < nFar; i++) {
      if (hash(i, 8) < 0.2) continue;
      const x = Math.floor((i + hash(i, 7) * 0.8) * 6);
      const tall = hash(i, 9) < 0.45;
      const top = tall ? -4 : 10 + Math.floor(hash(i, 10) * Math.max(10, hy - 20));
      const base = Math.round(slope(x)) + 2;
      const step = 9 + Math.floor(hash(i, 11) * 4);
      for (let y = top; y < base; y++) {
         g.rect(x, y, 2, 1, FAR_TONES[1]);
         if ((base - y) % step === 0) g.rect(x, y, 2, 1, FAR_TONES[0]);
         else if (hash(i, 12) < 0.5) g.set(x, y, FAR_TONES[2]);
         if ((base - y) % (step * 2) === step && hash(i, y) < 0.55)
            paintSpray(g, x + (hash(y, i) < 0.5 ? 2 : -1), y, hash(y, i) < 0.5 ? 1 : -1, i * 13 + y, FAR_TONES, 0.9);
      }
      if (!tall) for (let k = 0; k < 4; k++) paintSpray(g, x + (k % 2 ? 2 : -1), top + k * 2, k % 2 ? 1 : -1, i * 17 + k, FAR_TONES, 1.1);
   }
   paintRidge(g, slope, '#6f9d47', '#97c65e', gy);
   for (let x = 0; x < w; x++)
      for (let y = Math.round(slope(x)) + 2; y < gy; y++) {
         const r = hash(x, y);
         if (r < 0.07) g.set(x, y, '#5f8b3f');
         else if (r > 0.94) g.set(x, y, '#86b853');
      }
   // near bamboo: fewer, darker, with tops that sway (drawn each frame)
   const nNear = Math.ceil((w + 20) / 19);
   for (let i = 0; i < nNear; i++) {
      const x = Math.floor(-8 + i * 19 + hash(i, 21) * 9);
      const fieldCol = x - fx;
      // keep the racers' lanes clear
      if (fieldCol > 0 && fieldCol < 156) continue;
      const tall = hash(i, 22) < 0.4;
      const top = tall ? -4 : 24 + Math.floor(hash(i, 23) * Math.max(10, hy - 50));
      const base = Math.round(slope(x)) + 3;
      const step = 14 + Math.floor(hash(i, 24) * 4);
      for (let y = top; y < base; y++) {
         g.rect(x, y, 4, 1, NEAR_TONES[1]);
         g.set(x, y, NEAR_TONES[0]);
         g.set(x + 2, y, NEAR_TONES[2]);
         if ((base - y) % step === 0) g.rect(x, y, 4, 1, NEAR_TONES[0]);
         if ((base - y) % step === 1) g.rect(x + 1, y, 3, 1, NEAR_TONES[2]);
         if ((base - y) % (step * 2) === 2 && hash(i + 50, y) < 0.6)
            paintSpray(g, x + (hash(y, i + 3) < 0.5 ? 4 : -1), y, hash(y, i + 3) < 0.5 ? 1 : -1, i * 19 + y, NEAR_TONES, 1.1);
      }
      if (!tall) crowns.push({ x: x + 1, y: top + 1, k: i % 3, ph: hash(i, 25) * 6 });
   }

   // the track: grass, then a sandy path for the name plates
   g.rect(0, gy, w, 3, '#7fbd4f');
   g.rect(0, gy, w, 1, '#aede6c');
   g.rect(0, gy + 3, w, 1, '#5d993c');
   g.rect(0, gy + 4, w, h - gy - 4, '#e6cf93');
   g.rect(0, gy + 4, w, 1, '#c9ad6c');
   for (let x = 0; x < w; x++) {
      const r = hash(x, 5);
      if (r < 0.34) g.set(x, gy - 1, '#8fcc58');
      if (r < 0.1) g.set(x, gy - 2, '#a5d867');
      for (let y = gy + 5; y < h; y++) {
         const q = hash(x, y + 100);
         if (q < 0.035) g.set(x, y, '#cdb274');
         else if (q > 0.975) g.set(x, y, '#f5e6ba');
      }
      // little flowers along the grass
      if (hash(x, 11) < 0.045) {
         const col = [C.white, C.pink, C.goldLight][Math.floor(hash(x, 12) * 3)];
         g.rect(x, gy - 2, 1, 2, C.leafDark);
         g.rect(x - 1, gy - 4, 3, 1, col);
         g.rect(x, gy - 5, 1, 3, col);
         g.set(x, gy - 4, C.gold);
      }
      if (hash(x, 13) < 0.02) g.rect(x, gy + 7 + Math.floor(hash(x, 14) * (h - gy - 12)), 2, 1, C.rockLight);
   }
   paintString(g, -2, w + 2, 2, 2, 6, C.inkSoft);
}

/** A bamboo stalk the racers eat, bitten off at `top`: joints counted from the ground so they stay put. */
function drawStalk(c: Ctx, cx: number, top: number, bottom: number, wide: number, seed: number, bites: number): void {
   const x0 = cx - (wide >> 1);
   const len = bottom - top - 2;
   if (len < 1) return;
   const big = wide >= 9;
   c.fillStyle = STALK_LINE;
   c.fillRect(x0 - 1, top + 2, wide + 2, len);
   c.fillStyle = C.bamboo;
   c.fillRect(x0, top + 2, wide, len);
   c.fillStyle = C.bambooLight;
   c.fillRect(x0 + 1, top + 2, big ? 2 : 1, len);
   c.fillStyle = C.bambooDark;
   c.fillRect(x0 + wide - (big ? 2 : 1), top + 2, big ? 2 : 1, len);
   const step = big ? 17 : 11;
   for (let y = bottom - step + (seed % 5); y > top + 5; y -= step) {
      c.fillStyle = STALK_LINE;
      c.fillRect(x0 - 2, y - 1, wide + 4, 3);
      c.fillStyle = C.bambooLight;
      c.fillRect(x0 - 1, y - 1, wide + 2, 1);
      c.fillStyle = C.bambooDark;
      c.fillRect(x0 - 1, y, wide + 2, 1);
   }
   // the bitten top: two scallops that swap sides with every bite, pale where it is freshly cut
   const period = big ? 5 : 2.5;
   const off = bites % 2 ? period * 0.4 : 0;
   const deep = big ? 2.4 : 1.3;
   c.fillStyle = STALK_LINE;
   c.fillRect(x0 - 1, top, wide + 2, 2);
   for (let i = 0; i < wide; i++) {
      const d = bites > 0 ? Math.min(2, Math.round(deep * Math.abs(Math.sin((Math.PI * (i + off)) / period)))) : 0;
      c.fillStyle = CUT;
      c.fillRect(x0 + i, top + d, 1, 1);
      if (d < 1) {
         c.fillStyle = C.bamboo;
         c.fillRect(x0 + i, top + 1, 1, 1);
      }
   }
}

/** A little wooden step lashed to a stalk: what a racer stands on, `feet` = its top. It slides down with the bites. */
function drawStep(c: Ctx, x0: number, wide: number, feet: number, knot: number): void {
   c.fillStyle = C.ink;
   c.fillRect(x0 - 1, feet, wide + 2, 4);
   c.fillStyle = C.woodLight;
   c.fillRect(x0, feet, wide, 2);
   c.fillStyle = C.strawLight;
   c.fillRect(x0, feet, wide, 1);
   c.fillStyle = C.wood;
   c.fillRect(x0, feet + 2, wide, 1);
   c.fillStyle = C.creamDark;
   c.fillRect(knot - 1, feet - 1, 3, 6);
   c.fillStyle = C.cream;
   c.fillRect(knot - 1, feet - 1, 1, 6);
   c.fillRect(knot + 1, feet + 1, 1, 1);
}

/** Where a brace meets the stalk, art rows under the platform. */
const BRACE = 21;
const BRACE_RISE = 14;
/**
 * Moodeng's own place on her stalk: two bamboo poles lashed to it with a slanting brace under them, sturdy enough
 * for a hippo. `x0`..`x1` = the poles' ends, `stalk` = the near side of the stalk, `ground` = the row it may not pass.
 */
function drawPerch(c: Ctx, x0: number, x1: number, feet: number, stalk: number, ground: number): void {
   // the brace: from under the outer end down to the stalk (shorter when the ground is near)
   const foot = Math.min(ground, feet + BRACE);
   const top = feet + 7;
   const from = x0 + 5;
   const span = foot - top;
   if (span > 2)
      for (let pass = 0; pass < 2; pass++)
         for (let y = top; y <= foot; y++) {
            const x = Math.round(from + ((stalk - from) * (y - top)) / BRACE_RISE);
            // it ends flush against the stalk
            const wide = Math.min(6, stalk + 1 - x);
            if (wide <= 0) break;
            c.fillStyle = pass ? '#c9a24e' : STALK_LINE;
            c.fillRect(pass ? x : x - 1, y, pass ? wide : wide + 2, 1);
            if (pass) {
               c.fillStyle = '#f0d58a';
               c.fillRect(x + wide - 1, y, 1, 1);
            }
         }
   // two poles, one behind and under the other
   c.fillStyle = STALK_LINE;
   c.fillRect(x0 - 1, feet, x1 - x0 + 2, 8);
   c.fillStyle = '#c9a24e';
   c.fillRect(x0, feet + 1, x1 - x0, 3);
   c.fillStyle = '#f0d58a';
   c.fillRect(x0, feet + 1, x1 - x0, 1);
   c.fillStyle = '#a57f36';
   c.fillRect(x0 + 2, feet + 5, x1 - x0 - 3, 2);
   c.fillStyle = '#7d5c26';
   for (let x = x0 + 9; x < x1 - 2; x += 11) {
      c.fillRect(x, feet + 1, 1, 3);
      c.fillRect(x + 4, feet + 5, 1, 2);
   }
   // the cut ends
   c.fillStyle = '#fbeac0';
   c.fillRect(x0, feet + 1, 1, 3);
   c.fillRect(x1 - 1, feet + 1, 1, 3);
   // rope round the stalk
   const mid = stalk + 6;
   for (let k = -1; k < 2; k++) {
      c.fillStyle = C.creamDark;
      c.fillRect(mid + k * 3 - 1, feet, 2, 8);
      c.fillStyle = C.cream;
      c.fillRect(mid + k * 3 - 1, feet, 1, 8);
   }
}

export function createMunchScene(sim: MunchSim, rm: boolean, w: Words): Renderer {
   const boxes: DebugBox[] = [];
   const stage = createStage();
   const lighting = createLighting();
   const bits = createBits(32);
   // what flies off the stalks goes behind the faces: her crumbs and sparks, and the friends'
   const crumbs = createBits(40);
   const nibbles = createBits(12);
   const fit = newFit();
   const crowns: Crown[] = [];
   const R = sim.core.R;
   const n = Math.min(R.rivals.length, RIVAL_X.length);

   const squash = createSpring(0, 700, 22);
   const pop = createSpring(0, 500, 16);
   const rivalSeen = [0, 0, 0];
   const rivalBit = [-9, -9, -9];
   const rivalAhead = [false, false, false];
   const rivalPassed = [-9, -9, -9];
   const rivalNow = [0, 0, 0];
   const rivalStr = ['0', '0', '0'];
   const rivalTop = [0, 0, 0];
   let last = R.t;
   let seenHits = 0;
   let lastCount = 9;
   let chew = 0;
   let meter = 0;
   let sparkAt = 0;
   let startleAt = -9;
   let scoreN = -1;
   let scoreStr = '0';
   let youTop = 0;
   let gy = 0;
   let hot = false;
   let glow = 0;

   const sun: Light = { x: 0, y: 0, r: 170, color: '#ffd27a', power: 0.9 };
   const hut: Light = { x: 0, y: 0, r: 16, color: '#ffb84a', power: 0.9 };
   const you: Light = { x: 0, y: 0, r: 110, color: C.glow, power: 0.5 };
   const heat: Light = { x: 0, y: 0, r: 46, color: '#ffb84a', power: 0 };
   const lights = [sun, hut, you, heat];

   const back = (c: Ctx, bw: number, bh: number) => {
      const g = new Grid(bw, bh);
      paintBack(g, crowns);
      const cv = g.toCanvas();
      if (cv) c.drawImage(cv, 0, 0);
   };

   const plate = (c: Ctx, cx: number, wide: number, mine: boolean) => {
      const x0 = cx - (wide >> 1);
      c.fillStyle = mine ? C.purpleDark : C.woodDark;
      c.fillRect(x0, gy + 6, wide, 11);
      c.fillRect(x0 - 1, gy + 7, wide + 2, 9);
      c.fillStyle = mine ? '#f1edff' : C.cream;
      c.fillRect(x0, gy + 7, wide, 9);
      c.fillStyle = mine ? '#d6ccff' : C.creamDark;
      c.fillRect(x0, gy + 15, wide, 1);
   };

   const paint = (c: Ctx, sw: number, sh: number) => {
      const t = R.t + 2.4;
      const fx = fit.fx;
      const bg = stage.layer('munch', sw, sh, back);
      if (bg) c.drawImage(bg, 0, 0);
      else {
         c.fillStyle = SKY[2];
         c.fillRect(0, 0, sw, sh);
      }
      for (let i = 0; i < crowns.length; i++) {
         const k = crowns[i];
         putSoft(c, crown(k.k), k.x, k.y, 1, 1, rm ? 0 : Math.round(Math.sin(t * 0.9 + k.ph) * 2.4));
      }
      drawFlags(c, -2, sw + 2, 2, 2, 6, t, rm, 10);
      if (!rm) {
         // a maya crosses now and then; pollen drifts up through the light
         const bx = -12 + (((t - 0.2) * 34) % (sw + 250));
         if (bx < sw + 8) put(c, bird([0, 1, 2, 1][Math.floor(t * 9) % 4]), bx, 30 + Math.sin(t * 1.7) * 4);
         c.fillStyle = '#fff3c0';
         for (let i = 0; i < 9; i++) {
            const a = 0.5 + 0.5 * Math.sin(t * 2.1 + i * 1.9);
            if (a < 0.35) continue;
            c.globalAlpha = a;
            const span = gy - 30;
            c.fillRect(
               Math.round(fx + hash(i, 61) * 160 + Math.sin(t * 0.7 + i) * 5),
               Math.round(gy - 6 - ((t * 5 + hash(i, 62) * span) % span)),
               1,
               1
            );
         }
         c.globalAlpha = 1;
      }

      drawHens(c, fx + 14, fx + 146, gy + 30, rm ? 0 : t, rm, R.t - startleAt);

      nibbles.draw(c);

      // the friends
      for (let i = 0; i < n; i++) {
         const r = R.rivals[i];
         const cx = fx + RIVAL_X[i];
         const feet = rivalTop[i] + FRIEND_H;
         const ahead = rivalNow[i] > R.score;
         let clip: FriendClip = 'idle';
         if (R.over) clip = ahead ? 'cheer' : 'sad';
         else if (R.running) clip = 'munch';
         const bitten = !rm && R.t - rivalBit[i] < 0.08;
         const hop = !rm && R.over && ahead ? Math.round(Math.abs(Math.sin(t * 9 + i)) * 2) : 0;
         groundShadow(c, cx, gy + 1, 7, 1, 0.2);
         drawStalk(c, cx, feet - 1, gy + 1, 7, i * 3 + 1, rivalNow[i]);
         drawStep(c, cx - 10, 20, feet, cx);
         const f = friend(r.id, clip, rm ? 0 : t + i * 0.37);
         putSoft(c, f, cx, feet - hop + (bitten ? 1 : 0), bitten ? 1.06 : 1, bitten ? 0.92 : 1);
         if (clip === 'munch') {
            // the bit of bamboo in the paw
            const bx = cx - 4;
            const by = feet - FRIEND_MOUTH + (bitten ? 1 : 0);
            c.fillStyle = STALK_LINE;
            c.fillRect(bx - 1, by - 1, 4, 7);
            c.fillStyle = C.bambooLight;
            c.fillRect(bx, by, 2, 5);
            c.fillStyle = CUT;
            c.fillRect(bx, by, 2, 1);
         }
         plate(c, cx, 21, false);
         const since = R.t - rivalPassed[i];
         if (since >= 0 && since < 0.9 && !R.over)
            put(c, bang(), cx, rivalTop[i] - 9 - (rm ? 2 : Math.round(ease.back(clamp(since / 0.18, 0, 1)) * 3)));
         if (R.over && !ahead && !rm) put(c, sweat(), cx + 11, rivalTop[i] + 4 + (Math.floor(t * 3 + i) % 3));
      }

      // Moodeng, side on to her stalk: her mouth springs open and snaps shut on it with every counted bite
      const cx = fx + LANE;
      const hx = fx + HER_X;
      const feet = youTop + HIPPO_H;
      const first = n > 0 && rivalNow[0] <= R.score && rivalNow[1] <= R.score && rivalNow[2] <= R.score;
      const since = R.t - R.lastHit;
      let clip: HippoClip = 'idle';
      let clock = rm ? 0 : t;
      let side: 'side' | 'down' = 'side';
      if (R.over) {
         clip = first ? 'cheer' : 'munch';
         side = 'down';
      } else if (R.running && since < 0.32) {
         clip = 'chomp';
         clock = since < 0.055 ? SNAP : OPEN;
      } else if (R.running && since < 1.2) {
         clip = 'munch';
         clock = rm ? 0 : chew;
      } else if (R.t < 0 && R.t > -0.8) {
         clip = 'chomp';
         clock = 0;
      }
      if (glow > 0.02) {
         // on a roll: a warm halo behind her, in two hard steps like the rest of the art
         const beat = rm ? 1 : 0.75 + 0.25 * Math.sin(R.t * 14);
         c.fillStyle = C.glow;
         c.globalAlpha = 0.24 * glow * beat;
         blob(c, hx + 5, feet - 27, 33 + 2 * beat, 34 + 2 * beat);
         c.fillStyle = '#fff0b8';
         c.globalAlpha = 0.3 * glow * beat;
         blob(c, hx + 5, feet - 27, 26 + 2 * beat, 27 + 2 * beat);
         c.globalAlpha = 1;
      }
      const sq = rm ? 0 : clamp(squash.v, -0.09, 0.06);
      groundShadow(c, cx, gy + 1, 15, 2, 0.22);
      drawStalk(c, fx + HER_STALK, feet - MOUTH, gy + 1, 11, 2, R.score);
      drawPerch(c, hx - 16, hx + 27, feet, fx + HER_STALK - 6, gy + 1);
      // her weight on it: a dark patch right under both feet
      c.fillStyle = '#5b4418';
      c.globalAlpha = 0.55;
      c.fillRect(hx - 9, feet + 1, 22, 2);
      c.globalAlpha = 1;
      crumbs.draw(c);
      putSoft(c, hippo(clip, clock, side), hx, feet + 1, 1 - sq * 0.6, 1 + sq);
      plate(c, cx, 27, true);

      // how fast she is tapping, with the "hot from here" notches
      const mx = fx + METER;
      const mTop = fit.fy + TOP - 15;
      const mBot = gy - 5;
      const mLen = mBot - mTop;
      c.fillStyle = C.ink;
      c.fillRect(mx - 1, mTop, 7, mLen);
      c.fillRect(mx, mTop - 1, 5, mLen + 2);
      c.fillStyle = '#8d7a9a';
      c.fillRect(mx, mTop, 5, mLen);
      c.fillStyle = '#7a6789';
      c.fillRect(mx + 3, mTop, 2, mLen);
      const mh = Math.round(clamp(meter, 0, 1) * mLen);
      if (mh > 0) {
         c.fillStyle = hot ? C.gold : C.purple;
         c.fillRect(mx, mBot - mh, 5, mh);
         c.fillStyle = hot ? C.goldLight : '#a99bff';
         c.fillRect(mx + 1, mBot - mh, 1, mh);
         c.fillStyle = hot ? '#fff6d0' : '#cfc7ff';
         c.fillRect(mx, mBot - mh, 5, 1);
      }
      const hotY = mBot - Math.round((MUNCH.comboAt / sim.core.c.capRate) * mLen);
      c.fillStyle = C.goldLight;
      c.fillRect(mx - 3, hotY, 2, 1);
      c.fillRect(mx + 6, hotY, 2, 1);

      bits.draw(c);
   };

   // art pixels to canvas units, and to field units (for the numbers)
   const ax = (a: number) => fit.sx + a * U;
   const ay = (a: number) => fit.sy + a * U;
   const yOf = (a: number) => (a - fit.fy) * U;

   return {
      boxes,
      // the bites are read off the sim in draw(), so a counted tap needs nothing more here
      onCount: () => {},
      draw(x, W, H, ox) {
         boxes.length = 0;
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;
         fitScene(fit, ox, 0);
         const sh = Math.ceil((H - fit.sy) / U);
         gy = sh - SOIL;
         const top0 = fit.fy + TOP;
         hot = sim.hot();

         for (let i = 0; i < n; i++) {
            const r = R.rivals[i];
            const rs = sim.core.rivalNow(r);
            if (rs !== rivalNow[i] || rivalStr[i] === '') {
               rivalNow[i] = rs;
               rivalStr[i] = String(rs);
            }
            if (rs > rivalSeen[i]) {
               rivalBit[i] = R.t;
               if (!rm && R.running)
                  nibbles.spawn(
                     0,
                     fit.fx + RIVAL_X[i] + (Math.random() * 6 - 3),
                     rivalTop[i] + FRIEND_H - FRIEND_MOUTH + 2,
                     Math.random() * 50 - 25,
                     -30 - Math.random() * 30,
                     0.4,
                     1,
                     LEAVES[i % 3]
                  );
            }
            rivalSeen[i] = rs;
            rivalTop[i] = Math.round(top0 + clamp(rs / VIS, 0, 1) * (gy - top0 - FRIEND_H));
            // she has just gone past this friend
            if (rs > R.score) rivalAhead[i] = true;
            else if (rs < R.score) {
               if (rivalAhead[i] && R.running) rivalPassed[i] = R.t;
               rivalAhead[i] = false;
            }
         }
         youTop = Math.round(top0 + clamp(R.score / VIS, 0, 1) * (gy - top0 - HIPPO_H));
         if (R.score !== scoreN) {
            scoreN = R.score;
            scoreStr = String(R.score);
         }
         const mouthX = fit.fx + HER_STALK - 3;
         const mouthY = youTop + HIPPO_H - MOUTH;
         if (R.hits.length > seenHits) {
            const k = Math.min(3, R.hits.length - seenHits);
            if (!rm) {
               squash.kick(-2.2);
               pop.kick(3.2);
               for (let i = 0; i < k * 3; i++)
                  crumbs.spawn(
                     0,
                     mouthX + 2 + Math.random() * 8,
                     mouthY - 1,
                     Math.random() * 84 - 6,
                     -50 - Math.random() * 70,
                     0.45 + Math.random() * 0.2,
                     2,
                     LEAVES[i % LEAVES.length]
                  );
            }
            seenHits = R.hits.length;
         }
         // 3, 2, 1: everyone braces on each count, and the leaves fly on Go
         const count = R.t < 0 ? Math.min(3, Math.ceil(-R.t / 0.8)) : 0;
         if (count !== lastCount) {
            if (!rm && lastCount !== 9) {
               squash.kick(count === 0 ? 2.4 : -1.4);
               if (count === 0)
                  for (let i = 0; i < 10; i++)
                     crumbs.spawn(
                        0,
                        fit.fx + 10 + Math.random() * 140,
                        top0 - 20 + Math.random() * 30,
                        Math.random() * 40 - 20,
                        10 + Math.random() * 30,
                        0.9 + Math.random() * 0.5,
                        2,
                        LEAVES[i % LEAVES.length],
                        60
                     );
            }
            // Go! makes the hens jump
            if (count === 0 && lastCount !== 9) startleAt = R.t;
            lastCount = count;
         }
         const rate = sim.core.rate();
         const want = rate / sim.core.c.capRate;
         meter = rm ? want : meter + (want - meter) * Math.min(1, dt * 14);
         chew += dt * (0.7 + rate / 7);
         squash.step(dt);
         pop.step(dt);
         if (hot && !rm && R.running && R.t > sparkAt) {
            sparkAt = R.t + 0.07;
            bits.spawn(
               2,
               fit.fx + METER + Math.random() * 5,
               gy - 5 - meter * (gy - 5 - (top0 - 15)),
               Math.random() * 16 - 8,
               -40 - Math.random() * 30,
               0.4,
               2,
               SPARKS[Math.floor(Math.random() * 3)],
               -20
            );
            crumbs.spawn(
               0,
               mouthX + Math.random() * 40 - 20,
               youTop + HIPPO_H - Math.random() * 30,
               Math.random() * 10 - 5,
               -26 - Math.random() * 20,
               0.6,
               1,
               SPARKS[Math.floor(Math.random() * 3)],
               -10
            );
         }
         bits.step(dt);
         crumbs.step(dt);
         nibbles.step(dt);
         glow = rm ? (hot ? 1 : 0) : glow + ((hot ? 1 : 0) - glow) * Math.min(1, dt * 8);

         x.save();
         x.translate(fit.sx, fit.sy);
         stage.scene(x, W - fit.sx, H - fit.sy, U, (c, cw, ch) => {
            paint(c, cw, ch);
            // light: the sun through the grove, a warm pool on her, hotter while she is on a roll
            sun.x = ax(fit.fx + 118);
            sun.y = ay(gy - 72);
            hut.x = ax(fit.fx + 65);
            hut.y = ay(gy - 54);
            you.x = ax(mouthX);
            you.y = ay(youTop + 26);
            const beat = rm ? 1 : 0.8 + 0.2 * Math.sin(R.t * 14);
            you.power = 0.5 + 0.4 * glow * beat;
            you.r = 110 + 16 * glow * beat;
            heat.x = ax(fit.fx + METER + 2);
            heat.y = ay(gy - 5 - meter * (gy - 5 - (top0 - 15)));
            heat.power = 0.9 * glow * beat;
            // lit while it is still small: a phone without a graphics chip fills the screen only once
            c.save();
            c.scale(1 / U, 1 / U);
            c.translate(-fit.sx, -fit.sy);
            lighting.draw(c, W, H, EVENING, lights, AIR);
            c.restore();
         });
         x.restore();

         // numbers and names, sharp, on top
         x.save();
         x.translate(ox, 0);
         const plateY = yOf(gy + 11) + 2;
         for (let i = 0; i < n; i++) {
            const r = R.rivals[i];
            const cx = RIVAL_X[i] * U;
            const top = yOf(rivalTop[i]);
            pill(x, rivalStr[i], cx, top - 10, 13, 'rgba(255,255,255,.94)', '#4b4760');
            label(x, RIVALS[r.id].short, cx, plateY, 11, '#5a4a22');
            boxes.push({ n: `rival-${r.id}`, x: cx - 22, y: top - 20, w: 44, h: yOf(gy) + 36 - (top - 20) });
         }
         label(x, w.you, LANE * U, plateY, 12, '#4a35c9');
         const top = yOf(youTop);
         const k = rm ? 1 : 1 + clamp(pop.v, -0.08, 0.3);
         x.save();
         x.translate(LANE * U, top - (R.over ? 30 : 18));
         x.scale(k, k);
         x.font = SCORE_FONT;
         x.textAlign = 'center';
         x.textBaseline = 'middle';
         x.lineJoin = 'round';
         x.lineWidth = 6;
         x.strokeStyle = hot ? '#fff3c4' : '#fff';
         x.strokeText(scoreStr, 0, 0);
         x.fillStyle = hot ? '#b06a00' : '#2b2340';
         x.fillText(scoreStr, 0, 0);
         x.restore();
         boxes.push({ n: 'you', x: LANE * U - 50, y: top - 40, w: 100, h: HIPPO_H * U + 40 });
         x.restore();
      }
   };
}
