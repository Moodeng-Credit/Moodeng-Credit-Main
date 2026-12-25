// RULE (George, 2026-12-22): a reason not to record never replaces the video. We say that we need it, and tell them the
// one thing they can do instead, for every reason we could think of. There is no skip. Real ones seen by then: phones
// are not allowed at work (call centers: they showed their company ID, which is fine) and "my back camera is broken".
// Used by all three places that ask for a video: the sign-up intro (screen/page.tsx), the income interview
// (interviewCards/cards.tsx) and the video questions on a loan request (VideoAnswersStep.tsx). docs/VIDEO_RULE.md.
// Pure. TAGLISH: a DRAFT, needs a native check.
export type ExcuseLang = 'en' | 'fil';
type T = Record<ExcuseLang, string>;
/** show = "show us where you earn"; talk = an answer to a question. */
export type VideoAskKind = 'show' | 'talk';
export type ExcuseId = 'away' | 'not_allowed' | 'online' | 'people' | 'camera' | 'shy' | 'sent' | 'later';

type Excuse = { label: T; answer: T; /** Only for the show-me video. */ show?: T; /** They already recorded one today. */ worked?: T };
export const EXCUSES: Record<ExcuseId, Excuse> = {
   away: {
      label: { en: 'I’m not at work now', fil: 'Wala ako sa trabaho ngayon' },
      answer: {
         en: 'You don’t need to go there. Show your uniform, ID badge, tools, or the app where your pay arrives.',
         fil: 'Hindi mo kailangang pumunta doon. Ipakita ang uniform, ID badge, mga gamit sa trabaho, o ang app kung saan pumapasok ang sahod mo.'
      }
   },
   not_allowed: {
      label: { en: 'Phones aren’t allowed at my work', fil: 'Bawal ang phone sa trabaho ko' },
      answer: {
         en: 'Then don’t film there. At home, show your company ID or uniform, and say where you work.',
         fil: 'Huwag ka na lang mag-video doon. Sa bahay, ipakita ang company ID o uniform mo, at sabihin kung saan ka nagtatrabaho.'
      }
   },
   online: {
      label: { en: 'I work online, or have nothing to show', fil: 'Online ang trabaho ko, o wala akong maipapakita' },
      answer: {
         en: 'Show the screen you work on, your chat about work, or the app where your money comes in.',
         fil: 'Ipakita ang screen na ginagamit mo sa trabaho, chat tungkol sa trabaho, o ang app kung saan pumapasok ang pera mo.'
      }
   },
   people: {
      label: { en: 'It’s noisy, or people are around', fil: 'Maingay, o may mga tao dito' },
      answer: {
         en: 'Go outside or to a quiet corner, and hold the phone close. A short answer is enough.',
         fil: 'Lumabas o pumunta sa tahimik na sulok, at ilapit ang phone. Okay na ang maikling sagot.'
      }
   },
   camera: {
      label: { en: 'My camera or mic doesn’t work', fil: 'Sira ang camera o mic ko' },
      answer: {
         en: 'Close your other apps, tap Allow, and try again. If one camera is broken, use the other one in your camera app.',
         fil: 'Isara ang ibang app, i-tap ang Allow, at subukan ulit. Kung sira ang isang camera, gamitin ang isa pa sa camera app mo.'
      },
      worked: {
         en: 'It worked for your last video, so this one should work too. If one camera is broken, use the other one in your camera app.',
         fil: 'Gumana ito sa huling video mo, kaya gagana rin ito ngayon. Kung sira ang isang camera, gamitin ang isa pa sa camera app mo.'
      }
   },
   shy: {
      label: { en: 'I’m shy', fil: 'Nahihiya ako' },
      answer: {
         en: 'That’s normal! Just talk like you would to a friend. You don’t need to look nice.',
         fil: 'Normal lang ’yan! Magsalita ka lang na parang kausap mo ang kaibigan mo. Hindi kailangang nakaayos ka.'
      },
      show: {
         en: 'That’s normal! Your face doesn’t need to be in this one. Just show it and say one sentence.',
         fil: 'Normal lang ’yan! Hindi kailangang makita ang mukha mo rito. Ipakita lang at magsabi ng isang linya.'
      }
   },
   sent: {
      label: { en: 'I already sent a video', fil: 'Nakapag-send na ako ng video' },
      answer: {
         en: 'Thank you for that one! This is a different question, so we need this video too.',
         fil: 'Salamat doon! Ibang tanong ito, kaya kailangan din namin ang video na ito.'
      }
   },
   later: {
      label: { en: 'No signal, low battery or no time', fil: 'Walang signal, lowbat o walang oras' },
      answer: {
         en: 'What you sent is saved. Come back to this page when you’re ready. We can’t go on without this video.',
         fil: 'Naka-save ang mga na-send mo. Bumalik sa page na ito kapag handa ka na. Hindi kami makakatuloy nang wala ang video na ito.'
      }
   }
};

