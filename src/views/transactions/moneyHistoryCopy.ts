import type { LocaleCode } from '@/i18n/translations';
import type { MoneyLabel } from '@/lib/moneyHistory';

// Borrower words for "Money in and out". Few and plain; never the word "wallet" (house rule; tested).
// Filipino, Indonesian, Thai, Vietnamese: MARKED FOR NATIVE CHECK (written by the team's assistant, not yet read by a
// native speaker).

export type MoneyLang = LocaleCode;

export interface MoneyCopy {
   tabLoans: string;
   tabMoney: string;
   intro: string;
   moneyIn: string;
   moneyOut: string;
   label: (l: MoneyLabel) => string;
   basescan: string;
   loading: string;
   error: string;
   retry: string;
   empty: string;
   noAccount: string;
   older: string;
   loadingOlder: string;
   timeNote: string;
   notHere: string;
   checking: string;
   found: (amount: string, network: string) => string;
   foundTail: string;
   none: string;
   unknown: string;
   messenger: string;
}

export const MONEY_COPY: Record<MoneyLang, MoneyCopy> = {
   en: {
      tabLoans: 'Loans',
      tabMoney: 'Money in and out',
      intro: 'Every dollar in and out of your Moodeng account.',
      moneyIn: 'Money in',
      moneyOut: 'Money out',
      label: (l) => {
         switch (l.kind) {
            case 'loan':
               return 'Loan from a lender';
            case 'repay':
               return 'Loan payment';
            case 'interest':
               return 'Interest given back';
            case 'deposit':
               return 'Money you added';
            case 'cashout':
               return `Cash-out to ${l.name}`;
            case 'exchange':
               return `Sent to ${l.name}`;
            default:
               return 'Another account';
         }
      },
      basescan: 'View on Basescan',
      loading: 'Loading…',
      error: "Can't load this right now.",
      retry: 'Try again',
      empty: 'No money in or out in the last 90 days.',
      noAccount: 'Your Moodeng account is not set up yet.',
      older: 'Show older',
      loadingOlder: 'Loading…',
      timeNote: 'Times are Manila time.',
      notHere: "I sent money and it's not here",
      checking: 'Checking other networks…',
      found: (amount, network) => `We see ${amount} arrived on ${network}, not Base.`,
      foundTail: "Moodeng only uses Base. Message us and we'll help.",
      none: "We don't see it on other networks either. Check the address you sent to, then message us.",
      unknown: "We couldn't check other networks right now. Message us and we'll help.",
      messenger: 'Message us'
   },
   fil: {
      tabLoans: 'Mga loan',
      tabMoney: 'Pasok at labas ng pera',
      intro: 'Lahat ng perang pumasok at lumabas sa Moodeng account mo.',
      moneyIn: 'Pumasok',
      moneyOut: 'Lumabas',
      label: (l) => {
         switch (l.kind) {
            case 'loan':
               return 'Loan mula sa lender';
            case 'repay':
               return 'Bayad sa loan';
            case 'interest':
               return 'Ibinalik na interest';
            case 'deposit':
               return 'Perang idinagdag mo';
            case 'cashout':
               return `Cash-out sa ${l.name}`;
            case 'exchange':
               return `Ipinadala sa ${l.name}`;
            default:
               return 'Ibang account';
         }
      },
      basescan: 'Tingnan sa Basescan',
      loading: 'Naglo-load…',
      error: 'Hindi ma-load ngayon.',
      retry: 'Subukan ulit',
      empty: 'Walang pumasok o lumabas na pera sa nakaraang 90 araw.',
      noAccount: 'Hindi pa naka-set up ang Moodeng account mo.',
      older: 'Ipakita ang mas luma',
      loadingOlder: 'Naglo-load…',
      timeNote: 'Oras sa Manila.',
      notHere: 'Nagpadala ako ng pera pero wala dito',
      checking: 'Chine-check ang ibang network…',
      found: (amount, network) => `Nakita naming dumating ang ${amount} sa ${network}, hindi sa Base.`,
      foundTail: 'Base lang ang gamit ng Moodeng. Mag-message sa amin at tutulungan ka namin.',
      none: 'Wala rin kaming nakita sa ibang network. I-check ang address na pinadalhan mo, tapos mag-message sa amin.',
      unknown: 'Hindi namin ma-check ang ibang network ngayon. Mag-message sa amin at tutulungan ka namin.',
      messenger: 'Mag-message sa amin'
   },
   id: {
      tabLoans: 'Pinjaman',
      tabMoney: 'Uang masuk & keluar',
      intro: 'Semua uang yang masuk dan keluar dari akun Moodeng kamu.',
      moneyIn: 'Uang masuk',
      moneyOut: 'Uang keluar',
      label: (l) => {
         switch (l.kind) {
            case 'loan':
               return 'Pinjaman dari lender';
            case 'repay':
               return 'Pembayaran pinjaman';
            case 'interest':
               return 'Bunga yang dikembalikan';
            case 'deposit':
               return 'Uang yang kamu tambahkan';
            case 'cashout':
               return `Pencairan ke ${l.name}`;
            case 'exchange':
               return `Dikirim ke ${l.name}`;
            default:
               return 'Akun lain';
         }
      },
      basescan: 'Lihat di Basescan',
      loading: 'Memuat…',
      error: 'Belum bisa dimuat sekarang.',
      retry: 'Coba lagi',
      empty: 'Tidak ada uang masuk atau keluar dalam 90 hari terakhir.',
      noAccount: 'Akun Moodeng kamu belum disiapkan.',
      older: 'Tampilkan yang lebih lama',
      loadingOlder: 'Memuat…',
      timeNote: 'Waktu Manila.',
      notHere: 'Aku sudah kirim uang, tapi tidak ada di sini',
      checking: 'Mengecek jaringan lain…',
      found: (amount, network) => `Kami melihat ${amount} masuk di ${network}, bukan di Base.`,
      foundTail: 'Moodeng hanya memakai Base. Kirim pesan ke kami, nanti kami bantu.',
      none: 'Di jaringan lain juga tidak ada. Cek alamat tujuan kirimanmu, lalu kirim pesan ke kami.',
      unknown: 'Kami belum bisa mengecek jaringan lain sekarang. Kirim pesan ke kami, nanti kami bantu.',
      messenger: 'Kirim pesan'
   },
   th: {
      tabLoans: 'เงินกู้',
      tabMoney: 'เงินเข้าและออก',
      intro: 'ทุกดอลลาร์ที่เข้าและออกจากบัญชี Moodeng ของคุณ',
      moneyIn: 'เงินเข้า',
      moneyOut: 'เงินออก',
      label: (l) => {
         switch (l.kind) {
            case 'loan':
               return 'เงินกู้จากผู้ให้กู้';
            case 'repay':
               return 'ชำระคืนเงินกู้';
            case 'interest':
               return 'ดอกเบี้ยที่ได้คืน';
            case 'deposit':
               return 'เงินที่คุณเติม';
            case 'cashout':
               return `ถอนเงินไปที่ ${l.name}`;
            case 'exchange':
               return `ส่งไปที่ ${l.name}`;
            default:
               return 'บัญชีอื่น';
         }
      },
      basescan: 'ดูบน Basescan',
      loading: 'กำลังโหลด…',
      error: 'โหลดไม่ได้ในตอนนี้',
      retry: 'ลองอีกครั้ง',
      empty: 'ไม่มีเงินเข้าหรือออกใน 90 วันที่ผ่านมา',
      noAccount: 'บัญชี Moodeng ของคุณยังไม่ได้ตั้งค่า',
      older: 'ดูรายการเก่ากว่านี้',
      loadingOlder: 'กำลังโหลด…',
      timeNote: 'เวลาที่แสดงเป็นเวลามะนิลา',
      notHere: 'ฉันส่งเงินแล้วแต่ไม่เห็นที่นี่',
      checking: 'กำลังตรวจสอบเครือข่ายอื่น…',
      found: (amount, network) => `เราเห็น ${amount} เข้าที่ ${network} ไม่ใช่ Base`,
      foundTail: 'Moodeng ใช้เฉพาะ Base ส่งข้อความหาเรา แล้วเราจะช่วย',
      none: 'เราไม่เห็นในเครือข่ายอื่นเช่นกัน ตรวจสอบที่อยู่ที่คุณส่งไป แล้วส่งข้อความหาเรา',
      unknown: 'ตอนนี้เราตรวจสอบเครือข่ายอื่นไม่ได้ ส่งข้อความหาเรา แล้วเราจะช่วย',
      messenger: 'ส่งข้อความหาเรา'
   },
   vi: {
      tabLoans: 'Khoản vay',
      tabMoney: 'Tiền vào và ra',
      intro: 'Mọi khoản tiền vào và ra tài khoản Moodeng của bạn.',
      moneyIn: 'Tiền vào',
      moneyOut: 'Tiền ra',
      label: (l) => {
         switch (l.kind) {
            case 'loan':
               return 'Khoản vay từ người cho vay';
            case 'repay':
               return 'Trả khoản vay';
            case 'interest':
               return 'Tiền lãi được trả lại';
            case 'deposit':
               return 'Tiền bạn đã nạp';
            case 'cashout':
               return `Rút tiền về ${l.name}`;
            case 'exchange':
               return `Đã gửi đến ${l.name}`;
            default:
               return 'Tài khoản khác';
         }
      },
      basescan: 'Xem trên Basescan',
      loading: 'Đang tải…',
      error: 'Hiện chưa tải được.',
      retry: 'Thử lại',
      empty: 'Không có tiền vào hoặc ra trong 90 ngày qua.',
      noAccount: 'Tài khoản Moodeng của bạn chưa được thiết lập.',
      older: 'Xem cũ hơn',
      loadingOlder: 'Đang tải…',
      timeNote: 'Giờ hiển thị là giờ Manila.',
      notHere: 'Tôi đã gửi tiền nhưng không thấy ở đây',
      checking: 'Đang kiểm tra các mạng khác…',
      found: (amount, network) => `Chúng tôi thấy ${amount} đã đến trên ${network}, không phải Base.`,
      foundTail: 'Moodeng chỉ dùng Base. Nhắn cho chúng tôi, chúng tôi sẽ giúp.',
      none: 'Chúng tôi cũng không thấy trên các mạng khác. Kiểm tra lại địa chỉ bạn đã gửi đến, rồi nhắn cho chúng tôi.',
      unknown: 'Hiện chúng tôi chưa kiểm tra được các mạng khác. Nhắn cho chúng tôi, chúng tôi sẽ giúp.',
      messenger: 'Nhắn cho chúng tôi'
   }
};

export const moneyLang = (locale: LocaleCode | null | undefined): MoneyLang => locale ?? 'en';
