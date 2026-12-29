import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * The Moodeng films of the waits and the sign-up: the same hippo as in the money films (films.ts), but every place has
 * its own idea, its own shape and its own way to move. What a film may show follows what the app knows: no tick, stamp
 * or cheer in a wait; the happy ones are scenes of their own.
 *
 *   stripRead, stripSend     the reading box: a long desk, papers are read / pushed into the letter box
 *
 * `steps` name the frames of the built sheet (public/hippos/film), counted from 0 along the rows.
 */

const DIR = '/hippos/film';

const STRIP = { w: 420, h: 140, cols: 3, rows: 4, fps: 8, loop: true } as const;

/** The papers are read: along the lines, a page turned, one eye behind the glass, a scratch, once a look at us. 19 seconds. */
const stripRead: FilmScene = {
   ...STRIP,
   name: 'strip-read',
   src: `${DIR}/strip-read.webp`,
   first: `${DIR}/strip-read-first.webp`,
   still: `${DIR}/strip-read-still.webp`,
   steps: [
      // along the lines and back, the next page
      [0, 520],
      [1, 420],
      [2, 420],
      [3, 560],
      [2, 300],
      [1, 300],
      [0, 420],
      [4, 180],
      [5, 170],
      [6, 320],
      // a closer look, then a scratch
      [11, 420],
      [7, 900],
      [11, 300],
      [1, 420],
      [2, 420],
      [3, 620],
      [8, 300],
      [9, 1000],
      [8, 260],
      [11, 420],
      // the next page, and a look at us
      [0, 480],
      [1, 400],
      [2, 400],
      [3, 520],
      [4, 180],
      [5, 170],
      [6, 320],
      [7, 700],
      [10, 900],
      [11, 420],
      [1, 440],
      [2, 440],
      [3, 700],
      [2, 320],
      [1, 320]
   ]
};

/** The papers are sent: sheet after sheet goes along the desk into the letter box. The pile stays as high as it is. 5 seconds. */
const stripSend: FilmScene = {
   ...STRIP,
   name: 'strip-send',
   src: `${DIR}/strip-send.webp`,
   first: `${DIR}/strip-send-first.webp`,
   still: `${DIR}/strip-send-still.webp`,
   steps: [
      [0, 420],
      [1, 300],
      [2, 260],
      [3, 170],
      [4, 170],
      [5, 220],
      [6, 380],
      [7, 260],
      [8, 170],
      [9, 220],
      [6, 380],
      [10, 700],
      [11, 300]
   ]
};

export const WAIT_FILMS = { stripRead, stripSend } as const;
export type WaitFilmName = keyof typeof WAIT_FILMS;

/** The two films of the reading box. A screen with an upload fetches them a moment after it opens (usePreloadFilms). */
export const READING_FILMS: readonly FilmScene[] = [stripSend, stripRead];
