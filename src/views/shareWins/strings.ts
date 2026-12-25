import type { LocaleCode } from '@/i18n/translations';

// "Share my win" (share_wins switch, migration 20261201120000; spec 6u): EVERY word a win share can carry, in one
// table: the drawn picture's lines, the caption that goes with it, the sheet, the button, alt text, file name.
// Read with useLocalization().locale, in all five languages (the canvas and the tansan page are not translated by
// the DOM bridge, so the words are passed in already translated).
//
// HARD RULE (owner): a share never says or implies that the person borrowed, has a loan, owes or is in debt. No
// money at all (no amounts, no $ or ₱), no loan / repaid / utang / bayad words; it celebrates the streak, Moodeng
// growing, a game, and the fight against illegal OLAs ("illegal OLAs", never a bare "OLA", never "loan shark").
// No gambling words either (bet, gamble, jackpot, cashback, win money, sugal, taya). The brand is "Moodeng" here,
// not "Moodeng Credit". Test: src/test/shareWins.test.ts scans the strings below.
//
// NATIVE CHECK NEEDED: the Filipino (Taglish), Indonesian, Thai and Vietnamese were written by the app team, not by
// native speakers.

export type WinLang = LocaleCode;
export const winLang = (locale?: string | null): WinLang =>
   locale === 'fil' || locale === 'id' || locale === 'th' || locale === 'vi' ? locale : 'en';

