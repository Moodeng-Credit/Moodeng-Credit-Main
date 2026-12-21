// The bottle-cap liner (prototype peelPaint / bindPeel / autoPeel), as geometry only. Canvas units: a 480
// square, liner radius R. The liner lifts at the edge point E and folds along the line halfway to the finger P;
// let go early and it springs back to E; past ~42% of the way (and 0.8 R) it peels itself off.
// The value under it is never decided here: the screen shows it only after peel_cap answered.

export const PEEL = { size: 480, c: 240, R: 144, capR: 226, tapPx: 10, autoAt: 0.42, autoMin: 0.8, autoMs: 620, backMs: 180 } as const;

export type Pt = [number, number];

/** The default lift point (lower left of the liner), where the "drag me" hint sits. */
export const startEdge = (): Pt => [PEEL.c - PEEL.R * 0.72, PEEL.c + PEEL.R * 0.69];

/** Where a touch grabs the liner: on its rim in the touch's direction (a touch near the middle keeps E). */
export function grabEdge(p: Pt, E: Pt): Pt {
   const dx = p[0] - PEEL.c;
   const dy = p[1] - PEEL.c;
   const l = Math.hypot(dx, dy);
   if (l <= PEEL.R * 0.35) return E;
   return [PEEL.c + (dx / l) * PEEL.R, PEEL.c + (dy / l) * PEEL.R];
}

/** How far the finger must travel from E along `dir` for the liner to be fully off. */
export function fullLength(E: Pt, dir: Pt): number {
   return 2 * ((PEEL.c - E[0]) * dir[0] + (PEEL.c - E[1]) * dir[1] + PEEL.R) + 8;
}

/** Direction to peel in: toward the finger once it has moved, else toward the middle. */
export function peelDir(E: Pt, P: Pt): Pt {
   const L = Math.hypot(P[0] - E[0], P[1] - E[1]);
   if (L > 12) return [(P[0] - E[0]) / L, (P[1] - E[1]) / L];
   const l = Math.hypot(PEEL.c - E[0], PEEL.c - E[1]) || 1;
   return [(PEEL.c - E[0]) / l, (PEEL.c - E[1]) / l];
}

/** True when a drag has gone far enough that the liner should finish peeling by itself. */
export function passedAuto(E: Pt, P: Pt): boolean {
   const L = Math.hypot(P[0] - E[0], P[1] - E[1]);
   const dir: Pt = [(P[0] - E[0]) / (L || 1), (P[1] - E[1]) / (L || 1)];
   return L / fullLength(E, dir) > PEEL.autoAt && L > PEEL.R * PEEL.autoMin;
}

/** Ease-in-out used by the auto peel (u 0..1). */
export const easeInOut = (u: number) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
