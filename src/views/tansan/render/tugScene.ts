// Tug of War: a river bank at sunset, the loan shark in the water on the left, Moodeng dug into the sand on the
// right, one rope between them. Every pull is a heave of hers; the shark is dragged along while she is ahead and
// digs in, nose up, while she is not. The rope is drawn here as one line from his knot to her paws, so it stays
// taut however the two move. Picture only: where the flag is, each pull and who won all come from the sim and are
// never changed here. Reduced motion: both hold frame 1, the flag and the numbers still tell who is ahead.
import { createSpring } from '@/games/pixel/fx';
import { END_HOLD } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { type Ctx, FONT, pill, rr } from '@/views/tansan/render/draw';
import { backdrop, type Board, clamp, createActor, createBits, createBoard, drawPicture, easeBack, easeIn, easeOut, HEADS_URL, KNOT, lerp, paintHead, PAWS, picture, shadow, SHEETS, stamp, star } from '@/views/tansan/render/felt';
import type { Renderer } from '@/views/tansan/render/games';
import type { TugSim } from '@/views/tansan/sims/tug';

const MID = 160; // the stake between them
/** Bits of foam round something in the water: where (-1..1 of its width), half their length, how low. */
const FOAM: readonly [number, number, number][] = [[-0.98, 6, 0], [-0.62, 9, 3], [-0.2, 7, 4], [0.22, 10, 3.5], [0.66, 7, 2.5], [0.98, 5, 0], [-0.45, 8, 8], [0.4, 9, 9]];
/** The water ends about here where the shark is. */
const SHORE = 142;
const MOO_X = 238;
const SHARK_X = 72;
const TALL = 126;
const SHARK_H = 92;
/** How much of him is above the water, from the top. */
const AFLOAT = 0.9;
const WIN_X = 166; // where he ends up on the sand
const LOSE_X = 122; // where she is pulled to, at the water's edge
/** The bank she stands on: this far down the picture and the play area. */
const LINE = 0.72;
const BG = 'felt/bg-river.webp';
const CHEER = 'h-star.webp';
const WET = 'h-think.webp';
const SCORE_FONT = `900 42px ${FONT}`;

/** Her frames from standing to fully leaned back, light and with one foot up, and from standing to pulled forward. */
const LIGHT = [0, 1, 2, 3] as const;
export const TUG_HARD = [15, 14, 13, 12, 11] as const;
export const TUG_FORWARD = [0, 5, 6, 7] as const;
/** His frames while he is dragged, and while he digs in. */
export const TUG_DRAGGED = [0, 1, 2, 3, 11, 12, 13, 14, 15] as const;
const RESISTS = [4, 5, 6, 7, 8, 9, 8, 7, 6, 5] as const;

const SAND = ['#d9a878', '#e9c39a', '#c8925f'] as const;
const WATER = ['#fff1e2', '#e4d2ee', '#c8b4e2'] as const;
const PAPER = ['#f2b632', '#6b55f7', '#ff8fb1', '#37c2b0', '#ff9f43'] as const;

const ROPE_LEN = 120;
const ROPE_W = 6.4;
/** A piece of twisted rope lying flat, cut to length when it is drawn. */
function paintRope(c: Ctx): void {
   const g = c.createLinearGradient(0, 0, 0, ROPE_W);
   g.addColorStop(0, '#dcb983');
   g.addColorStop(0.45, '#cfa569');
   g.addColorStop(1, '#8d6636');
   c.fillStyle = g;
   c.fillRect(0, 0.5, ROPE_LEN, ROPE_W - 1);
   c.lineWidth = 1.1;
   c.lineCap = 'round';
   for (let x = -4; x < ROPE_LEN + 4; x += 4) {
      c.strokeStyle = 'rgba(104,70,32,.6)';
      c.beginPath();
      c.moveTo(x, ROPE_W - 0.7);
      c.quadraticCurveTo(x + 1.2, ROPE_W / 2, x + 4, 0.7);
      c.stroke();
      c.strokeStyle = 'rgba(255,236,196,.55)';
      c.beginPath();
      c.moveTo(x + 1.7, ROPE_W - 2);
      c.quadraticCurveTo(x + 2.8, ROPE_W / 2, x + 5.2, 1.4);
      c.stroke();
   }
}

