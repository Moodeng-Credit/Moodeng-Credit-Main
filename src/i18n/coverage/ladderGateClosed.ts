/**
 * Translations of STAGING's wording that the release removed (release fix 2026-11-30, switches-off review V5).
 * While the LADDER GATE is closed (src/lib/ladderGate.ts) borrowers read staging's copy again ($15 start, the
 * $15 → $25 → $35 ladder, the 2nd half: the *Staging pages and src/views/support/data/stagingCopy.ts), so its
 * translations must still be there. Each entry is staging's own line, word for word, from the file named above
 * it (origin/staging 147c78503); only keys the release no longer has are here. The release's own entries win
 * on any overlap (spread first). Delete this file once the gate is open.
 */

export const filipinoLadderGateClosed: Record<string, string> = {
   // src/i18n/coverage/filB.ts
   'How Moodeng credit levels work: repay a full-limit loan on time to unlock the next level, from $15 up to $140, plus trust-building vs credit-building loans.':
      'Paano gumagana ang Credit Level sa Moodeng: bayaran on time ang loan na katumbas ng buong limit mo para ma-unlock ang susunod na level, mula $15 hanggang $140, at ang pagkakaiba ng trust-building at credit-building loan.',
   'Borrow $60 and repay funded terms on time': 'Humiram ng $60 at bayaran on time ang napondohang terms',
   'Borrow $80 and repay funded terms on time': 'Humiram ng $80 at bayaran on time ang napondohang terms',
   'Borrow $100 and repay funded terms on time': 'Humiram ng $100 at bayaran on time ang napondohang terms',
   'Borrow $120 and repay funded terms on time': 'Humiram ng $120 at bayaran on time ang napondohang terms',
   // src/i18n/coverage/filC.ts
   'Level 2 unlocked': 'Na-unlock ang Level 2',
   'Your Credit Level is your borrowing limit. Everyone starts at $15 — and it grows each time you repay a full-limit loan on time.':
      'Ang Credit Level mo ang borrowing limit mo. Lahat ay nagsisimula sa $15 — at tumataas ito tuwing nababayaran mo on time ang isang full-limit loan.',
   'Level 1 unlocks $15 — small on purpose, since you have no history yet.':
      'Nag-a-unlock ang Level 1 ng $15 — sadyang maliit, dahil wala ka pang history.',
   'A Credit Level is your borrowing limit. Everyone starts at Level 1 with a $15 limit, and the limit grows as you complete Credit-Building Loans.':
      'Ang Credit Level ay ang borrowing limit mo. Lahat ay nagsisimula sa Level 1 na may $15 limit, at lumalaki ang limit habang natatapos mo ang mga Credit-Building Loan.',
   '$15 → your next limit': '$15 → ang susunod mong limit',
   'Why does the limit start at only $15?': 'Bakit $15 lang ang panimulang limit?',
   'How long does it take to reach the $60 level?': 'Gaano katagal bago maabot ang $60 na level?',
   'What borrowing limit does everyone start with?': 'Anong borrowing limit ang panimula ng lahat?',
   'Yep — everyone starts at $15. Small, but the climb begins here.':
      'Oo — lahat ay nagsisimula sa $15. Maliit, pero dito nagsisimula ang pag-akyat.',
   'Close, but no. Level 1 starts everyone at a $15 limit.': 'Muntik na, pero hindi. Lahat ay nagsisimula sa Level 1 na may $15 na limit.',
   'Your limit is $20. You borrow $10 and repay on time. What happens?':
      '$20 ang limit mo. Humiram ka ng $10 at nagbayad on time. Ano ang mangyayari?',
   'Can you skip from $15 straight to $60?': 'Puwede bang lumaktaw mula $15 diretso sa $60?',
   'Credit limit growing from fifteen to sixty dollars': 'Lumalaking credit limit mula labinlimang dolyar hanggang animnapung dolyar',
   // src/i18n/coverage/filG.ts
   'Repay your $15 loan on time': 'Bayaran on time ang $15 loan mo',
   'Repay your $20 loan on time': 'Bayaran on time ang $20 loan mo',
   'Repay your $40 loan on time': 'Bayaran on time ang $40 loan mo',
   'Repay your $60 loan on time': 'Bayaran on time ang $60 loan mo',
   'Repay your $80 loan on time': 'Bayaran on time ang $80 loan mo',
   'Repay your $100 loan on time': 'Bayaran on time ang $100 loan mo',
   'Repay your $120 loan on time': 'Bayaran on time ang $120 loan mo',
   'You start at $15. Each full-limit loan you repay on time raises your limit, and your Dashboard shows your next one.':
      'Magsisimula ka sa $15. Bawat full-limit na loan na nabayaran mo on time ay nagpapataas ng limit mo, at nasa Dashboard mo ang susunod.',
   'You jump to $40': 'Tatalon ka sa $40',
   'You drop to $15': 'Bababa ka sa $15',
   'How your borrowing limit grows $15 → $20 → $40 → $60 as you repay.':
      'Kung paano lumalaki ang borrowing limit mo $15 → $20 → $40 → $60 habang nagbabayad ka.',
   '…and $10 more for each level after that.': '…at dagdag na $10 sa bawat susunod na level.',
   'Start at $15 and grow as you repay': 'Simula sa $15, tumataas habang nagbabayad ka',
   // src/i18n/coverage/filLanding.ts
   'Direct Moo-lender-to-Borrower $15 microloans. Unlock more credit when you repay.':
      '$15 na microloan, direkta mula moo-lender papunta sa borrower. Mag-unlock ng mas malaking credit kapag nagbayad ka.',
   // src/i18n/screenTranslations.ts
   'If your limit is $15, a $15 credit-building loan can unlock $25. A smaller loan builds trust, but it does not level you up.':
      'Kung $15 ang limit mo, puwedeng mag-unlock ng $25 ang $15 na credit-building loan. Bumubuo ng tiwala ang mas maliit na loan, pero hindi ka nito pinapa-level up.',
   'If your current level allows $15, the credit-building request is $15.':
      'Kung $15 ang allowed sa current level mo, $15 ang credit-building request.',
   'Borrow $15 and repay funded terms on time': 'Humiram ng $15 at bayaran on time ang napondohang terms',
   'Borrow $20 and repay funded terms on time': 'Humiram ng $20 at bayaran on time ang napondohang terms',
   'Borrow $40 and repay funded terms on time': 'Humiram ng $40 at bayaran on time ang napondohang terms',
   'If your current limit is $15': 'Kung $15 ang current limit mo',
   'Can unlock $20': 'Puwedeng mag-unlock ng $20'
};

