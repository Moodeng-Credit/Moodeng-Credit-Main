// Tansan caps + fiesta games: every borrower string, English + Filipino (Taglish), read with
// useLocalization().locale (any locale other than 'fil' gets English). Same per-feature table pattern as
// src/views/baseLessons/strings.ts.
//
// NATIVE CHECK NEEDED: the Taglish is the prototype's DRAFT (N/tansan/strings.tsv) and has not been read by a
// native speaker. Keys marked NEW were added in the app port and were never in the prototype.
//
// Rules (test: src/test/tansanStrings.test.ts): every key has both languages; HARD RULE spec 0 addendum: never
// bet, gamble, jackpot, cashback or "win money"; never "wallet" (say "your Moodeng app"); rivals are characters.

import { isRaiseAmountHidden } from '@/lib/raiseAmountHidden';

export type TansanLang = 'en' | 'fil';

export const TANSAN_STRINGS = {
   missH: { en: '…but you got a cap!', fil: '…pero may tansan ka!' },
   missL: { en: 'There are points under every cap.', fil: 'May points sa ilalim ng bawat tansan.' },
   seeCap: { en: 'See my cap', fil: 'Tingnan ang tansan ko' },
   capH: { en: 'Peel your cap', fil: 'Balatan ang tansan mo' },
   capL: { en: 'Points are hiding under the liner.', fil: 'May nakatagong points sa ilalim.' },
   capHint: { en: 'Drag the liner, or tap it', fil: 'I-drag ang loob, o i-tap' },
   peel: { en: 'Peel it', fil: 'Balatan' },
   got: { en: '+{n} Pandesal', fil: '+{n} Pandesal' },
   gotSmall: { en: 'Nice! They go in your basket.', fil: 'Ayos! Diretso sa basket mo.' },
   gotBig: { en: 'Wow, a big one!', fil: 'Wow, malaki ito!' },
   goldH: { en: 'Golden cap!', fil: 'Gintong tansan!' },
   goldL: { en: '+$1 on your limit is yours to claim.', fil: 'May +$1 sa limit mo. I-claim na.' },
   // raise_amount_hidden (owner, 2026-12-22): the golden cap before the Claim tap, without the dollars.
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hGoldL: { en: 'A limit boost is yours to claim.', fil: 'May dagdag sa limit mo. I-claim na.' },
   goldPrint: { en: 'to claim', fil: 'i-claim' },
   use: { en: 'Use your points', fil: 'Gamitin ang points mo' },
   claim: { en: 'Claim +$1', fil: 'Kunin ang +$1' },
   hClaim: { en: 'Claim', fil: 'Kunin' },
   album: { en: 'Your caps', fil: 'Mga tansan mo' },
   of: { en: '{a} of {b}', fil: '{a} sa {b}' },
   fiSay: { en: 'Fiesta time!', fil: 'Fiesta na!' },
   fiSub: { en: 'Race with your Pandesal.', fil: 'Makipagkarera gamit ang Pandesal mo.' },
   pandesal: { en: 'Pandesal', fil: 'Pandesal' },
   plays: { en: '{n} plays left today', fil: '{n} laro pa ngayong araw' },
   plays1: { en: '1 play left today', fil: '1 laro pa ngayong araw' },
   plays0: { en: 'No more plays today. Come back tomorrow.', fil: 'Wala nang laro ngayong araw. Balik bukas.' },
   gMunch: { en: 'Bamboo Munch', fil: 'Bamboo Munch' },
   gBite: { en: "Moodeng's Big Bite", fil: 'Big Bite ni Moodeng' },
   gTug: { en: 'Tug of War', fil: 'Hilahan ng Lubid' },
   gBangka: { en: 'Bangka Race', fil: 'Karera ng Bangka' },
   gChomp: { en: 'Shark Chomp', fil: 'Shark Chomp' },
   // NEW (Shark Chomp as the fifth game, 2026-12-01; FIL: native check): the tile note, and the house's
   // Pandesal lines after a level (only while the games switch is on).
   free: { en: 'Free to play', fil: 'Libreng laruin' },
   chompGot: { en: '+{n} 🥖', fil: '+{n} 🥖' },
   chompLeft: { en: '{n} more 🥖 from Shark Chomp today', fil: '{n} pang 🥖 mula sa Shark Chomp ngayong araw' },
   chompLeft0: { en: "That's all the 🥖 from Shark Chomp today. Play for fun!", fil: 'Tapos na ang 🥖 mula sa Shark Chomp ngayong araw. Maglaro lang for fun!' },
   soon: { en: 'Soon', fil: 'Malapit na' }, // NEW (the prototype's key had no text)
   play: { en: 'Play {g}', fil: 'Laruin ang {g}' },
   need: { en: '{n} more to play', fil: '{n} pa para makalaro' },
   shortL: { en: 'Peel a cap to get more Pandesal.', fil: 'Magbalat ng tansan para sa dagdag na Pandesal.' },
   rivalsH: { en: "Today's rivals", fil: 'Mga kalaban ngayon' },
   rivPio: { en: 'Slow and steady.', fil: 'Dahan-dahan pero tuloy-tuloy.' },
   rivKiko: { en: 'Keeps up with you.', fil: 'Sumasabay sa iyo.' },
   rivTala: { en: 'Very quick. Hard to beat.', fil: 'Sobrang bilis. Mahirap talunin.' },
   toBakery: { en: 'Take them to the bakery', fil: 'Dalhin sa panaderya' },
   goBakery: { en: 'Go to the bakery', fil: 'Pumunta sa panaderya' },
   waiting: { en: 'Your +$1 is waiting', fil: 'Naghihintay ang +$1 mo' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hWaiting: { en: 'A limit boost is waiting', fil: 'May naghihintay na dagdag sa limit mo' },
   hMunch: { en: 'Tap fast! Every tap is a bite.', fil: 'Bilisan ang tap! Bawat tap, isang kagat.' },
   hBite: { en: 'Slide her under the food', fil: 'I-slide siya sa ilalim ng pagkain' },
   hTug: { en: 'Swipe the rope this way →', fil: 'I-swipe ang lubid pakanan →' },
   hTugTap: { en: 'Tap Pull as fast as you can', fil: 'I-tap ang Hila nang mabilis' },
   aTug: { en: 'Pull', fil: 'Hila' },
   hBangka: { en: 'Left, right, left, right', fil: 'Kaliwa, kanan, kaliwa, kanan' },
   left: { en: 'Left', fil: 'Kaliwa' },
   right: { en: 'Right', fil: 'Kanan' },
   tapver: { en: 'Tap version', fil: 'Tap version' },
   secsLeft: { en: 'Seconds left', fil: 'Natitirang segundo' },
   gogo: { en: 'Go!', fil: 'Go!' },
   time: { en: 'Time!', fil: 'Tapos!' },
   oops: { en: 'Three landed!', fil: 'Tatlo ang nahulog!' },
   you: { en: 'You', fil: 'Ikaw' },
   uBites: { en: 'bites', fil: 'kagat' },
   uPulls: { en: 'pulls', fil: 'hila' },
   uStrokes: { en: 'strokes', fil: 'sagwan' },
   // NEW (fix round): one of each, for "You: 1 bite" (Filipino has no plural: the same word).
   uBite: { en: 'bite', fil: 'kagat' },
   uPull: { en: 'pull', fil: 'hila' },
   uStroke: { en: 'stroke', fil: 'sagwan' },
   soundOn: { en: 'Sound on', fil: 'May tunog' },
   soundOff: { en: 'Sound off', fil: 'Walang tunog' },
   board: { en: "Today's race", fil: 'Karera ngayong araw' },
   boardSub: { en: 'Moodeng and friends', fil: 'Si Moodeng at mga kaibigan' },
   yourBest: { en: 'Your best', fil: 'Best mo' },
   newBest: { en: 'New best!', fil: 'Bagong best!' },
   resH: { en: 'You: {n} {u} · #{p} today', fil: 'Ikaw: {n} {u} · #{p} ngayon' },
   beat: { en: 'Beat #{p} to win {n} more Pandesal', fil: 'Talunin ang #{p} para sa {n} pang Pandesal' },
   first: { en: 'You are #1 today!', fil: '#1 ka ngayong araw!' },
   faster: { en: 'Faster than {n} of 10 players today', fil: 'Mas mabilis kaysa {n} sa 10 player ngayon' },
   sharkWin: { en: 'You pulled the shark out!', fil: 'Nahila mo ang shark!' },
   sharkLose: { en: 'Splash! The shark got away.', fil: 'Splash! Nakawala ang shark.' },
   freshTray: { en: 'First to the bakery boat. Fresh tray!', fil: 'Una sa bangkang panaderya. Bagong luto!' },
   won: { en: 'You won {n} Pandesal', fil: 'Nanalo ka ng {n} Pandesal' },
   tryH: { en: 'Good try', fil: 'Nice try' },
   tryL: { en: 'You still have {n} Pandesal.', fil: 'May {n} Pandesal ka pa.' },
   keep: { en: 'You keep {n} Pandesal for trying.', fil: 'Sa’yo ang {n} Pandesal sa pagsubok.' },
   again: { en: 'Race again', fil: 'Karera ulit' },
   clH: { en: 'Your limit is now ${n}', fil: '${n} na ang limit mo' },
   clSay: { en: 'Yay! Your limit went up.', fil: 'Yehey! Tumaas ang limit mo.' },
   nice: { en: 'Nice!', fil: 'Ayos!' },
   // NEW in the port:
   notSaved: { en: 'We could not save that race. Your Pandesal is safe.', fil: 'Hindi namin na-save ang karerang iyon. Ligtas ang Pandesal mo.' },
   peelFailed: { en: 'We could not open your cap. Try again.', fil: 'Hindi namin nabuksan ang tansan mo. Subukan ulit.' },
   startFailed: { en: 'We could not start the race. Try again.', fil: 'Hindi namin masimulan ang karera. Subukan ulit.' },
   tryAgain: { en: 'Try again', fil: 'Subukan ulit' },
   claimFailed: { en: 'We could not add it yet. Try again.', fil: 'Hindi pa namin ito maidagdag. Subukan ulit.' },
   gotCap: { en: 'You got a cap!', fil: 'May tansan ka!' },
   dailyFull: { en: "That's all the Pandesal for today. Play for fun, come back tomorrow.", fil: 'Tapos na ang Pandesal para ngayong araw. Maglaro lang for fun, balik bukas.' },
   notCounted: { en: 'That race did not count.', fil: 'Hindi nabilang ang karerang iyon.' },
   savedCheck: { en: 'Your race was saved. Your basket is up to date.', fil: 'Na-save ang karera mo. Updated na ang basket mo.' },
   stoppedH: { en: 'That race was stopped.', fil: 'Natigil ang karerang iyon.' },
   cameBack: { en: 'Your {n} Pandesal came back.', fil: 'Bumalik ang {n} Pandesal mo.' },
   payTable: { en: 'Prizes: 1st {a} · 2nd {b} · 3rd {c} · 4th {d}', fil: 'Premyo: Una {a} · Ika-2 {b} · Ika-3 {c} · Ika-4 {d}' },
   saving: { en: 'Saving your race…', fil: 'Sine-save ang karera mo…' },
   backFi: { en: 'Back to the fiesta', fil: 'Balik sa fiesta' },
   noCaps: { en: 'No cap to peel right now. Every spin drops one.', fil: 'Walang tansan na mababalatan ngayon. May tansan sa bawat spin.' },
   gameAria: { en: 'Play area', fil: 'Lugar ng laro' },
   // NEW (games phone fix): how to play, the in-race coach, the finish card, out of plays / short.
   // NATIVE CHECK NEEDED for every Filipino line below.
   howH: { en: 'How to play', fil: 'Paano laruin' },
   howStart: { en: 'Start the race', fil: 'Simulan ang karera' },
   howOk: { en: 'Got it', fil: 'Sige' },
   howMunch1: { en: 'Tap the screen as fast as you can.', fil: 'I-tap ang screen nang pinakamabilis.' },
   howMunch2: { en: 'Every tap is one bite of bamboo.', fil: 'Bawat tap, isang kagat ng kawayan.' },
   howBite1: { en: 'Slide your finger to move Moodeng under the falling food.', fil: 'I-slide ang daliri para ilipat si Moodeng sa ilalim ng nahuhulog na pagkain.' },
   howBite2: { en: 'Skip the chili. If 3 pieces fall, the race ends.', fil: 'Iwasan ang sili. Pag 3 ang nahulog, tapos ang karera.' },
   howTug1: { en: 'Swipe right on the rope, again and again.', fil: 'I-swipe pakanan ang lubid, paulit-ulit.' },
   howTug2: { en: 'Each swipe is one pull. Out-pull the shark!', fil: 'Bawat swipe, isang hila. Lamangan ang shark!' },
   howBangka1: { en: 'Tap Left, then Right, like paddling. Same side twice wobbles the boat.', fil: 'I-tap ang Kaliwa, tapos Kanan, parang nagsasagwan. Pag pareho nang dalawang beses, gegewang ang bangka.' },
   howBangka2: { en: 'The pandesal on the water show how far you have paddled.', fil: 'Ang pandesal sa tubig ang nagpapakita kung gaano kalayo ka na.' },
   coachMunch: { en: 'Tap tap tap!', fil: 'Tap nang tap!' },
   coachBite: { en: 'Slide to catch', fil: 'I-slide para masalo' },
   coachTug: { en: 'Swipe right', fil: 'I-swipe pakanan' },
   coachBangka: { en: 'Left, then Right!', fil: 'Kaliwa, tapos Kanan!' },
   tapIt: { en: 'Tap', fil: 'Tap' },
   finishLine: { en: 'Finish', fil: 'Finish' },
   finPlace: { en: 'You finished #{p}!', fil: 'Ikaw ay #{p}!' },
   outH: { en: "That's your {n} plays for today.", fil: 'Iyan na ang {n} laro mo ngayong araw.' },
   outH1: { en: "That's your play for today.", fil: 'Iyan na ang laro mo ngayong araw.' },
   outL: { en: 'Come back tomorrow for more.', fil: 'Balik bukas para sa dagdag na laro.' },
   outReset: { en: 'New plays at midnight, Manila time (in {h} h {m} min).', fil: 'May bagong laro pagdating ng hatinggabi, oras sa Manila (sa loob ng {h} oras {m} min).' },
   outToday: { en: 'Your races today', fil: 'Mga karera mo ngayon' },
   outVisit: { en: 'Visit the bakery', fil: 'Bisitahin ang panaderya' },
   shortH: { en: 'You need {n} Pandesal to race. You have {m}.', fil: 'Kailangan mo ng {n} Pandesal para makipagkarera. May {m} ka.' },
   shortEarn: { en: 'Get more by paying on time, inviting a friend, or peeling a cap.', fil: 'Makakuha pa sa pagbayad sa tamang oras, pag-imbita ng kaibigan, o pagbalat ng tansan.' }
} as const;

export type TansanKey = keyof typeof TANSAN_STRINGS;

export const tansanLangOf = (locale: string | null | undefined): TansanLang => (locale === 'fil' ? 'fil' : 'en');

/** One string, with {x} filled in. */
export function tansanText(lang: TansanLang, key: TansanKey, vars?: Record<string, string | number>): string {
   let s: string = TANSAN_STRINGS[key][lang];
   if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
   return s;
}

export type TansanT = (key: TansanKey, vars?: Record<string, string | number>) => string;
export const tansanT = (lang: TansanLang): TansanT => (key, vars) => tansanText(lang, key, vars);

/** The print under a golden liner: the dollars, or an arrow while the raise still waits for Claim and amounts are hidden. */
export const goldCapMark = (golden: { amount: number; newLimit: number | null } | null, hideAmount: boolean = isRaiseAmountHidden()): string =>
   hideAmount && golden?.newLimit == null ? '↑' : `+$${golden?.amount ?? 1}`;

export const GAME_TITLE = { munch: 'gMunch', bite: 'gBite', tug: 'gTug', bangka: 'gBangka' } as const;
export const GAME_HINT = { munch: 'hMunch', bite: 'hBite', tug: 'hTug', bangka: 'hBangka' } as const;
export const UNIT_KEY = { bites: 'uBites', pulls: 'uPulls', strokes: 'uStrokes' } as const;
export const UNIT_ONE_KEY = { bites: 'uBite', pulls: 'uPull', strokes: 'uStroke' } as const;

/** Words the borrower must never see (spec 0 addendum + the prototype's list). */
export const BANNED_WORDS = /\b(wallet|loan shark|bet|bets|betting|gamble|gambling|jackpot|casino|cashback|cash back|win money|tier|tiers|limited|odds|taya|sugal)\b/i;
