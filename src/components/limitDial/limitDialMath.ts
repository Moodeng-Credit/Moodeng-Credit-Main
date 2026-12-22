// The limit dial's numbers (design "credit line dial", 2026-12-22): one half circle that always ends at the limit they
// hold today. Nothing here knows a later limit, so nothing can be drawn past the right end. Pure.

/** The arc: centre 140,140, radius 120, from (20,140) over the top to (260,140), in a 280 x 150 box. */
export const DIAL = { width: 280, height: 150, cx: 140, cy: 140, r: 120 } as const;
export const DIAL_PATH = `M${DIAL.cx - DIAL.r} ${DIAL.cy}A${DIAL.r} ${DIAL.r} 0 0 1 ${DIAL.cx + DIAL.r} ${DIAL.cy}`;

const clamp = (value: number, min: number, max: number): number => (value < min ? min : value > max ? max : value);

/** How much of the limit is free, 0 to 1. Unreadable numbers and a zero limit are 0, never more than 1. */
export const dialFraction = (available: number, limit: number): number =>
   Number.isFinite(available) && Number.isFinite(limit) && limit > 0 ? clamp(available / limit, 0, 1) : 0;

/** Where the line ends (the bead's spot). */
export const dialBead = (fraction: number): { x: number; y: number } => {
   const f = clamp(Number.isFinite(fraction) ? fraction : 0, 0, 1);
   return { x: DIAL.cx - DIAL.r * Math.cos(Math.PI * f), y: DIAL.cy - DIAL.r * Math.sin(Math.PI * f) };
};

/** `stroke-dasharray` for a path with pathLength 100. */
export const dialDash = (fraction: number): string => `${(clamp(fraction, 0, 1) * 100).toFixed(2)} 200`;

/** CSS cubic-bezier(x1, y1, x2, y2) as a function of 0..1, for the frames drawn by hand. */
export const cubicBezier = (x1: number, y1: number, x2: number, y2: number) => {
   const at = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
   return (x: number): number => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let low = 0;
      let high = 1;
      for (let i = 0; i < 24; i += 1) {
         const mid = (low + high) / 2;
         if (at(x1, x2, mid) < x) low = mid;
         else high = mid;
      }
      return at(y1, y2, (low + high) / 2);
   };
};

export const easeForward = cubicBezier(0.16, 1, 0.3, 1);
const easeBack = cubicBezier(0.25, 1, 0.5, 1);

/** After first paint a new value moves there in this time. */
export const DIAL_MOVE_MS = 500;

/** The claim moment: the line steps back, then runs forward to the end, and the end dot blinks once. */
export const GROW_BACK_MS = 300;
export const GROW_END_MS = 1200;

/** Where the old limit sits on the new line. Kept between half and four fifths, so a small raise still visibly moves. */
export const growStart = (from: number, to: number): number => (to > 0 ? clamp(from / to, 0.5, 0.8) : 0.8);

const hasCents = (value: number): boolean => !Number.isInteger(value);
const roundLike = (value: number, a: number, b: number): number =>
   hasCents(a) || hasCents(b) ? Math.round(value * 100) / 100 : Math.round(value);

/** One frame of the claim moment, `t` ms after the tap answered: how far the line reaches and the number in it. */
export const growFrame = (t: number, from: number, to: number): { fraction: number; amount: number; done: boolean } => {
   const start = growStart(from, to);
   if (t >= GROW_END_MS) return { fraction: 1, amount: to, done: true };
   if (t < GROW_BACK_MS) return { fraction: 1 - (1 - start) * easeBack(Math.max(0, t) / GROW_BACK_MS), amount: from, done: false };
   const p = easeForward((t - GROW_BACK_MS) / (GROW_END_MS - GROW_BACK_MS));
   return { fraction: start + (1 - start) * p, amount: roundLike(from + (to - from) * p, from, to), done: false };
};

/** One frame of a plain value change (a loan paid, a limit claimed elsewhere). */
export const moveFrame = (t: number, from: number, to: number): number =>
   t >= DIAL_MOVE_MS ? to : from + (to - from) * easeForward(Math.max(0, t) / DIAL_MOVE_MS);

/** "$15", "$8.32". */
export const dialUsd = (value: number): string => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

/** The number while it moves: whole dollars unless one of the two ends has cents. */
export const movingUsd = (value: number, from: number, to: number): string => dialUsd(roundLike(value, from, to));
