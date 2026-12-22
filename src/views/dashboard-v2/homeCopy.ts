import type { LocaleCode } from '@/i18n';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';

// The borrower home's own words (design "credit line dial", 2026-12-22). Whole sentences per language, because the page
// translator can't match text built from a number, a date or a name. No line here says how much the limit can grow.

export type HomeCopy = {
   available: string;
   limit: string;
   nothingToPay: string;
   /** Their loan was paid to someone who pretended to be us (src/lib/paidScammerHold.ts). */
   paidToScammer: { title: string; body: string };
   requestLoan: string;
   onHold: string;
   payToBorrowAgain: string;
   noLimitYet: string;
   getVerified: string;
   nextPayment: string;
   payNow: string;
   payBy: string;
   pay: (amount: string) => string;
   dueIn: (days: number) => string;
   dueToday: string;
   overdue: (days: number) => string;
   lentBy: (name: string) => string;
   addToCalendar: string;
   /** The one quiet limit line: inside the days that count, before them, or with no dates known. */
   limitLine: { window: (days: string) => string; now: string; onTime: string };
   proofUntil: (date: string) => string;
   proofLink: string;
   more: string;
   allMilestones: string;
   onTimePay: (reward: string) => string;
   myLoans: string;
   active: (amount: string) => string;
   pending: (amount: string) => string;
   repaid: (amount: string) => string;
   defaulted: (amount: string) => string;
   myInsights: string;
   close: string;
   liveFor: (days: number) => string;
   aboutLimit: string;
   meter: (available: string, limit: string) => string;
   meterHold: string;
};