export const indonesianLadderGateClosed: Record<string, string> = {
   // src/i18n/coverage/idB.ts
   'Borrow $15 and repay funded terms on time': 'Pinjam $15 dan bayar kembali sesuai ketentuan tepat waktu',
   'Borrow $20 and repay funded terms on time': 'Pinjam $20 dan bayar kembali sesuai ketentuan tepat waktu',
   'Borrow $40 and repay funded terms on time': 'Pinjam $40 dan bayar kembali sesuai ketentuan tepat waktu',
   'Borrow $60 and repay funded terms on time': 'Pinjam $60 dan bayar kembali sesuai ketentuan tepat waktu',
   'Borrow $80 and repay funded terms on time': 'Pinjam $80 dan bayar kembali sesuai ketentuan tepat waktu',
   'Borrow $100 and repay funded terms on time': 'Pinjam $100 dan bayar kembali sesuai ketentuan tepat waktu',
   'Borrow $120 and repay funded terms on time': 'Pinjam $120 dan bayar kembali sesuai ketentuan tepat waktu',
   'Can unlock $20': 'Bisa membuka $20',
   'If your current level allows $15, the credit-building request is $15.':
      'Jika level kamu saat ini mengizinkan $15, permintaan Credit-Building Loan-nya adalah $15.',
   'How Moodeng credit levels work: you start at $15 and your limit grows each time you repay a full-limit loan on time, plus trust-building vs credit-building loans.':
      'Cara kerja level kredit Moodeng: kamu mulai dari $15 dan limitmu naik setiap kali kamu melunasi pinjaman batas penuh tepat waktu, plus pinjaman trust-building vs credit-building.',
   'If your limit is $15, a $15 credit-building loan can unlock $25. A smaller loan builds trust, but it does not level you up.':
      'Jika limit kamu $15, Credit-Building Loan sebesar $15 bisa membuka $25. Pinjaman yang lebih kecil membangun kepercayaan, tetapi tidak menaikkan level kamu.',
   'If your current limit is $15': 'Jika limit kamu saat ini $15',
   'Yes — small loans are exactly what Moodeng is for. New borrowers start at a $15 limit, with no minimum amount, no subscription, and no fees. You request what you need up to your current limit (in the Philippines every loan is 30 days with a flat 10%), and moo-lenders decide whether to fund you. Each full-limit loan you repay on time raises your limit, so you can start small and grow into larger loans only when you are ready.':
      'Ya — pinjaman kecil memang tujuan Moodeng. Peminjam baru mulai dengan limit $15, tanpa jumlah minimum, tanpa langganan, dan tanpa biaya. Kamu mengajukan yang kamu butuhkan sampai limitmu saat ini (di Filipina setiap pinjaman berjangka 30 hari dengan biaya tetap 10%), dan moo-lender memutuskan apakah akan mendanaimu. Setiap pinjaman batas penuh yang kamu lunasi tepat waktu menaikkan limitmu, jadi kamu bisa mulai kecil dan naik ke pinjaman lebih besar saat sudah siap.',
   "Yes — you can have more than one active loan at the same time, as long as the new amount fits within your available credit limit. Your available limit is your current level's limit (it starts at $15) minus what you already owe on active loans. If your current loans already use your whole limit, repay some or all before requesting more. Some accounts may also have a cap on how many loans can be active at once — if the app says you've reached your maximum, repay one first.":
      'Bisa — kamu bisa punya lebih dari satu pinjaman aktif sekaligus, selama jumlah barunya masih muat dalam limit kredit yang tersedia. Limit yang tersedia adalah limit level kamu saat ini (mulai dari $15) dikurangi apa yang sudah kamu utang di pinjaman aktif. Jika pinjaman aktifmu sudah memakai seluruh limitmu, bayar kembali sebagian atau semuanya sebelum mengajukan lagi. Beberapa akun juga mungkin punya batas berapa banyak pinjaman yang bisa aktif sekaligus — jika aplikasi bilang kamu sudah mencapai batas maksimum, bayar kembali salah satunya dulu.',
   'Start at $15 and grow as you repay': 'Mulai $15, naik saat kamu melunasi',
   'Credit Levels control how much you can borrow at a time. Everyone starts at Level 1 with a $15 limit. You move up by completing a Credit-Building Loan — a loan at your full current limit, repaid in full and on time, in the 2nd half of the loan. Each one raises your limit, and your Dashboard always shows your next limit.':
      'Level Kredit mengatur berapa banyak yang bisa kamu pinjam sekaligus. Semua orang mulai di Level 1 dengan limit $15. Kamu naik level dengan menyelesaikan Credit-Building Loan — pinjaman sebesar limit penuhmu saat ini, dilunasi penuh dan tepat waktu, di paruh kedua masa pinjaman. Setiap pinjaman menaikkan limitmu, dan Dashboard selalu menunjukkan limit berikutnya.',
   'From $15 upward': 'Mulai dari $15 ke atas',
   // src/i18n/coverage/idC.ts
   'Level 2 unlocked': 'Level 2 terbuka',
   'Your Credit Level is your borrowing limit. Everyone starts at $15 — and it grows each time you repay a full-limit loan on time.':
      'Level Kredit kamu adalah limit pinjamanmu. Semua orang mulai dari $15 — dan limitnya naik setiap kali kamu membayar kembali pinjaman senilai limit penuh tepat waktu.',
   'Level 1 unlocks $15 — small on purpose, since you have no history yet.':
      'Level 1 membuka $15 — sengaja dibuat kecil, karena kamu belum punya riwayat.',
   'A Credit Level is your borrowing limit. Everyone starts at Level 1 with a $15 limit, and the limit grows as you complete Credit-Building Loans.':
      'Level Kredit adalah limit pinjamanmu. Semua orang mulai dari Level 1 dengan limit $15, dan limitnya naik seiring kamu menyelesaikan Credit-Building Loan.',
   'Why does the limit start at only $15?': 'Kenapa limitnya cuma mulai dari $15?',
   'How long does it take to reach the $60 level?': 'Berapa lama waktu yang dibutuhkan untuk mencapai level $60?',
   'What borrowing limit does everyone start with?': 'Semua orang mulai dengan limit pinjaman berapa?',
   'Yep — everyone starts at $15. Small, but the climb begins here.':
      'Yup — semua orang mulai dari $15. Kecil, tapi dari sinilah perjalanannya dimulai.',
   'Close, but no. Level 1 starts everyone at a $15 limit.':
      'Hampir benar, tapi belum tepat. Level 1 membuat semua orang mulai dengan limit $15.',
   'Your limit is $20. You borrow $10 and repay on time. What happens?':
      'Limitmu $20. Kamu meminjam $10 dan membayar tepat waktu. Apa yang terjadi?',
   'Can you skip from $15 straight to $60?': 'Bisakah kamu langsung melompat dari $15 ke $60?',
   'Credit limit growing from fifteen to sixty dollars': 'Limit kredit naik dari lima belas menjadi enam puluh dolar',
   // src/i18n/coverage/idG.ts
   'Repay your $15 loan on time': 'Bayar kembali pinjaman $15 kamu tepat waktu',
   'Repay your $20 loan on time': 'Bayar kembali pinjaman $20 kamu tepat waktu',
   'Repay your $40 loan on time': 'Bayar kembali pinjaman $40 kamu tepat waktu',
   'Repay your $60 loan on time': 'Bayar kembali pinjaman $60 kamu tepat waktu',
   'Repay your $80 loan on time': 'Bayar kembali pinjaman $80 kamu tepat waktu',
   'Repay your $100 loan on time': 'Bayar kembali pinjaman $100 kamu tepat waktu',
   'Repay your $120 loan on time': 'Bayar kembali pinjaman $120 kamu tepat waktu',
   'You start at $15. Each full-limit loan you repay on time raises your limit, and your Dashboard shows your next one.':
      'Kamu mulai dari $15. Setiap pinjaman batas penuh yang kamu lunasi tepat waktu menaikkan limitmu, dan Dashboard menunjukkan limit berikutnya.',
   'You jump to $40': 'Kamu langsung naik ke $40',
   'You drop to $15': 'Kamu turun ke $15',
   'How your borrowing limit grows $15 → $20 → $40 → $60 as you repay.':
      'Bagaimana limit pinjamanmu naik $15 → $20 → $40 → $60 saat kamu membayar kembali.',
   '…and $10 more for each level after that.': '…dan tambah $10 untuk setiap level berikutnya.',
   // src/i18n/coverage/idLanding.ts
   'Direct Moo-lender-to-Borrower $15 microloans. Unlock more credit when you repay.':
      'Pinjaman mikro $15 langsung dari moo-lender ke peminjam. Buka limit kredit lebih besar saat kamu membayar kembali.'
};

