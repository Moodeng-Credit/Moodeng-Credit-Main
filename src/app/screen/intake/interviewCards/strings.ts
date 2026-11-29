// Income interview cards: every string the card components show that is not the question itself (the
// questions, options and photo / video asks are the engine's: src/lib/intake/interview.ts). One table, so
// the presentation can be swapped or re-worded without touching the logic.
import type { ILang } from '@/lib/intake/interview';

type T = Record<ILang, string>;
export const CARD_STRINGS = {
   name: { en: 'Moodeng', fil: 'Moodeng' },
   send: { en: 'Send', fil: 'I-send' },
   checking: { en: 'One moment…', fil: 'Sandali lang…' },
   typeHere: { en: 'Type your answer', fil: 'I-type ang sagot mo' },
   typeInstead: { en: 'Type it instead', fil: 'I-type na lang' },
   cantRecord: { en: 'I can’t record right now', fil: 'Hindi ako makapag-record ngayon' },
   recordInstead: { en: 'Record a short answer instead', fil: 'Mag-record na lang ng maikling sagot' },
   useVideo: { en: 'Send this answer', fil: 'I-send ang sagot na ito' },
   addPhoto: { en: 'Add a photo', fil: 'Mag-add ng photo' },
   noPhoto: { en: 'I don’t have one right now', fil: 'Wala ako ngayon' },
   uploadFailed: {
      en: 'That didn’t go through. Try again, or tap “I don’t have one right now”.',
      fil: 'Hindi naipadala. Subukan ulit, o i-tap ang “Wala ako ngayon”.'
   },
   back: { en: 'Change my last answer', fil: 'Palitan ang huli kong sagot' },
   cant: { en: 'I can’t send that', fil: 'Hindi ko iyan maipapadala' },
   later: { en: 'I’ll send it later', fil: 'Ipapadala ko mamaya' },
   laterLine: { en: 'No problem. Come back any time with this link:', fil: 'Walang problema. Bumalik anumang oras gamit ang link na ito:' },
   goOn: { en: 'Continue', fil: 'Magpatuloy' },
   retakesLeft: { en: 'You can record again {n} more time(s).', fil: 'Puwede ka pang mag-record ulit nang {n} beses.' }
} as const satisfies Record<string, T>;
/** A recording may be redone this many times before it is sent as it is. */
export const MAX_RETAKES = 3;
