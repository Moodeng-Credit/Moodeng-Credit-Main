import type { FilmScene } from '@/components/waiting/filmTimeline';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

// The little films of the waits (HippoStory): one idea each, about what is happening right now.
//   photo   — her eyes peek over their photo, she looks at it, wipes it     (photo check)
//   doc     — she sits at her small desk and reads                          (payslips, GCash history, COE, work permit)
//   docsend — she pushes the papers into the letter box                     (documents on their way, above a progress bar)
//   camera  — phone on the tripod, ring light on, mirror, clapperboard      (camera starting)
//   send    — the answer goes into an envelope, becomes a plane, flies off  (video answer sending)
//   grow    — a gold seed grows into a gold-coin plant                      (page loading)
export type StoryKind = 'photo' | 'doc' | 'docsend' | 'camera' | 'send' | 'grow';

export type Story = {
   film: FilmScene;
   /** Played once the app knows it worked (`done`), never before. Left out: this wait has no happy end. */
   doneFilm?: FilmScene;
   /** The words, and the step of the film (its place in `film.steps`) each one starts with. */
   lines: readonly (readonly [step: number, text: string])[];
   doneLine: string;
};

export const STORIES: Record<StoryKind, Story> = {
   photo: {
      film: WAIT_FILMS.photo,
      doneFilm: WAIT_FILMS.photoDone,
      lines: [
         [0, 'Checking your photo…'],
         [5, 'Looking closely 🔍'],
         [8, 'Making it shine ✨'],
         [11, 'Almost there…']
      ],
      doneLine: 'Looks good! ✅'
   },
   doc: {
      film: WAIT_FILMS.doc,
      doneFilm: WAIT_FILMS.docDone,
      lines: [
         [0, 'Reading your document 🔍'],
         [10, 'Checking the details…'],
         [18, 'Reading your document 🔍']
      ],
      doneLine: 'All done! ✅'
   },
   docsend: {
      film: WAIT_FILMS.stripSend,
      // The page says which file is on its way (`caption`).
      lines: [],
      doneLine: 'All done! ✅'
   },
   camera: {
      film: WAIT_FILMS.camera,
      doneFilm: WAIT_FILMS.cameraDone,
      lines: [
         [0, 'Getting your camera ready 🎥'],
         [3, 'Turning on the light 💡'],
         [6, 'Looking sharp ✨'],
         [9, 'Ready… action! 🎬']
      ],
      doneLine: 'Ready! 👍'
   },
   send: {
      film: WAIT_FILMS.send,
      doneFilm: WAIT_FILMS.sendDone,
      lines: [
         [0, 'Sending your answer…'],
         [2, 'Sealing it up 💌'],
         [6, 'Off it goes! ✈️']
      ],
      doneLine: 'Sent! ✅'
   },
   grow: {
      film: WAIT_FILMS.grow,
      lines: [
         [0, 'Getting things ready 🌱'],
         [2, 'Watering it 💧'],
         [5, 'Growing… 🌿'],
         [9, 'Almost ready ✨']
      ],
      doneLine: 'Ready! ✅'
   }
};

/** The films of each story, to fetch a moment ahead of the wait: usePreloadFilms(STORY_FILMS.camera, when). */
export const STORY_FILMS = {
   photo: [WAIT_FILMS.photo],
   doc: [WAIT_FILMS.doc],
   camera: [WAIT_FILMS.camera],
   send: [WAIT_FILMS.send]
} as const satisfies Partial<Record<StoryKind, readonly FilmScene[]>>;
