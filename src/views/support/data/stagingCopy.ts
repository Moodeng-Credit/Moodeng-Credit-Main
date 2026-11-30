/**
 * Staging's wording for the help / support / FAQ copy, for while the LADDER GATE is CLOSED
 * (src/lib/ladderGate.ts; release fix 2026-11-30, switches-off review V5).
 *
 * The release rewrote these texts for the five-tier ladder ("your first limit is small", "at least 7 days after
 * you get it", the Shark Chomp lucky try). None of that is true while the gate is closed: the server then runs
 * staging's rules ($15 start, +$10 levels, the 2nd half, no lucky try). Each pair below is [the release's text,
 * staging's text], taken word for word from `git diff -U0 origin/staging HEAD` (staging 147c78503) of each
 * file, so with the gate closed every text reads exactly as on today's website. Open: the release's text.
 * Delete this file (and the `ladderLive` parameters) once the gate is open.
 */
/** WhyUsdc's related-guide line and the landing page's headline, as staging has them (gate closed). */
export const CREDIT_GUIDE_BLURB_STAGING = 'How your borrowing limit grows from $15 as you repay.';
export const FINANCIAL_INCLUSION_HEADLINE_STAGING = 'Direct Moo-lender-to-Borrower $15 microloans. Unlock more credit when you repay.';

export type StagingSwaps = ReadonlyArray<readonly [release: string, staging: string]>;

/** Pure: every string inside `data` (objects / arrays, any depth) with each release text put back to staging's. */
export function withStagingCopy<T>(data: T, swaps: StagingSwaps): T {
   const swap = (value: unknown): unknown => {
      if (typeof value === 'string') return swaps.reduce((text, [release, staging]) => text.split(release).join(staging), value);
      if (Array.isArray(value)) return value.map(swap);
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swap(item)]));
      return value;
   };
   return swap(data) as T;
}

