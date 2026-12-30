import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * The films of the application (George, 2026-12-29): push people a little to finish, and make a wait easy. Each place has
 * one object of its own; a film only shows what the app really knows (never a tick, a date or a cheer before it is true).
 *
 *   trackRun, trackStop,     the race track on the home screen: she runs to her stop, halts, then stands ready (their
 *   trackGo, trackWait       move) or sits on the road (nothing to do now). One small sheet, seen from the side
 *   plug                     Connect Messenger, before the tap: the plug a finger away from the socket, never in it
 *   nameTag                  before the first video: a breath, a name tag on the vest, a wave. No camera in the picture
 *   pickDay                  book your call: an empty calendar page, and the gold crayon is held out to them
 *   clockFar, clockNear,     between booking and the call, beside a clock with the real time: at ease / tidies herself /
 *   clockSoon                points at the clock in the last hour. One sheet
 *
 * `steps` name the frames of the built sheet (public/hippos/film), counted from 0 along the rows.
 */

const DIR = '/hippos/film';
/** Seen very small (38 px high). `unit` = the standing hippo in the sheet. */
const TRACK = { w: 128, h: 128, unit: 112, cols: 4, rows: 4, fps: 10 } as const;
/** The hippo box beside the speech bubble (ConnectHero). */
const HERO = { w: 192, h: 224, cols: 4, rows: 4, fps: 8 } as const;

const trackRun: FilmScene = {
   ...TRACK,
   name: 'track-run',
   src: `${DIR}/track.webp`,
   first: `${DIR}/track-go.webp`,
   still: `${DIR}/track-go.webp`,
   loop: true,
   steps: [[0, 80], [1, 80], [2, 80], [3, 80], [4, 80], [5, 80]]
};
const trackStop: FilmScene = {
   ...TRACK,
   name: 'track-stop',
   src: `${DIR}/track.webp`,
   first: `${DIR}/track-go.webp`,
   still: `${DIR}/track-go.webp`,
   loop: false,
   steps: [[6, 130], [7, 170], [6, 90]]
};
const trackGo: FilmScene = {
   ...TRACK,
   name: 'track-go',
   src: `${DIR}/track.webp`,
   first: `${DIR}/track-go.webp`,
   still: `${DIR}/track-go.webp`,
   loop: false,
   steps: [[15, 120], [8, 400]],
   tail: [[8, 1500], [9, 160], [8, 160], [9, 160], [8, 1900], [10, 900], [11, 140], [10, 500]]
};
const trackWait: FilmScene = {
   ...TRACK,
   name: 'track-wait',
   src: `${DIR}/track.webp`,
   first: `${DIR}/track-wait.webp`,
   still: `${DIR}/track-wait.webp`,
   loop: false,
   steps: [[15, 160], [12, 400]],
   tail: [[12, 3200], [13, 140], [12, 2400], [14, 1100], [12, 1500]]
};
const plug: FilmScene = {
   ...HERO,
   name: 'plug',
   src: `${DIR}/plug.webp`,
   first: `${DIR}/plug-first.webp`,
   still: `${DIR}/plug-still.webp`,
   loop: true,
   steps: [[0, 1400], [1, 130], [0, 500], [2, 300], [3, 220], [4, 180], [5, 260], [6, 900], [7, 500], [8, 130], [6, 600], [9, 200], [10, 400], [0, 900], [11, 200], [12, 200], [11, 200], [12, 200], [0, 700], [13, 160], [14, 500], [15, 500]]
};
const nameTag: FilmScene = {
   ...HERO,
   name: 'name-tag',
   src: `${DIR}/name-tag.webp`,
   first: `${DIR}/name-tag-first.webp`,
   still: `${DIR}/name-tag-still.webp`,
   loop: false,
   steps: [[0, 500], [1, 500], [2, 550], [3, 450], [4, 220], [5, 260], [6, 120], [7, 160], [8, 450], [9, 140], [10, 170], [11, 170], [10, 170], [11, 170], [12, 220], [15, 600]],
   tail: [[8, 2800], [13, 130], [8, 2200], [14, 170], [8, 1700]]
};
const pickDay: FilmScene = {
   ...HERO,
   name: 'pick-day',
   src: `${DIR}/pick-day.webp`,
   first: `${DIR}/pick-day-first.webp`,
   still: `${DIR}/pick-day-still.webp`,
   loop: false,
   steps: [[0, 500], [1, 260], [2, 260], [3, 420], [4, 300], [5, 350], [6, 160], [7, 700], [8, 220], [7, 500], [9, 130], [7, 500], [10, 180], [11, 500]],
   tail: [[11, 2600], [12, 130], [11, 2000], [13, 900], [11, 1400], [14, 170], [11, 1200], [15, 900]]
};
const clockFar: FilmScene = {
   ...HERO,
   name: 'clock-far',
   src: `${DIR}/clock.webp`,
   first: `${DIR}/clock-far.webp`,
   still: `${DIR}/clock-far.webp`,
   loop: true,
   steps: [[0, 3200], [1, 130], [0, 1800], [2, 2400], [3, 600], [2, 1400], [4, 170], [2, 1300], [5, 700], [2, 900]]
};
const clockNear: FilmScene = {
   ...HERO,
   name: 'clock-near',
   src: `${DIR}/clock.webp`,
   first: `${DIR}/clock-near.webp`,
   still: `${DIR}/clock-near.webp`,
   loop: true,
   steps: [[10, 2600], [6, 500], [7, 350], [8, 450], [10, 2200], [9, 900], [10, 2600], [2, 1700]]
};
const clockSoon: FilmScene = {
   ...HERO,
   name: 'clock-soon',
   src: `${DIR}/clock.webp`,
   first: `${DIR}/clock-soon.webp`,
   still: `${DIR}/clock-soon.webp`,
   loop: true,
   steps: [[10, 1200], [11, 180], [12, 1500], [13, 900], [14, 200], [13, 600], [15, 130], [13, 1400], [12, 900], [11, 180], [10, 1300]]
};

export const APPLICATION_FILMS = { trackRun, trackStop, trackGo, trackWait, plug, nameTag, pickDay, clockFar, clockNear, clockSoon } as const;
export type ApplicationFilmName = keyof typeof APPLICATION_FILMS;
