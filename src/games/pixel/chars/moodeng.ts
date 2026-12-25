// Moodeng as pixel art with real animation, drawn by code (the rig is in moodengParts.ts).
// Ask for a frame by number with moodeng(), or by time with moodengAt(); every frame is drawn once and kept.
// Each clip below is a function from a frame number to a pose.
import { drawMoodeng, MOO_BOX, MOO_REST, type MooOar, type MooPose } from '@/games/pixel/chars/moodengParts';
import { type Frame, frame } from '@/games/pixel/grid';

/** 'side' looks right; mirror it for left (put(..., flip = true)). */
export type MooFacing = 'down' | 'up' | 'side';
export type MooClip =
   | 'idle'
   | 'walk'
   | 'chomp'
   | 'munch'
   | 'cheer'
   | 'hurt'
   | 'sad'
   | 'catch'
   | 'pull'
   | 'pullLosing'
   | 'paddle'
   | 'sit'
   | 'dizzy';
/** S: about 30 px tall (top-down game, 24 px tiles). L: about 52 px tall (side-on race games). */
export type MooSize = 'S' | 'L';

export const MOO_CLIPS: Record<MooClip, { frames: number; fps: number; loop: boolean }> = {
   idle: { frames: 16, fps: 8, loop: true },
   walk: { frames: 8, fps: 12, loop: true },
   chomp: { frames: 6, fps: 12, loop: false },
   munch: { frames: 4, fps: 8, loop: true },
   cheer: { frames: 6, fps: 10, loop: true },
   hurt: { frames: 4, fps: 10, loop: false },
   sad: { frames: 4, fps: 4, loop: true },
   catch: { frames: 4, fps: 8, loop: true },
   pull: { frames: 4, fps: 8, loop: true },
   /** the same heave while the other side is winning: worried brows, lips pressed, dragged up straight */
   pullLosing: { frames: 4, fps: 8, loop: true },
   /** sitting with an oar in both hands: frames 0-3 one stroke on her near side, 4-7 one on her far side */
   paddle: { frames: 8, fps: 8, loop: true },
   /** sat down on the ground, sheepish, feet out in front (always seen from the front) */
   sit: { frames: 8, fps: 5, loop: true },
   dizzy: { frames: 4, fps: 7, loop: true }
};

/**
 * 'pull' and 'pullLosing', side view: the point where her two hands hold the rope, as [dx, dy] in art pixels from the anchor
 * (the point between her feet; dy is negative = up). It is the same in every pull frame. Mirrored: use -dx.
 */
export const MOO_PULL_HAND: Record<MooSize, [number, number]> = { S: [9, -12], L: [16, -22] };

/** One stroke of the oar at size L: reach forward, dip, haul back past her hip, lift out. */
const STROKE: readonly { top: readonly [number, number]; low: readonly [number, number] }[] = [
   { top: [21, -23], low: [28, -15] },
   { top: [22, -22], low: [23, -13] },
   { top: [21, -22], low: [15, -13] },
   { top: [20, -24], low: [25, -16] }
];
const small = (v: number): number => Math.round(v * 0.56);
const OARS: Record<MooSize, readonly MooOar[]> = {
   L: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ ...STROKE[i % 4], far: i > 3 })),
   S: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const s = STROKE[i % 4];
      return { top: [small(s.top[0]), small(s.top[1])], low: [small(s.low[0]), small(s.low[1])], far: i > 3 };
   })
};
/**
 * 'paddle': her two fists on the oar in a frame, as [dx, dy] art pixels from the anchor. Her picture holds only the
 * grip; draw the shaft and blade on from `low` in the same line, behind her when `far`, in front when not.
 */
export const mooOar = (frameNo: number, size: MooSize): MooOar => OARS[size === 'L' ? 'L' : 'S'][((Math.floor(frameNo) % 8) + 8) % 8];

/** Clips drawn for one view only are shown in that view whatever facing is asked for. */
const ONLY: Partial<Record<MooClip, MooFacing>> = { catch: 'down', pull: 'side', pullLosing: 'side', paddle: 'side', sit: 'down' };

/** The facing a clip is really drawn in (catch and sit are always 'down', pulling and paddling always 'side'). */
export function mooFacing(facing: MooFacing, clip: MooClip): MooFacing {
   const only = ONLY[clip];
   if (only) return only;
   return facing === 'up' || facing === 'side' ? facing : 'down';
}

