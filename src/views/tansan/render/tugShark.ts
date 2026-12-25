// The end of a won Tug of War: the loan shark (chars/shark.ts draws him standing in the sea) pulled right out
// of the water and flat on his tummy on the sand, head toward Moodeng. Three pictures, each made once and kept.
import { type Frame, frame, Grid, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';

const SKIN = C.shark;
const SKIN_D = C.sharkDark;
const SKIN_L = '#b3c2d2';
const BELLY = C.sharkBelly;
const BELLY_D = '#c2ccd8';
const BROW = '#3d4c66';
const SUIT = C.suit;
const SUIT_D = C.suitDark;
const SUIT_L = '#3a4780';
const SHIRT = '#f7f8fb';

const W = 92;
const H = 72;
/** The anchor: the ground under the middle of him. */
const AX = 40;
const AY = 56;
/** How far in front of the anchor his hands are (still holding the rope). */
export const FLOP_HAND_X = 35;

/** Lay one part over the picture, leaving a soft dark line where its edge crosses what is already there. */
function over(dst: Grid, src: Grid): void {
   for (let j = 0; j < src.h; j++)
      for (let i = 0; i < src.w; i++) {
         if (src.at(i, j)) continue;
         if (!(src.has(i - 1, j) || src.has(i + 1, j) || src.has(i, j - 1) || src.has(i, j + 1))) continue;
         const under = dst.at(i, j);
         if (under) dst.px[j * dst.w + i] = shadeOf(under, 0.6);
      }
   dst.blit(src, 0, 0);
}
const part = () => new Grid(W, H);

/** Crossed out once he is down, round with surprise while he flies. */
function eyeAt(g: Grid, x: number, y: number, down: boolean): void {
   if (down) {
      for (let i = 0; i < 5; i++) g.set(x + i, y + i, C.eye).set(x + 4 - i, y + i, C.eye);
      return;
   }
   g.rect(x, y + 1, 6, 4, C.white).rect(x + 1, y, 4, 6, C.white);
   g.rect(x + 3, y + 2, 2, 2, C.eye);
   g.rect(x, y - 4, 5, 1, BROW).set(x - 1, y - 3, BROW);
}

/** His head in profile, middle of the skull at (cx, cy), nose to the right. */
function head(cx: number, cy: number, down: boolean): Grid {
   const g = part();
   // the fin on the back of his head, swept back
   const f = part();
   f.poly(
      [
         [cx - 14, cy - 21],
         [cx - 10, cy - 21],
         [cx - 3, cy - 16],
         [cx + 4, cy - 9],
         [cx - 10, cy - 4]
      ],
      SKIN
   );
   f.line(cx - 13, cy - 20, cx - 10, cy - 8, SKIN_L, 1);
   f.line(cx - 9, cy - 20, cx + 2, cy - 11, SKIN_D, 1);
   g.blit(f, 0, 0);
   const h = part();
   // skull, a long snout that overhangs the mouth, a shorter lower jaw
   h.ellipse(cx - 1, cy, 12.5, 11.4, SKIN_D);
   h.poly(
      [
         [cx + 1, cy - 11.2],
         [cx + 11, cy - 6.5],
         [cx + 17, cy - 1.5],
         [cx + 17.5, cy + 1.5],
         [cx + 13, cy + 4],
         [cx + 2, cy + 6]
      ],
      SKIN_D
   );
   h.ellipse(cx + 3.5, cy + 6.8, 10.4, 5.6, SKIN_D);
   h.ellipse(cx - 2, cy - 1.2, 12, 10.9, SKIN, true);
   h.poly(
      [
         [cx + 1, cy - 11.6],
         [cx + 11, cy - 7],
         [cx + 16, cy - 2.2],
         [cx + 16, cy + 0.6],
         [cx + 12.6, cy + 3],
         [cx + 2, cy + 5.6]
      ],
      SKIN
   );
   h.ellipse(cx - 5, cy - 7.5, 5.6, 1.7, SKIN_L, true);
   h.rect(cx + 8, cy - 6, 3, 1, SKIN_L).rect(cx + 11, cy - 4, 2, 1, SKIN_L);
   // white throat and jaw
   h.ellipse(cx + 3, cy + 8.8, 12, 5, BELLY, true);
   h.ellipse(cx + 3.6, cy + 11.6, 9, 1.8, BELLY_D, true);
   g.blit(h, 0, 0);
   for (let i = 0; i < 3; i++) g.rect(cx - 11 + i * 3, cy + i, 1, 4, SKIN_D);
   g.set(cx + 14, cy - 1, SKIN_D);
   eyeAt(g, cx + 3, cy - 5, down);
   g.ellipse(cx + 11, cy + 8, 4, 4, C.mouth).ellipse(cx + 11, cy + 10, 2.4, 1.6, C.tongue);
   return g;
}

/** The forked tail fin, its stalk at (x, y), opening up and to the left. */
function tailFin(g: Grid, x: number, y: number, bend: number): void {
   g.poly(
      [
         [x, y - 2],
         [x - 6, y - 5],
         [x - 13, y - 13 + bend],
         [x - 10, y - 3],
         [x - 15, y + 5 + bend],
         [x - 6, y + 3],
         [x, y + 3]
      ],
      SKIN
   );
   g.line(x - 7, y + 2, x - 14, y + 4 + bend, SKIN_D, 2);
   g.line(x - 11, y - 11 + bend, x - 5, y - 5, SKIN_L, 1);
}

const FLOP: (Frame | undefined)[] = [];
/** Hauled out: flat on his tummy, head toward Moodeng. 0 = in the air, 1 / 2 = on the sand, his tail flopping. */
export function tugSharkFlop(n: number): Frame {
   const i = Math.max(0, Math.min(2, Math.floor(n)));
   return (FLOP[i] ??= frame(
      `tug:shark:flop:${i}`,
      () => {
         const g = part();
         const y = AY - 9;
         const air = i === 0;
         const t = part();
         // legs behind, soles up, and the tail
         t.line(AX - 14, y + 3, AX - 27, y + (air ? -3 : 5), SUIT_D, 6);
         t.rect(AX - 33, y + (air ? -9 : 1), 5, 8, '#3b3350').rect(AX - 33, y + (air ? -9 : 1), 1, 8, '#5d5676');
         tailFin(t, AX - 13, y - 4, air ? 4 : i === 1 ? -3 : 3);
         g.blit(t, 0, 0);
         const b = part();
         b.ellipse(AX - 5, y + 2, 16, 8, SUIT).rect(AX - 18, y + 4, 26, 5, SUIT);
         b.ellipse(AX - 7, y - 2, 11, 2, SUIT_L, true);
         b.rect(AX - 18, y + 7, 27, 2, SUIT_D);
         over(g, b);
         const a = part();
         // both arms out in front, still holding on
         a.line(AX + 6, y + 6, AX + 30, y + (air ? 2 : 7), SUIT, 5);
         a.rect(AX + 30, y + (air ? -1 : 4), 2, 5, SHIRT);
         a.ellipse(AX + FLOP_HAND_X, y + (air ? 2 : 6.5), 3.2, 3, SKIN);
         g.blit(a, 0, 0);
         over(g, head(AX + 13, y - 4 + (air ? -2 : i === 2 ? 1 : 0), !air));
         return g.outline(shadeOf);
      },
      AX,
      AY
   ));
}
