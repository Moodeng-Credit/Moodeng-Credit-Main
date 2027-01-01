// How the daily wheel turns (the server has drawn the prize already; the wheel only goes there): a short pull back, a run
// that slows down for a long time so that the last two slices crawl, a hair too far, and back. Pure: degrees and ms.
export const SPIN_MS = 3600;
const BACK_DEG = 12;
const BACK_MS = 300;
const SETTLE_MS = 260;
const RAMP_MS = 220;
/** How long the slowing down is drawn out. */
const POWER = 3.3;
const TURNS = 4;

const mod = (a: number, n: number) => ((a % n) + n) % n;
const smooth = (u: number) => u * u * (3 - 2 * u);

/** The slice under the pointer (12 o'clock) when the wheel stands at `rotation`. */
export const sliceUnder = (rotation: number, slices: number) => Math.floor(mod(-rotation, 360) / (360 / slices)) % slices;
/** Where the wheel has to stop for slice `index`: always on, at least four turns, and never nearer to an edge than a quarter of it. `roll` 0..1. */
export const landOn = (index: number, slices: number, from: number, roll: number) => {
   const deg = 360 / slices;
   const middle = index * deg + deg / 2 + (Math.min(1, Math.max(0, roll)) - 0.5) * deg * 0.5;
   return Math.ceil(from / 360) * 360 + 360 * TURNS + (360 - middle);
};

export type SpinPlan = {
   ms: number;
   /** The wheel's rotation at a moment. */
   at: (ms: number) => number;
   /** When an edge between two slices passes the pointer. */
   ticks: number[];
};
export const spinPlan = (from: number, to: number, slices: number, ms = SPIN_MS): SpinPlan => {
   const deg = 360 / slices;
   const over = Math.min(2.6, deg * 0.08);
   const start = from - BACK_DEG;
   const peak = to + over;
   const slow = ms - BACK_MS - SETTLE_MS - RAMP_MS;
   // the run speeds up evenly, then slows down by a power: the two parts meet at the same speed
   const rest = (peak - start) / (1 + (POWER * RAMP_MS) / (2 * slow));
   const ramp = peak - start - rest;
   const at = (t: number) => {
      if (t <= 0) return from;
      if (t >= ms) return to;
      if (t < BACK_MS) return from - BACK_DEG * smooth(t / BACK_MS);
      const r = t - BACK_MS;
      if (r < RAMP_MS) return start + ramp * (r / RAMP_MS) ** 2;
      if (r < RAMP_MS + slow) return start + ramp + rest * (1 - (1 - (r - RAMP_MS) / slow) ** POWER);
      return peak - over * smooth((r - RAMP_MS - slow) / SETTLE_MS);
   };
   const ticks: number[] = [];
   for (let t = BACK_MS, was = Math.floor(start / deg); t < ms - SETTLE_MS; t += 4) {
      const is = Math.floor(at(t) / deg);
      if (is > was) ticks.push(t);
      was = Math.max(was, is);
   }
   return { ms, at, ticks };
};

const STEP_MS = 25;
/** The same turn as frames for the browser to play by itself (`sign` -1: the numbers turn back, so that they stay upright). */
export const wheelFrames = (p: SpinPlan, sign: 1 | -1 = 1): Keyframe[] => {
   const n = Math.round(p.ms / STEP_MS);
   return Array.from({ length: n + 1 }, (_, i) => ({ transform: `rotate(${(sign * p.at((i / n) * p.ms)).toFixed(2)}deg)` }));
};
/** The pointer: pushed aside by each edge, and back. In the fast part it stays pushed and trembles. */
export const pointerFrames = (p: SpinPlan): Keyframe[] => {
   const put = (t: number, a: number) => ({ offset: Math.min(1, t / p.ms), transform: `translateX(-50%) rotate(${a}deg)` });
   const out = [put(0, 0)];
   p.ticks.forEach((t, i) => {
      const gap = (p.ticks[i + 1] ?? p.ms) - t;
      const last = out[out.length - 1].offset * p.ms;
      if (t - 8 <= last) return;
      out.push(put(t, -17), put(t + Math.min(gap * 0.8, 130), gap < 60 ? -7 : 0));
   });
   out.push(put(p.ms, 0));
   return out.filter((f, i) => i === 0 || f.offset >= out[i - 1].offset);
};