/** src/views/support/data/faqs.ts: 27 pairs [release text, staging text]. */
export const FAQ_STAGING_SWAPS: StagingSwaps = [
   [
      'Moodeng Credit is a borrowing platform that lets you request short-term loans in USDC while earning Pandesal points in your Moodeng account. Pay on time, earn Pandesal, get luckier.',
      'Moodeng Credit is a borrowing platform that lets you request short-term loans in USDC while earning Pandesal points linked to your wallet.'
   ],
   [
      'You post a loan request from the Request Board with the amount you need (up to your current limit) and the reason. In the Philippines every loan is the same: 30 days and a flat 10% (example: borrow $15, pay back $16.50). You only choose the amount.',
      'You post a loan request from the Request Board with the amount you need (up to your current limit) and the reason. In the Philippines every loan is the same: 30 days and a flat 10% (borrow $15, pay back $16.50). You only choose the amount.'
   ],
   [
      'You start at Level 1 with a small limit. Each full, on-time repayment of a Credit-Building loan raises your limit and unlocks the next level. Your Dashboard always shows your next limit.',
      'You start at Level 1 with a $15 limit. Each full, on-time repayment of a Credit-Building loan raises your limit and unlocks the next level. Your Dashboard always shows your next limit.'
   ],
   [
      'Network fees (gas) are also zero when you use your Instant Wallet or a Base Account on Base. So the only cost of using Moodeng is the flat 10% on each loan (example: borrow $15, pay back $16.50) — and that goes to the moo-lender, not to us.',
      'Network fees (gas) are also zero when you use your Instant Wallet or a Base Account on Base. So the only cost of using Moodeng is the flat 10% on each loan (borrow $15, pay back $16.50) — and that goes to the moo-lender, not to us.'
   ],
   [
      "Moodeng Credit is built as a fairer alternative. Every loan has the same simple price, a flat 10% for 30 days, shown before you ask — no hidden charges, no compounding tricks, and a late payment doesn't grow what you owe. Small starter loans match what borrowers actually need for short-term emergencies, paired with a credit-building system that grows your limit as you prove reliability.",
      "Moodeng Credit is built as a fairer alternative. Every loan has the same simple price, a flat 10% for 30 days, shown before you ask — no hidden charges, no compounding tricks, and a late payment doesn't grow what you owe. Small starter loans ($15–$45 at Credit Levels 1–4) match what borrowers actually need for short-term emergencies, paired with a credit-building system that grows your limit as you prove reliability."
   ],
   [
      "Here's how it works. You start at Credit Level 1 with a small borrowing limit. Borrow your full limit and repay it on time, in the 2nd half of the loan, and your limit moves up. Borrow your new full limit next time and repay it the same way, and it moves up again. Your Dashboard always shows your next limit.",
      "Here's how it works. You start at Credit Level 1 with a $15 borrowing limit. Borrow the full $15 and repay it on time, in the 2nd half of the loan, and your limit moves up. Borrow your new full limit next time and repay it the same way, and it moves up again. Your Dashboard always shows your next limit."
   ],
   [
      'Yes — small loans are exactly what Moodeng is built for. New borrowers start with a small limit, and the platform was designed for short-term, low-amount lending: emergency cash, bridging gaps before payday, one-off expenses.',
      'Yes — small loans are exactly what Moodeng is built for. New borrowers start at a $15 limit, and the platform was designed for short-term, low-amount lending: emergency cash, bridging gaps before payday, one-off expenses.'
   ],
   [
      'Ang Moodeng Credit ay borrowing platform kung saan puwede kang mag-request ng short-term loan sa USDC habang nag-iipon ng Pandesal points sa Moodeng account mo. Magbayad on time, mag-ipon ng Pandesal, mas suwertehin.',
      'Ang Moodeng Credit ay borrowing platform kung saan puwede kang mag-request ng short-term loan sa USDC habang nag-iipon ng Pandesal points na naka-link sa wallet mo.'
   ],
   [
      'Magpo-post ka ng loan request mula sa Request Board kasama ang halagang kailangan mo (hanggang sa current limit mo) at ang dahilan. Sa Pilipinas, pare-pareho ang bawat loan: 30 araw at flat na 10% (halimbawa: hiram $15, bayad $16.50). Ang halaga lang ang pipiliin mo.',
      'Magpo-post ka ng loan request mula sa Request Board kasama ang halagang kailangan mo (hanggang sa current limit mo) at ang dahilan. Sa Pilipinas, pare-pareho ang bawat loan: 30 araw at flat na 10% (hiram $15, bayad $16.50). Ang halaga lang ang pipiliin mo.'
   ],
   [
      'Magsisimula ka sa Level 1 na may maliit na limit. Bawat Credit-Building Loan na nabayaran mo nang buo at on time ay nagpapataas ng limit mo at nag-a-unlock ng susunod na level. Laging nasa Dashboard mo ang susunod mong limit.',
      'Magsisimula ka sa Level 1 na may $15 limit. Bawat Credit-Building Loan na nabayaran mo nang buo at on time ay nagpapataas ng limit mo at nag-a-unlock ng susunod na level. Laging nasa Dashboard mo ang susunod mong limit.'
   ],
   [
      'Zero rin ang network fee (gas) kapag Instant Wallet o Base Account sa Base ang gamit mo. Kaya ang tanging gastos sa paggamit ng Moodeng ay ang flat na 10% sa bawat loan (halimbawa: hiram $15, bayad $16.50) — at napupunta ito sa moo-lender, hindi sa amin.',
      'Zero rin ang network fee (gas) kapag Instant Wallet o Base Account sa Base ang gamit mo. Kaya ang tanging gastos sa paggamit ng Moodeng ay ang flat na 10% sa bawat loan (hiram $15, bayad $16.50) — at napupunta ito sa moo-lender, hindi sa amin.'
   ],
   [
      'Ginawa ang Moodeng Credit bilang mas patas na alternatibo. Iisa at simple ang presyo ng bawat loan, flat na 10% sa loob ng 30 araw, na makikita mo bago ka humiram — walang nakatagong singil, walang compounding na daya, at hindi lumalaki ang utang kapag na-late. Ang maliliit na starter loan ay tugma sa talagang kailangan ng mga borrower para sa short-term na emergency, kasama ang credit-building system na nagpapalaki ng limit mo habang pinapatunayan mong maaasahan ka.',
      'Ginawa ang Moodeng Credit bilang mas patas na alternatibo. Iisa at simple ang presyo ng bawat loan, flat na 10% sa loob ng 30 araw, na makikita mo bago ka humiram — walang nakatagong singil, walang compounding na daya, at hindi lumalaki ang utang kapag na-late. Ang maliliit na starter loan ($15–$45 sa Credit Level 1–4) ay tugma sa talagang kailangan ng mga borrower para sa short-term na emergency, kasama ang credit-building system na nagpapalaki ng limit mo habang pinapatunayan mong maaasahan ka.'
   ],
   [
      'Ganito ito gumagana. Magsisimula ka sa Credit Level 1 na may maliit na borrowing limit. Hiramin ang buong limit mo at bayaran on time, at tataas ang limit mo. Hiramin ulit ang bago mong buong limit sa susunod at bayaran sa parehong paraan, at tataas ulit ito. Laging nasa Dashboard mo ang susunod mong limit.',
      'Ganito ito gumagana. Magsisimula ka sa Credit Level 1 na may $15 borrowing limit. Hiramin ang buong $15 at bayaran on time, at aakyat ang limit mo sa $25. Hiramin ang buong $25 sa susunod at bayaran, at maa-unlock mo ang $35. Tapos $45. Bawat level ay dagdag na $10.'
   ],
   [
      'Oo — para talaga sa maliliit na loan ginawa ang Moodeng. Nagsisimula ang mga bagong borrower sa maliit na limit, at ginawa ang platform para sa short-term at maliliit na halaga ng pautang: emergency cash, pantawid bago sumahod, o minsanang gastos.',
      'Oo — para talaga sa maliliit na loan ginawa ang Moodeng. Nagsisimula ang mga bagong borrower sa $15 limit, at ginawa ang platform para sa short-term at maliliit na halaga ng pautang: emergency cash, pantawid bago sumahod, o minsanang gastos.'
   ],
   [
      'Kamu mulai dari Level 1 dengan limit kecil. Setiap kali kamu melunasi Credit-Building Loan secara penuh dan tepat waktu, limit kamu naik dan level berikutnya terbuka. Dashboard kamu selalu menampilkan limit berikutnya.',
      'Kamu mulai dari Level 1 dengan limit $15. Setiap kali kamu melunasi Credit-Building Loan secara penuh, limit kamu bertambah $10 dan level berikutnya terbuka: $15, lalu $25, lalu $35, dan seterusnya.'
   ],
   [
      'Moodeng Credit dibuat sebagai alternatif yang lebih adil. Suku bunga ditentukan oleh peminjam, lalu diterima (atau dilewati) oleh pemberi pinjaman di pasar yang transparan. Tidak ada biaya tersembunyi dan tidak ada trik bunga berbunga. Pinjaman awal yang kecil sesuai dengan kebutuhan nyata peminjam untuk keadaan darurat jangka pendek, ditambah sistem pembangun kredit yang menaikkan limit kamu seiring kamu membuktikan bahwa kamu bisa diandalkan.',
      'Moodeng Credit dibuat sebagai alternatif yang lebih adil. Suku bunga ditentukan oleh peminjam, lalu diterima (atau dilewati) oleh pemberi pinjaman di pasar yang transparan. Tidak ada biaya tersembunyi dan tidak ada trik bunga berbunga. Pinjaman awal yang kecil ($15–$60 di Level Kredit 1–4) sesuai dengan kebutuhan nyata peminjam untuk keadaan darurat jangka pendek, ditambah sistem pembangun kredit yang menaikkan limit kamu seiring kamu membuktikan bahwa kamu bisa diandalkan.'
   ],
   [
      'Begini cara kerjanya. Kamu mulai di Level Kredit 1 dengan limit pinjaman kecil. Pinjam sebesar limit penuhmu dan bayar kembali tepat waktu, lalu limit kamu naik. Berikutnya pinjam lagi sebesar limit penuh yang baru dan bayar kembali dengan cara yang sama, lalu limit naik lagi. Dashboard kamu selalu menampilkan limit berikutnya.',
      'Begini cara kerjanya. Kamu mulai di Level Kredit 1 dengan limit pinjaman $15. Pinjam penuh $15 dan bayar kembali tepat waktu, lalu limit kamu naik ke $25. Pinjam penuh $25 berikutnya dan bayar kembali, maka $35 terbuka. Lalu $45. Setiap level menambah $10.'
   ],
   [
      'Bisa. Pinjaman kecil memang tujuan utama Moodeng dibuat. Peminjam baru mulai dengan limit kecil, dan platform ini dirancang untuk pinjaman jangka pendek bernilai kecil: uang darurat, menutup kebutuhan sebelum gajian, atau pengeluaran sekali waktu.',
      'Bisa. Pinjaman kecil memang tujuan utama Moodeng dibuat. Peminjam baru mulai dengan limit $15, dan platform ini dirancang untuk pinjaman jangka pendek bernilai kecil: uang darurat, menutup kebutuhan sebelum gajian, atau pengeluaran sekali waktu.'
   ],
   [
      'วงเงินแรกของคุณมีขนาดเล็ก ทุกครั้งที่คุณชำระคืน Credit-Building Loan ครบเต็มจำนวนและตรงเวลา วงเงินของคุณจะเพิ่มขึ้นทีละนิด Dashboard ของคุณจะแสดงวงเงินถัดไปเสมอ',
      'คุณเริ่มที่ระดับ 1 ด้วยวงเงิน $15 ทุกครั้งที่คุณชำระคืน Credit-Building Loan ครบเต็มจำนวน วงเงินของคุณจะเพิ่มขึ้น $10 และปลดล็อกระดับถัดไป: $15 แล้ว $25 แล้ว $35 ต่อไปเรื่อย ๆ'
   ],
   [
      'Moodeng Credit ถูกสร้างขึ้นเป็นทางเลือกที่เป็นธรรมกว่า ผู้ยืมเป็นผู้กำหนดอัตราดอกเบี้ย และผู้ให้กู้เลือกได้ว่าจะรับหรือไม่ในตลาดที่โปร่งใส ไม่มีค่าใช้จ่ายแอบแฝง ไม่มีกลเม็ดดอกเบี้ยทบต้น เงินกู้เริ่มต้นขนาดเล็กตรงกับสิ่งที่ผู้ยืมต้องการจริงในยามฉุกเฉินระยะสั้น ควบคู่กับระบบสร้างเครดิตที่เพิ่มวงเงินให้เมื่อคุณพิสูจน์ได้ว่าน่าเชื่อถือ',
      'Moodeng Credit ถูกสร้างขึ้นเป็นทางเลือกที่เป็นธรรมกว่า ผู้ยืมเป็นผู้กำหนดอัตราดอกเบี้ย และผู้ให้กู้เลือกได้ว่าจะรับหรือไม่ในตลาดที่โปร่งใส ไม่มีค่าใช้จ่ายแอบแฝง ไม่มีกลเม็ดดอกเบี้ยทบต้น เงินกู้เริ่มต้นขนาดเล็ก ($15–$60 ที่ระดับเครดิต 1–4) ตรงกับสิ่งที่ผู้ยืมต้องการจริงในยามฉุกเฉินระยะสั้น ควบคู่กับระบบสร้างเครดิตที่เพิ่มวงเงินให้เมื่อคุณพิสูจน์ได้ว่าน่าเชื่อถือ'
   ],
   [
      'วิธีการทำงานมีดังนี้ วงเงินแรกของคุณมีขนาดเล็ก เมื่อยืมเต็มวงเงินและชำระคืนตรงเวลา วงเงินของคุณจะเพิ่มขึ้นทีละนิด ครั้งถัดไปยืมเต็มวงเงินใหม่และชำระคืนแบบเดิม วงเงินก็จะเพิ่มขึ้นอีก Dashboard ของคุณจะแสดงวงเงินถัดไปเสมอ',
      'วิธีการทำงานมีดังนี้ คุณเริ่มที่ระดับเครดิต 1 ด้วยวงเงิน $15 เมื่อยืมเต็ม $15 และชำระคืนตรงเวลา วงเงินของคุณจะเพิ่มเป็น $25 ครั้งถัดไปยืมเต็ม $25 และชำระคืน คุณจะปลดล็อก $35 จากนั้นเป็น $45 แต่ละระดับเพิ่มขึ้น $10'
   ],
   [
      'ได้ Moodeng ถูกออกแบบมาเพื่อเงินกู้ขนาดเล็กโดยเฉพาะ เงินกู้ครั้งแรกของคุณมีขนาดเล็ก และแพลตฟอร์มนี้สร้างขึ้นสำหรับการกู้ยืมระยะสั้นจำนวนไม่มาก เช่น เงินฉุกเฉิน เงินหมุนระหว่างรอเงินเดือนออก หรือค่าใช้จ่ายเฉพาะครั้ง',
      'ได้ Moodeng ถูกออกแบบมาเพื่อเงินกู้ขนาดเล็กโดยเฉพาะ ผู้ยืมใหม่เริ่มต้นด้วยวงเงิน $15 และแพลตฟอร์มนี้สร้างขึ้นสำหรับการกู้ยืมระยะสั้นจำนวนไม่มาก เช่น เงินฉุกเฉิน เงินหมุนระหว่างรอเงินเดือนออก หรือค่าใช้จ่ายเฉพาะครั้ง'
   ],
   [
      'Hạn mức đầu tiên của bạn nhỏ. Mỗi lần trả đủ và đúng hạn một Credit-Building Loan, hạn mức của bạn tăng thêm một chút. Dashboard luôn hiển thị hạn mức tiếp theo của bạn.',
      'Bạn bắt đầu ở Hạng 1 với hạn mức $15. Mỗi lần trả đủ một Credit-Building Loan sẽ cộng thêm $10 vào hạn mức và mở khóa hạng tiếp theo: $15, rồi $25, rồi $35, và cứ thế tiếp tục.'
   ],
   [
      'Moodeng Credit được xây dựng như một lựa chọn công bằng hơn. Lãi suất do người vay đặt ra và được người cho vay chấp nhận (hoặc bỏ qua) trong một thị trường minh bạch — không phí ẩn, không chiêu trò lãi chồng lãi. Các khoản vay khởi đầu nhỏ đúng với nhu cầu thực tế của người vay trong những tình huống khẩn cấp ngắn hạn, đi kèm hệ thống xây dựng tín dụng giúp tăng hạn mức khi bạn chứng minh được sự đáng tin cậy.',
      'Moodeng Credit được xây dựng như một lựa chọn công bằng hơn. Lãi suất do người vay đặt ra và được người cho vay chấp nhận (hoặc bỏ qua) trong một thị trường minh bạch — không phí ẩn, không chiêu trò lãi chồng lãi. Các khoản vay khởi đầu nhỏ ($15–$60 ở Hạng tín dụng 1–4) đúng với nhu cầu thực tế của người vay trong những tình huống khẩn cấp ngắn hạn, đi kèm hệ thống xây dựng tín dụng giúp tăng hạn mức khi bạn chứng minh được sự đáng tin cậy.'
   ],
   [
      'Cách hoạt động như sau. Hạn mức vay đầu tiên của bạn nhỏ. Vay đủ hạn mức và trả đúng hạn, hạn mức của bạn sẽ tăng thêm một chút. Lần sau vay đủ hạn mức mới và trả nợ như vậy, hạn mức lại tăng tiếp. Dashboard luôn hiển thị hạn mức tiếp theo của bạn.',
      'Cách hoạt động như sau. Bạn bắt đầu ở Hạng tín dụng 1 với hạn mức vay $15. Vay đủ $15 và trả đúng hạn, hạn mức của bạn sẽ tăng lên $25. Lần sau vay đủ $25 và trả nợ, bạn mở khóa $35. Rồi đến $45. Mỗi hạng cộng thêm $10.'
   ],
   [
      'Có — khoản vay nhỏ chính là thứ Moodeng được xây dựng để phục vụ. Khoản vay đầu tiên của bạn nhỏ, và nền tảng được thiết kế cho các khoản vay ngắn hạn, số tiền nhỏ: tiền khẩn cấp, trang trải trước ngày nhận lương, các khoản chi một lần.',
      'Có — khoản vay nhỏ chính là thứ Moodeng được xây dựng để phục vụ. Người vay mới bắt đầu với hạn mức $15, và nền tảng được thiết kế cho các khoản vay ngắn hạn, số tiền nhỏ: tiền khẩn cấp, trang trải trước ngày nhận lương, các khoản chi một lần.'
   ],
   [
      'Mỗi khoản vay bằng toàn bộ hạn mức mà bạn trả đúng hạn sẽ giúp hạn mức tăng thêm một chút. Vì vậy, bạn có thể bắt đầu nhỏ để thử nền tảng với rủi ro thấp, xây dựng uy tín, và chỉ chuyển sang các khoản vay lớn hơn khi bạn đã sẵn sàng.',
      'Mỗi khoản vay bằng toàn bộ hạn mức mà bạn trả đúng hạn sẽ cộng thêm $10 vào hạn mức. Vì vậy, bạn có thể bắt đầu nhỏ để thử nền tảng với rủi ro thấp, xây dựng uy tín, và chỉ chuyển sang các khoản vay lớn hơn khi bạn đã sẵn sàng.'
   ]
];

