// Morning Rush: every borrower string, English + Filipino (Taglish), the same table as src/views/tansan/strings.ts.
// Other languages read the English. "How to play", "Got it" and the sound switch come from that file.
//
// NATIVE CHECK NEEDED: every Filipino line here (2027-01-01).
//
// Rules (test: src/test/rushStrings.test.ts): every key has both languages and the same placeholders, and never a word
// about limits, fees, scores or how anything grows. Few words a step. Moodeng is "she".
import type { Bread } from '@/views/tansan/rush/sim';
import type { TansanLang } from '@/views/tansan/strings';

export const RUSH_STRINGS = {
   name: { en: 'Morning Rush', fil: 'Morning Rush' },
   tile: { en: "Serve Moodeng's customers", fil: 'Pagsilbihan ang mga customer ni Moodeng' },
   isNew: { en: 'New', fil: 'Bago' },
   free: { en: 'Free to play', fil: 'Libreng laruin' },
   tryIt: { en: 'Try Morning Rush', fil: 'Subukan ang Morning Rush' },
   how1: { en: 'Tap the bread your customer wants.', fil: 'I-tap ang tinapay na gusto ng customer mo.' },
   how2: { en: 'Serve everyone before they leave.', fil: 'Pagsilbihan ang lahat bago sila umalis.' },
   // read on the how-to card, before level 1 and behind "How to play": 1 Pandesal for each new star (morning_rush.sql, per_star)
   how3: { en: 'Free to play. Stars give Pandesal.', fil: 'Libre itong laruin. May Pandesal ang mga bituin.' },
   newTwo: { en: 'Two customers now. Serve the one in a hurry first.', fil: 'Dalawa na ang customer. Unahin ang nagmamadali.' },
   newOven: { en: 'Tray empty? Tap it to bake more.', fil: 'Ubos na ang tray? I-tap para magluto ulit.' },
   newShark: { en: 'The shark is hungry. He wants three.', fil: 'Gutom ang shark. Tatlo ang gusto niya.' },
   newThree: { en: 'Three customers at the counter now.', fil: 'Tatlo na ang customer sa counter.' },
   newBread: { en: 'A new bread: {bread}.', fil: 'Bagong tinapay: {bread}.' },
   newChild: { en: 'The little one is in a hurry.', fil: 'Nagmamadali ang bata.' },
   newLola: { en: 'Lola takes her time.', fil: 'Hindi nagmamadali si Lola.' },
   level: { en: 'Level {n}', fil: 'Level {n}' },
   served: { en: 'Served {n} of {m}', fil: 'Nasilbihan: {n} sa {m}' },
   open: { en: 'Open!', fil: 'Bukas na!' },
   closed: { en: 'Closed!', fil: 'Sarado na!' },
   res3: { en: 'Everyone left happy!', fil: 'Masaya silang lahat!' },
   res2: { en: 'Almost everyone!', fil: 'Halos lahat!' },
   res1: { en: 'Level cleared!', fil: 'Tapos ang level!' },
   res0: { en: 'Not yet. Try again?', fil: 'Hindi pa. Subukan ulit?' },
   paid: { en: '+{n} Pandesal', fil: '+{n} Pandesal' },
   owed: { en: '{n} more Pandesal come tomorrow.', fil: 'May {n} pang Pandesal na darating bukas.' },
   collected: { en: '+{n} Pandesal from your stars.', fil: '+{n} Pandesal mula sa mga star mo.' },
   noNew: { en: 'More stars here, more Pandesal.', fil: 'Mas maraming star dito, mas maraming Pandesal.' },
   next: { en: 'Next level', fil: 'Susunod na level' },
   again: { en: 'Play again', fil: 'Laruin ulit' },
   all: { en: 'All levels', fil: 'Lahat ng level' },
   daily: { en: "Today's rush", fil: 'Rush ngayong araw' },
   dailyL: { en: 'One a day. Up to {n} Pandesal.', fil: 'Isa bawat araw. Hanggang {n} Pandesal.' },
   dailyDone: { en: 'Done for today. Come back tomorrow.', fil: 'Tapos na ngayong araw. Balik bukas.' },
   allDone: {
      en: "You cleared every level! Today's rush is new every day.",
      fil: 'Natapos mo ang lahat ng level! Bago ang rush araw-araw.'
   },
   locked: { en: 'Clear level {n} first.', fil: 'Tapusin muna ang level {n}.' },
   saveFailed: {
      en: 'No connection. This level was not saved. Play it again.',
      fil: 'Walang connection. Hindi na-save ang level na ito. Laruin ulit.'
   },
   // the server answered, but did not take the run (the connection was fine, so the line above would be wrong)
   notSaved: { en: 'This level was not saved. Play it again.', fil: 'Hindi na-save ang level na ito. Laruin ulit.' },
   // the same words as the hub's (ht 'failed', 'panBal')
   failed: { en: 'That did not work. Tap again.', fil: 'Hindi gumana. I-tap ulit.' },
   toSpend: { en: 'Pandesal to spend: {n}', fil: 'Pandesal na pang-trade: {n}' },
   // the gifts that cannot be bought (the bakery and "What you can get" say the first line too)
   giftAt: { en: 'A gift at Morning Rush level {n}', fil: 'Regalo sa level {n} ng Morning Rush' },
   giftGot: { en: "A gift for Moodeng's room: the {thing}", fil: 'Regalo para sa kwarto ni Moodeng: ang {thing}' },
   giftSee: { en: 'See her room', fil: 'Tingnan ang kwarto niya' },
   // the two ways in, while today's rush is open to her
   todayReady: { en: "Today's rush is ready", fil: 'Handa na ang rush ngayong araw' },
   todayDone: { en: 'Done for today', fil: 'Tapos na ngayong araw' },
   // read aloud only
   inRow: { en: '{n} in a row', fil: '{n} sunod-sunod' },
   stars: { en: '{n} of 3 stars', fil: '{n} sa 3 star' },
   trayEmpty: { en: '{bread}: empty tray', fil: '{bread}: ubos na' },
   trayBaking: { en: '{bread}: baking', fil: '{bread}: niluluto' }
} as const;

export type RushKey = keyof typeof RUSH_STRINGS;

/** The breads' own names, the same in both languages. */
export const BREAD_NAME: Record<Bread, string> = {
   pandesal: 'pandesal',
   ensaymada: 'ensaymada',
   spanish: 'Spanish bread',
   ube: 'ube cheese pandesal',
   coco: 'pan de coco',
   monay: 'monay'
};
export const breadName = (b: Bread) => BREAD_NAME[b];

export function rushText(lang: TansanLang, key: RushKey, vars?: Record<string, string | number>): string {
   let s: string = RUSH_STRINGS[key][lang === 'fil' ? 'fil' : 'en'];
   if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
   return s;
}
export type RushT = (key: RushKey, vars?: Record<string, string | number>) => string;
export const rushT =
   (lang: TansanLang): RushT =>
   (key, vars) =>
      rushText(lang, key, vars);
