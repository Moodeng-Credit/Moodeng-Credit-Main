import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * The little Moodeng films of the follow-up page: one per thing she does, each its own idea.
 *
 *   pin     someone gave a day: she pins a gold heart on the calendar
 *   later   no answer: she puts the phone away and winds the alarm clock
 *   note    they talked, can't pay, wrong number: she writes it down and keeps it
 *   done    nobody left today: headset off, jump, confetti
 *
 * Drawn by ChatGPT as sheets of 4 by 4 frames, kept in public/hippos/film (call-*).
 */
export type SavedFilm = 'pin' | 'later' | 'note' | 'done';

const DIR = '/hippos/film';
const sheet = (name: string, unit: number) => ({
   name: `call-${name}`,
   src: `${DIR}/call-${name}.webp`,
   first: `${DIR}/call-${name}-first.webp`,
   still: `${DIR}/call-${name}-still.webp`,
   w: 256,
   h: 256,
   cols: 4,
   rows: 4,
   // Height of the hippo in this sheet, so she is the same size in all four.
   unit,
   loop: false
});

export const SAVED_FILMS: Record<SavedFilm, FilmScene> = {
   pin: { ...sheet('pin', 206), steps: [[0, 180], 1, 2, 3, 4, 5, 6, [7, 160], 8, 9, [10, 200], 11, 12, 13, [14, 160], 15], fps: 9 },
   later: { ...sheet('later', 212), steps: [[0, 220], 1, 2, [3, 200], 4, 5, [6, 260], 7, 8, 9, 10, 11, 12, 13, 14, 15], fps: 9 },
   note: { ...sheet('note', 222), steps: [[0, 180], 1, 2, 3, 4, 5, 6, 7, 8, 9, [10, 160], 11, 12, 13, [14, 320], 15], fps: 9 },
   done: { ...sheet('done', 214), steps: [[0, 260], 1, 2, 3, 4, [5, 160], 6, [7, 160], 8, 9, [10, 160], 11, 12, 13, 14, 15], fps: 8 }
};

/** Which film belongs to an answer: from her lists, the Mahjid list or the Calls tab. */
export function filmFor(result: string): SavedFilm {
   if (result === 'will_pay' || result === 'reached') return 'pin';
   if (result === 'no_answer') return 'later';
   return 'note';
}

/** Fetches a film a moment before it is needed, so it starts with the tap on Save. */
export function getFilmReady(film: SavedFilm): void {
   if (typeof Image === 'undefined') return;
   new Image().src = SAVED_FILMS[film].first;
   new Image().src = SAVED_FILMS[film].src;
}