const HOME_COPY: Record<LocaleCode, HomeCopy> = {
   en: {
      available: 'Available',
      limit: 'Limit',
      nothingToPay: 'Nothing to pay',
      paidToScammer: {
         title: "You don't have to pay this loan",
         body: "We know someone tricked you and took your payment. We won't ask you to pay it again."
      },
      requestLoan: 'Request a loan',
      onHold: 'On hold',
      payToBorrowAgain: 'Pay to borrow again',
      noLimitYet: 'No limit yet',
      getVerified: 'Get verified',
      nextPayment: 'Next payment',
      payNow: 'Pay now',
      payBy: 'Pay by',
      pay: (amount) => `Pay ${amount}`,
      dueIn: (days) => `Due in ${days} ${days === 1 ? 'day' : 'days'}`,
      dueToday: 'Due today',
      overdue: (days) => `Overdue ${days} ${days === 1 ? 'day' : 'days'}`,
      lentBy: (name) => `Lent by ${name}`,
      addToCalendar: 'Add to calendar',
      limitLine: {
         window: (days) => `Pay ${days} and your limit will probably be higher.`,
         now: 'Pay now and your limit will probably be higher.',
         onTime: 'Pay on time and your limit will probably be higher.'
      },
      proofUntil: (date) => `Your income proof counts until ${date}.`,
      proofLink: 'Send new proof',
      more: 'More',
      allMilestones: 'All milestones',
      onTimePay: (reward) => `On-time pay → ${reward}`,
      myLoans: 'My loans',
      active: (amount) => `Active ${amount}`,
      pending: (amount) => `Pending ${amount}`,
      repaid: (amount) => `Repaid ${amount}`,
      defaulted: (amount) => `Defaulted ${amount}`,
      myInsights: 'My insights',
      close: 'Close',
      liveFor: (days) => `Live for ${days} ${days === 1 ? 'day' : 'days'}`,
      aboutLimit: 'About your limit',
      meter: (available, limit) => `${available} available of your ${limit} limit`,
      meterHold: 'On hold. Pay your late loan to borrow again.'
   },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   fil: {
      available: 'Puwedeng hiramin',
      limit: 'Limit',
      nothingToPay: 'Walang babayaran',
      paidToScammer: {
         title: 'Hindi mo kailangang bayaran ang loan na ito',
         body: 'Alam naming may nanloko sa iyo at kumuha ng bayad mo. Hindi ka na namin sisingilin ulit para dito.'
      },
      requestLoan: 'Mag-request ng loan',
      onHold: 'Naka-hold',
      payToBorrowAgain: 'Magbayad para makahiram ulit',
      noLimitYet: 'Wala pang limit',
      getVerified: 'Magpa-verify',
      nextPayment: 'Susunod na bayad',
      payNow: 'Bayaran na ngayon',
      payBy: 'Hanggang',
      pay: (amount) => `Magbayad ng ${amount}`,
      dueIn: (days) => `Due sa ${days} araw`,
      dueToday: 'Due ngayong araw',
      overdue: (days) => `Late nang ${days} araw`,
      lentBy: (name) => `Pinahiram ni ${name}`,
      addToCalendar: 'Idagdag sa calendar',
      limitLine: {
         window: (days) => `Magbayad sa ${days}, malamang tataas ang limit mo.`,
         now: 'Magbayad ngayon, malamang tataas ang limit mo.',
         onTime: 'Magbayad sa oras, malamang tataas ang limit mo.'
      },
      proofUntil: (date) => `Bilang ang proof of income mo hanggang ${date}.`,
      proofLink: 'Magpadala ng bagong proof',
      more: 'Iba pa',
      allMilestones: 'Lahat ng milestone',
      onTimePay: (reward) => `Bayad sa oras → ${reward}`,
      myLoans: 'Mga loan ko',
      active: (amount) => `Active ${amount}`,
      pending: (amount) => `Pending ${amount}`,
      repaid: (amount) => `Nabayaran ${amount}`,
      defaulted: (amount) => `Nag-default ${amount}`,
      myInsights: 'Insights ko',
      close: 'Isara',
      liveFor: (days) => `${days} na araw nang live`,
      aboutLimit: 'Tungkol sa limit mo',
      meter: (available, limit) => `${available} ang puwedeng hiramin sa ${limit} mong limit`,
      meterHold: 'Naka-hold. Bayaran ang late mong loan para makahiram ulit.'
   },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   id: {
      available: 'Bisa dipinjam',
      limit: 'Limit',
      nothingToPay: 'Tidak ada tagihan',
      paidToScammer: {
         title: 'Kamu tidak perlu membayar pinjaman ini',
         body: 'Kami tahu ada yang menipu kamu dan mengambil pembayaranmu. Kami tidak akan memintamu membayar lagi.'
      },
      requestLoan: 'Ajukan pinjaman',
      onHold: 'Ditahan',
      payToBorrowAgain: 'Bayar untuk meminjam lagi',
      noLimitYet: 'Belum ada limit',
      getVerified: 'Verifikasi akun',
      nextPayment: 'Pembayaran berikutnya',
      payNow: 'Bayar sekarang',
      payBy: 'Bayar sebelum',
      pay: (amount) => `Bayar ${amount}`,
      dueIn: (days) => `Jatuh tempo dalam ${days} hari`,
      dueToday: 'Jatuh tempo hari ini',
      overdue: (days) => `Terlambat ${days} hari`,
      lentBy: (name) => `Dipinjamkan oleh ${name}`,
      addToCalendar: 'Tambahkan ke kalender',
      limitLine: {
         window: (days) => `Bayar ${days} dan limitmu kemungkinan akan naik.`,
         now: 'Bayar sekarang dan limitmu kemungkinan akan naik.',
         onTime: 'Bayar tepat waktu dan limitmu kemungkinan akan naik.'
      },
      proofUntil: (date) => `Bukti penghasilanmu berlaku sampai ${date}.`,
      proofLink: 'Kirim bukti baru',
      more: 'Lainnya',
      allMilestones: 'Semua pencapaian',
      onTimePay: (reward) => `Bayar tepat waktu → ${reward}`,
      myLoans: 'Pinjaman saya',
      active: (amount) => `Aktif ${amount}`,
      pending: (amount) => `Menunggu ${amount}`,
      repaid: (amount) => `Lunas ${amount}`,
      defaulted: (amount) => `Gagal bayar ${amount}`,
      myInsights: 'Wawasanku',
      close: 'Tutup',
      liveFor: (days) => `Aktif selama ${days} hari`,
      aboutLimit: 'Tentang limitmu',
      meter: (available, limit) => `${available} bisa dipinjam dari limit ${limit}`,
      meterHold: 'Ditahan. Bayar pinjamanmu yang terlambat untuk meminjam lagi.'
   },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   th: {
      available: 'ยืมได้',
      limit: 'วงเงิน',
      nothingToPay: 'ไม่มียอดต้องชำระ',
      paidToScammer: {
         title: 'คุณไม่ต้องจ่ายเงินกู้นี้',
         body: 'เรารู้ว่ามีคนหลอกคุณและเอาเงินที่คุณจ่ายไป เราจะไม่ขอให้คุณจ่ายซ้ำ'
      },
      requestLoan: 'ขอกู้เงิน',
      onHold: 'พักไว้',
      payToBorrowAgain: 'ชำระเพื่อยืมได้อีก',
      noLimitYet: 'ยังไม่มีวงเงิน',
      getVerified: 'ยืนยันตัวตน',
      nextPayment: 'ชำระครั้งถัดไป',
      payNow: 'ชำระตอนนี้',
      payBy: 'ชำระภายใน',
      pay: (amount) => `ชำระ ${amount}`,
      dueIn: (days) => `ครบกำหนดในอีก ${days} วัน`,
      dueToday: 'ครบกำหนดวันนี้',
      overdue: (days) => `เกินกำหนด ${days} วัน`,
      lentBy: (name) => `ให้กู้โดย ${name}`,
      addToCalendar: 'เพิ่มในปฏิทิน',
      limitLine: {
         window: (days) => `ชำระช่วง ${days} แล้ววงเงินของคุณน่าจะเพิ่มขึ้น`,
         now: 'ชำระตอนนี้ แล้ววงเงินของคุณน่าจะเพิ่มขึ้น',
         onTime: 'ชำระตรงเวลา แล้ววงเงินของคุณน่าจะเพิ่มขึ้น'
      },
      proofUntil: (date) => `หลักฐานรายได้ของคุณใช้ได้ถึง ${date}`,
      proofLink: 'ส่งหลักฐานใหม่',
      more: 'เพิ่มเติม',
      allMilestones: 'หมุดหมายทั้งหมด',
      onTimePay: (reward) => `ชำระตรงเวลา → ${reward}`,
      myLoans: 'เงินกู้ของฉัน',
      active: (amount) => `กำลังกู้ ${amount}`,
      pending: (amount) => `รอดำเนินการ ${amount}`,
      repaid: (amount) => `ชำระแล้ว ${amount}`,
      defaulted: (amount) => `ผิดนัดชำระ ${amount}`,
      myInsights: 'ข้อมูลของฉัน',
      close: 'ปิด',
      liveFor: (days) => `ใช้งานมาแล้ว ${days} วัน`,
      aboutLimit: 'เกี่ยวกับวงเงินของคุณ',
      meter: (available, limit) => `ยืมได้ ${available} จากวงเงิน ${limit}`,
      meterHold: 'พักไว้ ชำระเงินกู้ที่เกินกำหนดเพื่อยืมได้อีก'
   },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   vi: {
      available: 'Có thể vay',
      limit: 'Hạn mức',
      nothingToPay: 'Không có khoản phải trả',
      paidToScammer: {
         title: 'Bạn không phải trả khoản vay này',
         body: 'Chúng tôi biết có người đã lừa bạn và lấy tiền bạn trả. Chúng tôi sẽ không yêu cầu bạn trả lại lần nữa.'
      },
      requestLoan: 'Yêu cầu khoản vay',
      onHold: 'Tạm giữ',
      payToBorrowAgain: 'Trả nợ để vay lại',
      noLimitYet: 'Chưa có hạn mức',
      getVerified: 'Xác minh',
      nextPayment: 'Khoản trả tiếp theo',
      payNow: 'Trả ngay',
      payBy: 'Trả trước',
      pay: (amount) => `Trả ${amount}`,
      dueIn: (days) => `Đến hạn sau ${days} ngày`,
      dueToday: 'Đến hạn hôm nay',
      overdue: (days) => `Quá hạn ${days} ngày`,
      lentBy: (name) => `Người cho vay: ${name}`,
      addToCalendar: 'Thêm vào lịch',
      limitLine: {
         window: (days) => `Trả vào ${days} và hạn mức của bạn có thể sẽ tăng.`,
         now: 'Trả ngay và hạn mức của bạn có thể sẽ tăng.',
         onTime: 'Trả đúng hạn và hạn mức của bạn có thể sẽ tăng.'
      },
      proofUntil: (date) => `Giấy tờ thu nhập của bạn có hiệu lực đến ${date}.`,
      proofLink: 'Gửi giấy tờ mới',
      more: 'Thêm',
      allMilestones: 'Tất cả cột mốc',
      onTimePay: (reward) => `Trả đúng hạn → ${reward}`,
      myLoans: 'Khoản vay của tôi',
      active: (amount) => `Đang vay ${amount}`,
      pending: (amount) => `Đang chờ ${amount}`,
      repaid: (amount) => `Đã trả ${amount}`,
      defaulted: (amount) => `Vỡ nợ ${amount}`,
      myInsights: 'Thông tin của tôi',
      close: 'Đóng',
      liveFor: (days) => `Hoạt động ${days} ngày`,
      aboutLimit: 'Về hạn mức của bạn',
      meter: (available, limit) => `Có thể vay ${available} trong hạn mức ${limit}`,
      meterHold: 'Tạm giữ. Hãy trả khoản vay quá hạn để vay lại.'
   }
};

/**
 * The home's language: the page's own (the account's, or the preview's ?lang=) for English and Filipino, and the app's
 * locale for the languages the page itself only knows as "English, translated".
 */
export const homeLocale = (language: DashboardV2Language, locale?: string | null): LocaleCode =>
   language === 'fil' ? 'fil' : locale === 'id' || locale === 'th' || locale === 'vi' ? locale : 'en';

export const homeCopy = (locale: LocaleCode): HomeCopy => HOME_COPY[locale] ?? HOME_COPY.en;
