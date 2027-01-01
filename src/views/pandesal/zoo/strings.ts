// The zoo gift: every string, English + Filipino (the owner's own words, 2027-01-01). Same rules as strings.ts: no number or
// amount is written into a sentence. Never the zoo's name, never how many gifts there are in all.
import { fill, type PdlLang } from '@/views/pandesal/strings';

type Pair = { en: string; fil: string };

export const ZOO_STRINGS = {
   line: {
      en: '{n} of {every} on-time payments in a row. At {every}, your Moodeng feeds the real Moo Deng.',
      fil: '{n} sa {every} bayad on time na sunod-sunod. Sa {every}, pakakainin ng Moodeng mo ang totoong Moo Deng.'
   },
   title: { en: 'Your Moodeng fed the real Moo Deng!', fil: 'Pinakain ng Moodeng mo ang totoong Moo Deng!' },
   owed: {
      en: "You paid on time {every} times in a row. So we are giving ${usd} {whose} to the zoo in Thailand where the real Moo Deng lives. It pays for the animals' food.",
      fil: 'Nakabayad ka on time nang {every} beses na sunod-sunod. Kaya magbibigay kami ng ${usd} {whose} sa zoo sa Thailand kung saan nakatira ang totoong Moo Deng. Para ito sa pagkain ng mga hayop.'
   },
   sent: {
      en: "You paid on time {every} times in a row. We gave ${usd} {whose} to the zoo in Thailand where the real Moo Deng lives. It pays for the animals' food.",
      fil: 'Nakabayad ka on time nang {every} beses na sunod-sunod. Nagbigay kami ng ${usd} {whose} sa zoo sa Thailand kung saan nakatira ang totoong Moo Deng. Para ito sa pagkain ng mga hayop.'
   },
   named: { en: "in {name}'s name", fil: 'sa ngalan ni {name}' },
   unnamed: { en: "in your Moodeng's name", fil: 'sa ngalan ng Moodeng mo' },
   thanks: { en: 'Thank you, Moodeng', fil: 'Salamat, Moodeng' },
   share: { en: 'Share', fil: 'I-share' },
   caption: {
      en: 'My Moodeng fed the real Moo Deng. I build my credit with Moodeng Credit. {link}',
      fil: 'Pinakain ng Moodeng ko ang totoong Moo Deng. Nagbubuo ako ng credit sa Moodeng Credit. {link}'
   }
} satisfies Record<string, Pair>;

export const zt = (lang: PdlLang, key: keyof typeof ZOO_STRINGS, v?: Record<string, string | number>) => fill(ZOO_STRINGS[key][lang], v);