export const thaiLadderGateClosed: Record<string, string> = {
   // src/i18n/coverage/thB.ts
   'If your limit is $15, a $15 credit-building loan can unlock $25. A smaller loan builds trust, but it does not level you up.':
      'หากวงเงินของคุณคือ $15 การกู้ Credit-Building Loan จำนวน $15 จะปลดล็อกวงเงิน $25 ได้ เงินกู้ที่น้อยกว่านั้นช่วยสร้างความน่าเชื่อถือ แต่ไม่ได้เพิ่มระดับของคุณ',
   'If your current limit is $15': 'หากวงเงินปัจจุบันของคุณคือ $15',
   'Borrow $15 and repay funded terms on time': 'ยืม $15 และชำระคืนตามเงื่อนไขให้ตรงเวลา',
   'Borrow $20 and repay funded terms on time': 'ยืม $20 และชำระคืนตามเงื่อนไขให้ตรงเวลา',
   'Borrow $40 and repay funded terms on time': 'ยืม $40 และชำระคืนตามเงื่อนไขให้ตรงเวลา',
   'Borrow $60 and repay funded terms on time': 'ยืม $60 และชำระคืนตามเงื่อนไขให้ตรงเวลา',
   'Borrow $80 and repay funded terms on time': 'ยืม $80 และชำระคืนตามเงื่อนไขให้ตรงเวลา',
   'Borrow $100 and repay funded terms on time': 'ยืม $100 และชำระคืนตามเงื่อนไขให้ตรงเวลา',
   'Borrow $120 and repay funded terms on time': 'ยืม $120 และชำระคืนตามเงื่อนไขให้ตรงเวลา',
   'Can unlock $20': 'ปลดล็อก $20 ได้',
   'If your current level allows $15, the credit-building request is $15.':
      'หากระดับปัจจุบันของคุณให้วงเงิน $15 คำขอ Credit-Building Loan ก็คือ $15',
   'How Moodeng credit levels work: you start at $15 and your limit grows each time you repay a full-limit loan on time, plus trust-building vs credit-building loans.':
      'ระดับเครดิตของ Moodeng ทำงานอย่างไร: คุณเริ่มที่ $15 และวงเงินจะเพิ่มขึ้นทุกครั้งที่คุณชำระคืนเงินกู้เต็มวงเงินตรงเวลา พร้อมเงินกู้ trust-building และ credit-building',
   'Yes — small loans are exactly what Moodeng is for. New borrowers start at a $15 limit, with no minimum amount, no subscription, and no fees. You request what you need up to your current limit (in the Philippines every loan is 30 days with a flat 10%), and moo-lenders decide whether to fund you. Each full-limit loan you repay on time raises your limit, so you can start small and grow into larger loans only when you are ready.':
      'ใช่ — Moodeng ทำมาเพื่อเงินกู้ก้อนเล็กโดยเฉพาะ ผู้กู้ใหม่เริ่มที่วงเงิน $15 ไม่มีขั้นต่ำ ไม่มีค่าสมาชิก และไม่มีค่าธรรมเนียม คุณขอกู้ตามที่ต้องการได้ไม่เกินวงเงินปัจจุบัน (ในฟิลิปปินส์ ทุกเงินกู้มีระยะ 30 วันและค่าใช้จ่ายคงที่ 10%) และ moo-lender จะตัดสินใจว่าจะให้กู้หรือไม่ ทุกครั้งที่คุณชำระคืนเงินกู้เต็มวงเงินตรงเวลา วงเงินจะเพิ่มขึ้น คุณจึงเริ่มจากน้อย ๆ แล้วค่อยขยับไปกู้ก้อนใหญ่เมื่อพร้อม',
   "Yes — you can have more than one active loan at the same time, as long as the new amount fits within your available credit limit. Your available limit is your current level's limit (it starts at $15) minus what you already owe on active loans. If your current loans already use your whole limit, repay some or all before requesting more. Some accounts may also have a cap on how many loans can be active at once — if the app says you've reached your maximum, repay one first.":
      'ได้ — คุณสามารถมีเงินกู้ที่กำลังดำเนินอยู่มากกว่าหนึ่งรายการพร้อมกัน ตราบใดที่จำนวนใหม่ยังอยู่ในวงเงินที่คุณใช้ได้ วงเงินที่ใช้ได้ของคุณคือวงเงินของระดับปัจจุบัน (เริ่มต้นที่ $15) ลบด้วยยอดที่คุณเป็นหนี้อยู่แล้วในเงินกู้ที่กำลังดำเนินอยู่ หากเงินกู้ปัจจุบันของคุณใช้วงเงินเต็มแล้ว ให้ชำระคืนบางส่วนหรือทั้งหมดก่อนขอเพิ่ม บางบัญชีอาจมีการจำกัดจำนวนเงินกู้ที่เปิดพร้อมกันได้ด้วย — หากแอปแจ้งว่าคุณถึงจำนวนสูงสุดแล้ว ให้ชำระคืนสักรายการก่อน',
   'Start at $15 and grow as you repay': 'เริ่มที่ $15 และเพิ่มขึ้นเมื่อคุณชำระคืน',
   'Credit Levels control how much you can borrow at a time. Everyone starts at Level 1 with a $15 limit. You move up by completing a Credit-Building Loan — a loan at your full current limit, repaid in full and on time, in the 2nd half of the loan. Each one raises your limit, and your Dashboard always shows your next limit.':
      'ระดับเครดิตกำหนดว่าคุณกู้ได้ครั้งละเท่าไร ทุกคนเริ่มที่ระดับ 1 ด้วยวงเงิน $15 คุณจะเลื่อนระดับเมื่อทำ Credit-Building Loan สำเร็จ คือกู้เต็มวงเงินปัจจุบัน แล้วชำระคืนเต็มจำนวนตรงเวลาในครึ่งหลังของระยะเงินกู้ แต่ละครั้งจะเพิ่มวงเงินของคุณ และแดชบอร์ดจะแสดงวงเงินถัดไปของคุณเสมอ',
   'From $15 upward': 'จาก $15 ขึ้นไป',
   // src/i18n/coverage/thC.ts
   'Level 2 unlocked': 'ปลดล็อกระดับ 2 แล้ว',
   'Your Credit Level is your borrowing limit. Everyone starts at $15 — and it grows each time you repay a full-limit loan on time.':
      'ระดับเครดิตของคุณคือวงเงินกู้ของคุณ ทุกคนเริ่มต้นที่ $15 และวงเงินจะเพิ่มขึ้นทุกครั้งที่คุณชำระคืนเงินกู้เต็มวงเงินตรงเวลา',
   'Level 1 unlocks $15 — small on purpose, since you have no history yet.':
      'ระดับ 1 ปลดล็อกวงเงิน $15 ซึ่งตั้งใจให้น้อย เพราะคุณยังไม่มีประวัติ',
   'A Credit Level is your borrowing limit. Everyone starts at Level 1 with a $15 limit, and the limit grows as you complete Credit-Building Loans.':
      'ระดับเครดิตคือวงเงินกู้ของคุณ ทุกคนเริ่มต้นที่ระดับ 1 ด้วยวงเงิน $15 และวงเงินจะเพิ่มขึ้นเมื่อคุณทำ Credit-Building Loan สำเร็จ',
   'Why does the limit start at only $15?': 'ทำไมวงเงินเริ่มต้นเพียง $15?',
   'How long does it take to reach the $60 level?': 'ต้องใช้เวลานานแค่ไหนถึงจะถึงระดับวงเงิน $60?',
   'What borrowing limit does everyone start with?': 'ทุกคนเริ่มต้นด้วยวงเงินกู้เท่าไร?',
   'Yep — everyone starts at $15. Small, but the climb begins here.':
      'ใช่แล้ว — ทุกคนเริ่มต้นที่ $15 น้อยก็จริง แต่การไต่ระดับเริ่มต้นที่นี่',
   'Close, but no. Level 1 starts everyone at a $15 limit.': 'ใกล้เคียงแต่ไม่ถูกต้อง ระดับ 1 เริ่มต้นทุกคนด้วยวงเงิน $15',
   'Your limit is $20. You borrow $10 and repay on time. What happens?': 'วงเงินของคุณคือ $20 คุณยืม $10 และชำระคืนตรงเวลา จะเกิดอะไรขึ้น?',
   'Can you skip from $15 straight to $60?': 'คุณสามารถข้ามจาก $15 ไปที่ $60 ได้โดยตรงหรือไม่?',
   'Credit limit growing from fifteen to sixty dollars': 'วงเงินกู้ที่เพิ่มขึ้นจากสิบห้าเป็นหกสิบดอลลาร์',
   // src/i18n/coverage/thG.ts
   'Repay your $15 loan on time': 'ชำระคืนเงินกู้ $15 ของคุณตรงเวลา',
   'Repay your $20 loan on time': 'ชำระคืนเงินกู้ $20 ของคุณตรงเวลา',
   'Repay your $40 loan on time': 'ชำระคืนเงินกู้ $40 ของคุณตรงเวลา',
   'Repay your $60 loan on time': 'ชำระคืนเงินกู้ $60 ของคุณตรงเวลา',
   'Repay your $80 loan on time': 'ชำระคืนเงินกู้ $80 ของคุณตรงเวลา',
   'Repay your $100 loan on time': 'ชำระคืนเงินกู้ $100 ของคุณตรงเวลา',
   'Repay your $120 loan on time': 'ชำระคืนเงินกู้ $120 ของคุณตรงเวลา',
   'You start at $15. Each full-limit loan you repay on time raises your limit, and your Dashboard shows your next one.':
      'คุณเริ่มที่ $15 ทุกครั้งที่คุณชำระคืนเงินกู้เต็มวงเงินตรงเวลา วงเงินของคุณจะเพิ่มขึ้น และแดชบอร์ดจะแสดงวงเงินถัดไปของคุณ',
   'You jump to $40': 'คุณข้ามไปที่ $40 ทันที',
   'You drop to $15': 'คุณถูกลดลงไปที่ $15',
   'How your borrowing limit grows $15 → $20 → $40 → $60 as you repay.':
      'วงเงินกู้ของคุณเพิ่มขึ้น $15 → $20 → $40 → $60 เมื่อคุณชำระคืนอย่างไร',
   '…and $10 more for each level after that.': '…และเพิ่มอีก $10 ในแต่ละระดับถัดไป'
};

