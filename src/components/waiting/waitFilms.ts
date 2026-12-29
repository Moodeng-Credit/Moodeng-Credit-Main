import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * The Moodeng films of the waits and the sign-up: the same hippo as in the money films (films.ts), but every place has
 * its own idea, its own shape and its own way to move. What a film may show follows what the app knows: no tick, stamp
 * or cheer in a wait; the happy ones are scenes of their own.
 *
 *   stripRead, stripSend     the reading box: a long desk, papers are read / pushed into the letter box
 *   photo, photoDone         a job photo is looked at: only her eyes peek over the big picture / her whole happy face
 *   doc, docDone             a document is read: she sits at her small desk / looks up, happy
 *   camera, cameraDone       the camera starts: phone on the tripod, ring light on, mirror, clapperboard / a wave
 *   send, sendDone           a video answer is sent: into the envelope, folded to a plane, thrown away / a wave after it
 *   grow                     a page gets ready: seed, water, sprout, a plant with gold coins (once, then she claps)
 *   idFace, idFaceDone       the ID check: her face very close, the card at her cheek / card up, happy
 *   walletBaby, walletChild, the wallet is made: she grows up, one age for each real step; the wallet itself only at
 *   walletSaver, walletGrown the end (one sheet, a row for each age)
 *   stepDone            a step of the sign-up is done: two party poppers and a jump like a star, then she stands calm
 *   benchRead, benchDecide   the long wait after the interview: on a bench by the window she reads their folder / has closed
 *                            it and thinks. Slow, for people who come back many times
 *   boardCover, boardUnveil, their loan request: the board is under a cloth while we check it / the cloth comes off once /
 *   boardOpen                moo-lenders can see it
 *   listen              we wait for their message on Messenger: a tin can at her ear, on a string
 *
 * `steps` name the frames of the built sheet (public/hippos/film), counted from 0 along the rows.
 */

const DIR = '/hippos/film';

/** The desk runs off both sides of the frame: put it across a whole box, from edge to edge. */
const STRIP = { w: 480, h: 170, cols: 3, rows: 4, fps: 8, loop: true } as const;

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

const PHOTO = { src: `${DIR}/peek.webp`, w: 214, h: 238, cols: 4, rows: 4, fps: 8 } as const;

const photo: FilmScene = {
   ...PHOTO,
   name: 'peek',
   first: `${DIR}/peek-first.webp`,
   still: `${DIR}/peek-still.webp`,
   steps: [
      // her eyes go along the picture, down behind it, and up to us
      [0, 420],
      [1, 380],
      [2, 420],
      [3, 260],
      [4, 600],
      // the glass, from left to right
      [5, 380],
      [6, 380],
      [7, 520],
      // wiped clean
      [8, 300],
      [9, 300],
      [8, 300],
      // held at an angle
      [10, 520],
      [11, 520],
      [4, 700],
      [3, 260]
   ],
   loop: true
};

const photoDone: FilmScene = {
   ...PHOTO,
   name: 'peek-done',
   first: `${DIR}/peek-done.webp`,
   still: `${DIR}/peek-done.webp`,
   steps: [
      [12, 400],
      [13, 700]
   ],
   loop: false,
   tail: [
      [14, 900],
      [12, 400],
      [13, 500]
   ]
};

const DOC = { src: `${DIR}/read.webp`, w: 216, h: 248, cols: 4, rows: 4, fps: 8 } as const;

const doc: FilmScene = {
   ...DOC,
   name: 'read',
   first: `${DIR}/read-first.webp`,
   still: `${DIR}/read-still.webp`,
   steps: [
      // along the lines and back, the next page
      [0, 520],
      [1, 420],
      [2, 420],
      [3, 560],
      [2, 300],
      [1, 300],
      [0, 400],
      [4, 170],
      [5, 300],
      [12, 420],
      // one eye behind the glass, back to the lines, a scratch
      [6, 900],
      [7, 500],
      [1, 420],
      [2, 420],
      [3, 600],
      [8, 260],
      [9, 1100],
      [8, 240],
      [12, 400],
      // the next page
      [0, 480],
      [1, 400],
      [2, 400],
      [3, 520],
      [4, 170],
      [5, 300],
      [7, 520],
      [6, 700],
      [7, 400]
   ],
   loop: true
};

