import type { LocaleCode } from '@/i18n/translations';

type InviteWords = { pitch: string; signUp: string; typeCode: string; myCode: string };

/**
 * What an invite says, per language. English and Filipino readers both send the Taglish one, as before; the others
 * get the same words in their own language, because that is what their friends read.
 */
const TAGLISH: InviteWords = {
   pitch: 'Uy! Try mo Moodeng Credit 🦛 maliit na loan, mababa interest, hindi illegal OLA, walang 5-6 😤',
   signUp: 'Sign up dito:',
   typeCode: 'O i-type ang code ko:',
   myCode: 'Code ko:'
};
const INVITE: Record<LocaleCode, InviteWords> = {
   en: TAGLISH,
   fil: TAGLISH,
   id: {
      pitch: 'Hai! Coba Moodeng Credit 🦛 pinjaman kecil, bunga rendah, bukan pinjol ilegal, bukan rentenir 😤',
      signUp: 'Daftar di sini:',
      typeCode: 'Atau ketik kodeku:',
      myCode: 'Kodeku:'
   },
   th: {
      pitch: 'ลอง Moodeng Credit ดูสิ! 🦛 เงินกู้ก้อนเล็ก ดอกเบี้ยต่ำ ไม่ใช่แอปเงินกู้เถื่อน ไม่ใช่เงินกู้นอกระบบ 😤',
      signUp: 'สมัครที่นี่:',
      typeCode: 'หรือพิมพ์โค้ดของฉัน:',
      myCode: 'โค้ดของฉัน:'
   },
   vi: {
      pitch: 'Này! Thử Moodeng Credit đi 🦛 khoản vay nhỏ, lãi thấp, không phải app cho vay bất hợp pháp, không phải cho vay nặng lãi 😤',
      signUp: 'Đăng ký tại đây:',
      typeCode: 'Hoặc nhập mã của mình:',
      myCode: 'Mã của mình:'
   }
};

/** The message friends get, with the link and the code (personal codes don't autocomplete, so it's spelled out). */
export const inviteMessage = (code: string, link: string, locale: LocaleCode = 'fil') => {
   const words = INVITE[locale] ?? TAGLISH;
   return `${words.pitch}\n\n${words.signUp} ${link}\n${words.typeCode} ${code}\n\nRide the hippo, fight the sharks! 🦈`;
};

/** The one-line version, for apps that add the link themselves. */
export const inviteShareLine = (code: string, locale: LocaleCode = 'fil') => {
   const words = INVITE[locale] ?? TAGLISH;
   return `${words.pitch} ${words.myCode} ${code}`;
};
