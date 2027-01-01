// Moodeng's Big Bite: food falls into a market street and she slides under it. Her frames follow the food: she looks
// up while it is high, her mouth opens as it comes near, snaps shut on a catch and chews; when a piece gets past
// her she just shuts it again, no full cheeks. A chili knocks her over, three pieces on the ground end the round.
// Everything that matters to play (her x, the pieces, the ground) sits exactly where the sim says. Picture only: the
// sim is read, never written. Reduced motion: she stands on frame 1, nothing tumbles, flies or sways.
import { createPops, createSpring } from '@/games/pixel/fx';
import { BITE, END_HOLD } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { type Ctx, FONT, label, rr } from '@/views/tansan/render/draw';
import { backdrop, type Board, clamp, createActor, createBits, createBoard, drawPicture, easeBack, easeIn, easeOut, HEADS_URL, lerp, paintHead, picture, shadow, type Stamp, stamp, star } from '@/views/tansan/render/felt';
import type { Renderer } from '@/views/tansan/render/games';
import { type BiteSim, type FoodType, GROUND_Y, MOUTH_Y, type Piece, SIM_H, SIM_W } from '@/views/tansan/sims/bite';

/** How long a chili knocks her over (sim seconds). GameLayer holds her aims for the same time. */
export const BITE_TUMBLE = 0.6;
/** Points swallowed at which she is as full as she gets. */
const FULL_AT = 32;
/** How tall she is, and how high her open mouth is: a piece is swallowed right there. */
const TALL = 118;
const MOUTH = 77;
/** She looks up from here, opens her mouth from here, and a piece shrinks into it over the last stretch. */
const LOOK = 270;
const OPEN = 165;
const FUNNEL = 84;
/** Snap, chew, settle: frames 8 to 16 after a catch. */
const CHEW_FPS = 19;
const CHEW = 9 / CHEW_FPS;
const QUARTER = Math.PI / 2;
const BG = 'felt/bg-market.webp';
const SORRY = 'h-think.webp';

const CRUMB: Record<FoodType, readonly string[]> = {
   pandesal: ['#f3d39a', '#d9a35a', '#fff0cc'],
   bamboo: ['#8fbf3f', '#b4d85a', '#e3efa4'],
   mango: ['#f7c331', '#ffdc5e', '#f39a3c'],
   kangkong: ['#5f9f3a', '#8cc257', '#3f7a2b'],
   chili: ['#ff7a3c', '#ffd27a', '#d8452b']
};
const DUST = '#e9c79a';

const SIZE: Record<FoodType, readonly [number, number]> = { pandesal: [54, 46], bamboo: [56, 50], mango: [104, 56], kangkong: [158, 78], chili: [46, 50] };
const FILE: Partial<Record<FoodType, string>> = { pandesal: 'f-loaf.webp', bamboo: 'f-bamboo.webp', mango: 'f-mango.webp', kangkong: 'f-kangkong.webp' };

/** A red chili with a green stem, in the same soft paint as the other food. */
function paintChili(c: Ctx): void {
   const body = new Path2D('M12 13 C6 20 7 33 17 41 C24 47 34 48 41 46 C34 43 29 38 27 30 C25 22 25 15 21 11 C18 9 14 10 12 13Z');
   const g = c.createLinearGradient(6, 12, 32, 40);
   g.addColorStop(0, '#f0644a');
   g.addColorStop(0.45, '#d8392b');
   g.addColorStop(1, '#9c1f1c');
   c.fillStyle = g;
   c.fill(body);
   c.globalAlpha = 0.5;
   c.strokeStyle = '#ffc9b0';
   c.lineWidth = 2.4;
   c.lineCap = 'round';
   c.stroke(new Path2D('M12.5 18 C11 25 13 32 18 37'));
   c.globalAlpha = 1;
   c.fillStyle = '#5d8f35';
   c.fill(new Path2D('M10 15 C10 9 16 6 23 10 C24 12 23 14 21 14 C18 12 14 13 10 15Z'));
   c.strokeStyle = '#6fa33e';
   c.lineWidth = 3.4;
   c.stroke(new Path2D('M17 9 C17 6 15 4 12 2.5'));
}

