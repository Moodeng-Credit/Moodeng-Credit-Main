import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * Four more films (George, 2026-12-29), each with one object of its own. A film only shows what the app really knows.
 *
 *   keep                     their papers are with us and nobody has looked yet: she sits beside their folder with a lit
 *                            lantern and keeps watch. Never a tick, never asleep
 *   parcelOpen, parcelRest   the loan money is in their wallet: she unties a brown parcel and a gold coin comes out (once
 *                            per loan), then holds the coin. One sheet
 *   door                     "Open Moodeng in Chrome / Safari": she steps out through a door and waves us along
 *   mailbox                  waiting for the code: she peeks into a mailbox. The flag never goes up, no letter is shown
 *
 * People pay for mobile data, so every sheet has a limit (`MORE_FILM_LIMITS_KB`) and the test holds the files to it. The
 * door and the mailbox are on first-load screens: they are fetched late (LateFilm).
 *
 * `steps` name the frames of the built sheet (public/hippos/film), counted from 0 along the rows.
 */

const DIR = '/hippos/film';

/** The most each file may weigh, in KiB. `single` is one first or still frame. */
export const MORE_FILM_LIMITS_KB = { keep: 70, parcel: 70, door: 40, mailbox: 20, single: 6 } as const;

const keep: FilmScene = {
   name: 'keep',
   src: `${DIR}/keep.webp`,
   first: `${DIR}/keep-first.webp`,
   still: `${DIR}/keep-first.webp`,
   w: 192,
   h: 224,
   cols: 4,
   rows: 3,
   fps: 8,
   loop: true,
   // Watch, the flame flickers, a look at the folder and a pat, a look to both sides, a hug, a thumbs up. About 24 s.
   steps: [
      [0, 2600],
      [1, 130],
      [0, 1500],
      [7, 300],
      [8, 300],
      [7, 300],
      [0, 1200],
      [2, 900],
      [3, 500],
      [4, 1100],
      [3, 300],
      [0, 1800],
      [5, 1100],
      [6, 1100],
      [0, 1400],
      [1, 130],
      [0, 1000],
      [9, 1600],
      [10, 900],
      [0, 1500],
      [11, 1000],
      [0, 1400],
      [8, 300],
      [7, 300],
      [0, 900]
   ]
};

const PARCEL = { src: `${DIR}/parcel.webp`, w: 160, h: 216, cols: 5, rows: 3, fps: 8, loop: false } as const;
/** She holds the coin up, blinks, waves, the coin glints. */
const PARCEL_TAIL = [
   [10, 2600],
   [11, 130],
   [10, 1800],
   [12, 900],
   [13, 300],
   [12, 600],
   [10, 1200]
] as const;

const parcelOpen: FilmScene = {
   ...PARCEL,
   name: 'parcel-open',
   first: `${DIR}/parcel-first.webp`,
   still: `${DIR}/parcel-still.webp`,
   steps: [
      [0, 700],
      [1, 600],
      [2, 300],
      [3, 260],
      [4, 300],
      [5, 320],
      [6, 320],
      [7, 260],
      [8, 420],
      [9, 500],
      [10, 420]
   ],
   tail: PARCEL_TAIL
};

/** Seen before on this phone: the open parcel and the coin, no opening. */
const parcelRest: FilmScene = {
   ...PARCEL,
   name: 'parcel-rest',
   first: `${DIR}/parcel-still.webp`,
   still: `${DIR}/parcel-still.webp`,
   steps: [[10, 400]],
   tail: PARCEL_TAIL
};

const door: FilmScene = {
   name: 'door',
   src: `${DIR}/door.webp`,
   first: `${DIR}/door-first.webp`,
   still: `${DIR}/door-still.webp`,
   w: 240,
   h: 216,
   cols: 4,
   rows: 2,
   fps: 8,
   loop: false,
   steps: [
      [0, 900],
      [1, 130],
      [0, 500],
      [2, 260],
      [3, 320],
      [4, 800],
      [5, 260],
      [6, 260],
      [5, 260]
   ],
   tail: [
      [5, 2400],
      [6, 260],
      [5, 260],
      [6, 260],
      [5, 1800],
      [7, 1200],
      [5, 900]
   ]
};

const mailbox: FilmScene = {
   name: 'mailbox',
   src: `${DIR}/mailbox.webp`,
   first: `${DIR}/mailbox-first.webp`,
   still: `${DIR}/mailbox-first.webp`,
   w: 144,
   h: 116,
   cols: 4,
   rows: 2,
   fps: 8,
   loop: true,
   steps: [
      [0, 2200],
      [1, 130],
      [0, 1200],
      [6, 700],
      [2, 300],
      [3, 900],
      [2, 250],
      [4, 900],
      [5, 1600],
      [1, 130],
      [5, 900],
      [0, 1400],
      [7, 250],
      [0, 250],
      [7, 250],
      [0, 1700]
   ]
};

export const MORE_FILMS = { keep, parcelOpen, parcelRest, door, mailbox } satisfies Record<string, FilmScene>;

export type MoreFilmName = keyof typeof MORE_FILMS;
