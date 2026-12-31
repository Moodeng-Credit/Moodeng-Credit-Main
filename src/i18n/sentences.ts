import { type LocaleCode, resolveLocaleCode } from '@/i18n/translations';

// Whole sentences that wrap a number or a name. Split into fragments they can't be translated in the
// right word order, so each locale words the full sentence here. Components render them through
// SentenceLabels.tsx; plain helpers read the current language from <html lang>.

interface Sentences {
   uniqueLenders: (count: number) => string;
   // Under the loan reason: what is missing (alone, and as the answer to a tap on the button), and what still fits.
   lettersMissing: (count: number) => string;
   lettersMissingEnglish: (count: number) => string;
   lettersLeft: (count: number) => string;
   moreCharacters: (count: number) => string;
   fundLoanTitle: (name: string) => string;
   fundedLoanBody: (name: string) => string;
   transferAddress: (exchange: string) => string;
   quizRestartConfirm: string;
   // The word before the borrower's name on a request card ("by Maria"). Its own entry: the page-wide "by"
   // means "no later than" (the delete sheet's due date), which read wrongly here in Bahasa, Thai and Vietnamese.
   requestBy: string;
   lenderSpread: (name: string) => string;
   emailConfirmed: (email: string) => string;
}

export const SENTENCES: Record<LocaleCode, Sentences> = {
   en: {
      uniqueLenders: (count) => `${count} Unique ${count === 1 ? 'Lender' : 'Lenders'}`,
      lettersMissing: (count) => `${count} more letter${count === 1 ? '' : 's'}`,
      lettersMissingEnglish: (count) => `${count} more letter${count === 1 ? '' : 's'}, in English.`,
      lettersLeft: (count) => `${count} letter${count === 1 ? '' : 's'} left`,
      moreCharacters: (count) => `${count} more character${count === 1 ? '' : 's'}`,
      fundLoanTitle: (name) => `Fund ${name}’s loan`,
      fundedLoanBody: (name) => `You funded ${name}’s loan. If they repay, the repayment is automatically sent to your wallet.`,
      transferAddress: (exchange) => `Your ${exchange} transfer address`,
      quizRestartConfirm: 'Switching reward type will restart the quiz from question 1. Continue?',
      requestBy: 'by',
      lenderSpread: (name) => `Shows how ${name}'s funded loan history is spread across moo-lenders.`,
      emailConfirmed: (email) => `${email} is now on your account.`
   },
   fil: {
      uniqueLenders: (count) => `${count} magkakaibang lender`,
      lettersMissing: (count) => `${count} letra pa`, // FIL: native check
      lettersMissingEnglish: (count) => `${count} letra pa, sa English.`, // FIL: native check
      lettersLeft: (count) => `${count} letra na lang`, // FIL: native check
      moreCharacters: (count) => `${count} character pa`,
      fundLoanTitle: (name) => `Pondohan ang loan ni ${name}`,
      fundedLoanBody: (name) => `Pinondohan mo ang loan ni ${name}. Kung magbabayad siya, awtomatikong ipapadala ang bayad sa wallet mo.`,
      transferAddress: (exchange) => `Ang ${exchange} transfer address mo`,
      quizRestartConfirm: 'Kapag pinalitan mo ang uri ng reward, magsisimula ulit ang quiz sa unang tanong. Ituloy?',
      requestBy: 'ni',
      lenderSpread: (name) => `Ipinapakita kung paano nahahati sa mga moo-lender ang funded loan history ni ${name}.`,
      emailConfirmed: (email) => `Naka-link na ang ${email} sa account mo.`
   },
   id: {
      uniqueLenders: (count) => `${count} pemberi pinjaman berbeda`,
      lettersMissing: (count) => `${count} huruf lagi`,
      lettersMissingEnglish: (count) => `${count} huruf lagi, dalam bahasa Inggris.`,
      lettersLeft: (count) => `Sisa ${count} huruf`,
      moreCharacters: (count) => `${count} karakter lagi`,
      fundLoanTitle: (name) => `Danai pinjaman ${name}`,
      fundedLoanBody: (name) => `Kamu telah mendanai pinjaman ${name}. Jika dia membayar, pembayarannya otomatis dikirim ke dompetmu.`,
      transferAddress: (exchange) => `Alamat transfer ${exchange} kamu`,
      quizRestartConfirm: 'Mengganti jenis hadiah akan memulai ulang kuis dari pertanyaan pertama. Lanjutkan?',
      requestBy: 'oleh',
      lenderSpread: (name) => `Menunjukkan bagaimana riwayat pinjaman ${name} yang didanai tersebar di antara para moo-lender.`,
      emailConfirmed: (email) => `${email} sekarang terhubung ke akunmu.`
   },
   th: {
      uniqueLenders: (count) => `ผู้ให้กู้ที่ไม่ซ้ำกัน ${count} ราย`,
      lettersMissing: (count) => `อีก ${count} ตัวอักษร`,
      lettersMissingEnglish: (count) => `อีก ${count} ตัวอักษร เป็นภาษาอังกฤษ`,
      lettersLeft: (count) => `เหลืออีก ${count} ตัวอักษร`,
      moreCharacters: (count) => `อีก ${count} ตัวอักษร`,
      fundLoanTitle: (name) => `ปล่อยกู้ให้ ${name}`,
      fundedLoanBody: (name) => `คุณได้ปล่อยกู้ให้ ${name} แล้ว หากผู้ยืมชำระคืน เงินจะถูกส่งเข้ากระเป๋าเงินของคุณโดยอัตโนมัติ`,
      transferAddress: (exchange) => `ที่อยู่สำหรับโอนของ ${exchange}`,
      quizRestartConfirm: 'การเปลี่ยนประเภทรางวัลจะเริ่มแบบทดสอบใหม่ตั้งแต่ข้อแรก ต้องการดำเนินการต่อไหม?',
      requestBy: 'โดย',
      lenderSpread: (name) => `แสดงว่าประวัติเงินกู้ที่ได้รับการปล่อยกู้ของ ${name} กระจายไปยัง Moo-lender แต่ละรายอย่างไร`,
      emailConfirmed: (email) => `เพิ่ม ${email} ในบัญชีของคุณแล้ว`
   },
   vi: {
      uniqueLenders: (count) => `${count} người cho vay khác nhau`,
      lettersMissing: (count) => `Còn thiếu ${count} ký tự`,
      lettersMissingEnglish: (count) => `Còn thiếu ${count} ký tự, bằng tiếng Anh.`,
      lettersLeft: (count) => `Còn chỗ cho ${count} ký tự`,
      moreCharacters: (count) => `Còn ${count} ký tự nữa`,
      fundLoanTitle: (name) => `Cấp vốn cho khoản vay của ${name}`,
      fundedLoanBody: (name) => `Bạn đã cấp vốn cho khoản vay của ${name}. Nếu người vay trả nợ, tiền sẽ tự động được gửi vào ví của bạn.`,
      transferAddress: (exchange) => `Địa chỉ chuyển tiền ${exchange} của bạn`,
      quizRestartConfirm: 'Đổi loại phần thưởng sẽ bắt đầu lại bài kiểm tra từ câu 1. Tiếp tục?',
      requestBy: 'của',
      lenderSpread: (name) => `Cho thấy lịch sử vay được cấp vốn của ${name} được phân bổ thế nào giữa các moo-lender.`,
      emailConfirmed: (email) => `${email} đã được thêm vào tài khoản của bạn.`
   }
};

/** Sentences for the language the app is showing, for event handlers and helpers outside React. */
export function currentSentences(): Sentences {
   const locale = typeof document === 'undefined' ? null : resolveLocaleCode(document.documentElement.lang);
   return SENTENCES[locale ?? 'en'];
}