const docDone: FilmScene = {
   ...DOC,
   name: 'read-done',
   first: `${DIR}/read-done.webp`,
   still: `${DIR}/read-done.webp`,
   steps: [[10, 300]],
   loop: false,
   tail: [
      [11, 500],
      [10, 900]
   ]
};

/** The only film about light: the ring is grey, she presses it, it is on. */
const camera: FilmScene = {
   name: 'camera',
   src: `${DIR}/camera.webp`,
   first: `${DIR}/camera-first.webp`,
   still: `${DIR}/camera-still.webp`,
   w: 212,
   h: 224,
   cols: 4,
   rows: 4,
   fps: 8,
   steps: [
      [0, 300],
      [1, 260],
      [2, 300],
      [3, 260],
      [4, 240],
      [5, 500],
      [6, 320],
      [7, 420],
      [8, 420],
      [9, 320],
      // one clap
      [10, 160],
      [11, 140],
      [9, 500],
      [12, 400]
   ],
   loop: true
};

/** In a file of its own: no screen plays it today, so nobody loads it. */
const cameraDone: FilmScene = {
   name: 'camera-done',
   src: `${DIR}/camera-done.webp`,
   first: `${DIR}/camera-done-still.webp`,
   still: `${DIR}/camera-done-still.webp`,
   w: 224,
   h: 226,
   cols: 3,
   rows: 1,
   fps: 8,
   steps: [[0, 300]],
   loop: false,
   tail: [
      [1, 700],
      [2, 500]
   ]
};

const SEND = { src: `${DIR}/mail.webp`, w: 222, h: 240, cols: 4, rows: 4, fps: 8 } as const;

/** She stays, the plane leaves the picture. (In the cash-out films she rides it, with the money.) */
const send: FilmScene = {
   ...SEND,
   name: 'mail',
   first: `${DIR}/mail-first.webp`,
   still: `${DIR}/mail-still.webp`,
   steps: [
      // into the envelope, closed
      [0, 450],
      [1, 350],
      [2, 350],
      [3, 600],
      // folded
      [4, 300],
      [5, 300],
      [6, 450],
      // thrown, and looked after
      [7, 260],
      [8, 180],
      [9, 300],
      [10, 700],
      [11, 500]
   ],
   loop: true
};

const sendDone: FilmScene = {
   ...SEND,
   name: 'mail-done',
   first: `${DIR}/mail-done.webp`,
   still: `${DIR}/mail-done.webp`,
   steps: [[12, 300]],
   loop: false,
   tail: [
      [13, 800],
      [14, 400],
      [12, 400]
   ]
};

/** The only film where something changes for good: seed, water, sprout, coins. Once, then she claps softly. */
const grow: FilmScene = {
   name: 'grow',
   src: `${DIR}/grow.webp`,
   first: `${DIR}/grow-first.webp`,
   still: `${DIR}/grow-still.webp`,
   w: 200,
   h: 186,
   cols: 4,
   rows: 3,
   fps: 8,
   steps: [
      [0, 550],
      [1, 550],
      [2, 300],
      [3, 400],
      [4, 300],
      [5, 350],
      [6, 350],
      [7, 400],
      [8, 400],
      [9, 500]
   ],
   loop: false,
   tail: [
      [10, 800],
      [9, 500]
   ]
};

const ID_FACE = { src: `${DIR}/idface.webp`, w: 240, h: 240, cols: 4, rows: 4, fps: 8 } as const;