function paintFood(c: Ctx, type: FoodType): void {
   const [w, h] = SIZE[type];
   if (type === 'chili') {
      if (typeof Path2D === 'function') paintChili(c);
      return;
   }
   const i = picture(FILE[type] ?? '');
   if (!i) return;
   const put = (cx: number, cy: number, iw: number, ih: number, rot = 0, flip = 1) => {
      c.save();
      c.translate(cx, cy);
      c.scale(flip, 1);
      c.rotate(rot);
      c.drawImage(i.src, -iw / 2, -ih / 2, iw, ih);
      c.restore();
   };
   if (type === 'pandesal') put(w / 2, h / 2, 52, 43);
   else if (type === 'bamboo') put(w / 2, h / 2, 54, 47);
   else if (type === 'mango') {
      put(28, h / 2, 48, 48, -0.06);
      put(76, h / 2 + 1, 48, 48, 0.08);
   } else {
      // one bundle three columns wide: the leaves point outwards, the stems cross in the middle
      put(50, h / 2, 88, 80, -0.72);
      put(w - 50, h / 2, 88, 80, -0.72, -1);
   }
}

/** A paper lantern: lit for every piece that reached the ground. */
function paintLantern(c: Ctx, lit: boolean): void {
   c.fillStyle = '#7a5230';
   c.fillRect(10, 0, 1.6, 5);
   c.fillRect(6.5, 4, 8.6, 2.6);
   c.fillRect(7, 23, 7.6, 2.4);
   const g = c.createLinearGradient(1, 0, 21, 0);
   g.addColorStop(0, lit ? '#e4572e' : '#d9d2c4');
   g.addColorStop(0.45, lit ? '#ffb84a' : '#fffaf0');
   g.addColorStop(1, lit ? '#d0432a' : '#cfc6b6');
   c.fillStyle = g;
   c.beginPath();
   c.ellipse(10.8, 14.8, 9.6, 9, 0, 0, 6.3);
   c.fill();
   c.strokeStyle = lit ? 'rgba(140,40,16,.45)' : 'rgba(120,104,84,.35)';
   c.lineWidth = 0.9;
   for (const r of [3.2, 6.8]) {
      c.beginPath();
      c.ellipse(10.8, 14.8, r, 9, 0, 0, 6.3);
      c.stroke();
   }
}

export type BiteRenderer = Renderer & { offsetY: (H: number) => number; live: () => number };

/**
 * Big Bite draws its fixed 320 × SIM_H field scaled to fit the width, standing on the bottom; any extra height
 * above is sky.
 */