/** The reasons offered to tap, the likely ones first. */
export const EXCUSE_LIST: Record<VideoAskKind, ExcuseId[]> = {
   show: ['away', 'not_allowed', 'online', 'camera', 'shy', 'later'],
   talk: ['people', 'camera', 'shy', 'sent', 'later']
};
export const excuseAnswer = (id: ExcuseId, kind: VideoAskKind, lang: ExcuseLang, workedBefore = false): string => {
   const e = EXCUSES[id];
   return ((kind === 'show' ? e.show : undefined) ?? (workedBefore ? e.worked : undefined) ?? e.answer)[lang];
};

export const EXCUSE_COPY = {
   link: { en: 'I can’t record this', fil: 'Hindi ako makapag-record' },
   need: { en: 'We need this video to look at your loan. What’s stopping you?', fil: 'Kailangan namin ang video na ito para matingnan ang loan mo. Ano ang pumipigil sa’yo?' },
   record: { en: 'Okay, I’ll record', fil: 'Sige, magre-record ako' },
   other: { en: 'It’s something else', fil: 'Iba ang dahilan' },
   /** On the show-me card before they record: the two real reasons, answered first. */
   showNeed: {
      en: 'We need this video. Not at work? Show your uniform or ID badge.',
      fil: 'Kailangan namin ito. Wala sa trabaho? Ipakita ang uniform o ID badge mo.'
   },
   /** An excuse sent where the typed answer goes. */
   typed: {
      en: 'We can’t go on without your answer. Please type what you would say in the video.',
      fil: 'Hindi kami makakatuloy nang wala ang sagot mo. I-type ang sasabihin mo sana sa video.'
   }
} as const satisfies Record<string, T>;

// ── an excuse typed as if it were the answer ────────────────────────────────────────────────────────
const REC = '(?:videos?|vid|film(?:ing)?|record(?:ing)?|camera|cam|mag-?video|mag-?record|makapag-?video|makapag-?record|maka-?video|maka-?record)';
const NO = '(?:can\'?t|can ?not|could ?n\'?t|unable to|not able to|not allowed|hindi|di|bawal|ayoko|ayaw|don\'?t want to|do not want to|won\'?t)';
const BROKEN = '(?:broken|sira|damaged|not working|isn\'?t working|doesn\'?t work|does not work|hindi gumagana|di gumagana|ayaw gumana)';
const RULES: Array<[ExcuseId, RegExp]> = [
   ['camera', new RegExp(`\\b(?:camera|cam|mic|microphone)\\b.{0,20}\\b${BROKEN}\\b|\\b(?:broken|sira)\\b.{0,12}\\b(?:camera|cam|mic|microphone)\\b`)],
   ['not_allowed', /\b(?:bawal|not allowed|not permitted|prohibited|aren'?t allowed|isn'?t allowed)\b.{0,30}\b(?:phones?|cellphones?|cp|camera|videos?|film(?:ing)?|record(?:ing)?)\b|\b(?:phones?|cellphones?|cp|camera|videos?|film(?:ing)?|recording)\b.{0,25}\b(?:bawal|not allowed|not permitted|prohibited|aren'?t allowed|isn'?t allowed)\b/],
   ['sent', /\b(?:already|na ako|na po ako)\b.{0,20}\b(?:sent|send|recorded|made)\b.{0,15}\bvideos?\b|\b(?:nakapag-?send|na-?send|nagsend|nag-?video|nakapag-?video) na\b/],
   ['shy', /^\W*(?:sorry )?(?:i'?m |i am )?(?:too |very |so )?shy\b|\bnahihiya\b|\bshy\b.{0,25}\b(?:camera|videos?|record)\b/],
   ['later', /^\W*(?:later|maybe later|next time|mamaya|bukas|busy|no signal|walang signal|low ?batt?(?:ery)?|no time|wala(?:ng)? (?:akong |pa akong )?(?:oras|time|signal))(?:\s+(?:na|lang|po|pa|ako|now|today|ngayon|na lang)){0,3}\W*$/],
   ['away', /^\W*(?:sorry )?(?:i'?m |i am )?(?:currently )?(?:not at work|wala (?:po )?(?:ako |pa ako )?sa (?:work|trabaho))\b/],
   ['away', new RegExp(`\\b${NO}\\b.{0,24}\\b${REC}\\b`)]
];
/** The excuse in a typed "answer", or null when it reads like an answer. Careful: a wrong hit holds up an honest one. */
export const excuseOf = (text: string): ExcuseId | null => {
   const t = text.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
   return RULES.find(([, re]) => re.test(t))?.[0] ?? null;
};
/** Asked for the real answer this many times; what they send after that goes through (nobody is kept here by our guess). */
export const TYPED_PUSHES = 2;