export const SHARE_WIN_STRINGS = {
   // the quiet button on the screens
   button: {
      en: 'Share my win 🎉',
      fil: 'I-share ang panalo ko 🎉',
      id: 'Bagikan kemenanganku 🎉',
      th: 'แชร์ความสำเร็จของฉัน 🎉',
      vi: 'Chia sẻ thành tích của mình 🎉'
   },
   // the sheet
   titlePick: {
      en: 'Show us your happy face 🦛',
      fil: 'Ipakita ang saya mo 🦛',
      id: 'Tunjukkan wajah bahagiamu 🦛',
      th: 'ขอดูหน้ายิ้มของคุณหน่อย 🦛',
      vi: 'Cho xem gương mặt vui của bạn 🦛'
   },
   titleReady: {
      en: 'Ready to post 🎉',
      fil: 'Handa nang i-post 🎉',
      id: 'Siap diposting 🎉',
      th: 'พร้อมโพสต์แล้ว 🎉',
      vi: 'Sẵn sàng đăng 🎉'
   },
   imageAlt: {
      en: 'Your win card',
      fil: 'Ang win card mo',
      id: 'Kartu kemenanganmu',
      th: 'การ์ดความสำเร็จของคุณ',
      vi: 'Thẻ thành tích của bạn'
   },
   takeSelfie: {
      en: 'Take a selfie',
      fil: 'Mag-selfie',
      id: 'Ambil selfie',
      th: 'ถ่ายเซลฟี่',
      vi: 'Chụp ảnh selfie'
   },
   share: {
      en: 'Share',
      fil: 'I-share',
      id: 'Bagikan',
      th: 'แชร์',
      vi: 'Chia sẻ'
   },
   making: {
      en: 'Making it…',
      fil: 'Ginagawa…',
      id: 'Sedang dibuat…',
      th: 'กำลังทำ…',
      vi: 'Đang tạo…'
   },
   useMoodeng: {
      en: 'Use my Moodeng instead',
      fil: 'Si Moodeng na lang',
      id: 'Pakai Moodeng-ku saja',
      th: 'ใช้ Moodeng ของฉันแทน',
      vi: 'Dùng Moodeng của mình'
   },
   retake: {
      en: 'Retake selfie',
      fil: 'Ulitin ang selfie',
      id: 'Ulangi selfie',
      th: 'ถ่ายเซลฟี่ใหม่',
      vi: 'Chụp lại ảnh selfie'
   },
   addSelfie: {
      en: 'Add a selfie',
      fil: 'Magdagdag ng selfie',
      id: 'Tambah selfie',
      th: 'เพิ่มเซลฟี่',
      vi: 'Thêm ảnh selfie'
   },
   failed: {
      en: 'Couldn’t make the picture. Try again.',
      fil: 'Hindi nagawa ang picture. Subukan ulit.',
      id: 'Gambar gagal dibuat. Coba lagi.',
      th: 'สร้างรูปไม่สำเร็จ ลองอีกครั้ง',
      vi: 'Không tạo được ảnh. Thử lại.'
   },
   saved: {
      en: 'Picture saved and message copied. Post it with the picture 🦛',
      fil: 'Na-save ang picture at na-copy ang message. I-post kasama ang picture 🦛',
      id: 'Gambar tersimpan dan pesan tersalin. Posting bersama gambarnya 🦛',
      th: 'บันทึกรูปและคัดลอกข้อความแล้ว โพสต์พร้อมรูปได้เลย 🦛',
      vi: 'Đã lưu ảnh và sao chép tin nhắn. Đăng cùng ảnh nhé 🦛'
   },
   photoStays: {
      en: 'Your photo stays on your phone.',
      fil: 'Sa phone mo lang ang photo mo.',
      id: 'Fotomu tetap di HP-mu.',
      th: 'รูปของคุณอยู่ในโทรศัพท์ของคุณเท่านั้น',
      vi: 'Ảnh của bạn chỉ nằm trên điện thoại của bạn.'
   },
   close: {
      en: 'Close',
      fil: 'Isara',
      id: 'Tutup',
      th: 'ปิด',
      vi: 'Đóng'
   },
   // the caption (the invite link goes at the end)
   caption: {
      en: 'Team Moodeng 🦛 vs illegal OLAs. Join me: {link}',
      fil: 'Team Moodeng 🦛 laban sa illegal OLAs. Sali ka: {link}',
      id: 'Tim Moodeng 🦛 vs pinjol ilegal. Ikut yuk: {link}',
      th: 'ทีม Moodeng 🦛 สู้แอปเงินกู้เถื่อน มาร่วมกัน: {link}',
      vi: 'Đội Moodeng 🦛 chống app cho vay bất hợp pháp. Tham gia cùng mình: {link}'
   },
   captionNoLink: {
      en: 'Team Moodeng 🦛 vs illegal OLAs. moodeng.app',
      fil: 'Team Moodeng 🦛 laban sa illegal OLAs. moodeng.app',
      id: 'Tim Moodeng 🦛 vs pinjol ilegal. moodeng.app',
      th: 'ทีม Moodeng 🦛 สู้แอปเงินกู้เถื่อน moodeng.app',
      vi: 'Đội Moodeng 🦛 chống app cho vay bất hợp pháp. moodeng.app'
   },
   // the picture, every moment
   tagline: {
      en: 'Team Moodeng vs illegal OLAs 💪',
      fil: 'Team Moodeng laban sa illegal OLAs 💪',
      id: 'Tim Moodeng vs pinjol ilegal 💪',
      th: 'ทีม Moodeng สู้แอปเงินกู้เถื่อน 💪',
      vi: 'Đội Moodeng chống app cho vay bất hợp pháp 💪'
   },
   site: {
      en: 'moodeng.app',
      fil: 'moodeng.app',
      id: 'moodeng.app',
      th: 'moodeng.app',
      vi: 'moodeng.app'
   },
   // a promise kept (after an on-time payment)
   streakLine1: {
      en: 'PROMISE KEPT 🔥',
      fil: 'TUPAD SA PANGAKO 🔥',
      id: 'JANJI DITEPATI 🔥',
      th: 'รักษาสัญญาแล้ว 🔥',
      vi: 'GIỮ ĐÚNG LỜI HỨA 🔥'
   },
   streakLine2: {
      en: 'TEAM MOODENG 🦛',
      fil: 'TEAM MOODENG 🦛',
      id: 'TIM MOODENG 🦛',
      th: 'ทีม MOODENG 🦛',
      vi: 'ĐỘI MOODENG 🦛'
   },
   streakChip1: {
      en: '🔥 1 PROMISE KEPT',
      fil: '🔥 1 PANGAKONG TINUPAD',
      id: '🔥 1 JANJI DITEPATI',
      th: '🔥 รักษาสัญญา 1 ครั้ง',
      vi: '🔥 ĐÃ GIỮ 1 LỜI HỨA'
   },
   streakChip: {
      en: '🔥 {n} IN A ROW',
      fil: '🔥 {n} SUNOD-SUNOD',
      id: '🔥 {n} KALI BERTURUT-TURUT',
      th: '🔥 {n} ครั้งติดต่อกัน',
      vi: '🔥 {n} LẦN LIÊN TIẾP'
   },
   // Moodeng grew (after a raise is claimed)
   grewLine1: {
      en: 'MY MOODENG GREW 🦛',
      fil: 'LUMAKI ANG MOODENG KO 🦛',
      id: 'MOODENG-KU TUMBUH 🦛',
      th: 'MOODENG ของฉันโตขึ้น 🦛',
      vi: 'MOODENG CỦA MÌNH ĐÃ LỚN 🦛'
   },
   grewLine2: {
      en: 'STRONGER EVERY DAY 💪',
      fil: 'LUMALAKAS ARAW-ARAW 💪',
      id: 'MAKIN KUAT TIAP HARI 💪',
      th: 'แข็งแรงขึ้นทุกวัน 💪',
      vi: 'MẠNH HƠN MỖI NGÀY 💪'
   },
   grewChip: {
      en: '🌱 GROWING STRONG',
      fil: '🌱 PALAKI NANG PALAKI',
      id: '🌱 TUMBUH KUAT',
      th: '🌱 เติบโตแข็งแรง',
      vi: '🌱 LỚN MẠNH'
   },
   // a game round
   gameLine1Top: {
      en: 'FIESTA CHAMP 🏆',
      fil: 'KAMPEON NG PIYESTA 🏆',
      id: 'JUARA FIESTA 🏆',
      th: 'แชมป์งานเฟียสต้า 🏆',
      vi: 'NHÀ VÔ ĐỊCH FIESTA 🏆'
   },
   gameLine1: {
      en: 'FIESTA DAY 🎉',
      fil: 'ARAW NG PIYESTA 🎉',
      id: 'HARI FIESTA 🎉',
      th: 'วันเฟียสต้า 🎉',
      vi: 'NGÀY HỘI FIESTA 🎉'
   },
   place1: {
      en: '🥇 1ST PLACE',
      fil: '🥇 UNANG PUWESTO',
      id: '🥇 JUARA 1',
      th: '🥇 อันดับที่ 1',
      vi: '🥇 HẠNG NHẤT'
   },
   place2: {
      en: '🥈 2ND PLACE',
      fil: '🥈 IKALAWANG PUWESTO',
      id: '🥈 JUARA 2',
      th: '🥈 อันดับที่ 2',
      vi: '🥈 HẠNG NHÌ'
   },
   place3: {
      en: '🥉 3RD PLACE',
      fil: '🥉 IKATLONG PUWESTO',
      id: '🥉 JUARA 3',
      th: '🥉 อันดับที่ 3',
      vi: '🥉 HẠNG BA'
   },
   placeAny: {
      en: '⭐ I RACED TODAY',
      fil: '⭐ NAKIPAGKARERA AKO NGAYON',
      id: '⭐ HARI INI AKU IKUT BALAPAN',
      th: '⭐ วันนี้ฉันลงแข่งแล้ว',
      vi: '⭐ HÔM NAY MÌNH ĐÃ ĐUA'
   },
   // the four games' names on the picture
   game_munch: {
      en: 'BAMBOO MUNCH 🎋',
      fil: 'BAMBOO MUNCH 🎋',
      id: 'BAMBOO MUNCH 🎋',
      th: 'BAMBOO MUNCH 🎋',
      vi: 'BAMBOO MUNCH 🎋'
   },
   game_bite: {
      en: 'MOODENG’S BIG BITE 🌶️',
      fil: 'BIG BITE NI MOODENG 🌶️',
      id: 'BIG BITE MOODENG 🌶️',
      th: 'BIG BITE ของ MOODENG 🌶️',
      vi: 'BIG BITE CỦA MOODENG 🌶️'
   },
   game_tug: {
      en: 'TUG OF WAR 🪢',
      fil: 'HILAHAN NG LUBID 🪢',
      id: 'TARIK TAMBANG 🪢',
      th: 'ชักเย่อ 🪢',
      vi: 'KÉO CO 🪢'
   },
   game_bangka: {
      en: 'BANGKA RACE 🛶',
      fil: 'KARERA NG BANGKA 🛶',
      id: 'BALAP BANGKA 🛶',
      th: 'แข่งเรือ BANGKA 🛶',
      vi: 'ĐUA THUYỀN BANGKA 🛶'
   },
   gameAny: {
      en: 'FIESTA GAMES 🎪',
      fil: 'LARO SA PIYESTA 🎪',
      id: 'GAME FIESTA 🎪',
      th: 'เกมงานเฟียสต้า 🎪',
      vi: 'TRÒ CHƠI FIESTA 🎪'
   }
} as const satisfies Record<string, Record<LocaleCode, string>>;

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