/** The bamboo stake between them; its tip turns gold while the flag is on her side. */
function paintStake(c: Ctx, hers: boolean): void {
   const g = c.createLinearGradient(6, 0, 14, 0);
   g.addColorStop(0, '#8d7a35');
   g.addColorStop(0.4, '#e6d68c');
   g.addColorStop(1, '#8a7231');
   c.fillStyle = g;
   rr(c, 6, 4, 8, 104, 3);
   c.fill();
   c.fillStyle = 'rgba(96,74,26,.5)';
   for (const y of [30, 58, 86]) c.fillRect(6, y, 8, 2);
   c.fillStyle = hers ? '#f2b632' : '#fffaf0';
   rr(c, 4.5, 2, 11, 14, 4);
   c.fill();
   c.fillStyle = '#c9905c';
   c.beginPath();
   c.ellipse(10, 108, 9.5, 3, 0, 0, 6.3);
   c.fill();
}

/** The marker on the rope: a purple pennant on a gold knot. */
function paintPennant(c: Ctx): void {
   c.fillStyle = '#5a45e0';
   c.beginPath();
   c.moveTo(1.5, 5);
   c.lineTo(20.5, 5);
   c.quadraticCurveTo(15, 17, 11, 29);
   c.quadraticCurveTo(7, 17, 1.5, 5);
   c.fill();
   c.fillStyle = '#7b67f8';
   c.beginPath();
   c.moveTo(3, 5);
   c.lineTo(11, 5);
   c.quadraticCurveTo(10, 16, 11, 27);
   c.quadraticCurveTo(7.5, 17, 3, 5);
   c.fill();
   const g = c.createLinearGradient(0, 0, 0, 9);
   g.addColorStop(0, '#ffdc84');
   g.addColorStop(1, '#d99a1c');
   c.fillStyle = g;
   rr(c, 6, 0, 10, 9, 4);
   c.fill();
}