type P = Partial<MooPose>;
type Maker = (f: number, view: MooFacing, big: boolean) => P;

const at = <T>(list: readonly T[], f: number): T => list[((f % list.length) + list.length) % list.length];

/** Follow-through: the head settles a frame after the body, the beret a frame after the head. */
function lag(sink: readonly number[], f: number): P {
   const body = at(sink, f);
   const head = at(sink, f - 1);
   const hat = at(sink, f - 2);
   return { sink: body, headY: body - head, beret: Math.max(0, head - hat) };
}

const idle: Maker = (f, view) => {
   const sink = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0];
   const bell = [0, 0, 0, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, 1, -1, 0];
   const low = at(sink, f) > 0;
   return {
      ...lag(sink, f),
      eyes: f === 3 ? 'closed' : 'open',
      ear: f === 12 ? 1 : 0,
      bell: at(bell, f),
      armA: view === 'side' ? (low ? 36 : 32) : low ? 20 : 16,
      armB: view === 'side' ? 40 : low ? 20 : 16,
      tail: view !== 'down' && (f === 10 || f === 12) ? 1 : 0
   };
};

const walk: Maker = (f, view, big) => {
   const n = ((f % 8) + 8) % 8;
   const half = n % 4; // 0 contact, 1 down, 2 passing, 3 up
   const second = n >= 4; // the other foot leads
   const sink = [0, 1, 0, -1, 0, 1, 0, -1];
   const bell = [0, 1, 0, -1, 0, 1, 0, -1];
   const pose: P = { ...lag(sink, n), bell: at(bell, n - 1), tail: at([1, 0, -1, 0], n >> 1) };
   if (view === 'side') {
      // the leading foot is planted and slides back under her; the other lifts, passes and reaches forward
      const plantX = (big ? [6, 3, 0, -3] : [3, 1, 0, -2])[half];
      const swingX = (big ? [-6, -5, 0, 5] : [-3, -2, 0, 2])[half];
      // at rest the far foot stands ahead of the near one; in a stride they pass each other evenly
      const nearX = big ? 2 : 1;
      const farX = big ? -3 : -1;
      const swingUp = [0, 1, 2, 1][half] * (big ? 1 : half === 2 ? 1 : 0);
      const arm = [-32, -22, 0, 22][half];
      return {
         ...pose,
         legAx: (second ? swingX : plantX) + nearX,
         legAup: second ? swingUp : 0,
         legBx: (second ? plantX : swingX) + farX,
         legBup: second ? 0 : swingUp,
         armA: second ? -arm : arm,
         armB: second ? arm : -arm,
         headX: 1
      };
   }
   // toward us or away: the feet take turns lifting and she sways over the foot that is down
   const lift = [1, 1, 2, 1][half] * (big ? 1 : half === 2 ? 1 : 0);
   const sway = half === 0 ? 0 : second ? 1 : -1;
   const reach = [1, 1, 0, -1][half];
   return {
      ...pose,
      legAup: second ? lift : 0,
      legBup: second ? 0 : lift,
      bodyX: sway,
      reachA: second ? -reach : reach,
      reachB: second ? reach : -reach,
      armA: 18,
      armB: 18
   };
};

