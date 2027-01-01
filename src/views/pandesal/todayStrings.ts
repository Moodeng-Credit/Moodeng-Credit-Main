// "Today with Moodeng" (the daily Pandesal loop, 20261201190000) and the wheel's Pandesal mode: every borrower
// string, English + Filipino (Taglish). NATIVE CHECK NEEDED: every Filipino line here was written in the app port
// (2026-12-01) and has not been read by a native speaker.
// Rules (test: src/test/dailyPandesalLoop.test.tsx): both languages for every key, the same {placeholders}, no
// banned word (bet, gamble, jackpot, cashback, win money, wallet, tier, level...). Every number is a placeholder.
import { fill, type PdlLang } from '@/views/pandesal/strings';

type Pair = { en: string; fil: string };

export const TODAY_STRINGS = {
   title: { en: 'Today with Moodeng', fil: 'Ngayon kasama si Moodeng' },
   streak: { en: '{n}-day streak', fil: '{n} araw na sunod-sunod' },
   streakNext: { en: 'Day {d}: +{a} Pandesal', fil: 'Araw {d}: +{a} Pandesal' },
   spin: { en: 'Spin', fil: 'Spin' },
   spinSub: { en: 'Daily Pandesal spin', fil: 'Pandesal spin ngayong araw' },
   spinTwo: { en: '{n} spins today', fil: '{n} spin ngayong araw' },
   spinExtra: { en: 'Extra spin for paying early', fil: 'Extra spin dahil maaga kang nagbayad' },
   spinGot: { en: '+{n} Pandesal', fil: '+{n} Pandesal' },
   spinFull: { en: 'Full for today', fil: 'Puno na ngayong araw' },
   feed: { en: 'Feed Moodeng', fil: 'Pakainin si Moodeng' },
   feedSub: { en: 'Once a day', fil: 'Isang beses sa isang araw' },
   play: { en: 'Play', fil: 'Maglaro' },
   playLeft: { en: '{n} plays left', fil: '{n} laro pa' },
   playNone: { en: 'No plays left today', fil: 'Wala nang laro ngayong araw' },
   goSpin: { en: 'Spin now', fil: 'I-spin na' },
   goFeed: { en: 'Feed Moodeng', fil: 'Pakainin si Moodeng' },
   goPlay: { en: 'Play a game', fil: 'Maglaro' },
   allDone: { en: 'All done today. See you tomorrow!', fil: 'Tapos na lahat ngayon. Kita tayo bukas!' },
   payFirst: { en: 'Pay first to spin again', fil: 'Magbayad muna para maka-spin ulit' },
   payFirstSub: { en: 'Your streak waits for you.', fil: 'Naghihintay ang streak mo.' },
   payNow: { en: 'Pay now', fil: 'Magbayad na' },
   mission: { en: 'Play {need} days this week: a free lucky try', fil: 'Maglaro ng {need} araw ngayong linggo: libreng lucky try' },
   missionDone: { en: 'Week done! Your lucky try is ready', fil: 'Tapos ang linggo! Handa na ang lucky try mo' },
   missionUsed: { en: 'Lucky try used this week', fil: 'Nagamit na ang lucky try ngayong linggo' },
   missionGo: { en: 'Use my lucky try', fil: 'Gamitin ang lucky try ko' },
   missionWonLimit: { en: '+$1! Your limit is now ${n}.', fil: '+$1! ${n} na ang limit mo.' },
   missionSaved: {
      en: '+$1 is yours! It is saved and lands when it can.',
      fil: "Sa'yo ang +$1! Naka-save ito at papasok kapag puwede na."
   },
   missionWon: { en: '+${a} on your limit! Claim it on your dashboard.', fil: '+${a} sa limit mo! I-claim sa dashboard mo.' },
   // raise_amount_hidden (owner, 2026-12-22): a raise that still waits is said without the dollars.
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hMissionSaved: {
      en: 'A limit boost is yours! It is saved and lands when it can.',
      fil: "Sa'yo ang dagdag sa limit! Naka-save ito at papasok kapag puwede na."
   },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hMissionWon: {
      en: 'A limit boost is waiting! Claim it on your dashboard.',
      fil: 'May naghihintay na dagdag sa limit mo! I-claim sa dashboard mo.'
   },
   missionMiss: {
      en: 'Not this time. Your luck grows when you play.',
      fil: 'Hindi pa ngayon. Lumalakas ang swerte mo kapag naglalaro ka.'
   },
   missionWait: {
      en: 'Your lucky try waits. Try again after your next on-time payment.',
      fil: 'Naghihintay ang lucky try mo. Subukan ulit pagkatapos ng susunod mong on-time na bayad.'
   },
   goalLoan: { en: 'Repay from {from} for a sure +${a}', fil: 'Magbayad simula {from} para sa siguradong +${a}' },
   goalNow: { en: 'Repay by {due} for a sure +${a}', fil: 'Magbayad bago matapos ang {due} para sa siguradong +${a}' },
   // +$1 rule (spec design-plus-one §3): the amount is the server's full_amount and nothing is "sure".
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
   goalLoanGrow: { en: 'Repay from {from} for +${a}', fil: 'Magbayad simula {from} para sa +${a}' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
   goalNowGrow: { en: 'Repay by {due} for +${a}', fil: 'Magbayad bago matapos ang {due} para sa +${a}' },
   // raise_amount_hidden (2026-12-14): the same goals without the dollars.
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
   goalLoanPlain: { en: 'Repay from {from} to grow your limit', fil: 'Magbayad simula {from} para lumaki ang limit mo' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
   goalNowPlain: { en: 'Repay by {due} to grow your limit', fil: 'Magbayad bago matapos ang {due} para lumaki ang limit mo' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
   goalNextPlain: {
      en: 'Your next loan: repay in the second half to grow your limit',
      fil: 'Sa susunod mong loan: magbayad sa second half para lumaki ang limit mo'
   },
   goalDays: { en: 'in {n} days', fil: 'sa loob ng {n} araw' },
   goalDay: { en: 'tomorrow', fil: 'bukas' },
   goalNext: {
      en: 'Your next loan: repay in the second half for +${a}',
      fil: 'Sa susunod mong loan: magbayad sa second half para sa +${a}'
   },
   waited: { en: 'You waited it out! +{n} 🥖', fil: 'Nakapaghintay ka! +{n} 🥖' },
   // the wheel in Pandesal mode
   wTitle: { en: 'Your daily spin!', fil: 'Ang daily spin mo!' },
   wTitleExtra: { en: 'Extra spin for paying early!', fil: 'Extra spin dahil maaga kang nagbayad!' },
   wBody: { en: 'Spin for Pandesal.', fil: 'I-spin para sa Pandesal.' },
   wBodyLimit: { en: 'Spin for Pandesal or +$1 limit.', fil: 'I-spin para sa Pandesal o +$1 limit.' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hwBodyLimit: { en: 'Spin for Pandesal or a limit boost.', fil: 'I-spin para sa Pandesal o dagdag sa limit.' },
   wResult: { en: 'Nice spin!', fil: 'Ang galing!' },
   wPandesal: { en: 'Pandesal', fil: 'Pandesal' },
   wPlay: { en: 'Play a game', fil: 'Maglaro' },
   wBakery: { en: 'Visit the bakery', fil: 'Pumunta sa panaderya' },
   wDone: { en: 'Done', fil: 'Tapos' },
   // The "+$1 limit" slice (20261202110000_daily_spin_limit). Never the odds.
   wLimitSlice: { en: 'limit', fil: 'limit' },
   wLimitWon: { en: 'limit! 🎉', fil: 'limit! 🎉' },
   wLimitPaced: { en: 'You can borrow ${a} more now.', fil: 'Puwede ka nang humiram ng ${a} pa.' },
   wLimitClaim: { en: 'Claim +${a}', fil: 'I-claim ang +${a}' },
   hwLimitClaim: { en: 'Claim', fil: 'I-claim' },
   wLimitClaimed: { en: 'Your limit is now ${a}', fil: 'Ang limit mo ay ${a} na' },
   wLimitWeek: { en: 'More limit spins on {d}', fil: 'May limit spins ulit sa {d}' },
   wLimitRepay: { en: 'Repay a loan on time to unlock limit spins', fil: 'Magbayad ng loan on time para ma-unlock ang limit spins' },
   wLimitTop: { en: 'You are at your top limit', fil: 'Nasa pinakamataas na limit ka na' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-03): fil.
   wLimitUsed: { en: 'Limit spins are used up for now', fil: 'Ubos na ang limit spins sa ngayon' },
   spinGotLimit: { en: '+${a} limit', fil: '+${a} limit' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hSpinGotLimit: { en: 'Limit boost', fil: 'Dagdag sa limit' },
   // "This week" (2027-01-02): seven day marks, the nearest reward, the list. NEEDS A NATIVE SPEAKER CHECK (this block)
   weekT: { en: 'This week', fil: 'Ngayong linggo' },
   /** Monday to Sunday, one letter each, in this order */
   weekLetters: { en: 'M T W T F S S', fil: 'L M M H B S L' },
   weekToday: { en: 'Today', fil: 'Ngayon' },
   weekAll: { en: 'See all rewards', fil: 'Tingnan lahat ng gantimpala' },
   nearLuck: { en: '{n} more days this week: better luck on your spin', fil: '{n} araw pa ngayong linggo: mas swerte ang spin mo' },
   nearLuck1: { en: '1 more day this week: better luck on your spin', fil: '1 araw pa ngayong linggo: mas swerte ang spin mo' },
   nearTry: { en: '{n} more days this week: a free lucky try', fil: '{n} araw pa ngayong linggo: libreng lucky try' },
   nearTry1: { en: '1 more day this week: a free lucky try', fil: '1 araw pa ngayong linggo: libreng lucky try' },
   nearFeed: { en: 'Feed her {n} more days: {a} Pandesal', fil: 'Pakainin siya nang {n} araw pa: {a} Pandesal' },
   nearFeed1: { en: 'Feed her 1 more day: {a} Pandesal', fil: 'Pakainin siya nang 1 araw pa: {a} Pandesal' },
   /** NEW words of the port, in the same shape (the rule's own line "Day 3: +3 Pandesal" reads as a weekday next to the marks) */
   nearBack: { en: '{n} more days in a row: {a} Pandesal', fil: '{n} araw pa na sunod-sunod: {a} Pandesal' },
   nearBack1: { en: '1 more day in a row: {a} Pandesal', fil: '1 araw pa na sunod-sunod: {a} Pandesal' },
   failed: { en: 'That did not work. Tap again.', fil: 'Hindi gumana. I-tap ulit.' },
   busy: { en: 'One moment…', fil: 'Sandali lang…' }
} satisfies Record<string, Pair>;

export type TodayKey = keyof typeof TODAY_STRINGS;

export const tt = (lang: PdlLang, key: TodayKey, v?: Record<string, string | number>) => fill(TODAY_STRINGS[key][lang], v);