export function createBiteScene(sim: BiteSim, rm: boolean): BiteRenderer {
   const offsetY = (H: number) => H - SIM_H;
   const S = sim.S;
   const R = sim.core.R;
   const boxes: DebugBox[] = [];
   const board = createBoard();
   const bits = createBits(36);
   const pops = createPops(5, 0.75);
   const popAt: { x: number; t: number }[] = [];
   const squash = createSpring(0, 520, 17);
   const lean = createSpring(0, 260, 16);
   const her = createActor('bite', rm);
   picture(SORRY);
   const food = Object.fromEntries(
      (Object.keys(SIZE) as FoodType[]).map((t) => [t, stamp(SIZE[t][0], SIZE[t][1], (c) => paintFood(c, t), () => (FILE[t] && picture(FILE[t] ?? '') ? '1' : '0'))])
   ) as Record<FoodType, Stamp>;
   /** A friend's plate: the face, and room for the count. */
   const plates = R.rivals.map((r) =>
      stamp(
         60,
         28,
         (c) => {
            c.fillStyle = '#fffdf8';
            rr(c, 0, 0, 60, 28, 14);
            c.fill();
            paintHead(c, r.id, 1, 0, 27);
         },
         () => (picture(HEADS_URL) ? '1' : '0')
      )
   );
   const lanterns = [stamp(22, 27, (c) => paintLantern(c, false)), stamp(22, 27, (c) => paintLantern(c, true))];

   let last = R.t;
   let seenHits = 0;
   let seenChili = 0;
   let seenSw = 0;
   let seenScore = 0;
   let seenLanded = 0;
   let lastCount = 9;
   let gulpAt = -9;
   let chiliAt = -9;
   let outAt = -9;
   let dusted = -9;
   let thudAt = -9;
   let missAt = -9;
   let full = 0;
   let lastX = S.hx;
   let step = 0;
   /** Her mouth, 0 (shut) to 6 (as wide as it goes): it opens and shuts through its frames, never in one jump. */
   let mouth = 0;
   let nearType: FoodType = 'pandesal';
   const near = { x: 0, y: 0, bonus: false };
   const gulp = { type: 'pandesal' as FoodType, x: 0, y: 0, at: -9 };
   const missed = new WeakSet<Piece>();

   const back = (c: Ctx, W: number, H: number) => {
      const oy = offsetY(H);
      backdrop(c, BG, W, H, 0.9, oy + GROUND_Y, ['#9ad8fb', '#b9e6fb', '#dfa468']);
      c.save();
      c.translate((W - SIM_W) / 2, 0);
      // the five columns: the faintest stripes, only a help for the eye
      const g = c.createLinearGradient(0, 0, 0, oy + GROUND_Y);
      g.addColorStop(0, 'rgba(255,255,255,.11)');
      g.addColorStop(0.7, 'rgba(255,255,255,.08)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      for (let i = 0; i < BITE.cols; i += 2) c.fillRect(BITE.x0 + i * BITE.colW, 0, BITE.colW, oy + GROUND_Y);
      c.fillStyle = 'rgba(122,82,48,.85)';
      rr(c, 232, 8, 82, 3, 1.5);
      c.fill();
      c.restore();
   };

   /** 0 = a piece at its own size, 1 = as narrow as it gets, just as it reaches her mouth. Only pieces she stands under. */
   const pinch = (p: Piece): number => {
      const lined = clamp((BITE.colW / 2 + 10 - Math.abs(p.x - S.hx)) / 6, 0, 1);
      if (!S.touched || lined <= 0) return 0;
      const d = MOUTH_Y - p.y;
      // one she missed grows back to its own size on its way down
      return lined * (d >= 0 ? easeIn(clamp(1 - d / FUNNEL, 0, 1)) : clamp(1 + d / 20, 0, 1));
   };

   const drawFood = (b: Board, type: FoodType, x: number, y: number, kx: number, ky: number, rot: number) => {
      const cv = food[type](b);
      if (!cv) return;
      const [w, h] = SIZE[type];
      if (kx === 1 && ky === 1 && Math.abs(rot) < 0.004) return b.blit(cv, x - w / 2, y - h / 2);
      const c = b.ctx();
      c.save();
      c.translate(x, y);
      if (rot) c.rotate(rot);
      c.drawImage(cv, (-w * kx) / 2, (-h * ky) / 2, w * kx, h * ky);
      c.restore();
      const r = Math.hypot(w * kx, h * ky) / 2;
      b.mark(x - r, y - r, r * 2, r * 2);
   };

   const puff = (x: number, k: number) => {
      for (let i = 0; i < k; i++) {
         const a = (i / (k - 1)) * 2 - 1;
         bits.add('puff', x + a * 16, GROUND_Y - 1, a * 90, -14 - Math.random() * 16, 0.5 + Math.random() * 0.15, 6 + Math.random() * 3, DUST);
      }
   };

   return {
      offsetY,
      boxes,
      /** Particles in flight (tests: the pool never grows). */
      live: () => bits.live(),
      draw(x, W, H, ox) {
         boxes.length = 0;
         const oy = offsetY(H);
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;

         // what happened since the last frame, read off the sim (the cues stay GameLayer's, for sound)
         let sw = 0;
         for (let i = 0; i < S.swallowed.length; i++) sw += S.swallowed[i];
         const popX = clamp(S.hx, 30, SIM_W - 30);
         const popY = GROUND_Y - TALL - 10;
         const say = (s: string, fill: string, line: string, size: number) => {
            pops.add(popX, popY, s, fill, line, size);
            popAt.push({ x: popX, t: R.t });
            if (popAt.length > 5) popAt.shift();
         };
         const ateGood = R.hits.length > seenHits;
         const ateChili = S.chili > seenChili;
         if (ateGood || ateChili) Object.assign(gulp, { type: nearType, x: near.x, y: near.y, at: S.gulp });
         if (ateGood) {
            const bonus = sw - seenSw > R.hits.length - seenHits;
            gulpAt = R.lastHit;
            say(bonus ? '+2 ★' : '+1', bonus ? '#f2b632' : '#4a35c9', bonus ? '#7a5200' : '#fff', bonus ? 24 : 20);
            if (!rm) {
               squash.kick(-3);
               for (let i = 0; i < 8; i++)
                  bits.add('crumb', S.hx + Math.random() * 24 - 12, GROUND_Y - MOUTH + 4, Math.random() * 190 - 95, -110 - Math.random() * 110, 0.45 + Math.random() * 0.2, 1.6 + Math.random() * 1.6, CRUMB[nearType][i % 3]);
            }
         }
         if (ateChili) {
            chiliAt = S.gulp;
            // what the chili really took (the score never goes below 0)
            const lost = seenScore + (sw - seenSw) - R.score;
            if (lost >= 1) say(lost >= 2 ? '−2' : '−1', '#d8452b', '#fff', 22);
            if (!rm) for (let i = 0; i < 9; i++) bits.add('crumb', S.hx, GROUND_Y - MOUTH, Math.random() * 130 - 65, -110 - Math.random() * 90, 0.5, 1.8 + Math.random() * 1.6, CRUMB.chili[i % 3]);
         }
         if (S.landed > seenLanded) {
            thudAt = R.t;
            const p = S.blocks[S.blocks.length - 1];
            if (!rm && p) {
               puff(p.x, 6);
               for (let i = 0; i < 4; i++) bits.add('crumb', p.x, GROUND_Y - 12, Math.random() * 120 - 60, -90 - Math.random() * 50, 0.4, 2, CRUMB[p.type][i % 3]);
            }
         }
         seenHits = R.hits.length;
         seenChili = S.chili;
         seenSw = sw;
         seenScore = R.score;
         seenLanded = S.landed;
         if (R.out && R.over && outAt < -1) outAt = R.endAt - END_HOLD;

         // the piece she is waiting for: the lowest one she stands under, or nearly
         let d = 9999;
         for (const p of S.pieces) {
            const off = Math.abs(p.x - S.hx);
            if (p.missed) {
               if (!missed.has(p)) {
                  missed.add(p);
                  // one went past her while she had her mouth open for it
                  if (off < BITE.colW * 1.3 && !p.chili) missAt = R.t;
               }
               continue;
            }
            if (off >= BITE.colW) continue;
            if (MOUTH_Y - p.y < d) {
               d = MOUTH_Y - p.y;
               nearType = p.type;
               Object.assign(near, { x: p.x, y: p.y, bonus: p.bonus });
            }
         }

         const moved = S.hx - lastX;
         lastX = S.hx;
         const speed = dt > 0 ? moved / dt : 0;
         lean.to = clamp(speed / 2600, -0.13, 0.13);
         lean.step(dt);
         step += dt * (Math.abs(speed) > 20 ? 1 : 0);
         // fuller with every point swallowed (a chili never shrinks her), eased in
         full += (easeOut(clamp(sw / FULL_AT, 0, 1)) - full) * Math.min(1, dt * 5);
         const count = R.t < 0 ? Math.min(3, Math.ceil(-R.t / 0.8)) : 0;
         if (count !== lastCount) {
            if (!rm && lastCount !== 9) squash.kick(count === 0 ? 2.4 : -1.5);
            lastCount = count;
         }
         squash.step(dt);
         bits.step(dt);
         pops.step(dt);

         const ga = R.t - gulpAt;
         const ca = R.t - chiliAt;
         const la = outAt > -1 ? R.t - outAt : -1;
         // she tips over toward the middle so she never lies off the field
         const dir = S.hx < SIM_W / 2 ? 1 : -1;
         const sq = rm ? 0 : clamp(squash.v, -0.1, 0.08);
         let sx = (1 - sq * 0.6) * (1 + 0.1 * full);
         let sy = 1 + sq;
         let rot = rm ? 0 : lean.v;
         let lift = rm || Math.abs(speed) < 30 ? 0 : Math.abs(Math.sin(step * 21)) * 3.5;
         let red = 0;
         let stars = 0;
         let frame = 0;
         let sorry = false;
         let impact = -9;
         if (la >= 0) {
            // three on the ground: over she goes, dust and stars, then she gets up looking sheepish (inside END_HOLD)
            frame = 8;
            if (rm) sorry = true;
            else if (la < 0.3) rot = dir * QUARTER * easeIn(la / 0.3);
            else if (la < 0.75) {
               frame = 10;
               rot = dir * QUARTER;
               impact = outAt;
               stars = 1;
            } else {
               const u = clamp((la - 0.75) / 0.28, 0, 1);
               rot = dir * QUARTER * (1 - easeOut(u));
               sorry = u >= 1;
               stars = clamp((1 - la) / 0.2, 0, 1);
               if (sorry) sy *= 1 - 0.07 * Math.sin(clamp((la - 1.03) / 0.22, 0, 1) * Math.PI);
            }
         } else if (ca >= 0 && ca < BITE_TUMBLE) {
            // a chili: a red flash, and (with motion) a tumble with stars, back up after BITE_TUMBLE
            red = clamp(1 - ca / 0.4, 0, 1) * 0.6;
            frame = ca < 0.3 ? 8 : 10;
            mouth = 0;
            if (!rm) {
               if (ca < 0.14) rot = dir * QUARTER * easeBack(ca / 0.14);
               else if (ca < 0.36) {
                  rot = dir * QUARTER;
                  impact = chiliAt;
               } else {
                  const u = (ca - 0.36) / (BITE_TUMBLE - 0.36);
                  rot = dir * QUARTER * (1 - easeOut(u));
                  lift = Math.sin(u * Math.PI) * 8;
               }
               stars = ca > 0.1 ? clamp((BITE_TUMBLE - ca) / 0.15, 0, 1) : 0;
            }
         } else {
            // her mouth follows the food; nothing can be eaten before the first touch, so until then she waits
            let want = 0;
            if (!R.over && S.touched && d < LOOK) want = d > OPEN ? 1 + 1.9 * ((LOOK - d) / (LOOK - OPEN)) : 3 + 4 * (1 - Math.max(0, d) / OPEN);
            want = Math.min(6, want);
            const chewing = ga >= 0 && ga < CHEW && !(want >= 4.5 && ga > 0.2);
            if (chewing) {
               frame = 7 + Math.min(8, Math.floor(ga * CHEW_FPS));
               mouth = 0;
               if (!rm && ga < 0.2) lift = Math.max(lift, Math.sin((ga / 0.2) * Math.PI) * 6);
            } else {
               mouth += clamp(want - mouth, -dt * 34, dt * 30);
               frame = Math.floor(mouth + 0.001);
               // it got past her: shut, and a small slump
               if (!rm && R.t - missAt < 0.3) sy *= 1 - 0.06 * Math.sin(((R.t - missAt) / 0.3) * Math.PI);
            }
            if (R.over && R.score > 0 && R.rivals.every((r) => sim.core.rivalNow(r) <= R.score)) {
               const e = R.t - (R.endAt - END_HOLD);
               if (!rm) lift = Math.abs(Math.sin(e * 8)) * 10 * clamp(1.5 - e, 0, 1);
            }
         }
         // the belly wobbles for a moment after each gulp
         if (!rm && la < 0 && ga >= 0 && ga < 0.6) sx *= 1 + Math.sin(ga * 30) * Math.exp(-ga * 7) * 0.05;
         if (impact > -9 && dusted !== impact) {
            dusted = impact;
            puff(S.hx, 7);
         }

         // ── the picture ──
         board.begin(x, W, H, ox, oy, picture(BG) ? '1' : '0', back);
         const c = board.ctx();
         // what has landed stays where it fell, squashed for a moment
         for (let i = 0; i < S.blocks.length; i++) {
            const p = S.blocks[i];
            const k = rm || i < S.blocks.length - 1 ? 1 : clamp((R.t - thudAt) / 0.28, 0, 1);
            const s = Math.sin(k * Math.PI) * 0.2 + 0.08;
            shadow(board, p.x, GROUND_Y + 1, p.w * 24, 0.3);
            drawFood(board, p.type, p.x, GROUND_Y + 2 - (SIZE[p.type][1] * (1 - s)) / 2, 1 + s * 0.5, 1 - s, 0);
         }
         // a shadow under everything still falling: wide and faint high up, small and dark near the ground
         if (!R.over)
            for (const p of S.pieces) {
               const u = clamp(p.y / GROUND_Y, 0, 1);
               shadow(board, p.x, GROUND_Y + 1, p.w * (30 - 8 * u), 0.08 + 0.26 * u * u);
            }
         const tip = Math.abs(Math.sin(rot));
         shadow(board, S.hx, GROUND_Y + 2, (tip > 0.5 ? 52 : 38 + 5 * full) * (lift > 4 ? 0.88 : 1), 0.34);

         // turned about her middle when she falls, about her feet when she only leans
         const mid = TALL * 0.46;
         const falls = tip > 0.2;
         const cx = falls ? S.hx + (clamp(S.hx, mid * tip + 6, SIM_W - mid * tip - 6) - S.hx) * tip : S.hx;
         const cy = GROUND_Y + 2 - lift - (falls ? mid * Math.abs(Math.cos(rot)) + 38 * tip : 0);
         if (sorry) {
            if (!drawPicture(board, SORRY, S.hx, GROUND_Y + 2, TALL * 1.04, 1, sy)) her.draw(board, 0, S.hx, GROUND_Y + 2, TALL);
         } else
            her.draw(board, frame, falls ? cx - Math.sin(rot) * mid : cx, falls ? cy + Math.cos(rot) * mid : cy, TALL, { sx, sy, rot: Math.abs(rot) < 0.006 ? 0 : rot, red });
         if (stars > 0.01) {
            const hx = cx + Math.sin(rot) * mid * 0.95;
            const hy = cy - Math.cos(rot) * mid * 0.95 - 24 * tip - 8;
            c.globalAlpha = stars;
            for (let k = 0; k < 3; k++) {
               const a = R.t * 7 + k * 2.094;
               star(c, hx + Math.cos(a) * 26, hy + Math.sin(a) * 6, 4.6, a, '#ffc93c');
            }
            c.globalAlpha = 1;
            board.mark(hx - 34, hy - 14, 68, 28);
         }

         // the last bite going in
         const gone = R.t - gulp.at;
         if (!rm && gone >= 0 && gone < 0.07) {
            const u = gone / 0.07;
            const k = (30 / SIZE[gulp.type][0]) * (1 - 0.7 * u);
            drawFood(board, gulp.type, lerp(gulp.x, S.hx, 0.5 + u / 2), GROUND_Y - MOUTH, k, k, 0);
         }
         const over = R.over ? clamp((R.t - (R.endAt - END_HOLD)) / 0.22, 0, 1) : 0;
         if (over < 1)
            for (const p of S.pieces) {
               // the piece she is about to swallow shrinks into her mouth
               const q = pinch(p);
               const k = lerp(1, Math.min(1, 31 / SIZE[p.type][0]), q) * (rm ? 1 : 1 - over);
               const px = lerp(p.x, S.hx, q);
               const py = p.y - 14;
               if (over > 0 && rm) c.globalAlpha = 1 - over;
               if (p.bonus && q < 0.3) {
                  // worth two: a ring of small stars goes round it
                  for (let i = 0; i < 5; i++) {
                     const a = (rm ? 0 : R.t * 2.2) + (i * 6.283) / 5;
                     star(c, px + Math.cos(a) * 34, py + Math.sin(a) * 27, i % 2 ? 2.6 : 3.8, a, '#ffc93c');
                  }
                  board.mark(px - 42, py - 35, 84, 70);
               }
               drawFood(board, p.type, px, py, k, k, rm ? 0 : Math.sin(R.t * (p.chili ? 7 : 3.4) + p.x) * (p.chili ? 0.24 : p.w === 3 ? 0.05 : 0.11) * (1 - q));
               c.globalAlpha = 1;
            }
         bits.draw(board);
         pops.draw(c, FONT, rm);
         for (const p of popAt) if (R.t - p.t < 0.9) board.mark(p.x - 42, popY - 64, 84, 84);

         // ── along the top: the friends' counts and the three lanterns ──
         for (let i = 0; i < R.rivals.length; i++) {
            const px = 6 + i * 66;
            const plate = plates[i](board);
            if (plate) board.blit(plate, px, 9 - oy);
            label(c, String(sim.core.rivalNow(R.rivals[i])), px + 47, 24 - oy, 15, '#3b3452');
            boxes.push({ n: `rival-${R.rivals[i].id}`, x: px, y: 9, w: 60, h: 28 });
         }
         for (let k = 0; k < BITE.maxLanded; k++) {
            const lit = k < S.landed;
            const swing = !rm && lit && k === S.landed - 1 ? clamp(1 - (R.t - thudAt) / 0.8, 0, 1) : 0;
            const cv = lanterns[lit ? 1 : 0](board);
            if (cv) board.blit(cv, 238 + k * 25 + Math.sin(R.t * 18) * 4 * swing, 10 - oy + swing * 2);
         }
         her.warm(board, TALL);
         board.end();

         const half = falls ? 62 : 50 * (1 + 0.1 * full);
         boxes.push({ n: 'you', x: cx - half, y: oy + GROUND_Y - (falls ? 90 : TALL), w: half * 2, h: falls ? 90 : TALL });
      }
   };
}
