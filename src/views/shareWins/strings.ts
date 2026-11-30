// "Share my win" (share_wins switch, migration 20261201120000; spec 6u): EVERY word a win share can carry, in one
// table: the drawn picture's lines, the caption that goes with it, the sheet, the button, alt text, file name.
// Read with useLocalization().locale; anything other than 'fil' is English (the canvas and the tansan page are
// not translated by the DOM bridge, so the words are passed in already translated).
//
// HARD RULE (owner): a share never says or implies that the person borrowed, has a loan, owes or is in debt. No
// money at all (no amounts, no $ or ₱), no loan / repaid / utang / bayad words; it celebrates the streak, Moodeng
// growing, a game, and the fight against illegal OLAs ("illegal OLAs", never a bare "OLA", never "loan shark").
// No gambling words either (bet, gamble, jackpot, cashback, win money, sugal, taya). The brand is "Moodeng" here,
// not "Moodeng Credit". Test: src/test/shareWins.test.ts scans every string below in both languages.
//
// NATIVE CHECK NEEDED: the Filipino (Taglish) was written by the app team, not by a native speaker.

export type WinLang = 'en' | 'fil';
export const winLang = (locale?: string | null): WinLang => (locale === 'fil' ? 'fil' : 'en');

export const SHARE_WIN_STRINGS = {
   // the quiet button on the screens
   button: { en: 'Share my win 🎉', fil: 'I-share ang panalo ko 🎉' },
   // the sheet
   titlePick: { en: 'Show us your happy face 🦛', fil: 'Ipakita ang saya mo 🦛' },
   titleReady: { en: 'Ready to post 🎉', fil: 'Handa nang i-post 🎉' },
   imageAlt: { en: 'Your win card', fil: 'Ang win card mo' },
   takeSelfie: { en: 'Take a selfie', fil: 'Mag-selfie' },
   share: { en: 'Share', fil: 'I-share' },
   making: { en: 'Making it…', fil: 'Ginagawa…' },
   useMoodeng: { en: 'Use my Moodeng instead', fil: 'Si Moodeng na lang' },
   retake: { en: 'Retake selfie', fil: 'Ulitin ang selfie' },
   addSelfie: { en: 'Add a selfie', fil: 'Magdagdag ng selfie' },
   failed: { en: 'Couldn’t make the picture. Try again.', fil: 'Hindi nagawa ang picture. Subukan ulit.' },
   saved: {
      en: 'Picture saved and message copied. Post it with the picture 🦛',
      fil: 'Na-save ang picture at na-copy ang message. I-post kasama ang picture 🦛'
   },
   photoStays: { en: 'Your photo stays on your phone.', fil: 'Sa phone mo lang ang photo mo.' },
   close: { en: 'Close', fil: 'Isara' },
   // the caption (the invite link goes at the end)
   caption: { en: 'Team Moodeng 🦛 vs illegal OLAs. Join me: {link}', fil: 'Team Moodeng 🦛 laban sa illegal OLAs. Sali ka: {link}' },
   captionNoLink: { en: 'Team Moodeng 🦛 vs illegal OLAs. moodeng.app', fil: 'Team Moodeng 🦛 laban sa illegal OLAs. moodeng.app' },
   // the picture, every moment
   tagline: { en: 'Team Moodeng vs illegal OLAs 💪', fil: 'Team Moodeng laban sa illegal OLAs 💪' },
   site: { en: 'moodeng.app', fil: 'moodeng.app' },
   // a promise kept (after an on-time payment)
   streakLine1: { en: 'PROMISE KEPT 🔥', fil: 'TUPAD SA PANGAKO 🔥' },
   streakLine2: { en: 'TEAM MOODENG 🦛', fil: 'TEAM MOODENG 🦛' },
   streakChip1: { en: '🔥 1 PROMISE KEPT', fil: '🔥 1 PANGAKONG TINUPAD' },
   streakChip: { en: '🔥 {n} IN A ROW', fil: '🔥 {n} SUNOD-SUNOD' },
   // Moodeng grew (after a raise is claimed)
   grewLine1: { en: 'MY MOODENG GREW 🦛', fil: 'LUMAKI ANG MOODENG KO 🦛' },
   grewLine2: { en: 'STRONGER EVERY DAY 💪', fil: 'LUMALAKAS ARAW-ARAW 💪' },
   grewChip: { en: '🌱 GROWING STRONG', fil: '🌱 PALAKI NANG PALAKI' },
   // a game round
   gameLine1Top: { en: 'FIESTA CHAMP 🏆', fil: 'KAMPEON NG PIYESTA 🏆' },
   gameLine1: { en: 'FIESTA DAY 🎉', fil: 'ARAW NG PIYESTA 🎉' },
   place1: { en: '🥇 1ST PLACE', fil: '🥇 UNANG PUWESTO' },
   place2: { en: '🥈 2ND PLACE', fil: '🥈 IKALAWANG PUWESTO' },
   place3: { en: '🥉 3RD PLACE', fil: '🥉 IKATLONG PUWESTO' },
   placeAny: { en: '⭐ I RACED TODAY', fil: '⭐ NAKIPAGKARERA AKO NGAYON' },
   // the four games' names on the picture
   game_munch: { en: 'BAMBOO MUNCH 🎋', fil: 'BAMBOO MUNCH 🎋' },
   game_bite: { en: 'MOODENG’S BIG BITE 🌶️', fil: 'BIG BITE NI MOODENG 🌶️' },
   game_tug: { en: 'TUG OF WAR 🪢', fil: 'HILAHAN NG LUBID 🪢' },
   game_bangka: { en: 'BANGKA RACE 🛶', fil: 'KARERA NG BANGKA 🛶' },
   gameAny: { en: 'FIESTA GAMES 🎪', fil: 'LARO SA PIYESTA 🎪' }
} as const satisfies Record<string, { en: string; fil: string }>;

