import sheets from '@/components/aboutYou/familyMoves.json';
import { PEOPLE, type PersonKey } from '@/components/aboutYou/familyPeople';
import { type FilmScene, filmTimeline, stepTimes } from '@/components/waiting/filmTimeline';

// Each person on the "About you" stage has one small movement of their own (FamilyStage.tsx plays them, one at a time).
// A sheet holds 12 frames; the first and the last are the same pose as the still picture.

const PEAK_MS = 320;
const SCENE: Pick<FilmScene, 'cols' | 'rows' | 'steps' | 'fps' | 'loop'> = {
   cols: 4,
   rows: 3,
   fps: 10,
   steps: [0, 1, 2, 3, 4, [5, PEAK_MS], [6, PEAK_MS], 7, 8, 9, 10, 11],
   loop: false
};

/** Every sheet has the same grid, so one set of keyframes plays them all. */
export const MOVE = filmTimeline({ ...SCENE, name: 'family-move', src: '', first: '', still: '', w: 0, h: 0 });

/** The jump: up while frame 4 shows, in the air for the peak, back on the ground when frame 7 is over. */
const { starts } = stepTimes(SCENE);
const at = (ms: number) => `${Math.round((ms / MOVE.totalMs) * 10000) / 100}%`;
export const LIFT = {
   name: 'family-lift',
   css:
      `@keyframes family-lift { 0%, ${at(starts[4])} { transform: none; animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1); } ` +
      `${at(starts[5] + 120)}, ${at(starts[7] - 120)} { transform: translateY(-8px); animation-timing-function: cubic-bezier(0.32, 0, 0.67, 0); } ` +
      `${at(starts[8])}, 100% { transform: none; } }`
};

export const moveSrc = (key: PersonKey) => `/hippos/about-you/moves/${key}.webp`;

/**
 * The soft edge in a sheet makes its box a little larger than the person in it. Measured against the still picture: how
 * much larger the film is drawn, then px to the right (smallest difference between the two) and up (the feet stand on
 * the same line). New sheet: measure again.
 */
const FIT: Record<PersonKey, readonly [size: number, right: number, up: number]> = {
   'you-woman': [1.01, 0.15, -0.71],
   'you-man': [1.01, 0.25, -0.71],
   lola: [1.02, -1.1, -0.72],
   lolo: [1.02, -0.65, -0.72],
   ate: [1, 0.05, -0.71],
   kuya: [1.02, -0.2, -0.72],
   tita: [1.02, -0.15, -0.71],
   kid1: [1.02, -0.6, 0],
   kid2: [1.01, -0.4, -0.72],
   kid3: [1.02, -0.65, 0],
   kid4: [1.02, 0.15, -0.72],
   kid5: [1, 0.55, 0]
};

/** Where a frame lies over the still picture, in stage px from the picture's left and bottom edge. */
export function moveBox(key: PersonKey) {
   const { w, h, still } = sheets[key];
   const { height, ratio } = PEOPLE[key];
   const [size, right, up] = FIT[key];
   const scale = height / still.h;
   return {
      width: w * scale * size,
      height: h * scale * size,
      left: (height * ratio - still.w * scale) / 2 - still.x * scale + right,
      bottom: up - (h - still.y - still.h) * scale
   };
}

/** After a hop-in, and between one newcomer and the next. */
const NEWCOMER_MS = 400;
/** From the end of the last newcomer's movement to the first repeat. */
const FIRST_REPEAT_MS = 5000;
/** From one repeat to the next, start to start. */
const REPEAT_EVERY_MS = 7000;

/** The last movement. `repeat`: it was one of the repeats, not a newcomer's first. */
export type LastMove = { key: PersonKey; repeat: boolean; endedAt: number };

/**
 * Who moves next, and how long from now. Newcomers go first, in the order they came in; after that everyone gets a turn
 * in stage order. `people`: who can move now, in stage order. `newcomers`: who has not moved yet since they came in.
 */
export function nextMove({
   people,
   newcomers,
   last,
   now
}: {
   people: readonly PersonKey[];
   newcomers: readonly PersonKey[];
   last: LastMove | null;
   now: number;
}): { key: PersonKey; repeat: boolean; inMs: number } | null {
   const newcomer = newcomers.find((key) => people.includes(key));
   if (newcomer) return { key: newcomer, repeat: false, inMs: NEWCOMER_MS };
   if (!people.length) return null;
   // Someone who has left is at -1, so the round starts again at the first person.
   const key = people[((last ? people.indexOf(last.key) : -1) + 1) % people.length];
   const pause = last?.repeat ? REPEAT_EVERY_MS - MOVE.totalMs : FIRST_REPEAT_MS;
   return { key, repeat: true, inMs: Math.max(NEWCOMER_MS, (last?.endedAt ?? now) + pause - now) };
}

/** Who still has to make their first movement after a tap: the ones waiting already, then who just came in. */
export function nextNewcomers(
   waiting: readonly PersonKey[],
   before: readonly { key: PersonKey; leaving: boolean }[],
   people: readonly { key: PersonKey }[]
): PersonKey[] {
   const stayed = people.filter(({ key }) => before.some((was) => was.key === key && !was.leaving)).map(({ key }) => key);
   const cameIn = people.map(({ key }) => key).filter((key) => !stayed.includes(key));
   return [...waiting.filter((key) => stayed.includes(key)), ...cameIn];
}
