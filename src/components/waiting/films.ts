import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * The Moodeng films of the money screens: one hippo, one light, one size.
 *
 *   pack  → throw → watch      cash out is being sent (never shows the money as arrived)
 *   wait                       a slow send: the hippo sits down with a cup
 *   cheer                      the app knows it worked: "Sent!"
 *   catch → caught             waiting for money to come in, then (only once it is there) the coin lands
 *   pay   → paid               paying back, then (only once it is paid) the full money box
 *   coin                       a small turning coin for short "working on it" moments
 *
 * The sheets live in public/hippos/film. Frame numbers start at 0 and count along the rows.
 */

/** Height of the standing hippo in the sheets, in sheet pixels. Every scene is drawn at this scale. */
export const FILM_HIPPO_HEIGHT = 300;

const DIR = '/hippos/film';
const SEND_SHEET = { src: `${DIR}/send.webp`, w: 276, h: 312, cols: 4, rows: 4 } as const;

/** Getting it ready: a gold coin goes into the purple envelope, a gold heart seals it. Plays once. */
const pack: FilmScene = {
   ...SEND_SHEET,
   name: 'pack',
   first: `${DIR}/send-pack-first.webp`,
   still: `${DIR}/send-pack-still.webp`,
   steps: [[0, 350], 1, 2, [3, 160], [4, 160], 5, [6, 320], 7],
   fps: 10,
   loop: false
};

/** On its way: the envelope is folded into a paper plane and thrown. Plays once. */
const throwPlane: FilmScene = {
   ...SEND_SHEET,
   name: 'throw',
   first: `${DIR}/send-throw-first.webp`,
   still: `${DIR}/send-throw-still.webp`,
   steps: [[8, 200], 9, 10, [11, 180], 12, 13, [14, 300]],
   fps: 10,
   loop: false
};

/** Still on its way: the hippo looks after the plane and waves. A calm loop of about five seconds. */
const watch: FilmScene = {
   name: 'watch',
   src: `${DIR}/watch.webp`,
   first: `${DIR}/watch-first.webp`,
   still: `${DIR}/watch-still.webp`,
   w: 252,
   h: 300,
   cols: 4,
   rows: 4,
   steps: [[0, 600], 1, 2, [3, 900], [4, 130], [5, 1100], 6, 7, 8, 9, 8, 9, 10, 11, [12, 500]],
   fps: 10,
   loop: true
};

/** Taking a bit longer: the hippo sits down with a purple cup. A slow loop. */
const wait: FilmScene = {
   name: 'wait',
   src: `${DIR}/wait.webp`,
   first: `${DIR}/wait-first.webp`,
   still: `${DIR}/wait-first.webp`,
   w: 268,
   h: 280,
   cols: 3,
   rows: 3,
   steps: [[0, 900], 1, 2, [3, 1200], 2, 1, [0, 700], 4, 5, 6, [7, 1400], 6, 5, 4],
   fps: 8,
   loop: true
};

/** It worked: a happy jump that lands in a thumbs up. Plays once and stays there. */
const cheer: FilmScene = {
   name: 'cheer',
   src: `${DIR}/cheer.webp`,
   first: `${DIR}/cheer-first.webp`,
   still: `${DIR}/cheer-still.webp`,
   w: 244,
   h: 380,
   cols: 4,
   rows: 3,
   steps: [[0, 180], 1, [2, 140], 3, 4, [5, 130], 6, 7, [8, 140], 9, 10, 11],
   fps: 12,
   loop: false
};

/** Waiting for money to come in: the hippo holds an open purple pouch and looks out for it. A loop. */
const catchLoop: FilmScene = {
   name: 'catch',
   src: `${DIR}/catch.webp`,
   first: `${DIR}/catch-first.webp`,
   still: `${DIR}/catch-first.webp`,
   w: 252,
   h: 312,
   cols: 3,
   rows: 3,
   steps: [[0, 700], 1, [2, 900], [3, 140], 4, 5, [6, 900], 7],
   fps: 8,
   loop: true
};

/** The money is there: a gold coin drops into the pouch, the hippo hugs it. Plays once. */
const caught: FilmScene = {
   name: 'caught',
   src: `${DIR}/caught.webp`,
   first: `${DIR}/caught-first.webp`,
   still: `${DIR}/caught-still.webp`,
   w: 252,
   h: 340,
   cols: 3,
   rows: 3,
   steps: [0, 1, 2, [3, 260], [4, 380], [5, 220], 6, 7],
   fps: 10,
   loop: false
};

/** Paying back: gold coins go into the purple money box, one after the other. A loop. */
const pay: FilmScene = {
   name: 'pay',
   src: `${DIR}/pay.webp`,
   first: `${DIR}/pay-first.webp`,
   still: `${DIR}/pay-still.webp`,
   w: 272,
   h: 312,
   cols: 3,
   rows: 3,
   steps: [[0, 320], 1, 2, [3, 160], [4, 130], [5, 260], 6, [7, 200]],
   fps: 9,
   loop: true
};

/** Paid: the hippo lifts the full money box and holds it out, proud. Plays once. */
const paid: FilmScene = {
   name: 'paid',
   src: `${DIR}/paid.webp`,
   first: `${DIR}/paid-first.webp`,
   still: `${DIR}/paid-still.webp`,
   w: 224,
   h: 312,
   cols: 3,
   rows: 2,
   steps: [[0, 200], 1, [2, 260], 3, [4, 700], 5],
   fps: 9,
   loop: false
};

/** A gold coin that turns: the small "working on it" sign (in place of a spinning circle). */
const coin: FilmScene = {
   name: 'coin',
   src: `${DIR}/coin.webp`,
   first: `${DIR}/coin-first.webp`,
   still: `${DIR}/coin-first.webp`,
   w: 136,
   h: 136,
   cols: 4,
   rows: 4,
   unit: 120,
   steps: [[0, 260], 1, 2, 3, 4, 5, 6, [7, 160], 8, 9, 10, 11, 12, 13, 14],
   fps: 14,
   loop: true
};

export const FILMS = { pack, throw: throwPlane, watch, wait, cheer, catch: catchLoop, caught, pay, paid, coin } as const;
export type FilmName = keyof typeof FILMS;