/** src/views/support/data/guides.ts: 10 pairs [release text, staging text]. */
export const GUIDE_STAGING_SWAPS: StagingSwaps = [
   [
      'Your Pandesal points stay in your Moodeng account. Pay on time, earn Pandesal, get luckier: more Pandesal means better luck in the Shark Chomp lucky try. Pandesal is only earned by paying on time. It is never spent and never bought.',
      "Because your Pandesal points are tied to your wallet, they travel with you — they're not locked inside a single app."
   ],
   [
      'You start at Level 1 with a small limit. As you borrow and fully repay, each full-limit loan you repay on time raises your limit and unlocks a new level. Your Dashboard always shows your next limit.',
      'Everyone starts at Level 1 with a $15 limit. As you borrow and fully repay, each full-limit loan you repay on time raises your limit and unlocks a new level. Your Dashboard always shows your next limit.'
   ],
   [
      'Nasa Moodeng account mo ang Pandesal points mo. Magbayad on time, mag-ipon ng Pandesal, mas suwertehin: mas maraming Pandesal, mas maganda ang suwerte mo sa Shark Chomp lucky try. Nakukuha lang ang Pandesal sa pagbabayad on time. Hindi ito nagagastos at hindi nabibili.',
      'Dahil nakatali sa wallet mo ang Pandesal points mo, dala mo ito kahit saan — hindi ito nakakulong sa iisang app.'
   ],
   [
      'Magsisimula ka sa Level 1 na may maliit na limit. Habang humihiram ka at nagbabayad nang buo, bawat full-limit na loan na nabayaran mo on time ay nagpapataas ng limit mo at nag-a-unlock ng bagong level. Laging nasa Dashboard mo ang susunod mong limit.',
      'Lahat nagsisimula sa Level 1 na may $15 limit. Habang humihiram ka at nagbabayad nang buo, bawat full-limit na loan na nabayaran mo on time ay nagpapataas ng limit mo at nag-a-unlock ng bagong level. Laging nasa Dashboard mo ang susunod mong limit.'
   ],
   [
      'Kamu mulai di Level 1 dengan limit kecil. Saat kamu meminjam dan melunasi pinjaman, setiap pinjaman sebesar limit penuh yang kamu lunasi tepat waktu menaikkan limit kamu dan membuka level baru. Dashboard kamu selalu menampilkan limit berikutnya.',
      'Semua orang mulai di Level 1 dengan limit $15. Saat kamu meminjam dan melunasi pinjaman, setiap pinjaman sebesar limit penuh yang kamu lunasi menambah limit kamu $10 ($15, lalu $25, lalu $35) dan membuka level baru.'
   ],
   [
      '- Kenaikan limit kredit: Untuk Credit-Building Loan, limit pinjaman kamu saat ini naik dan Level Kredit berikutnya terbuka.',
      '- Kenaikan limit kredit: Untuk Credit-Building Loan, limit pinjaman kamu saat ini naik dan Level Kredit berikutnya terbuka (misalnya, naik dari $15 → $25).'
   ],
   [
      'วงเงินแรกของคุณมีขนาดเล็ก เมื่อคุณยืมและชำระคืนครบถ้วน เงินกู้เต็มวงเงินแต่ละครั้งที่ชำระคืนตรงเวลาจะเพิ่มวงเงินของคุณทีละนิดและปลดล็อกระดับใหม่ Dashboard ของคุณจะแสดงวงเงินถัดไปเสมอ',
      'ทุกคนเริ่มที่ระดับ 1 ด้วยวงเงิน $15 เมื่อคุณยืมและชำระคืนครบถ้วน เงินกู้เต็มวงเงินแต่ละครั้งที่ชำระคืนจะเพิ่มวงเงินของคุณ $10 ($15 แล้ว $25 แล้ว $35) และปลดล็อกระดับใหม่'
   ],
   [
      '- วงเงินเพิ่มขึ้น: สำหรับ Credit-Building Loan วงเงินกู้ปัจจุบันของคุณจะเพิ่มขึ้นและปลดล็อกระดับเครดิตถัดไป',
      '- วงเงินเพิ่มขึ้น: สำหรับ Credit-Building Loan วงเงินกู้ปัจจุบันของคุณจะเพิ่มขึ้นและปลดล็อกระดับเครดิตถัดไป (เช่น จาก $15 → $25)'
   ],
   [
      'Hạn mức đầu tiên của bạn nhỏ. Khi bạn vay và trả đủ, mỗi khoản vay bằng toàn bộ hạn mức mà bạn trả đúng hạn sẽ giúp hạn mức tăng thêm một chút và mở khóa hạng mới. Dashboard luôn hiển thị hạn mức tiếp theo của bạn.',
      'Mọi người đều bắt đầu ở Hạng 1 với hạn mức $15. Khi bạn vay và trả đủ, mỗi khoản vay bằng toàn bộ hạn mức mà bạn trả xong sẽ cộng thêm $10 vào hạn mức ($15, rồi $25, rồi $35) và mở khóa hạng mới.'
   ],
   [
      '- Tăng hạn mức tín dụng: Với Credit-Building Loan, hạn mức vay hiện tại của bạn sẽ tăng, mở khóa Hạng tín dụng tiếp theo.',
      '- Tăng hạn mức tín dụng: Với Credit-Building Loan, hạn mức vay hiện tại của bạn sẽ tăng, mở khóa Hạng tín dụng tiếp theo (ví dụ: từ $15 → $25).'
   ]
];