const idFace: FilmScene = {
   ...ID_FACE,
   name: 'idface',
   first: `${DIR}/idface-first.webp`,
   still: `${DIR}/idface-still.webp`,
   steps: [
      // the card, and us
      [0, 700],
      [1, 260],
      [2, 700],
      [3, 500],
      // the serious photo face, a blink
      [4, 300],
      [5, 900],
      [6, 120],
      [7, 500],
      // the beret straight
      [8, 400],
      [9, 300],
      [8, 500],
      // the card once more
      [10, 700],
      [0, 600]
   ],
   loop: true
};

const idFaceDone: FilmScene = {
   ...ID_FACE,
   name: 'idface-done',
   first: `${DIR}/idface-done.webp`,
   still: `${DIR}/idface-done.webp`,
   steps: [
      [11, 160],
      [12, 300],
      [13, 600]
   ],
   loop: false,
   tail: [
      [14, 1000],
      [12, 160],
      [14, 700],
      [13, 500]
   ]
};

const AGES = { src: `${DIR}/ages.webp`, w: 190, h: 218, cols: 4, rows: 4, fps: 8, loop: false } as const;

/** A coin, lifted to her chin and up, then held. */
const walletBaby: FilmScene = {
   ...AGES,
   name: 'ages-baby',
   first: `${DIR}/ages-baby.webp`,
   still: `${DIR}/ages-baby.webp`,
   steps: [
      [0, 150],
      [1, 150],
      [2, 150]
   ],
   tail: [
      [3, 900],
      [1, 300]
   ]
};

/** A third coin on the stack, then she hugs it. */
const walletChild: FilmScene = {
   ...AGES,
   name: 'ages-child',
   first: `${DIR}/ages-child.webp`,
   still: `${DIR}/ages-child.webp`,
   steps: [
      [4, 150],
      [5, 150],
      [6, 150]
   ],
   tail: [
      [7, 900],
      [6, 400]
   ]
};

/** The coin goes into the piggy bank, again and again. */
const walletSaver: FilmScene = {
   ...AGES,
   name: 'ages-saver',
   first: `${DIR}/ages-saver.webp`,
   still: `${DIR}/ages-saver.webp`,
   steps: [
      [8, 150],
      [9, 150],
      [10, 150]
   ],
   tail: [
      [11, 900],
      [10, 300]
   ]
};

/** Grown up, with the wallet. Only when it is really there. */
const walletGrown: FilmScene = {
   ...AGES,
   name: 'ages-grown',
   first: `${DIR}/ages-grown.webp`,
   still: `${DIR}/ages-grown.webp`,
   steps: [
      [12, 150],
      [13, 150],
      [14, 150]
   ],
   tail: [
      [15, 900],
      [14, 500]
   ]
};

/** Poppers, a jump like a star, a soft landing; then a blink, an ear, a small sway. */
const stepDone: FilmScene = {
   name: 'burst',
   src: `${DIR}/burst.webp`,
   first: `${DIR}/burst-first.webp`,
   still: `${DIR}/burst-still.webp`,
   w: 384,
   h: 226,
   cols: 3,
   rows: 3,
   fps: 8,
   loop: false,
   steps: [
      [0, 170],
      [1, 100],
      [2, 230],
      [3, 120],
      [4, 130],
      [5, 260]
   ],
   tail: [
      [5, 900],
      [6, 120],
      [5, 700],
      [7, 150],
      [5, 500],
      [8, 600]
   ]
};

const BENCH = { src: `${DIR}/bench.webp`, w: 176, h: 242, cols: 4, rows: 4, fps: 8, loop: true } as const;

/** Page after page, no hurry: her eyes, a note, a look up, a look out of the window. 21 seconds. */
const benchRead: FilmScene = {
   ...BENCH,
   name: 'bench-read',
   first: `${DIR}/bench-read-first.webp`,
   still: `${DIR}/bench-read-still.webp`,
   steps: [
      [0, 1800],
      [1, 1600],
      [2, 260],
      [3, 420],
      [0, 1500],
      [1, 1400],
      [4, 900],
      [5, 1600],
      [7, 600],
      [0, 1700],
      [1, 1500],
      [2, 260],
      [3, 420],
      [6, 1800],
      [7, 500],
      [1, 1600]
   ]
};