export const vietnameseLadderGateClosed: Record<string, string> = {
   // src/i18n/coverage/viB.ts
   'If your limit is $15, a $15 credit-building loan can unlock $25. A smaller loan builds trust, but it does not level you up.':
      'Nếu hạn mức của bạn là $15, một Credit-Building Loan $15 có thể mở khóa $25. Khoản vay nhỏ hơn giúp xây dựng niềm tin, nhưng không giúp bạn lên hạng.',
   'Borrow $15 and repay funded terms on time': 'Vay $15 và trả nợ đúng hạn',
   'Borrow $20 and repay funded terms on time': 'Vay $20 và trả nợ đúng hạn',
   'Borrow $40 and repay funded terms on time': 'Vay $40 và trả nợ đúng hạn',
   'Borrow $60 and repay funded terms on time': 'Vay $60 và trả nợ đúng hạn',
   'Borrow $80 and repay funded terms on time': 'Vay $80 và trả nợ đúng hạn',
   'Borrow $100 and repay funded terms on time': 'Vay $100 và trả nợ đúng hạn',
   'Borrow $120 and repay funded terms on time': 'Vay $120 và trả nợ đúng hạn',
   'If your current limit is $15': 'Nếu hạn mức hiện tại của bạn là $15',
   'Can unlock $20': 'Có thể mở khóa $20',
   'If your current level allows $15, the credit-building request is $15.':
      'Nếu hạng hiện tại của bạn cho phép vay $15, thì yêu cầu Credit-Building Loan là $15.',
   'How Moodeng credit levels work: you start at $15 and your limit grows each time you repay a full-limit loan on time, plus trust-building vs credit-building loans.':
      'Cách hoạt động của hạng tín dụng Moodeng: bạn bắt đầu với $15 và hạn mức tăng mỗi khi bạn trả đúng hạn một khoản vay toàn hạn mức, cùng với khoản vay trust-building và credit-building.',
   'Yes — small loans are exactly what Moodeng is for. New borrowers start at a $15 limit, with no minimum amount, no subscription, and no fees. You request what you need up to your current limit (in the Philippines every loan is 30 days with a flat 10%), and moo-lenders decide whether to fund you. Each full-limit loan you repay on time raises your limit, so you can start small and grow into larger loans only when you are ready.':
      'Đúng vậy — Moodeng được làm ra cho các khoản vay nhỏ. Người vay mới bắt đầu với hạn mức $15, không có mức tối thiểu, không thuê bao và không phí. Bạn yêu cầu số tiền cần thiết trong hạn mức hiện tại (ở Philippines mỗi khoản vay là 30 ngày với mức phí cố định 10%), và moo-lender quyết định có cấp vốn cho bạn hay không. Mỗi khoản vay toàn hạn mức bạn trả đúng hạn sẽ nâng hạn mức, nên bạn có thể bắt đầu nhỏ và vay lớn hơn khi đã sẵn sàng.',
   "Yes — you can have more than one active loan at the same time, as long as the new amount fits within your available credit limit. Your available limit is your current level's limit (it starts at $15) minus what you already owe on active loans. If your current loans already use your whole limit, repay some or all before requesting more. Some accounts may also have a cap on how many loans can be active at once — if the app says you've reached your maximum, repay one first.":
      'Có — bạn có thể có nhiều hơn một khoản vay đang hoạt động cùng lúc, miễn là số tiền mới nằm trong hạn mức tín dụng khả dụng của bạn. Hạn mức khả dụng của bạn là hạn mức của hạng hiện tại (bắt đầu từ $15) trừ đi số tiền bạn đang nợ trên các khoản vay đang hoạt động. Nếu các khoản vay hiện tại của bạn đã dùng hết hạn mức, hãy trả một phần hoặc toàn bộ trước khi yêu cầu thêm. Một số tài khoản cũng có thể có giới hạn về số lượng khoản vay được hoạt động cùng lúc — nếu ứng dụng báo bạn đã đạt mức tối đa, hãy trả một khoản trước.',
   'Start at $15 and grow as you repay': 'Bắt đầu $15, tăng dần khi bạn trả nợ',
   'Credit Levels control how much you can borrow at a time. Everyone starts at Level 1 with a $15 limit. You move up by completing a Credit-Building Loan — a loan at your full current limit, repaid in full and on time, in the 2nd half of the loan. Each one raises your limit, and your Dashboard always shows your next limit.':
      'Hạng tín dụng quyết định bạn có thể vay bao nhiêu mỗi lần. Ai cũng bắt đầu ở Hạng 1 với hạn mức $15. Bạn lên hạng bằng cách hoàn thành một Credit-Building Loan — khoản vay bằng toàn bộ hạn mức hiện tại, trả đủ và đúng hạn, trong nửa sau của khoản vay. Mỗi lần như vậy sẽ nâng hạn mức của bạn, và Bảng điều khiển luôn hiển thị hạn mức tiếp theo.',
   'From $15 upward': 'Từ $15 trở lên',
   // src/i18n/coverage/viC.ts
   'Level 2 unlocked': 'Đã mở khóa Hạng 2',
   'Your Credit Level is your borrowing limit. Everyone starts at $15 — and it grows each time you repay a full-limit loan on time.':
      'Hạng tín dụng chính là hạn mức vay của bạn. Mọi người đều bắt đầu ở $15 — và hạn mức này tăng lên mỗi khi bạn trả đúng hạn một khoản vay bằng toàn bộ hạn mức.',
   'Level 1 unlocks $15 — small on purpose, since you have no history yet.':
      'Hạng 1 mở khóa $15 — cố tình nhỏ, vì bạn chưa có lịch sử vay.',
   'A Credit Level is your borrowing limit. Everyone starts at Level 1 with a $15 limit, and the limit grows as you complete Credit-Building Loans.':
      'Hạng tín dụng chính là hạn mức vay của bạn. Mọi người đều bắt đầu ở Hạng 1 với hạn mức $15, và hạn mức này tăng lên khi bạn hoàn thành các Credit-Building Loan.',
   'Why does the limit start at only $15?': 'Vì sao hạn mức chỉ bắt đầu ở $15?',
   'How long does it take to reach the $60 level?': 'Mất bao lâu để đạt đến hạng $60?',
   'What borrowing limit does everyone start with?': 'Mọi người bắt đầu với hạn mức vay là bao nhiêu?',
   'Yep — everyone starts at $15. Small, but the climb begins here.':
      'Đúng vậy — mọi người đều bắt đầu ở $15. Nhỏ thôi, nhưng hành trình nâng hạng bắt đầu từ đây.',
   'Close, but no. Level 1 starts everyone at a $15 limit.':
      'Gần đúng rồi, nhưng chưa chính xác. Hạng 1 bắt đầu với hạn mức $15 cho tất cả mọi người.',
   'Your limit is $20. You borrow $10 and repay on time. What happens?':
      'Hạn mức của bạn là $20. Bạn vay $10 và trả đúng hạn. Điều gì sẽ xảy ra?',
   'Can you skip from $15 straight to $60?': 'Bạn có thể nhảy thẳng từ $15 lên $60 không?',
   'Credit limit growing from fifteen to sixty dollars': 'Hạn mức tín dụng tăng dần từ mười lăm lên sáu mươi đô la',
   // src/i18n/coverage/viE.ts
   'Credit Levels set how much you can borrow on Moodeng Credit. You start at $15 and your limit grows each time you repay a full-limit loan on time. Learn what a Credit-Building Loan is and how to unlock your next level.':
      'Hạng tín dụng quyết định bạn có thể vay bao nhiêu trên Moodeng Credit. Bạn bắt đầu với $15 và hạn mức tăng mỗi khi bạn trả đúng hạn một khoản vay toàn hạn mức. Tìm hiểu Credit-Building Loan là gì và cách mở khóa hạng tiếp theo.',
   'Repay your $15 loan on time': 'Trả khoản vay $15 đúng hạn',
   'Repay your $20 loan on time': 'Trả khoản vay $20 đúng hạn',
   'Repay your $40 loan on time': 'Trả khoản vay $40 đúng hạn',
   'Repay your $60 loan on time': 'Trả khoản vay $60 đúng hạn',
   'Repay your $80 loan on time': 'Trả khoản vay $80 đúng hạn',
   'Repay your $100 loan on time': 'Trả khoản vay $100 đúng hạn',
   'Repay your $120 loan on time': 'Trả khoản vay $120 đúng hạn',
   'You start at $15. Each full-limit loan you repay on time raises your limit, and your Dashboard shows your next one.':
      'Bạn bắt đầu với $15. Mỗi khoản vay toàn hạn mức bạn trả đúng hạn sẽ nâng hạn mức của bạn, và Bảng điều khiển hiển thị hạn mức tiếp theo.',
   'You jump to $40': 'Bạn nhảy lên $40',
   'You drop to $15': 'Bạn tụt xuống $15',
   'How your borrowing limit grows $15 → $20 → $40 → $60 as you repay.':
      'Hạn mức vay của bạn tăng $15 → $20 → $40 → $60 như thế nào khi bạn trả nợ.',
   // src/i18n/coverage/viG.ts
   '…and $10 more for each level after that.': '…và cộng thêm $10 cho mỗi hạng tiếp theo.'
};
