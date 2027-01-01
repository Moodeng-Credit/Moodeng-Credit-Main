// The road of street.webp: where the thirty levels are on it, and the way from one to another that stays on the road.

/** The six straight stretches of road in street.webp, from the bottom up (% of its height), five levels on each. */
export const ROWS = [89.8, 71.5, 55.3, 37.3, 21.5, 7.3];
const COLS = [10, 29, 48, 67, 86];
/** The bends: how far out the middle of the road goes (% of its width) on the right and on the left. */
const BEND = { right: 95.6, left: 4.4 };
export const rowOf = (level: number) => Math.min(ROWS.length - 1, Math.floor((level - 1) / COLS.length));
export const spotAt = (level: number): [number, number] => {
   const row = rowOf(level);
   const c = (level - 1) % COLS.length;
   return [COLS[row % 2 ? COLS.length - 1 - c : c], ROWS[row]];
};

/** A point of the way: where (% of the picture) and whether she walks left from here. */
export type Step = { x: number; y: number; left: boolean };
/** From level a to level b (a < b) over every stop between them; around a bend it follows the curve. */
export function wayAlong(a: number, b: number): Step[] {
   const [x0, y0] = spotAt(a);
   const out: Step[] = [{ x: x0, y: y0, left: rowOf(a) % 2 === 1 }];
   for (let l = a + 1; l <= b; l++) {
      const [x, y] = spotAt(l);
      const [px, py] = spotAt(l - 1);
      const left = rowOf(l) % 2 === 1;
      if (rowOf(l) !== rowOf(l - 1)) {
         const out1 = (left ? BEND.right : BEND.left) - px;
         for (let i = 1; i < 8; i++) {
            const u = (i / 8) * Math.PI;
            // out to the middle of the bend and back; she turns round at its top
            out.push({ x: px + Math.sin(u) * out1, y: py + ((y - py) * (1 - Math.cos(u))) / 2, left: i < 4 ? !left : left });
         }
      }
      out.push({ x, y, left });
   }
   return out;
}
