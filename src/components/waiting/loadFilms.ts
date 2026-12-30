import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * Films for short waits where a list or a page loads (George, 2026-12-30). Each one shows what that screen is doing:
 *
 *   deal      the request board gets its requests: she lays small blank cards out on a table
 *   notepad   the interview opens or fetches its questions: she turns to a fresh page of her notepad, pencil ready
 *   receipt   History looks up their loans and payments: she reads down a long receipt
 *
 * People pay for mobile data, so every sheet has a limit (`LOAD_FILM_LIMITS_KB`) and the test holds the files to it. The
 * sheet is fetched only when the wait gets long (LoadFilm).
 *
 * `steps` name the frames of the built sheet (public/hippos/film), counted from 0 along the rows. A movement plays at 10 to
 * 12 frames a second; the poses between movements hold longer.
 */
export type LoadFilmName = 'deal' | 'notepad' | 'receipt';

const DIR = '/hippos/film';

/** The most each file may weigh, in KiB. `single` is one first or still frame. */
export const LOAD_FILM_LIMITS_KB = { sheet: 80, single: 6 } as const;

/** How long the wait has to last before the sheet is asked for: most loads are over sooner and cost one small picture. */
export const LOAD_FILM_MS = 500;

/** 24 frames of the same height. `size` measures the whole picture: in one film she stands behind a table. */
const SHEET = { h: 180, unit: 180, cols: 6, rows: 4, fps: 11 } as const;

const deal: FilmScene = {
   ...SHEET,
   name: 'deal',
   src: `${DIR}/deal.webp`,
   first: `${DIR}/deal-first.webp`,
   still: `${DIR}/deal-first.webp`,
   w: 152,
   loop: true,
   // Three cards, one after the other, a pleased look at the row and a blink, then back into one neat stack. About 6 s.
   steps: [
      [0, 700],
      [1, 110],
      2,
      3,
      [4, 320],
      5,
      6,
      [7, 420],
      8,
      9,
      10,
      [11, 320],
      12,
      13,
      14,
      15,
      [16, 320],
      17,
      [18, 1100],
      [19, 130],
      [18, 500],
      17,
      [20, 110],
      [21, 100],
      [22, 320],
      [23, 110]
   ]
};

const notepad: FilmScene = {
   ...SHEET,
   name: 'notepad',
   src: `${DIR}/notepad.webp`,
   first: `${DIR}/notepad-first.webp`,
   still: `${DIR}/notepad-first.webp`,
   w: 128,
   loop: true,
   // A blink, a fresh page, two squiggles, a thought with the pencil at her chin, then ready. About 6 s.
   steps: [
      [0, 900],
      [1, 130],
      [0, 500],
      [2, 100],
      3,
      4,
      5,
      6,
      [7, 250],
      8,
      [9, 200],
      [10, 110],
      [11, 110],
      [12, 220],
      [13, 110],
      [14, 110],
      [15, 110],
      [16, 260],
      [17, 110],
      [18, 110],
      [19, 1000],
      [20, 100],
      [21, 100],
      [22, 900],
      [21, 100],
      [23, 120]
   ]
};

const receipt: FilmScene = {
   ...SHEET,
   name: 'receipt',
   src: `${DIR}/receipt.webp`,
   first: `${DIR}/receipt-first.webp`,
   still: `${DIR}/receipt-first.webp`,
   w: 128,
   loop: true,
   // She pulls the paper up with one paw, then with the other, reads on, taps one line, looks up at us and blinks. About 6 s.
   // (18, the paw on its way, comes before 15.)
   steps: [
      [0, 700],
      [1, 110],
      [2, 380],
      3,
      [4, 110],
      [5, 110],
      [6, 110],
      [7, 110],
      [8, 350],
      9,
      10,
      [11, 110],
      [12, 110],
      [13, 110],
      [14, 420],
      18,
      [15, 100],
      [16, 220],
      [17, 140],
      [16, 110],
      [17, 420],
      [19, 110],
      [20, 1000],
      [21, 130],
      [20, 350],
      22,
      23
   ]
};

export const LOAD_FILMS = { deal, notepad, receipt } satisfies Record<LoadFilmName, FilmScene>;