export function createTugScene(sim: TugSim, rm: boolean): Renderer {
   const boxes: DebugBox[] = [];
   const R = sim.core.R;
   const board = createBoard();
   const bits = createBits(40);
   const her = createActor('tug', rm);
   const shark = createActor('shark', rm);
   picture(CHEER);
   picture(WET);
   const ropeArt = stamp(ROPE_LEN, ROPE_W, paintRope);
   const stakes = [stamp(20, 112, (c) => paintStake(c, false)), stamp(20, 112, (c) => paintStake(c, true))];
   const pennant = stamp(22, 30, paintPennant);
   const faces = R.rivals.map((r) => stamp(42, 34, (c) => paintHead(c, r.id, 0, 0, 34), () => (picture(HEADS_URL) ? '1' : '0')));

   const flag = createSpring(0, 150, 15);
   /** How far she leans: below 0 she is pulled forward, above 0 she leans back (see the frame lists). */
   const heave = createSpring(0, 210, 17);
   const sag = createSpring(12, 200, 11);
   const pop = createSpring(0, 500, 16);
   const tilt = createSpring(0, 130, 11);
   let hard = false;
   let dragged = false;
   let clock = 0;
   let last = R.t;
   let seen = 0;
   let lastCount = 9;
   let sprayAt = -9;
   let slipAt = -9;
   let ended = false;
   let endMoo = MOO_X;
   let endShark = SHARK_X;
   let landed = false;
   let dunked = false;
   let gy = 0;
   const behind = R.rivals.map(() => false);
   const passAt = R.rivals.map(() => -9);

   const back = (c: Ctx, W: number, H: number) => backdrop(c, BG, W, H, LINE, gy, ['#a79fd8', '#f4b79c', '#d9aa7c']);

   const sand = (n: number, power: number) => {
      for (let i = 0; i < n; i++)
         bits.add('crumb', MOO_X + 16 + Math.random() * 14, gy, 10 + Math.random() * 90 * power, -50 - Math.random() * 90 * power, 0.35 + Math.random() * 0.2, 1.4 + Math.random() * 1.4, SAND[i % 3]);
      bits.add('puff', MOO_X + 26, gy, 50 * power, -10, 0.5, 6, '#e9c9a0');
   };
   const spray = (x: number, y: number, n: number, power: number) => {
      for (let i = 0; i < n; i++)
         bits.add('drop', x + Math.random() * 30 - 15, y, Math.random() * 150 * power - 75 * power, -70 - Math.random() * 130 * power, 0.45 + Math.random() * 0.3, 1.5 + Math.random() * 1.6, WATER[i % 3]);
   };

   /** The rope from (x0, y0) to (x1, y1), hanging down by `belly` in the middle. */
   const rope = (b: Board, x0: number, y0: number, x1: number, y1: number, belly: number) => {
      const art = ropeArt(b);
      if (!art) return;
      const c = b.ctx();
      const n = Math.abs(belly) < 1 ? Math.ceil(Math.hypot(x1 - x0, y1 - y0) / ROPE_LEN) : 10;
      const k = b.s();
      let px = x0;
      let py = y0;
      for (let i = 1; i <= n; i++) {
         const u = i / n;
         const qx = lerp(x0, x1, u);
         const qy = lerp(y0, y1, u) + belly * 4 * u * (1 - u);
         const len = Math.hypot(qx - px, qy - py);
         c.save();
         c.translate(px, py);
         c.rotate(Math.atan2(qy - py, qx - px));
         // the strands run on from piece to piece
         const from = n > 1 ? ((i - 1) * 12) % (ROPE_LEN - len - 1) : 0;
         c.drawImage(art, Math.max(0, from) * k, 0, Math.min(art.width, (len + 0.8) * k), art.height, 0, -ROPE_W / 2, len + 0.8, ROPE_W);
         c.restore();
         b.mark(Math.min(px, qx) - 5, Math.min(py, qy) - 5, Math.abs(qx - px) + 10, Math.abs(qy - py) + 10);
         px = qx;
         py = qy;
      }
   };

   /** The water round something that stands in it: its dark reflection, and foam where it comes out. Never over the sand. */
   const ring = (b: Board, x: number, y: number, r: number, t: number, front: boolean) => {
      const c = b.ctx();
      const wob = rm ? 0 : Math.sin(t * 3) * 1.6;
      const l = x - r - wob;
      const e = Math.min(SHORE, x + r + wob);
      const mid = (l + e) / 2;
      const w = (e - l) / 2;
      if (!front) {
         c.fillStyle = '#5d5296';
         for (let i = 0; i < 3; i++) {
            c.globalAlpha = 0.2;
            c.beginPath();
            c.ellipse(mid + (rm ? 0 : Math.sin(t * 2 + i) * 2), y + 5 + i * 5, w * (1.02 - i * 0.2), 6, 0, 0, 6.3);
            c.fill();
         }
      } else {
         // the water comes up over the lower edge, and breaks into short bits of foam along it
         c.fillStyle = '#a58fc4';
         c.globalAlpha = 0.5;
         c.beginPath();
         c.ellipse(mid, y + 2, w * 1.02, 4.6, 0, 0, 6.3);
         c.fill();
         c.strokeStyle = '#fff4ea';
         c.lineCap = 'round';
         for (let i = 0; i < FOAM.length; i++) {
            const [at, long, low] = FOAM[i];
            const drift = rm ? 0 : Math.sin(t * 2.2 + i * 1.7) * 2.5;
            const fx = mid + at * w + drift;
            c.globalAlpha = 0.55 + 0.35 * (rm ? 0.5 : Math.sin(t * 3 + i * 2.1));
            c.lineWidth = low > 4 ? 1.3 : 2;
            c.beginPath();
            c.moveTo(fx - long, y + low);
            c.quadraticCurveTo(fx, y + low + 1.6, fx + long, y + low - 0.3);
            c.stroke();
         }
      }
      c.globalAlpha = 1;
      b.mark(l - 12, y - 8, e - l + 24, 32);
   };

   const herFrame = (q: number) => {
      if (q < -0.4) return TUG_FORWARD[Math.min(3, Math.round(-q))];
      const list = hard ? TUG_HARD : LIGHT;
      return list[clamp(Math.round(q), 0, list.length - 1)];
   };
   const mk = TALL / SHEETS.tug.h;
   const sk = SHARK_H / SHEETS.shark.h;
   const paws = (frame: number, x: number, y: number): [number, number] => {
      const p = PAWS[rm ? 0 : frame];
      return [x + (p[0] - SHEETS.tug.ax) * mk, y + (p[1] - SHEETS.tug.ay) * mk];
   };
   const knot = (frame: number, x: number, y: number, rot: number): [number, number] => {
      const p = KNOT[rm ? 0 : frame];
      const dx = (p[0] - SHEETS.shark.ax) * sk;
      const dy = (p[1] - SHEETS.shark.ay) * sk;
      return [x + dx * Math.cos(rot) - dy * Math.sin(rot), y + dx * Math.sin(rot) + dy * Math.cos(rot)];
   };

   /** She wins: he flies out of the river and lands on the sand, she jumps for joy. */
   const win = (b: Board, e: number, t: number) => {
      const c = b.ctx();
      const fly = clamp(e / 0.46, 0, 1);
      const after = e - 0.46;
      const x = lerp(endShark, WIN_X, easeOut(fly));
      const hop = after > 0 ? Math.abs(Math.sin(after * 12)) * 8 * Math.exp(-after * 4.5) : 0;
      const y = lerp(gy - 4, gy + 42, fly) - Math.sin(fly * Math.PI) * 66 - hop;
      const cheer = e > 0.24;
      const mx = lerp(endMoo, 258, easeOut(clamp((e - 0.1) / 0.4, 0, 1)));
      const jump = cheer && !rm ? Math.abs(Math.sin((e - 0.24) * 7.5)) * 16 : 0;
      shadow(b, mx, gy + 3, 36 - jump * 0.5, 0.3);
      if (!cheer || !drawPicture(b, CHEER, mx, gy + 4 - jump, TALL * 1.04)) her.draw(b, 11, mx, gy + 4, TALL);
      shadow(b, x, gy + 43, 58 * (after > 0 ? 1 : 0.5 + fly * 0.4), 0.3);
      const rot = after > 0 ? 0.1 + 0.05 * Math.sin(after * 12) * Math.exp(-after * 4) : -0.5 + fly * 0.6;
      shark.draw(b, after > 0 ? 2 + (Math.floor(after * 5) % 2) : 3, x, y, SHARK_H, { rot });
      const [kx, ky] = knot(2, x, y, rot);
      if (after > 0) {
         rope(b, kx, ky, Math.min(mx + 4, 268), gy + 47, 4);
         for (let i = 0; i < 3; i++) {
            const a = (rm ? 0.6 : t * 5) + i * 2.094;
            star(c, x + 34 + Math.cos(a) * 30, y - SHARK_H * 0.86 + Math.sin(a) * 6, 4.8, a, '#ffc93c');
         }
         b.mark(x - 4, y - SHARK_H * 0.86 - 14, 76, 28);
      } else if (cheer) rope(b, kx, ky, mx - 18, gy + 24, 6);
      else rope(b, kx, ky, mx - 26, gy - 52, 4 + fly * 10);
   };

   /** He wins: she is pulled to the water's edge and stands in it, wet but herself. He turns round and swims home. */
   const lose = (b: Board, e: number, t: number) => {
      const run = clamp(e / 0.36, 0, 1);
      const away = clamp((e - 0.45) / 0.85, 0, 1);
      const sx = endShark - 8 * run - 150 * easeIn(away);
      const turned = e > 0.45;
      const sf = turned ? TUG_DRAGGED[Math.floor(t * 9) % 2] : 7;
      const sy = gy - 3 + (rm ? 0 : Math.sin(t * 3) * 1.5);
      ring(b, sx, sy - 9, 46, t, false);
      shark.draw(b, sf, sx, sy, SHARK_H, { rot: turned ? 0.03 : -0.14, flip: turned, cut: AFLOAT });
      ring(b, sx, sy - 9, 46, t, true);
      const x = lerp(endMoo, LOSE_X, easeIn(run));
      if (run < 1) {
         const y = gy + 2 - Math.sin(run * Math.PI) * 10;
         const [kx, ky] = knot(7, sx, sy, -0.14);
         const [hx, hy] = paws(7, x, y);
         rope(b, kx, ky, hx + 5, hy, 0);
         her.draw(b, 7, x, y, TALL, { sx: 1, sy: 1, rot: -0.16 * run });
         return;
      }
      const up = rm ? 1 : clamp((e - 0.4) / 0.3, 0, 1);
      const bob = rm ? 0 : Math.sin(t * 2.6) * 0.8;
      // she comes up out of the water: only what is above it is drawn
      const deep = 30 * (1 - easeBack(up)) + bob;
      if (!drawPicture(b, WET, x, gy + 20 + deep, TALL, 1, 1, clamp(0.9 - deep / TALL, 0.3, 1))) her.draw(b, 0, x, gy + 8, TALL);
      ring(b, x - 8, gy + 8, 32, t, true);
   };

   return {
      boxes,
      draw(x, W, H, ox) {
         boxes.length = 0;
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;
         gy = Math.min(H * LINE, H - 92);
         const t = rm ? 0 : R.t + 2.4;
         const f = sim.flag();
         const rate = sim.core.rate();
         const fresh = R.hits.length > seen;
         seen = R.hits.length;

         // ── what the pulls do ──
         if (R.running) {
            heave.to = f > 0 ? 0.8 + f * 1.6 : 0.4 + f * 3.4;
            sag.to = 0;
         } else {
            heave.to = R.t > -0.8 && !R.over ? 1 : 0;
            sag.to = R.t > -0.8 ? 1.5 : 12;
         }
         if (fresh) {
            if (heave.v < 1.6) hard = rate >= 4 || (rate >= 2 && !hard);
            pop.kick(3.2);
            if (!rm) {
               heave.kick(hard ? 62 : 46);
               sag.kick(-70);
               tilt.kick(-1.5);
               sand(3, 0.7 + rate * 0.06);
               if (R.t - sprayAt > 0.28) {
                  sprayAt = R.t;
                  spray(SHARK_X + 46 + flag.v * 34, gy - 6, 5, 0.7 + rate * 0.05);
               }
            }
         }
         if (R.running && f < -0.2 && !rm && R.t > slipAt) {
            // he is ahead: her heels slip
            slipAt = R.t + 0.24;
            sand(2, 0.4);
         }
         const count = R.t < 0 ? Math.min(3, Math.ceil(-R.t / 0.8)) : 0;
         if (count !== lastCount) {
            if (!rm && lastCount !== 9 && !R.over && count <= 1) heave.kick(count ? 14 : 30);
            lastCount = count;
         }
         const was = dragged;
         dragged = R.running && f > (dragged ? -0.03 : 0.04);
         if (dragged !== was) clock = 0;
         clock += dt * (dragged ? 6 + rate * 1.8 : R.running ? 9 : 0);
         flag.to = f;
         tilt.to = !R.running ? 0 : dragged ? -0.04 : -0.1;
         if (rm) {
            flag.set(f);
            heave.set(0);
            sag.set(sag.to);
            tilt.set(0);
            pop.set(0);
         } else for (const s of [flag, heave, sag, tilt, pop]) s.step(dt);
         const lurch = rm ? 0 : sim.S.lurch;
         const mx = MOO_X + flag.v * 10 + lurch * 2;
         const sx = SHARK_X + flag.v * 36 + lurch * 5;
         const e = R.over ? R.t - (R.endAt - END_HOLD) : -1;
         if (R.over) {
            if (!ended) {
               ended = true;
               endMoo = mx;
               endShark = sx;
               if (!rm) spray(sx + 20, gy - 4, 14, 1.2);
            }
            if (!rm && sim.S.shark === true && !landed && e >= 0.46) {
               landed = true;
               for (let i = 0; i < 5; i++) bits.add('puff', WIN_X - 50 + i * 25, gy + 40, (i - 2) * 34, -16, 0.6, 15, '#e9c9a0');
               for (let i = 0; i < 22; i++)
                  bits.add('paper', 258 + Math.random() * 30 - 15, gy - 140, Math.random() * 230 - 130, -110 - Math.random() * 130, 0.9 + Math.random() * 0.5, 3 + Math.random() * 1.6, PAPER[i % 5]);
            }
            if (!rm && sim.S.shark === false && !dunked && e >= 0.36) {
               dunked = true;
               spray(LOSE_X, gy + 4, 26, 1.3);
            }
         }
         bits.step(dt);

         // ── the picture ──
         board.begin(x, W, H, ox, 0, `${picture(BG) ? 1 : 0}|${gy.toFixed(1)}`, back);
         const c = board.ctx();
         const post = stakes[(R.running ? f > 0.02 : R.over && sim.S.shark) ? 1 : 0](board);
         if (post) board.blit(post, MID - 10, gy - 98);
         if (R.over) {
            if (sim.S.shark) win(board, rm ? 1.3 : e, t);
            else lose(board, rm ? 1.3 : e, t);
         } else {
            const sf = R.running ? (dragged ? TUG_DRAGGED[Math.floor(clock) % TUG_DRAGGED.length] : RESISTS[Math.floor(clock) % RESISTS.length]) : 0;
            const sy = gy - 4 + (rm ? 0 : Math.sin(t * 2.6) * 1.6);
            const rot = tilt.v - 0.05;
            ring(board, sx - 2, sy - 9, 46, t, false);
            shark.draw(board, sf, sx, sy, SHARK_H, { rot, cut: AFLOAT });
            ring(board, sx - 2, sy - 9, 46, t, true);
            const mf = herFrame(heave.v);
            shadow(board, mx + 4, gy + 2, 42, 0.3);
            const [kx, ky] = knot(sf, sx, sy, rot);
            const [hx, hy] = paws(mf, mx, gy + 3);
            const belly = Math.max(0, sag.v);
            rope(board, kx - 3, ky, hx + 6, hy, belly);
            her.draw(board, mf, mx, gy + 3, TALL);
            const at = clamp(MID + flag.v * 34, kx + 12, hx - 12);
            const u = (at - kx) / Math.max(1, hx - kx);
            const pen = pennant(board);
            if (pen) {
               const swing = rm ? 0 : clamp(-flag.vel * 0.12 + Math.sin(t * 4) * 0.06, -0.5, 0.5);
               c.save();
               c.translate(at, lerp(ky, hy, u) + belly * 4 * u * (1 - u) - 4);
               c.rotate(swing);
               c.drawImage(pen, -11, 0, 22, 30);
               c.restore();
               board.mark(at - 22, lerp(ky, hy, u) - 8, 44, 66);
            }
            if (!rm && R.running && f < -0.25) {
               // it is hard work: a drop runs off her brow
               const q = (t * 1.5) % 1;
               c.globalAlpha = 1 - q * q;
               c.fillStyle = '#dff1ff';
               c.beginPath();
               c.ellipse(mx + 32 + q * 9, gy - 104 + q * q * 30, 2.4, 3.6, -0.3, 0, 6.3);
               c.fill();
               c.globalAlpha = 1;
               board.mark(mx + 28, gy - 110, 18, 42);
            }
         }
         bits.draw(board);

         // ── numbers ──
         const k = rm ? 1 : 1 + clamp(pop.v, -0.06, 0.2);
         c.save();
         c.translate(160, 48);
         c.scale(k, k);
         c.font = SCORE_FONT;
         c.textAlign = 'center';
         c.textBaseline = 'middle';
         c.lineJoin = 'round';
         c.lineWidth = 7;
         c.strokeStyle = '#fffdf8';
         c.strokeText(String(R.score), 0, 0);
         c.fillStyle = '#2b2340';
         c.fillText(String(R.score), 0, 0);
         c.restore();
         board.mark(100, 16, 120, 64);
         for (let i = 0; i < R.rivals.length; i++) {
            const n = sim.core.rivalNow(R.rivals[i]);
            const ahead = R.score > n;
            if (ahead && !behind[i]) passAt[i] = R.t;
            behind[i] = ahead;
            const hop = !rm && R.t > 0 && R.t - passAt[i] < 0.4 ? Math.sin(((R.t - passAt[i]) / 0.4) * Math.PI) * 6 : 0;
            const rx = 62 + i * 98;
            const face = faces[i](board);
            if (face) board.blit(face, rx - 38, 78 - hop);
            pill(c, String(n), rx + 17, 97, 14, '#fffdf8', '#4b4760');
            board.mark(rx - 2, 84, 40, 26);
            boxes.push({ n: `rival-${R.rivals[i].id}`, x: rx - 38, y: 78, w: 74, h: 34 });
         }
         boxes.push({ n: 'you', x: (R.over ? 200 : mx - 50), y: gy - TALL, w: 100, h: TALL });
         if (!her.warm(board, TALL)) shark.warm(board, SHARK_H);
         board.end();
      }
   };
}