/** The folder is closed, she thinks. Never a tick, a stamp or a smile about a result: nobody knows it yet. 19 seconds. */
const benchDecide: FilmScene = {
   ...BENCH,
   name: 'bench-decide',
   first: `${DIR}/bench-decide-first.webp`,
   still: `${DIR}/bench-decide-first.webp`,
   steps: [
      // looks at the folder, thinks, looks up
      [14, 2200],
      [8, 1800],
      [14, 900],
      [9, 1600],
      [14, 700],
      // turns it, lays a hand on it
      [10, 500],
      [11, 500],
      [14, 1800],
      // a look at us
      [12, 1300],
      [13, 130],
      [12, 500],
      [14, 800],
      [8, 1500],
      [14, 900]
   ]
};

const PINBOARD = { src: `${DIR}/pinboard.webp`, w: 240, h: 206, cols: 4, rows: 4, fps: 8 } as const;

/** Nobody else sees the request yet, and neither does the picture: under the cloth nothing shows. 9 seconds. */
const boardCover: FilmScene = {
   ...PINBOARD,
   name: 'pinboard-cover',
   first: `${DIR}/pinboard-cover-first.webp`,
   still: `${DIR}/pinboard-cover-first.webp`,
   steps: [
      [0, 1500],
      [1, 350],
      [2, 1200],
      [1, 300],
      [3, 1100],
      [4, 500],
      [0, 1800],
      [4, 400],
      [0, 1500]
   ],
   loop: true
};

const boardOpenSteps: FilmScene['steps'] = [
   [8, 2200],
   // straightens the card, presses the pin
   [9, 450],
   [10, 450],
   [8, 1500],
   [11, 1800],
   [8, 900],
   // a look at us
   [12, 1300],
   [13, 130],
   [12, 500],
   [8, 900],
   [11, 1500],
   [8, 1200]
];

/** She stands by the open board with their card on it: straightens it, looks at it, looks at us. 13 seconds. */
const boardOpen: FilmScene = {
   ...PINBOARD,
   name: 'pinboard-open',
   first: `${DIR}/pinboard-open-first.webp`,
   still: `${DIR}/pinboard-open-first.webp`,
   steps: boardOpenSteps,
   loop: true
};

/** The cloth comes off, once for each request, then the open board goes on. */
const boardUnveil: FilmScene = {
   ...PINBOARD,
   name: 'pinboard-unveil',
   first: `${DIR}/pinboard-unveil-first.webp`,
   still: `${DIR}/pinboard-open-first.webp`,
   steps: [
      [5, 600],
      [6, 260],
      [7, 800]
   ],
   loop: false,
   tail: boardOpenSteps
};

/** Small and light, for people who are new. Nothing ever "comes in" on the string: we don't know when they send it. */
const listen: FilmScene = {
   name: 'can',
   src: `${DIR}/can.webp`,
   first: `${DIR}/can-first.webp`,
   still: `${DIR}/can-first.webp`,
   w: 186,
   h: 172,
   cols: 3,
   rows: 2,
   fps: 8,
   steps: [
      [0, 1500],
      [1, 900],
      [0, 500],
      [2, 140],
      [0, 900],
      [3, 1300],
      [0, 700],
      [5, 130],
      [0, 900],
      [4, 700],
      [0, 500]
   ],
   loop: true
};

export const WAIT_FILMS = {
   stripRead,
   stripSend,
   photo,
   photoDone,
   doc,
   docDone,
   camera,
   cameraDone,
   send,
   sendDone,
   grow,
   idFace,
   idFaceDone,
   walletBaby,
   walletChild,
   walletSaver,
   walletGrown,
   stepDone,
   benchRead,
   benchDecide,
   boardCover,
   boardUnveil,
   boardOpen,
   listen
} as const;
export type WaitFilmName = keyof typeof WAIT_FILMS;

/** The two films of the reading box. A screen with an upload fetches them a moment after it opens (usePreloadFilms). */
export const READING_FILMS: readonly FilmScene[] = [stripSend, stripRead];