const chomp: Maker = (f, view, big) => {
   const n = Math.max(0, Math.min(5, f));
   const h = (v: number): number => (big ? v : Math.sign(v) * Math.ceil(Math.abs(v) / 2));
   if (view === 'side')
      return [
         { bodyX: h(-2), headX: h(-1), tilt: -1, squash: 1, sink: 1, mouth: 0, eyes: 'wide', armA: -30, armB: -20 },
         { bodyX: h(3), headX: h(3), squash: -1, mouth: 1, eyes: 'wide', armA: 40, armB: 30, legAx: h(3), beret: 1, bell: -1 },
         { bodyX: h(4), headX: h(4), tilt: 1, mouth: 1, eyes: 'wide', armA: 50, armB: 40, legAx: h(4), bell: -1 },
         { bodyX: h(3), headX: h(2), squash: 1, sink: 1, mouth: 0, eyes: 'tight', cheek: 1, armA: 30, armB: 20, legAx: h(3), bell: 1 },
         { bodyX: h(1), headX: 0, mouth: 0, eyes: 'happy', cheek: 1, armA: 10, armB: 10, legAx: h(1), beret: 1 },
         { mouth: 0, eyes: 'happy', cheek: 1 }
      ][n] as P;
   if (view === 'up')
      return [
         { headY: h(-1), sink: 1, squash: 1, armA: 30, armB: 30 },
         { headY: h(2), squash: -1, sink: -1, armA: 50, armB: 50, ear: 1, beret: 1, bell: 1 },
         { headY: h(3), sink: -1, armA: 60, armB: 60, ear: 1, bell: 1 },
         { headY: h(1), squash: 1, sink: 1, armA: 30, armB: 30, bell: -1 },
         { headY: 0, armA: 20, armB: 20, beret: 1, tail: 1 },
         { tail: -1 }
      ][n] as P;
   return [
      { headY: h(2), sink: -1, squash: -1, mouth: 0, eyes: 'wide', armA: 40, armB: 40 },
      { headY: h(-1), sink: 1, mouth: 1, eyes: 'wide', armA: 60, armB: 60, beret: 1, bell: -1 },
      { headY: h(-2), sink: 1, squash: 1, mouth: 1, eyes: 'wide', armA: 70, armB: 70, bell: -1 },
      { headY: h(-1), sink: 1, squash: 1, mouth: 0, eyes: 'tight', cheek: 1, armA: 40, armB: 40, bell: 1 },
      { headY: h(1), mouth: 0, eyes: 'happy', cheek: 1, armA: 24, armB: 24, beret: 1 },
      { mouth: 0, eyes: 'happy', cheek: 1 }
   ][n] as P;
};

const munch: Maker = (f) => {
   const n = ((f % 4) + 4) % 4;
   const down = n % 2 === 1;
   return {
      eyes: 'happy',
      cheek: 1,
      mouth: 0,
      tilt: n < 2 ? -1 : 1,
      sink: down ? 1 : 0,
      headY: down ? 0 : 0,
      beret: n === 2 ? 1 : 0,
      bell: [0, 1, 0, -1][n],
      armA: 34,
      armB: 34
   };
};

const cheer: Maker = (f, view, big) => {
   const n = ((f % 6) + 6) % 6;
   const h = (v: number): number => (big ? v : Math.sign(v) * Math.ceil(Math.abs(v) / 2));
   const up = view === 'side' ? 162 : 124; // hands beside her cheeks, not lost behind her big head
   const far = view === 'side' ? 112 : up;
   return [
      { sink: h(2), squash: 1, armA: 50, armB: 50, eyes: 'happy', mouth: 0.3 },
      { hop: h(3), squash: -1, armA: up, armB: far, eyes: 'happy', mouth: 0.6 },
      { hop: h(6), armA: up + 6, armB: far + 6, eyes: 'happy', mouth: 0.6, legAup: 1, legBup: 1, beret: 1, bell: 1, ear: 1 },
      { hop: h(4), armA: up + 2, armB: far + 2, eyes: 'happy', mouth: 0.6, beret: h(2), bell: -1 },
      { sink: h(2), squash: 1, armA: 114, armB: 114, eyes: 'happy', mouth: 0.3, beret: 1 },
      { sink: 1, armA: 64, armB: 64, eyes: 'happy', mouth: 0.3 }
   ][n] as P;
};

