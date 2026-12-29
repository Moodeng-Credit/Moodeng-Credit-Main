import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * The Moodeng films of the money screens: one hippo, one light, one size.
 *
 *   pack → board → fly         cash out is being sent: the coin goes into the envelope, the envelope
 *                              becomes a paper plane, the plane grows, the hippo hops on and flies
 *                              (it is on its way; it never shows the money as arrived)
 *   snack                      a slow send: still flying, with popcorn
 *   landed                     the app knows it worked: "Sent!" (jump, coins, the plane beside it)
 *   watch                      looking out for a transfer that is on its way
 *   catch → caught             waiting for money to come in, then (only once it is there) the coin lands
 *   pay   → paid               paying back, then (only once it is paid) coins rain into the money box
 *   thanks                     the goodbye screen: hat off, one bow, a paw on the heart (never on a money screen)
 *   coin                       a small turning coin for short "working on it" moments
 *
 * The sheets live in public/hippos/film. Frame numbers start at 0 and count along the rows.
 */

/** Height of the standing hippo in the sheets, in sheet pixels. Every scene is drawn at this scale. */
export const FILM_HIPPO_HEIGHT = 300;

const DIR = '/hippos/film';
// The four films of the flight share one frame: the plane's tail is at the same spot in each, so
// one film follows the other without a jump.
const FLIGHT_FRAME = { w: 336, h: 332 } as const;

/** Getting it ready: a gold coin goes into the purple envelope, a gold heart seals it, it is folded into a paper plane. Plays once. */
const pack: FilmScene = {
   ...FLIGHT_FRAME,
   name: 'pack',
   src: `${DIR}/pack.webp`,
   first: `${DIR}/pack-first.webp`,
   still: `${DIR}/pack-still.webp`,
   cols: 4,
   rows: 3,
   steps: [[0, 350], 1, 2, [3, 160], [4, 160], 5, [6, 320], [7, 260], 8, 9, 10],
   fps: 10,
   loop: false
};

/** On its way: the paper plane grows, the hippo hops on and takes the pouch of coins along. Plays once. */
const board: FilmScene = {
   ...FLIGHT_FRAME,
   name: 'board',
   src: `${DIR}/board.webp`,
   first: `${DIR}/board-first.webp`,
   still: `${DIR}/board-still.webp`,
   cols: 4,
   rows: 3,
   steps: [[0, 220], 1, 2, 3, [4, 180], [5, 130], [6, 150], [7, 160], 8, [9, 200], 10],
   fps: 9,
   loop: false
};

/** The long wait: the hippo rides the plane, waves and smiles at us. A loop; the clouds around it do the flying. */
const fly: FilmScene = {
   ...FLIGHT_FRAME,
   name: 'fly',
   src: `${DIR}/fly.webp`,
   first: `${DIR}/fly-first.webp`,
   still: `${DIR}/fly-still.webp`,
   cols: 3,
   rows: 3,
   steps: [
      [0, 1100],
      [1, 170],
      [2, 700],
      [1, 170],
      [0, 900],
      [3, 260],
      [4, 900],
      [5, 300],
      [0, 1200],
      [6, 170],
      [7, 170],
      [8, 500],
      [7, 170],
      [8, 400],
      [6, 170]
   ],
   fps: 8,
   loop: true
};

/** Taking a bit longer: still in the air, calm, with popcorn (one gets thrown up and caught). A slow loop. */
const snack: FilmScene = {
   ...FLIGHT_FRAME,
   name: 'snack',
   src: `${DIR}/snack.webp`,
   first: `${DIR}/snack-first.webp`,
   still: `${DIR}/snack-first.webp`,
   cols: 4,
   rows: 3,
   steps: [[0, 900], 1, [2, 260], [3, 420], [4, 900], [3, 300], [4, 700], [5, 800], [6, 170], [7, 170], [8, 500], [9, 1100]],
   fps: 8,
   loop: true
};

/** It worked: landed, a high jump with the arms up, coins and sparkles fly, the plane beside it. Then it waves. */
const landed: FilmScene = {
   name: 'landed',
   src: `${DIR}/landed.webp`,
   first: `${DIR}/landed-first.webp`,
   still: `${DIR}/landed-still.webp`,
   w: 336,
   h: 372,
   cols: 3,
   rows: 3,
   steps: [
      [0, 260],
      [1, 150],
      [2, 110],
      [3, 190],
      [4, 130],
      [5, 150],
      [6, 260]
   ],
   tail: [
      [7, 520],
      [8, 380],
      [7, 420],
      [6, 380]
   ],
   fps: 10,
   loop: false
};

/** A transfer is on its way: the hippo looks out for it and waves. A calm loop of about five seconds. */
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

/** Paid: gold coins rain into the money box, the hippo jumps with it, then hugs it and sways. */
const paid: FilmScene = {
   name: 'paid',
   src: `${DIR}/paid.webp`,
   first: `${DIR}/paid-first.webp`,
   still: `${DIR}/paid-still.webp`,
   w: 300,
   h: 366,
   cols: 4,
   rows: 3,
   steps: [[0, 200], 1, 2, [3, 220], [4, 110], [5, 120], [6, 200], [7, 130], [8, 200]],
   tail: [
      [9, 700],
      [10, 160],
      [9, 500],
      [11, 600]
   ],
   fps: 9,
   loop: false
};

/** Goodbye: the hat comes off and is held to the chest, one bow, the hat goes back on, a small wave, a paw on the heart. Once. */
const thanks: FilmScene = {
   name: 'thanks',
   src: `${DIR}/thanks.webp`,
   first: `${DIR}/thanks-first.webp`,
   still: `${DIR}/thanks-still.webp`,
   w: 264,
   h: 306,
   unit: 288,
   cols: 4,
   rows: 4,
   steps: [
      [0, 700],
      1,
      2,
      3,
      4,
      [5, 280],
      [6, 90],
      [7, 1100],
      [8, 90],
      [9, 500],
      10,
      [11, 220],
      [12, 320],
      [13, 220],
      [14, 200],
      [13, 220],
      [14, 200],
      [15, 100]
   ],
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

export const FILMS = { pack, board, fly, snack, landed, watch, catch: catchLoop, caught, pay, paid, thanks, coin } as const;
export type FilmName = keyof typeof FILMS;