export type WinKey = keyof typeof SHARE_WIN_STRINGS;

export const winText = (lang: WinLang, key: WinKey, vars: Record<string, string | number> = {}): string =>
   SHARE_WIN_STRINGS[key][lang].replace(/\{([a-z]+)\}/g, (m, k: string) => (vars[k] === undefined ? m : String(vars[k])));

/**
 * Words a share must never carry (stems, no word boundaries, case-insensitive): debt and loan words in English,
 * Filipino and Indonesian, money, and gambling. "OLA" is only allowed as "illegal OLA(s)" (checked separately).
 */
export const SHARE_BANNED =
   /loan|lend|borrow|repa(y|id)|\bpa(y|id|ying|yment)s?\b|hulog|\bow(e|es|ed|ing)\b|debt|utang|bayad|bayar|hiram|humiram|hutang|pinjam|pautang|interest|credit|due\b|late\b|overdue|cash|money|pera\b|piso|peso|usdc|dollar|\$|₱|bet\b|gambl|jackpot|cashback|win money|sugal|taya\b|5-6|shark loan|loan shark/i;

/** "OLA" appears only as "illegal OLA" / "illegal OLAs". */
export const hasBareOla = (s: string): boolean => /\bOLAs?\b/.test(s.replace(/illegal OLAs?\b/g, ''));

export type ShareMoment =
   { kind: 'streak'; n: number } | { kind: 'grew' } | { kind: 'game'; game: 'munch' | 'bite' | 'tug' | 'bangka' | string; place: number };

/** The picture's words for a moment (shareFightImage FightImageCopy). */
export function winImageCopy(lang: WinLang, m: ShareMoment) {
   const base = { tagline: winText(lang, 'tagline'), site: winText(lang, 'site') };
   if (m.kind === 'streak') {
      const n = Math.max(1, Math.floor(m.n) || 1);
      return {
         ...base,
         line1: winText(lang, 'streakLine1'),
         line2: winText(lang, 'streakLine2'),
         streak: n === 1 ? winText(lang, 'streakChip1') : winText(lang, 'streakChip', { n })
      };
   }
   if (m.kind === 'grew')
      return { ...base, line1: winText(lang, 'grewLine1'), line2: winText(lang, 'grewLine2'), streak: winText(lang, 'grewChip') };
   const gameKey = `game_${m.game}` as WinKey;
   return {
      ...base,
      line1: winText(lang, m.place === 0 ? 'gameLine1Top' : 'gameLine1'),
      line2: winText(lang, gameKey in SHARE_WIN_STRINGS ? gameKey : 'gameAny'),
      streak: winText(lang, m.place === 0 ? 'place1' : m.place === 1 ? 'place2' : m.place === 2 ? 'place3' : 'placeAny')
   };
}

/** The message that goes with the picture: never a loan word; the invite link when they have one. */
export const winCaption = (lang: WinLang, link: string | null): string =>
   link ? winText(lang, 'caption', { link }) : winText(lang, 'captionNoLink');

/** The sheet's words (ShareFightSheet texts). */
export const winSheetTexts = (lang: WinLang) => ({
   titlePick: winText(lang, 'titlePick'),
   titleReady: winText(lang, 'titleReady'),
   imageAlt: winText(lang, 'imageAlt'),
   takeSelfie: winText(lang, 'takeSelfie'),
   share: winText(lang, 'share'),
   making: winText(lang, 'making'),
   useMoodeng: winText(lang, 'useMoodeng'),
   retake: winText(lang, 'retake'),
   addSelfie: winText(lang, 'addSelfie'),
   failed: winText(lang, 'failed'),
   saved: winText(lang, 'saved'),
   photoStays: winText(lang, 'photoStays'),
   close: winText(lang, 'close')
});

export const WIN_FILE_NAME = 'moodeng-win.png';