const hurt: Maker = (f, view, big) => {
   const n = Math.max(0, Math.min(3, f));
   const h = (v: number): number => (big ? v : Math.sign(v) * Math.ceil(Math.abs(v) / 2));
   if (view === 'side')
      return [
         { bodyX: h(-2), headX: h(-2), tilt: -2, squash: 1, sink: 1, eyes: 'tight', mouth: 0.45, armA: 60, armB: 40, beret: h(2), ear: -1 },
         {
            bodyX: h(-4),
            headX: h(-2),
            tilt: -2,
            hop: h(2),
            eyes: 'tight',
            mouth: 0.45,
            armA: 80,
            armB: 60,
            beret: h(3),
            ear: -1,
            bell: 1,
            legAx: h(2)
         },
         {
            bodyX: h(-4),
            headX: h(-1),
            tilt: -1,
            sink: 1,
            squash: 1,
            eyes: 'tight',
            mouth: 0.45,
            armA: 50,
            armB: 30,
            beret: 1,
            ear: -1,
            bell: -1
         },
         { bodyX: h(-3), tilt: -1, eyes: 'tight', mouth: -1, armA: 30, armB: 20, ear: -1 }
      ][n] as P;
   return [
      { sink: 1, squash: 1, tilt: -2, eyes: 'tight', mouth: 0.45, armA: 60, armB: 60, beret: h(2), ear: -1 },
      { hop: h(3), tilt: -2, eyes: 'tight', mouth: 0.45, armA: 85, armB: 85, beret: h(3), ear: -1, bell: 1 },
      { sink: 1, squash: 1, tilt: -1, eyes: 'tight', mouth: 0.45, armA: 50, armB: 50, beret: 1, ear: -1, bell: -1 },
      { tilt: -1, eyes: 'tight', mouth: -1, armA: 30, armB: 30, ear: -1 }
   ][n] as P;
};

const sad: Maker = (f, view, big) => {
   const n = ((f % 4) + 4) % 4;
   const sink = big ? [1, 2, 2, 1][n] : 1; // two would hide her little feet at size S
   return {
      look: -1,
      ear: -1,
      eyes: n === 2 ? 'closed' : 'sad',
      mouth: -1,
      sink,
      headY: big ? (n === 1 ? 1 : 0) : n === 1 || n === 2 ? -1 : 0,
      armA: 6,
      armB: 6,
      headX: view === 'side' ? 1 : 0,
      bell: n === 1 ? 1 : 0
   };
};

const catching: Maker = (f) => {
   const n = ((f % 4) + 4) % 4;
   return [
      { look: 1, mouth: 1, eyes: 'open', armA: 118, armB: 118 },
      { look: 1, mouth: 1, eyes: 'open', armA: 126, armB: 126, sink: 1, squash: 1, bell: 1 },
      { look: 1, mouth: 1, eyes: 'open', armA: 118, armB: 118, beret: 1 },
      { look: 1, mouth: 1, eyes: 'wide', armA: 110, armB: 110, sink: -1, ear: 1, bell: -1 }
   ][n] as P;
};

const pull: Maker = (f, _view, big) => {
   const n = ((f % 4) + 4) % 4;
   const h = (v: number): number => (big ? v : Math.sign(v) * Math.ceil(Math.abs(v) / 2));
   const base: P = { hands: MOO_PULL_HAND[big ? 'L' : 'S'], eyes: 'tight', cheek: 1, mouth: 0, legAx: h(5), legBx: h(9), tail: 1, ear: -1 };
   return [
      { ...base, bodyX: h(-6), headX: h(-3), tilt: -2, sink: -1 },
      { ...base, bodyX: h(-8), headX: h(-4), tilt: -2, sink: 0, beret: 1, bell: 1 },
      { ...base, bodyX: h(-7), headX: h(-3), tilt: -2, sink: 0, bell: -1 },
      { ...base, bodyX: h(-5), headX: h(-2), tilt: -1, sink: -1, tail: -1 }
   ][n];
};

const pullLosing: Maker = (f, _view, big) => {
   const n = ((f % 4) + 4) % 4;
   const h = (v: number): number => (big ? v : Math.sign(v) * Math.ceil(Math.abs(v) / 2));
   // dragged up over her heels; she throws herself back on each heave and is hauled forward again
   const base: P = { hands: MOO_PULL_HAND[big ? 'L' : 'S'], grit: 1, cheek: 1, legAx: h(6), legBx: h(10), ear: -1 };
   return [
      { ...base, eyes: 'sad', bodyX: h(-3), headX: h(-1), tilt: 0, sink: 0, tail: 1 },
      { ...base, eyes: 'strain', bodyX: h(-6), headX: h(-3), tilt: -2, sink: 1, beret: 1, bell: 1, tail: 1 },
      { ...base, eyes: 'strain', bodyX: h(-5), headX: h(-2), tilt: -1, sink: 1, bell: -1, tail: -1 },
      { ...base, eyes: 'sad', bodyX: h(-2), headX: 0, tilt: 1, sink: 0, beret: 1, tail: -1 }
   ][n] as P;
};