/** src/views/help/helpTopics.ts: 14 pairs [release text, staging text]. */
export const HELP_STAGING_SWAPS: StagingSwaps = [
   [
      'Yes — small loans are exactly what Moodeng is for. Your first loan is small, with no minimum amount, no subscription, and no fees. You request what you need up to your current limit (in the Philippines every loan is 30 days with a flat 10%), and moo-lenders decide whether to fund you. Pay on time and your limit can grow little by little, so you can start small and grow into larger loans only when you are ready.',
      'Yes — small loans are exactly what Moodeng is for. New borrowers start at a $15 limit, with no minimum amount, no subscription, and no fees. You request what you need up to your current limit (in the Philippines every loan is 30 days with a flat 10%), and moo-lenders decide whether to fund you. Each full-limit loan you repay on time raises your limit, so you can start small and grow into larger loans only when you are ready.'
   ],
   [
      'Oo — para talaga sa maliliit na loan ginawa ang Moodeng. Maliit ang una mong loan, walang minimum na halaga, walang subscription, at walang fee. Ire-request mo ang kailangan mo hanggang sa kasalukuyang limit mo (sa Pilipinas, 30 araw at flat na 10% ang bawat loan), at ang mga moo-lender ang magpapasya kung popondohan ka. Magbayad on time at puwedeng lumaki nang paunti-unti ang limit mo, kaya puwede kang magsimula sa maliit at kumuha lang ng mas malalaking loan kapag handa ka na.',
      'Oo — para talaga sa maliliit na loan ginawa ang Moodeng. Nagsisimula ang mga bagong borrower sa $15 limit, walang minimum na halaga, walang subscription, at walang fee. Ire-request mo ang kailangan mo hanggang sa kasalukuyang limit mo (sa Pilipinas, 30 araw at flat na 10% ang bawat loan), at ang mga moo-lender ang magpapasya kung popondohan ka. Bawat full-limit na loan na nabayaran mo nang on time ay nagpapataas ng limit mo, kaya puwede kang magsimula sa maliit at kumuha lang ng mas malalaking loan kapag handa ka na.'
   ],
   [
      "Yes — you can have more than one active loan at the same time, as long as the new amount fits within your available credit limit. Your available limit is your current limit minus what you already owe on active loans. If your current loans already use your whole limit, repay some or all before requesting more. Some accounts may also have a cap on how many loans can be active at once — if the app says you've reached your maximum, repay one first.",
      "Yes — you can have more than one active loan at the same time, as long as the new amount fits within your available credit limit. Your available limit is your current level's limit (it starts at $15) minus what you already owe on active loans. If your current loans already use your whole limit, repay some or all before requesting more. Some accounts may also have a cap on how many loans can be active at once — if the app says you've reached your maximum, repay one first."
   ],
   [
      'Oo — puwede kang magkaroon ng higit sa isang aktibong loan nang sabay, basta kasya ang bagong halaga sa available na limit mo. Ang available na limit ay ang kasalukuyang limit mo bawas ang utang mo sa mga aktibong loan. Kung nagamit na ng mga kasalukuyang loan mo ang buong limit, bayaran muna ang ilan o lahat bago mag-request ulit. May mga account din na may limitasyon kung ilang loan ang puwedeng aktibo nang sabay — kung sinabi ng app na naabot mo na ang maximum, bayaran muna ang isa.',
      'Oo — puwede kang magkaroon ng higit sa isang aktibong loan nang sabay, basta kasya ang bagong halaga sa available na limit mo. Ang available na limit ay ang limit ng kasalukuyang level mo (nagsisimula sa $15) bawas ang utang mo sa mga aktibong loan. Kung nagamit na ng mga kasalukuyang loan mo ang buong limit, bayaran muna ang ilan o lahat bago mag-request ulit. May mga account din na may limitasyon kung ilang loan ang puwedeng aktibo nang sabay — kung sinabi ng app na naabot mo na ang maximum, bayaran muna ang isa.'
   ],
   ['Start small and grow as you repay', 'Start at $15 and grow as you repay'],
   ['Simula sa maliit, tumataas habang nagbabayad ka', 'Simula sa $15, tumataas habang nagbabayad ka'],
   [
      'Credit Levels control how much you can borrow at a time. Your first limit is small. It can grow when you complete a Credit-Building Loan — a loan at your full current limit, repaid in full and on time, at least 7 days after you get it. It grows little by little, and your Dashboard always shows your next limit.',
      'Credit Levels control how much you can borrow at a time. Everyone starts at Level 1 with a $15 limit. You move up by completing a Credit-Building Loan — a loan at your full current limit, repaid in full and on time, in the 2nd half of the loan. Each one raises your limit, and your Dashboard always shows your next limit.'
   ],
   [
      'Kinokontrol ng Credit Level kung magkano ang puwede mong hiramin sa isang pagkakataon. Maliit ang una mong limit. Puwede itong lumaki kapag natapos mo ang Credit-Building Loan — loan sa buong kasalukuyang limit mo, binayaran nang buo at on time, hindi bababa sa 7 araw matapos mo itong makuha. Paunti-unti itong lumalaki, at laging nasa Dashboard mo ang susunod mong limit.',
      'Kinokontrol ng Credit Level kung magkano ang puwede mong hiramin sa isang pagkakataon. Lahat ay nagsisimula sa Level 1 na may $15 limit. Tumataas ka sa pamamagitan ng Credit-Building Loan — loan sa buong kasalukuyang limit mo, binayaran nang buo at on time, sa 2nd half ng loan. Bawat isa ay nagpapataas ng limit mo, at laging nasa Dashboard mo ang susunod mong limit.'
   ],
   ['Little by little, when you pay on time', 'From $15 upward'],
   ['Paunti-unti, kapag on time ang bayad mo', 'Mula $15 pataas'],
   [
      'Repay on time. On-time repayment earns Pandesal points, and repaying a full-limit loan on time can move you up a level.',
      'Repay on time. On-time repayment earns Pandesal points, and repaying a full-limit loan on time moves you up a level.'
   ],
   [
      'Your first limit is small. Pay on time and it can grow, little by little. Your Dashboard shows your next one.',
      'You start at $15. Each full-limit loan you repay on time raises your limit, and your Dashboard shows your next one.'
   ],
   [
      'Magbayad on time. Nagdadagdag ng Pandesal points ang on-time na bayad, at kapag nabayaran mo nang on time ang full-limit na loan, puwede kang umakyat ng isang level.',
      'Magbayad on time. Nagdadagdag ng Pandesal points ang on-time na bayad, at kapag nabayaran mo nang on time ang full-limit na loan, aakyat ka ng isang level.'
   ],
   [
      'Maliit ang una mong limit. Magbayad on time at puwede itong lumaki, paunti-unti. Nasa Dashboard mo ang susunod.',
      'Magsisimula ka sa $15. Bawat full-limit na loan na nabayaran mo on time ay nagpapataas ng limit mo, at nasa Dashboard mo ang susunod.'
   ]
];