const paddle: Maker = (f, _view, big) => {
   const n = ((f % 8) + 8) % 8;
   const h = (v: number): number => (big ? v : Math.sign(v) * Math.ceil(Math.abs(v) / 2));
   const base: P = { oar: OARS[big ? 'L' : 'S'][n], seat: 1, legAx: h(8), legBx: h(12), eyes: 'open', mouth: 0.25 };
   return {
      ...base,
      ...([
         { bodyX: h(-4), headX: h(1), tilt: 1, bell: -1 },
         { bodyX: h(-5), headX: h(1), tilt: 1, sink: 1, eyes: 'tight', cheek: 1, mouth: 0, beret: 1 },
         { bodyX: h(-8), headX: h(-1), tilt: -1, eyes: 'tight', cheek: 1, mouth: 0, bell: 1, tail: 1 },
         { bodyX: h(-6), headX: 0, tilt: 0, bell: 0, ear: n > 3 ? 1 : 0 }
      ][n % 4] as P)
   };
};

const sit: Maker = (f) => {
   const n = ((f % 8) + 8) % 8;
   const sink = [0, 0, 0, 1, 1, 1, 1, 0];
   return { ...lag(sink, n), seat: 1, eyes: n === 5 ? 'closed' : 'sad', mouth: -1, ear: -1, armA: 10, armB: 10, bell: n === 3 ? 1 : 0 };
};

const dizzy: Maker = (f) => {
   const n = ((f % 4) + 4) % 4;
   return {
      eyes: 'dizzy',
      spin: n,
      mouth: 0.3,
      bodyX: [1, 0, -1, 0][n],
      tilt: [2, 0, -2, 0][n],
      headY: [0, -1, 0, -1][n],
      sink: n % 2,
      armA: [30, 40, 50, 40][n],
      armB: [50, 40, 30, 40][n],
      bell: [1, 0, -1, 0][n],
      beret: n % 2,
      ear: -1
   };
};

const MAKERS: Record<MooClip, Maker> = {
   idle,
   walk,
   chomp,
   munch,
   cheer,
   hurt,
   sad,
   catch: catching,
   pull,
   pullLosing,
   paddle,
   sit,
   dizzy
};

type Kept = Record<MooFacing, Partial<Record<MooClip, (Frame | undefined)[]>>>;
/** Frames handed out before, by size, view, clip and number: looking one up makes nothing new. */
const QUICK: Record<MooSize, Kept> = { S: { down: {}, up: {}, side: {} }, L: { down: {}, up: {}, side: {} } };

/**
 * One frame of a clip. Frame numbers past the end loop (or hold the last frame for one-shot clips), so any
 * whole number is safe. The picture is MOO_BOX[size] big and its anchor is the point between her feet.
 */
export function moodeng(facing: MooFacing, clip: MooClip, frameNo: number, size: MooSize): Frame {
   const c: MooClip = MAKERS[clip] ? clip : 'idle';
   const z: MooSize = size === 'L' ? 'L' : 'S';
   const view = mooFacing(facing, c);
   const info = MOO_CLIPS[c];
   let i = Number.isFinite(frameNo) ? Math.floor(frameNo) : 0;
   i = info.loop ? ((i % info.frames) + info.frames) % info.frames : Math.max(0, Math.min(info.frames - 1, i));
   const kept = (QUICK[z][view][c] ??= []);
   let fr = kept[i];
   if (!fr) {
      const pose: MooPose = { ...MOO_REST, ...MAKERS[c](i, view, z === 'L') };
      const box = MOO_BOX[z];
      // frames that share a pose share one picture
      fr = frame(`moo:${z}:${view}:${JSON.stringify(pose)}`, () => drawMoodeng(view, z, pose), box.ax, box.ay);
      kept[i] = fr;
   }
   return fr;
}

/** The frame of a clip `seconds` after it started: loops, or holds the last frame of a one-shot clip. */
export function moodengAt(facing: MooFacing, clip: MooClip, seconds: number, size: MooSize): Frame {
   const info = MOO_CLIPS[MAKERS[clip] ? clip : 'idle'];
   const t = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
   return moodeng(facing, clip, Math.floor(t * info.fps + 1e-6), size);
}