/** src/views/account/data/accountFaqs.ts: 4 pairs [release text, staging text]. */
export const ACCOUNT_FAQ_STAGING_SWAPS: StagingSwaps = [
   [
      'Paisa-isang hakbang lang: hiramin ang max mo, magbayad on time, at ulitin. Laging nasa Dashboard mo ang susunod mong limit.',
      'Bawat hakbang ay dagdag na $10: $15, tapos $25, tapos $35, at tuloy-tuloy. Paisa-isang hakbang lang: hiramin ang max mo, magbayad on time, at ulitin.'
   ],
   [
      'Naik satu langkah setiap kali: pinjam sebesar limit maksimum, bayar kembali tepat waktu, lalu ulangi. Dashboard kamu selalu menampilkan limit berikutnya.',
      'Setiap langkah menambah $10: $15, lalu $25, lalu $35, dan seterusnya. Naik satu langkah setiap kali: pinjam sebesar limit maksimum, bayar kembali tepat waktu, lalu ulangi.'
   ],
   [
      'ค่อย ๆ ไปทีละขั้น: ยืมเต็มวงเงิน ชำระคืนตรงเวลา แล้วทำซ้ำ Dashboard ของคุณจะแสดงวงเงินถัดไปเสมอ',
      'แต่ละขั้นเพิ่มขึ้น $10: $15 แล้ว $25 แล้ว $35 ต่อไปเรื่อย ๆ ค่อย ๆ ไปทีละขั้น: ยืมเต็มวงเงิน ชำระคืนตรงเวลา แล้วทำซ้ำ'
   ],
   [
      'Từng bước một: vay tối đa hạn mức, trả đúng hạn, rồi lặp lại. Dashboard luôn hiển thị hạn mức tiếp theo của bạn.',
      'Mỗi bậc cộng thêm $10: $15, rồi $25, rồi $35, và cứ thế tiếp tục. Từng bước một: vay tối đa hạn mức, trả đúng hạn, rồi lặp lại.'
   ]
];
