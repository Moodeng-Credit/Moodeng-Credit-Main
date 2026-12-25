export interface FAQItem {
   id: string;
   question: string;
   answer: string;
}

export const FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'What is Moodeng Credit?',
      answer: `Moodeng Credit is a borrowing platform that lets you request short-term loans in USDC while earning Pandesal points in your Moodeng account. Pay on time, earn Pandesal, get luckier.

Instead of focusing on traditional credit scores, Moodeng helps you build trust through responsible borrowing and on-time repayments. Over time, this trust allows you to unlock higher Credit Levels and request larger loan amounts.

Your Pandesal points aren't locked inside one app. They're designed to reflect your reliability and help you build a reputation you can carry forward.`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'How does borrowing on Moodeng work?',
      answer: `You post a loan request from the Request Board with the amount you need (up to your current limit) and the reason. In the Philippines every loan is the same: 30 days and a flat 10% (example: borrow $15, pay back $16.50). You only choose the amount.

Moo-lenders browse open requests and choose which to fund. Once a moo-lender funds you, USDC is transferred directly to your wallet. You repay by the due date from any wallet that holds USDC. Borrow your full limit and pay it back on time, and your limit will probably go up. Your Dashboard shows the best days to pay.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'What are Pandesal points and how are they calculated?',
      answer: `Your Pandesal points are a reputation signal that reflects how reliably you repay loans.

They go up with on-time, in-full repayments and drop with late payments or defaults. Moo-lenders use them to gauge risk when deciding whether to fund your requests.`
   },
   {
      id: 'what-is-a-credit-level',
      question: 'What is a Credit Level?',
      answer: `Credit Levels control how much you can borrow at a time.

You start at Level 1 with a small limit. Repay a full-limit Credit-Building loan in full and on time, and your limit will probably go up to the next level. Your Dashboard always shows your limit.`
   },
   {
      id: 'what-is-a-base-wallet',
      question: 'Which wallet does Moodeng use?',
      answer: `Borrowers on Moodeng use the Instant Wallet by default. It's Moodeng's own wallet, created straight from your Moodeng login: no app to download and no seed phrase to write down. Your loan lands in it, and it's fully yours — you can export its key anytime.

The Instant Wallet runs on Base, a Layer 2 blockchain network built by Coinbase, designed for fast, cheap, secure crypto transactions. Moodeng uses Base for one big reason: gasless USDC transactions. Sending or receiving USDC with the Instant Wallet or a Base Account on Base costs nothing in network fees. When you receive a loan, the full amount lands in your wallet. When you repay, the moo-lender gets every cent back.

Prefer a Base Account? You can connect one instead. A Base Account is the Base app's smart wallet — also passwordless and seedless, so you sign in with email or passkey and there's no 12-word recovery phrase to lose. For moo-lenders, we recommend a Base Account. Moo-lenders can also use an Instant Wallet or connect another wallet (like MetaMask) — the Instant Wallet and a Base Account keep transactions gasless.`
   },
   {
      id: 'what-is-usdc',
      question: 'What is USDC, and why does Moodeng use it?',
      answer: `USDC is a stablecoin pegged 1:1 to the US dollar, issued by Circle, a regulated US financial company. One USDC always equals one dollar, which means loan amounts on Moodeng don't fluctuate with crypto market swings — a $20 loan today is still worth $20 at repayment.

Moodeng uses USDC because it solves problems that both traditional currencies and other cryptocurrencies have. USD bank transfers take days, require both sides to have the right banking infrastructure, and often have fees. Volatile cryptocurrencies like Bitcoin or ETH can swing 10–20% during a loan's lifetime, exposing both sides to currency risk on top of repayment risk. USDC has neither problem.

USDC also moves anywhere in the world in seconds, is widely accepted by every major exchange (you can convert it to your local currency on Coinbase, Binance, Kraken, or local on/off-ramps), and is gasless when used on Base. It works whether you're in Manila, Lagos, or Mumbai.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Does Moodeng charge fees?',
      answer: `No. Moodeng Credit is free to use. There are no platform fees on borrowing, no fees on lending, no monthly subscriptions, no setup costs. 100% of what a moo-lender funds reaches the borrower, and 100% of a repayment reaches the moo-lender.

Network fees (gas) are also zero when you use your Instant Wallet or a Base Account on Base. So the only cost of using Moodeng is the flat 10% on each loan (example: borrow $15, pay back $16.50) — and that goes to the moo-lender, not to us.

How do we keep things free? We don't take a cut. Our future business model is the IOU token, which we'll launch via airdrop to active moo-lenders. Until then, Moodeng is fully fee-free.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'How does Moodeng help fight illegal OLAs and 5-6?',
      answer: `Illegal OLAs (online lending apps) and 5-6 lenders charge 20–100% interest a week, threaten borrowers, and trap people in debt cycles. Lenders like these are a global problem. Hundreds of millions of unbanked and underbanked people have nowhere else to turn for emergency cash, and end up paying multiples of what they borrowed, over and over.

Moodeng Credit is built as a fairer alternative. Every loan has the same simple price, a flat 10% for 30 days, shown before you ask — no hidden charges, no compounding tricks, and a late payment doesn't grow what you owe. Small starter loans match what borrowers actually need for short-term emergencies, paired with a credit-building system: as you prove reliability, your limit will probably go up.

There's no collateral and no bank account required — just a quick identity check (an ID photo and a selfie, or World ID) and a wallet (Moodeng's Instant Wallet, set up from your login, or a Base Account if you prefer). Anyone with a phone can access loans. And your reputation travels with you (linked to your wallet and verified identity), so you build genuine credit history that moo-lenders trust — instead of staying stuck in a cycle.

We don't claim to replace banks for everyone. But for the people currently using illegal OLAs or 5-6 because they have no other option, Moodeng aims to be a safer, fairer, more dignified path.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'What is a credit-building loan?',
      answer: `A credit-building loan is a loan you take out specifically to grow your credit limit on Moodeng. To qualify as one, the loan must be at your full current Credit Level limit — not below it.

Here's how it works. You start at Credit Level 1 with a small borrowing limit. Borrow your full limit and repay it on time, and your limit will probably go up, little by little. Your Dashboard always shows your limit and the best days to pay.

Smaller loans below your full limit are called Trust-Building Loans. Those still help — they grow your repayment record and reputation with moo-lenders — but they don't raise your Credit Level. So if your goal is to build credit and unlock larger loans, you specifically want to take out and repay full-limit Credit-Building Loans.

Unlike a bank credit card or traditional credit-builder product, Moodeng's credit isn't reported to a credit bureau. It's tracked on-chain, tied to your wallet and verified identity, and portable across any platform that integrates with the system.`
   },
   {
      id: 'small-loan',
      question: 'Can I get a small loan with Moodeng?',
      answer: `Yes — small loans are exactly what Moodeng is built for. New borrowers start with a small limit, and the platform was designed for short-term, low-amount lending: emergency cash, bridging gaps before payday, one-off expenses.

There are no minimum loan amounts, no monthly subscriptions, no setup costs, and no fees. You request what you need (up to your current Credit Level limit); in the Philippines every loan is 30 days with a flat 10%, and moo-lenders decide whether to fund you.

Repay a full-limit loan on time and your limit will probably go up, little by little. So you can start small to test the platform with low stakes, build your reputation, and grow into larger loans only as you're ready.`
   }
];

// The "will probably go up" lines, in every language below: NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
const FILIPINO_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Ano ang Moodeng Credit?',
      answer: `Ang Moodeng Credit ay borrowing platform kung saan puwede kang mag-request ng short-term loan sa USDC habang nag-iipon ng Pandesal points sa Moodeng account mo. Magbayad on time, mag-ipon ng Pandesal, mas swertehin.

Sa halip na umasa sa traditional credit score, tinutulungan ka ng Moodeng na bumuo ng tiwala sa pamamagitan ng responsableng paghiram at on-time na pagbabayad. Habang tumatagal, ang tiwalang ito ang nagbibigay-daan para ma-unlock mo ang mas mataas na Credit Level at makapag-request ng mas malalaking loan.

Hindi nakakulong sa iisang app ang Pandesal points mo. Ginawa ang mga ito para ipakita kung gaano ka maaasahan at para tulungan kang bumuo ng reputasyong madadala mo kahit saan.`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'Paano gumagana ang paghiram sa Moodeng?',
      answer: `Magpo-post ka ng loan request mula sa Request Board kasama ang halagang kailangan mo (hanggang sa limit mo ngayon) at ang dahilan. Sa Pilipinas, pare-pareho ang bawat loan: 30 araw at flat na 10% (halimbawa: hiram $15, bayad $16.50). Ang halaga lang ang pipiliin mo.

Titingnan ng mga moo-lender ang mga bukas na request at pipiliin kung alin ang popondohan nila. Kapag may moo-lender na nagpondo sa iyo, diretsong ipapadala ang USDC sa wallet mo. Magbabayad ka hanggang sa due date mula sa kahit anong wallet na may USDC. Hiramin ang buong limit mo at bayaran ito on time, at malamang tataas ang limit mo. Nasa Dashboard mo ang pinakamagandang araw para magbayad.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'Ano ang Pandesal points at paano ito kinakalkula?',
      answer: `Ang Pandesal points mo ay senyales ng reputasyon na nagpapakita kung gaano ka maaasahan sa pagbabayad ng mga loan.

Tumataas ito kapag nagbabayad ka nang on time at buo, at bumababa kapag late ang bayad o nag-default ka. Ginagamit ito ng mga moo-lender para timbangin ang risk kapag nagpapasya sila kung popondohan ang mga request mo.`
   },
   {
      id: 'what-is-a-credit-level',
      question: 'Ano ang Credit Level?',
      answer: `Ang Credit Level ang nagtatakda kung magkano ang puwede mong hiramin sa isang pagkakataon.

Magsisimula ka sa Level 1 na may maliit na limit. Bayaran nang buo at on time ang full-limit na Credit-Building Loan, at malamang tataas ang limit mo sa susunod na level. Laging nasa Dashboard mo ang limit mo.`
   },
   {
      id: 'what-is-a-base-wallet',
      question: 'Anong wallet ang ginagamit sa Moodeng?',
      answer: `Instant Wallet ang default na gamit ng mga borrower sa Moodeng. Ito ang sariling wallet ng Moodeng, na ginagawa diretso mula sa Moodeng login mo: walang app na ida-download at walang seed phrase na isusulat. Dito papasok ang loan mo, at sa iyo talaga ito — puwede mong i-export ang key nito anumang oras.

Tumatakbo ang Instant Wallet sa Base, isang Layer 2 blockchain network na ginawa ng Coinbase para sa mabilis, mura, at secure na crypto transaction. Isang malaking dahilan kung bakit Base ang gamit ng Moodeng: gasless na USDC transaction. Walang network fee ang pagpapadala o pagtanggap ng USDC gamit ang Instant Wallet o Base Account sa Base. Kapag nakatanggap ka ng loan, buong halaga ang papasok sa wallet mo. Kapag nagbayad ka, bawat sentimo ay babalik sa moo-lender.

Mas gusto mo ng Base Account? Puwede mo itong ikonekta sa halip. Ang Base Account ay smart wallet ng Base app — passwordless at seedless din, kaya email o passkey ang gamit mo sa pag-sign in at walang 12-word recovery phrase na puwedeng mawala. Para sa mga moo-lender, Base Account ang inirerekomenda namin. Puwede ring gumamit ang mga moo-lender ng Instant Wallet o magkonekta ng ibang wallet (gaya ng MetaMask) — gasless ang mga transaksyon kapag Instant Wallet o Base Account ang gamit.`
   },
   {
      id: 'what-is-usdc',
      question: 'Ano ang USDC, at bakit ito ginagamit ng Moodeng?',
      answer: `Ang USDC ay stablecoin na naka-peg 1:1 sa US dollar at ini-issue ng Circle, isang regulated na financial company sa US. Ang isang USDC ay laging katumbas ng isang dollar, kaya hindi gumagalaw ang halaga ng mga loan sa Moodeng kahit magbago ang crypto market — ang $20 loan ngayon ay $20 pa rin ang halaga pagdating ng bayaran.

Ginagamit ng Moodeng ang USDC dahil nilulutas nito ang mga problema ng tradisyonal na pera at ng ibang cryptocurrency. Inaabot ng ilang araw ang mga USD bank transfer, kailangan ng tamang banking infrastructure sa magkabilang panig, at madalas may fee pa. Ang mga volatile na cryptocurrency tulad ng Bitcoin o ETH ay puwedeng gumalaw nang 10–20% habang tumatakbo ang loan, kaya may currency risk pa ang dalawang panig bukod sa repayment risk. Wala sa dalawang problemang iyon ang USDC.

Naipapadala rin ang USDC kahit saan sa mundo sa loob ng ilang segundo, tinatanggap ito ng lahat ng malalaking exchange (puwede mo itong i-convert sa local currency mo sa Coinbase, Binance, Kraken, o sa mga local on/off-ramp), at gasless ito kapag ginamit sa Base. Gumagana ito saan ka man naroroon — sa Manila, Lagos, o Mumbai.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'May fees ba ang Moodeng?',
      answer: `Wala. Libre gamitin ang Moodeng Credit. Walang platform fee sa paghiram, walang fee sa pagpapahiram, walang monthly subscription, at walang setup cost. 100% ng pinondohan ng moo-lender ay napupunta sa borrower, at 100% ng bayad ay napupunta sa moo-lender.

Zero rin ang network fee (gas) kapag Instant Wallet o Base Account sa Base ang gamit mo. Kaya ang tanging gastos sa paggamit ng Moodeng ay ang flat na 10% sa bawat loan (halimbawa: hiram $15, bayad $16.50) — at napupunta ito sa moo-lender, hindi sa amin.

Paano namin napapanatiling libre ito? Hindi kami kumukuha ng parte. Ang future business model namin ay ang IOU token, na ilulunsad namin sa pamamagitan ng airdrop sa mga aktibong moo-lender. Hanggang sa panahong iyon, ganap na walang fee ang Moodeng.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Paano tumutulong ang Moodeng laban sa illegal OLA at 5-6?',
      answer: `Ang mga illegal OLA (online lending app) at 5-6 ay naniningil ng 20–100% na interes kada linggo, nananakot ng mga borrower, at ikinukulong ang mga tao sa paulit-ulit na utang. Problema sa buong mundo ang ganitong mga nagpapautang. Daan-daang milyong unbanked at underbanked na tao ang walang ibang malapitan para sa emergency cash, kaya paulit-ulit silang nagbabayad nang ilang beses na mas malaki kaysa sa hiniram nila.

Ginawa ang Moodeng Credit bilang mas patas na alternatibo. Iisa at simple ang presyo ng bawat loan, flat na 10% sa loob ng 30 araw, na makikita mo bago ka humiram — walang nakatagong singil, walang compounding na daya, at hindi lumalaki ang utang kapag na-late. Ang maliliit na starter loan ay tugma sa talagang kailangan ng mga borrower para sa short-term na emergency, kasama ang credit-building system: habang pinapatunayan mong maaasahan ka, malamang tataas ang limit mo.

Walang collateral at walang bank account na kailangan — mabilis na identity check lang (ID photo at selfie, o World ID) at wallet (ang Instant Wallet ng Moodeng na gagawin mula sa login mo, o Base Account kung mas gusto mo). Kahit sinong may phone ay puwedeng makahiram. At dala mo kahit saan ang reputasyon mo (naka-link sa wallet at verified identity mo), kaya nakakabuo ka ng tunay na credit history na pinagkakatiwalaan ng mga moo-lender — sa halip na manatiling nakakulong sa cycle.

Hindi namin sinasabing papalitan namin ang mga bangko para sa lahat. Pero para sa mga taong napipilitang lumapit sa illegal OLA o 5-6 dahil wala silang ibang pagpipilian, layunin ng Moodeng na maging mas ligtas, mas patas, at mas marangal na daan.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Ano ang credit-building loan?',
      answer: `Ang credit-building loan ay loan na kinukuha mo para mismo palakihin ang credit limit mo sa Moodeng. Para maituring na credit-building loan, dapat katumbas ito ng buong Credit Level limit mo ngayon — hindi mas mababa.

Ganito ito gumagana. Magsisimula ka sa Credit Level 1 na may maliit na borrowing limit. Hiramin ang buong limit mo at bayaran on time, at malamang tataas ang limit mo, paunti-unti. Laging nasa Dashboard mo ang limit mo at ang pinakamagandang araw para magbayad.

Ang mas maliliit na loan na mas mababa sa buong limit mo ay tinatawag na Trust-Building Loan. Nakakatulong pa rin ang mga ito — pinapalago nila ang repayment record at reputasyon mo sa mga moo-lender — pero hindi nila tinataas ang Credit Level mo. Kaya kung goal mong bumuo ng credit at mag-unlock ng mas malalaking loan, full-limit na Credit-Building Loan ang dapat mong kunin at bayaran.

Hindi tulad ng bank credit card o traditional na credit-builder product, hindi nire-report sa credit bureau ang credit sa Moodeng. Naka-track ito on-chain, nakatali sa wallet at verified identity mo, at madadala mo sa kahit anong platform na nakakonekta sa sistema.`
   },
   {
      id: 'small-loan',
      question: 'Puwede ba akong makakuha ng maliit na loan sa Moodeng?',
      answer: `Oo — para talaga sa maliliit na loan ginawa ang Moodeng. Nagsisimula ang mga bagong borrower sa maliit na limit, at ginawa ang platform para sa short-term at maliliit na halaga ng pautang: emergency cash, pantawid bago sumahod, o minsanang gastos.

Walang minimum na halaga ng loan, walang monthly subscription, walang setup cost, at walang fee. Ire-request mo ang kailangan mo (hanggang sa current Credit Level limit mo); sa Pilipinas, 30 araw at flat na 10% ang bawat loan, at ang mga moo-lender ang magpapasya kung popondohan ka nila.

Bayaran on time ang full-limit na loan at malamang tataas ang limit mo, paunti-unti. Kaya puwede kang magsimula sa maliit para subukan ang platform nang mababa ang risk, bumuo ng reputasyon, at lumipat sa mas malalaking loan kapag handa ka na.`
   }
];

const INDONESIAN_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Apa itu Moodeng Credit?',
      answer: `Moodeng Credit adalah platform pinjaman yang memungkinkan kamu mengajukan pinjaman jangka pendek dalam USDC sambil mengumpulkan poin Pandesal di akun Moodeng kamu. Bayar tepat waktu, dapat Pandesal, makin beruntung.

Alih-alih berfokus pada skor kredit tradisional, Moodeng membantu kamu membangun kepercayaan lewat pinjaman yang bertanggung jawab dan pembayaran kembali tepat waktu. Seiring waktu, kepercayaan ini membuka Level Kredit yang lebih tinggi dan jumlah pinjaman yang lebih besar.

Poin Pandesal kamu tidak terkunci di satu aplikasi. Poin ini dirancang untuk mencerminkan keandalan kamu dan membantu kamu membangun reputasi yang bisa kamu bawa ke mana pun.`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'Bagaimana cara meminjam di Moodeng?',
      answer: `Kamu membuat permintaan pinjaman dari papan permintaan dengan jumlah yang kamu butuhkan (sampai limit kamu saat ini) dan alasannya. Di Filipina, setiap pinjaman sama: 30 hari dengan bunga tetap 10% (contoh: pinjam $15, bayar kembali $16.50). Kamu hanya memilih jumlahnya.

Moo-lender melihat permintaan yang terbuka dan memilih mana yang ingin mereka danai. Setelah moo-lender mendanaimu, USDC dikirim langsung ke dompet kamu. Kamu membayar kembali paling lambat pada tanggal jatuh tempo, dari dompet mana pun yang berisi USDC. Pinjam sebesar limit penuhmu dan bayar kembali tepat waktu, lalu limit kamu kemungkinan besar naik. Dasbor kamu menampilkan hari terbaik untuk membayar.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'Apa itu poin Pandesal dan bagaimana cara menghitungnya?',
      answer: `Poin Pandesal adalah sinyal reputasi yang menunjukkan seberapa andal kamu membayar kembali pinjaman.

Poin ini naik saat kamu membayar penuh dan tepat waktu, dan turun saat pembayaran terlambat atau gagal bayar. Moo-lender memakai poin ini untuk menilai risiko sebelum memutuskan apakah akan mendanai permintaan kamu.`
   },
   {
      id: 'what-is-a-credit-level',
      question: 'Apa itu Level Kredit?',
      answer: `Level Kredit menentukan berapa banyak yang bisa kamu pinjam dalam satu waktu.

Kamu mulai dari Level 1 dengan limit kecil. Bayar kembali Credit-Building Loan (pinjaman sebesar limit penuh) secara penuh dan tepat waktu, dan limit kamu kemungkinan besar naik ke level berikutnya. Dasbor kamu selalu menampilkan limit kamu.`
   },
   {
      id: 'what-is-a-base-wallet',
      question: 'Dompet apa yang dipakai di Moodeng?',
      answer: `Secara default, peminjam di Moodeng memakai Instant Wallet. Ini adalah dompet milik Moodeng yang dibuat langsung dari login Moodeng kamu: tidak ada aplikasi yang perlu diunduh dan tidak ada seed phrase yang perlu dicatat. Dana pinjaman kamu masuk ke sini, dan dompet ini sepenuhnya milik kamu. Kamu bisa mengekspor kuncinya kapan saja.

Instant Wallet berjalan di Base, jaringan blockchain Layer 2 buatan Coinbase yang dirancang untuk transaksi kripto yang cepat, murah, dan aman. Moodeng memakai Base karena satu alasan utama: transaksi USDC tanpa biaya gas. Mengirim atau menerima USDC dengan Instant Wallet atau Base Account di Base tidak dikenai biaya jaringan sama sekali. Saat kamu menerima pinjaman, jumlah penuhnya masuk ke dompet kamu. Saat kamu membayar kembali, moo-lender menerima kembali setiap sennya.

Lebih suka Base Account? Kamu bisa menghubungkannya sebagai gantinya. Base Account adalah smart wallet dari aplikasi Base. Base Account juga tanpa kata sandi dan tanpa seed phrase, jadi kamu masuk dengan email atau passkey, tanpa recovery phrase 12 kata yang bisa hilang. Untuk moo-lender, kami merekomendasikan Base Account. Moo-lender juga bisa memakai Instant Wallet atau menghubungkan dompet lain (seperti MetaMask). Instant Wallet dan Base Account membuat transaksi tetap bebas biaya gas.`
   },
   {
      id: 'what-is-usdc',
      question: 'Apa itu USDC, dan kenapa Moodeng memakainya?',
      answer: `USDC adalah stablecoin yang dipatok 1:1 ke dolar AS dan diterbitkan oleh Circle, perusahaan keuangan AS yang teregulasi. Satu USDC selalu setara dengan satu dolar, jadi nilai pinjaman di Moodeng tidak ikut naik-turun mengikuti pasar kripto. Pinjaman $20 hari ini tetap bernilai $20 saat dibayar kembali.

Moodeng memakai USDC karena USDC mengatasi masalah yang dimiliki mata uang tradisional maupun kripto lain. Transfer bank dalam USD bisa memakan waktu berhari-hari, membutuhkan infrastruktur perbankan yang sesuai di kedua sisi, dan sering dikenai biaya. Kripto yang volatil seperti Bitcoin atau ETH bisa naik-turun 10–20% selama masa pinjaman, sehingga kedua pihak menanggung risiko nilai tukar di samping risiko pembayaran. USDC tidak punya kedua masalah itu.

USDC juga bisa dikirim ke mana pun di dunia dalam hitungan detik, diterima luas oleh semua bursa kripto besar (kamu bisa menukarnya ke mata uang lokal di Coinbase, Binance, Kraken, atau layanan on/off-ramp lokal), dan bebas biaya gas saat dipakai di Base. USDC bisa dipakai di mana saja, baik kamu di Manila, Lagos, maupun Mumbai.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Apakah Moodeng mengenakan biaya?',
      answer: `Tidak. Moodeng Credit gratis digunakan. Tidak ada biaya platform untuk meminjam, tidak ada biaya untuk memberi pinjaman, tidak ada langganan bulanan, dan tidak ada biaya awal. 100% dana dari moo-lender sampai ke peminjam, dan 100% pembayaran kembali sampai ke moo-lender.

Biaya jaringan (gas) juga nol saat kamu memakai Instant Wallet atau Base Account di Base. Jadi, satu-satunya biaya memakai Moodeng adalah bunga tetap 10% untuk setiap pinjaman (contoh: pinjam $15, bayar kembali $16.50), dan bunga itu untuk moo-lender, bukan untuk kami.

Bagaimana kami bisa tetap gratis? Kami tidak mengambil potongan. Model bisnis kami ke depan adalah token IOU, yang akan kami luncurkan lewat airdrop untuk moo-lender aktif. Sampai saat itu, Moodeng sepenuhnya bebas biaya.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Bagaimana Moodeng membantu melawan pinjol ilegal dan rentenir?',
      answer: `Pinjol ilegal (aplikasi pinjaman online ilegal) dan rentenir (di Filipina disebut 5-6) mengenakan bunga 20–100% per minggu, mengancam peminjam, dan menjebak orang dalam lingkaran utang. Pihak seperti ini adalah masalah global. Ratusan juta orang yang tidak punya atau minim akses ke layanan bank tidak punya tempat lain untuk mencari uang darurat, dan akhirnya membayar berkali-kali lipat dari jumlah yang mereka pinjam, berulang kali.

Moodeng Credit dibuat sebagai alternatif yang lebih adil. Setiap pinjaman punya harga yang sama dan sederhana: bunga tetap 10% untuk 30 hari, ditampilkan sebelum kamu mengajukan. Tidak ada biaya tersembunyi, tidak ada trik bunga berbunga, dan utangmu tidak bertambah kalau pembayaranmu terlambat. Pinjaman awal yang kecil sesuai dengan kebutuhan nyata peminjam untuk keadaan darurat jangka pendek, ditambah sistem pembangun kredit: seiring kamu membuktikan bahwa kamu bisa diandalkan, limit kamu kemungkinan besar naik.

Tidak perlu agunan dan tidak perlu rekening bank. Cukup verifikasi identitas singkat (foto ID dan selfie, atau World ID) dan sebuah dompet (Instant Wallet Moodeng yang dibuat dari login kamu, atau Base Account jika kamu lebih suka). Siapa pun yang punya HP bisa mengakses pinjaman. Reputasi kamu juga ikut ke mana pun kamu pergi (terhubung ke dompet dan identitas terverifikasi kamu), jadi kamu membangun riwayat kredit sungguhan yang dipercaya moo-lender, alih-alih terus terjebak dalam lingkaran utang.

Kami tidak mengklaim bisa menggantikan bank untuk semua orang. Tetapi bagi orang yang saat ini terpaksa memakai pinjol ilegal atau rentenir karena tidak ada pilihan lain, Moodeng ingin menjadi jalan yang lebih aman, lebih adil, dan lebih bermartabat.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Apa itu Credit-Building Loan?',
      answer: `Credit-Building Loan adalah pinjaman yang kamu ambil khusus untuk menaikkan limit kredit kamu di Moodeng. Agar terhitung sebagai Credit-Building Loan, pinjaman harus sebesar limit Level Kredit kamu saat ini secara penuh, bukan di bawahnya.

Begini cara kerjanya. Kamu mulai di Level Kredit 1 dengan limit pinjaman kecil. Pinjam sebesar limit penuhmu dan bayar kembali tepat waktu, lalu limit kamu kemungkinan besar naik, sedikit demi sedikit. Dasbor kamu selalu menampilkan limit kamu dan hari terbaik untuk membayar.

Pinjaman yang lebih kecil dari limit penuh disebut Trust-Building Loan. Pinjaman ini tetap bermanfaat karena membangun riwayat pembayaran kembali dan reputasi kamu di mata moo-lender, tetapi tidak menaikkan Level Kredit. Jadi, jika tujuan kamu adalah membangun kredit dan membuka pinjaman yang lebih besar, kamu perlu mengambil dan melunasi Credit-Building Loan sebesar limit penuh.

Berbeda dari kartu kredit bank atau produk pembangun kredit tradisional, kredit Moodeng tidak dilaporkan ke biro kredit. Kredit ini dicatat secara on-chain, terhubung ke dompet dan identitas terverifikasi kamu, dan bisa dibawa ke platform mana pun yang terintegrasi dengan sistem ini.`
   },
   {
      id: 'small-loan',
      question: 'Bisakah aku mendapat pinjaman kecil di Moodeng?',
      answer: `Bisa. Pinjaman kecil memang tujuan utama Moodeng dibuat. Peminjam baru mulai dengan limit kecil, dan platform ini dirancang untuk pinjaman jangka pendek bernilai kecil: uang darurat, menutup kebutuhan sebelum gajian, atau pengeluaran sekali waktu.

Tidak ada jumlah pinjaman minimum, tidak ada langganan bulanan, tidak ada biaya awal, dan tidak ada biaya apa pun. Kamu mengajukan jumlah yang kamu perlukan (sampai limit Level Kredit kamu saat ini). Di Filipina, setiap pinjaman berlangsung 30 hari dengan bunga tetap 10%, dan moo-lender memutuskan apakah akan mendanaimu.

Bayar kembali pinjaman sebesar limit penuh tepat waktu, dan limit kamu kemungkinan besar naik, sedikit demi sedikit. Jadi kamu bisa mulai dari yang kecil untuk mencoba platform dengan risiko rendah, membangun reputasi, lalu naik ke pinjaman yang lebih besar hanya saat kamu sudah siap.`
   }
];

const THAI_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Moodeng Credit คืออะไร?',
      answer: `Moodeng Credit คือแพลตฟอร์มการยืมเงินที่ให้คุณขอเงินกู้ระยะสั้นเป็น USDC พร้อมสะสมแต้ม Pandesal ในบัญชี Moodeng ของคุณ ชำระตรงเวลา รับ Pandesal แล้วโชคดียิ่งขึ้น

แทนที่จะยึดคะแนนเครดิตแบบดั้งเดิม Moodeng ช่วยให้คุณสร้างความน่าเชื่อถือผ่านการยืมอย่างรับผิดชอบและการชำระคืนตรงเวลา เมื่อเวลาผ่านไป ความน่าเชื่อถือนี้จะช่วยให้คุณปลดล็อกระดับเครดิตที่สูงขึ้นและขอเงินกู้ได้มากขึ้น

แต้ม Pandesal ของคุณไม่ได้ถูกจำกัดไว้ในแอปใดแอปหนึ่ง แต่ออกแบบมาเพื่อสะท้อนความน่าเชื่อถือของคุณ และช่วยให้คุณสร้างประวัติที่พกติดตัวต่อไปได้`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'การยืมบน Moodeng ทำงานอย่างไร?',
      answer: `คุณโพสต์คำขอเงินกู้จากกระดานคำขอ โดยระบุจำนวนเงินที่ต้องการ (ไม่เกินวงเงินปัจจุบันของคุณ) และเหตุผล ในฟิลิปปินส์ เงินกู้ทุกรายการเหมือนกัน คือ 30 วันและดอกเบี้ยคงที่ 10% (ตัวอย่าง: ยืม $15 ชำระคืน $16.50) คุณเลือกเฉพาะจำนวนเงินเท่านั้น

Moo-lender จะดูคำขอที่เปิดอยู่และเลือกว่าจะปล่อยกู้ให้คำขอใด เมื่อ Moo-lender ปล่อยกู้ให้คุณแล้ว USDC จะถูกโอนตรงเข้ากระเป๋าเงินของคุณ จากนั้นคุณชำระคืนภายในวันครบกำหนด จากกระเป๋าเงินใดก็ได้ที่มี USDC เมื่อยืมเต็มวงเงินและชำระคืนตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้น แดชบอร์ดของคุณจะแสดงวันที่เหมาะที่สุดในการชำระ`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'แต้ม Pandesal คืออะไร และคำนวณอย่างไร?',
      answer: `แต้ม Pandesal คือตัวชี้วัดความน่าเชื่อถือที่สะท้อนว่าคุณชำระคืนเงินกู้ได้สม่ำเสมอเพียงใด

แต้มจะเพิ่มขึ้นเมื่อคุณชำระคืนเต็มจำนวนตรงเวลา และลดลงเมื่อชำระล่าช้าหรือผิดนัดชำระ Moo-lender ใช้แต้มนี้ประเมินความเสี่ยงเมื่อตัดสินใจว่าจะปล่อยกู้ตามคำขอของคุณหรือไม่`
   },
   {
      id: 'what-is-a-credit-level',
      question: 'ระดับเครดิตคืออะไร?',
      answer: `ระดับเครดิตกำหนดว่าคุณยืมได้มากเท่าใดในแต่ละครั้ง

คุณเริ่มต้นที่ระดับ 1 ด้วยวงเงินเล็ก ๆ เมื่อชำระคืน Credit-Building Loan (เงินกู้เต็มวงเงิน) ครบเต็มจำนวนและตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้นสู่ระดับถัดไป แดชบอร์ดของคุณจะแสดงวงเงินของคุณเสมอ`
   },
   {
      id: 'what-is-a-base-wallet',
      question: 'Moodeng ใช้กระเป๋าเงินแบบไหน?',
      answer: `ผู้ยืมบน Moodeng ใช้ Instant Wallet เป็นค่าเริ่มต้น นี่คือกระเป๋าเงินของ Moodeng เองที่สร้างขึ้นทันทีจากการเข้าสู่ระบบ Moodeng ของคุณ ไม่ต้องดาวน์โหลดแอป และไม่ต้องจด seed phrase เงินกู้ของคุณจะเข้ากระเป๋าเงินนี้ และกระเป๋าเงินนี้เป็นของคุณโดยสมบูรณ์ คุณส่งออกคีย์ได้ทุกเมื่อ

Instant Wallet ทำงานบน Base ซึ่งเป็นเครือข่ายบล็อกเชน Layer 2 ที่ Coinbase พัฒนาขึ้น ออกแบบมาเพื่อธุรกรรมคริปโตที่รวดเร็ว ค่าธรรมเนียมต่ำ และปลอดภัย Moodeng เลือกใช้ Base ด้วยเหตุผลสำคัญข้อเดียว คือธุรกรรม USDC ที่ไม่มีค่า gas การส่งหรือรับ USDC ด้วย Instant Wallet หรือ Base Account บน Base ไม่เสียค่าธรรมเนียมเครือข่ายเลย เมื่อคุณได้รับเงินกู้ เงินจะเข้ากระเป๋าเงินของคุณเต็มจำนวน และเมื่อคุณชำระคืน Moo-lender ก็จะได้รับเงินคืนครบทุกเซ็นต์

อยากใช้ Base Account มากกว่าใช่ไหม? คุณเชื่อมต่อ Base Account แทนได้ Base Account คือ smart wallet ของแอป Base ซึ่งไม่ต้องใช้รหัสผ่านและไม่มี seed phrase เช่นกัน คุณจึงเข้าสู่ระบบด้วยอีเมลหรือพาสคีย์ได้ และไม่มีวลีกู้คืน 12 คำที่อาจทำหาย สำหรับ Moo-lender เราแนะนำให้ใช้ Base Account ทั้งนี้ Moo-lender ยังใช้ Instant Wallet หรือเชื่อมต่อกระเป๋าเงินอื่น (เช่น MetaMask) ได้ด้วย โดย Instant Wallet และ Base Account จะช่วยให้ธุรกรรมไม่มีค่า gas`
   },
   {
      id: 'what-is-usdc',
      question: 'USDC คืออะไร และทำไม Moodeng จึงใช้ USDC?',
      answer: `USDC คือ stablecoin ที่ตรึงมูลค่า 1:1 กับดอลลาร์สหรัฐ ออกโดย Circle ซึ่งเป็นบริษัทการเงินในสหรัฐฯ ที่อยู่ภายใต้การกำกับดูแล 1 USDC มีค่าเท่ากับ 1 ดอลลาร์เสมอ มูลค่าเงินกู้บน Moodeng จึงไม่ผันผวนตามตลาดคริปโต เงินกู้ $20 ในวันนี้ก็ยังมีมูลค่า $20 ในวันที่ชำระคืน

Moodeng ใช้ USDC เพราะช่วยแก้ปัญหาที่ทั้งสกุลเงินแบบดั้งเดิมและคริปโตเคอร์เรนซีอื่น ๆ มีอยู่ การโอนเงินดอลลาร์ผ่านธนาคารใช้เวลาหลายวัน ทั้งสองฝ่ายต้องมีระบบธนาคารที่รองรับ และมักมีค่าธรรมเนียม ส่วนคริปโตที่ราคาผันผวนอย่าง Bitcoin หรือ ETH อาจขึ้นลงได้ 10–20% ระหว่างอายุเงินกู้ ทำให้ทั้งสองฝ่ายต้องแบกรับความเสี่ยงด้านค่าเงินเพิ่มจากความเสี่ยงเรื่องการชำระคืน USDC ไม่มีปัญหาทั้งสองข้อนี้

นอกจากนี้ USDC ยังโอนไปได้ทุกที่ทั่วโลกภายในไม่กี่วินาที เป็นที่ยอมรับในแพลตฟอร์มแลกเปลี่ยนคริปโตรายใหญ่ทุกแห่ง (คุณแปลงเป็นเงินสกุลท้องถิ่นได้ที่ Coinbase Binance Kraken หรือบริการแลกเปลี่ยนในประเทศ) และไม่มีค่า gas เมื่อใช้บน Base ไม่ว่าคุณจะอยู่ที่มะนิลา ลากอส หรือมุมไบ ก็ใช้งานได้เหมือนกัน`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Moodeng คิดค่าธรรมเนียมหรือไม่?',
      answer: `ไม่มี Moodeng Credit ใช้งานได้ฟรี ไม่มีค่าธรรมเนียมแพลตฟอร์มทั้งการยืมและการปล่อยกู้ ไม่มีค่าสมาชิกรายเดือน และไม่มีค่าธรรมเนียมแรกเข้า เงินที่ Moo-lender ปล่อยกู้จะถึงมือผู้ยืม 100% และเงินที่ชำระคืนจะถึงมือ Moo-lender 100%

ค่าธรรมเนียมเครือข่าย (ค่า gas) ก็เป็นศูนย์เช่นกันเมื่อคุณใช้ Instant Wallet หรือ Base Account บน Base ค่าใช้จ่ายเดียวในการใช้ Moodeng จึงเป็นดอกเบี้ยคงที่ 10% ของเงินกู้แต่ละรายการ (ตัวอย่าง: ยืม $15 ชำระคืน $16.50) และดอกเบี้ยนั้นเป็นของ Moo-lender ไม่ใช่ของเรา

เราให้บริการฟรีได้อย่างไร? เราไม่หักส่วนแบ่งใด ๆ โมเดลธุรกิจในอนาคตของเราคือโทเคน IOU ซึ่งเราจะเปิดตัวด้วยการแจก airdrop ให้ Moo-lender ที่ใช้งานอยู่ จนถึงตอนนั้น Moodeng จะไม่มีค่าธรรมเนียมใด ๆ ทั้งสิ้น`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Moodeng ช่วยต่อสู้กับแอปเงินกู้เถื่อนและเงินกู้นอกระบบอย่างไร?',
      answer: `แอปเงินกู้เถื่อน (แอปกู้เงินออนไลน์ผิดกฎหมาย) และเจ้าหนี้นอกระบบ (ในฟิลิปปินส์เรียกว่า 5-6) คิดดอกเบี้ย 20–100% ต่อสัปดาห์ ข่มขู่ผู้ยืม และทำให้ผู้คนติดอยู่ในวงจรหนี้ เจ้าหนี้แบบนี้เป็นปัญหาระดับโลก ผู้คนหลายร้อยล้านคนที่เข้าไม่ถึงหรือเข้าถึงบริการธนาคารได้จำกัดไม่มีที่พึ่งอื่นเมื่อต้องการเงินฉุกเฉิน และสุดท้ายต้องจ่ายคืนมากกว่าที่ยืมไปหลายเท่าซ้ำแล้วซ้ำเล่า

Moodeng Credit ถูกสร้างขึ้นเป็นทางเลือกที่เป็นธรรมกว่า เงินกู้ทุกรายการมีราคาเดียวที่เข้าใจง่าย คือดอกเบี้ยคงที่ 10% สำหรับ 30 วัน และแสดงให้เห็นก่อนคุณส่งคำขอ ไม่มีค่าใช้จ่ายแอบแฝง ไม่มีกลเม็ดดอกเบี้ยทบต้น และยอดที่คุณเป็นหนี้จะไม่เพิ่มขึ้นแม้ชำระล่าช้า เงินกู้เริ่มต้นขนาดเล็กตรงกับสิ่งที่ผู้ยืมต้องการจริงในยามฉุกเฉินระยะสั้น ควบคู่กับระบบสร้างเครดิต เมื่อคุณพิสูจน์ได้ว่าน่าเชื่อถือ วงเงินของคุณน่าจะเพิ่มขึ้น

ไม่ต้องมีหลักประกันและไม่ต้องมีบัญชีธนาคาร ขอเพียงการยืนยันตัวตนอย่างรวดเร็ว (รูปถ่ายบัตรประชาชนและเซลฟี่ หรือ World ID) และกระเป๋าเงิน (Instant Wallet ของ Moodeng ที่ตั้งค่าได้จากการเข้าสู่ระบบ หรือ Base Account หากคุณต้องการ) ใครที่มีโทรศัพท์ก็เข้าถึงเงินกู้ได้ และความน่าเชื่อถือของคุณจะติดตัวคุณไปด้วย (ผูกกับกระเป๋าเงินและตัวตนที่ยืนยันแล้ว) คุณจึงสร้างประวัติเครดิตที่แท้จริงซึ่ง Moo-lender ไว้วางใจได้ แทนที่จะติดอยู่ในวงจรเดิม

เราไม่ได้อ้างว่าจะมาแทนที่ธนาคารสำหรับทุกคน แต่สำหรับผู้ที่ต้องพึ่งแอปเงินกู้เถื่อนหรือเงินกู้นอกระบบเพราะไม่มีทางเลือกอื่น Moodeng ตั้งใจเป็นเส้นทางที่ปลอดภัยกว่า เป็นธรรมกว่า และให้เกียรติผู้ยืมมากกว่า`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Credit-Building Loan คืออะไร?',
      answer: `Credit-Building Loan คือเงินกู้ที่คุณยืมเพื่อเพิ่มวงเงินบน Moodeng โดยเฉพาะ เงินกู้จะนับเป็น Credit-Building Loan ได้ก็ต่อเมื่อเป็นจำนวนเต็มวงเงินตามระดับเครดิตปัจจุบันของคุณ ไม่ใช่ต่ำกว่านั้น

วิธีการทำงานมีดังนี้ คุณเริ่มต้นที่ระดับเครดิต 1 ด้วยวงเงินเล็ก ๆ เมื่อยืมเต็มวงเงินและชำระคืนตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้นทีละนิด แดชบอร์ดของคุณจะแสดงวงเงินและวันที่เหมาะที่สุดในการชำระเสมอ

เงินกู้ที่น้อยกว่าวงเงินเต็มเรียกว่า Trust-Building Loan ซึ่งยังคงมีประโยชน์ เพราะช่วยสร้างประวัติการชำระคืนและความน่าเชื่อถือในสายตา Moo-lender แต่ไม่ได้เพิ่มระดับเครดิตของคุณ ดังนั้นหากเป้าหมายของคุณคือการสร้างเครดิตและปลดล็อกเงินกู้ที่ใหญ่ขึ้น คุณควรยืมและชำระคืน Credit-Building Loan แบบเต็มวงเงิน

Moodeng ไม่ได้รายงานข้อมูลเครดิตไปยังบริษัทข้อมูลเครดิต ซึ่งต่างจากบัตรเครดิตของธนาคารหรือผลิตภัณฑ์สร้างเครดิตแบบดั้งเดิม เครดิตของคุณถูกบันทึกแบบออนเชน ผูกกับกระเป๋าเงินและตัวตนที่ยืนยันแล้วของคุณ และนำไปใช้ได้กับทุกแพลตฟอร์มที่เชื่อมต่อกับระบบนี้`
   },
   {
      id: 'small-loan',
      question: 'ฉันขอเงินกู้ขนาดเล็กกับ Moodeng ได้ไหม?',
      answer: `ได้ Moodeng ถูกออกแบบมาเพื่อเงินกู้ขนาดเล็กโดยเฉพาะ ผู้ยืมใหม่เริ่มต้นด้วยวงเงินเล็ก ๆ และแพลตฟอร์มนี้สร้างขึ้นสำหรับการกู้ยืมระยะสั้นจำนวนไม่มาก เช่น เงินฉุกเฉิน เงินหมุนระหว่างรอเงินเดือนออก หรือค่าใช้จ่ายเฉพาะครั้ง

ไม่มียอดกู้ขั้นต่ำ ไม่มีค่าสมาชิกรายเดือน ไม่มีค่าธรรมเนียมแรกเข้า และไม่มีค่าธรรมเนียมใด ๆ คุณขอเท่าที่ต้องการ (ไม่เกินวงเงินตามระดับเครดิตปัจจุบัน) ในฟิลิปปินส์ เงินกู้ทุกรายการมีระยะเวลา 30 วันและดอกเบี้ยคงที่ 10% แล้ว Moo-lender จะตัดสินใจว่าจะปล่อยกู้ให้คุณหรือไม่

เมื่อชำระคืนเงินกู้เต็มวงเงินตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้นทีละนิด คุณจึงเริ่มจากจำนวนน้อยเพื่อทดลองใช้แพลตฟอร์มโดยมีความเสี่ยงต่ำ สร้างความน่าเชื่อถือ แล้วค่อยขยับไปสู่เงินกู้ที่ใหญ่ขึ้นเมื่อคุณพร้อม`
   }
];

const VIETNAMESE_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Moodeng Credit là gì?',
      answer: `Moodeng Credit là nền tảng vay cho phép bạn yêu cầu các khoản vay ngắn hạn bằng USDC, đồng thời tích lũy điểm Pandesal trong tài khoản Moodeng của bạn. Trả đúng hạn, nhận Pandesal, thêm may mắn.

Thay vì dựa vào điểm tín dụng truyền thống, Moodeng giúp bạn xây dựng niềm tin thông qua việc vay có trách nhiệm và trả nợ đúng hạn. Theo thời gian, niềm tin này giúp bạn mở khóa Hạng tín dụng cao hơn và yêu cầu những khoản vay lớn hơn.

Điểm Pandesal của bạn không bị khóa trong một ứng dụng duy nhất. Điểm được thiết kế để phản ánh mức độ đáng tin cậy của bạn và giúp bạn xây dựng uy tín có thể mang theo về sau.`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'Việc vay trên Moodeng hoạt động như thế nào?',
      answer: `Bạn đăng yêu cầu vay trên Bảng yêu cầu, kèm số tiền bạn cần (tối đa bằng hạn mức hiện tại) và lý do vay. Ở Philippines, mọi khoản vay đều giống nhau: 30 ngày với mức lãi cố định 10% (ví dụ: vay $15, trả lại $16.50). Bạn chỉ chọn số tiền.

Moo-lender xem các yêu cầu đang mở và chọn yêu cầu muốn cấp vốn. Khi một moo-lender cấp vốn cho bạn, USDC sẽ được chuyển thẳng vào ví của bạn. Bạn trả nợ chậm nhất vào ngày đến hạn, từ bất kỳ ví nào có USDC. Vay toàn bộ hạn mức và trả đúng hạn, hạn mức của bạn nhiều khả năng sẽ tăng. Trang Tổng quan hiển thị những ngày tốt nhất để trả.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'Điểm Pandesal là gì và được tính như thế nào?',
      answer: `Điểm Pandesal là tín hiệu uy tín, phản ánh mức độ đáng tin cậy trong việc trả nợ của bạn.

Điểm tăng khi bạn trả đủ và đúng hạn, và giảm khi bạn trả trễ hoặc vỡ nợ. Moo-lender dùng điểm này để đánh giá rủi ro khi quyết định có cấp vốn cho yêu cầu của bạn hay không.`
   },
   {
      id: 'what-is-a-credit-level',
      question: 'Hạng tín dụng là gì?',
      answer: `Hạng tín dụng quyết định số tiền tối đa bạn có thể vay mỗi lần.

Bạn bắt đầu ở Hạng 1 với hạn mức nhỏ. Trả đủ và đúng hạn một Credit-Building Loan (khoản vay bằng toàn bộ hạn mức), và hạn mức của bạn nhiều khả năng sẽ tăng lên hạng tiếp theo. Trang Tổng quan luôn hiển thị hạn mức của bạn.`
   },
   {
      id: 'what-is-a-base-wallet',
      question: 'Moodeng dùng ví nào?',
      answer: `Người vay trên Moodeng mặc định dùng Instant Wallet. Đây là ví của chính Moodeng, được tạo ngay từ tài khoản đăng nhập Moodeng của bạn: không cần tải ứng dụng và không phải ghi lại cụm từ khôi phục (seed phrase). Khoản vay sẽ được chuyển vào ví này, và ví hoàn toàn thuộc về bạn — bạn có thể xuất khóa riêng tư (private key) bất cứ lúc nào.

Instant Wallet chạy trên Base, một mạng blockchain Layer 2 do Coinbase xây dựng, được thiết kế cho các giao dịch crypto nhanh, rẻ và an toàn. Moodeng dùng Base vì một lý do quan trọng: giao dịch USDC không mất phí gas. Gửi hoặc nhận USDC bằng Instant Wallet hoặc Base Account trên Base không tốn bất kỳ phí mạng nào. Khi bạn nhận khoản vay, toàn bộ số tiền sẽ vào ví của bạn. Khi bạn trả nợ, moo-lender nhận lại đủ từng xu.

Bạn thích dùng Base Account hơn? Bạn có thể kết nối Base Account thay cho Instant Wallet. Base Account là ví thông minh của ứng dụng Base — cũng không cần mật khẩu và không dùng cụm từ khôi phục (seedless), nên bạn đăng nhập bằng email hoặc khóa truy cập (passkey) và không có cụm từ khôi phục 12 từ nào có thể bị mất. Với moo-lender, chúng tôi khuyến nghị dùng Base Account. Moo-lender cũng có thể dùng Instant Wallet hoặc kết nối ví khác (như MetaMask) — Instant Wallet và Base Account giúp giao dịch không mất phí gas.`
   },
   {
      id: 'what-is-usdc',
      question: 'USDC là gì và vì sao Moodeng sử dụng USDC?',
      answer: `USDC là stablecoin neo giá 1:1 với đô la Mỹ, do Circle — một công ty tài chính được quản lý tại Mỹ — phát hành. Một USDC luôn bằng một đô la, nên số tiền vay trên Moodeng không biến động theo thị trường crypto — khoản vay $20 hôm nay vẫn có giá trị $20 khi trả.

Moodeng dùng USDC vì nó giải quyết những vấn đề mà cả tiền tệ truyền thống lẫn các loại tiền mã hóa khác đều gặp phải. Chuyển khoản ngân hàng bằng USD mất nhiều ngày, đòi hỏi cả hai bên có hạ tầng ngân hàng phù hợp và thường tốn phí. Các loại tiền mã hóa biến động mạnh như Bitcoin hay ETH có thể dao động 10–20% trong suốt thời hạn khoản vay, khiến cả hai bên chịu thêm rủi ro tỷ giá bên cạnh rủi ro trả nợ. USDC không gặp vấn đề nào trong số đó.

USDC còn có thể chuyển đến bất kỳ đâu trên thế giới chỉ trong vài giây, được mọi sàn giao dịch lớn chấp nhận (bạn có thể đổi sang tiền địa phương trên Coinbase, Binance, Kraken hoặc các dịch vụ nạp/rút tại địa phương) và không mất phí gas khi dùng trên Base. USDC hoạt động dù bạn ở Manila, Lagos hay Mumbai.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Moodeng có tính phí không?',
      answer: `Không. Moodeng Credit miễn phí sử dụng. Không có phí nền tảng khi vay, không có phí khi cho vay, không có phí thuê bao hằng tháng, không có phí thiết lập. 100% số tiền moo-lender cấp vốn được chuyển đến người vay, và 100% khoản trả nợ được chuyển đến moo-lender.

Phí mạng (gas) cũng bằng 0 khi bạn dùng Instant Wallet hoặc Base Account trên Base. Vì vậy, chi phí duy nhất khi dùng Moodeng là mức lãi cố định 10% trên mỗi khoản vay (ví dụ: vay $15, trả lại $16.50) — và khoản đó thuộc về moo-lender, không phải chúng tôi.

Làm sao chúng tôi duy trì miễn phí? Chúng tôi không trích bất kỳ khoản nào. Mô hình kinh doanh tương lai của chúng tôi là token IOU, sẽ được ra mắt qua hình thức airdrop cho các moo-lender tích cực. Cho đến lúc đó, Moodeng hoàn toàn miễn phí.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Moodeng giúp chống app cho vay bất hợp pháp và cho vay nặng lãi như thế nào?',
      answer: `App cho vay bất hợp pháp (ứng dụng cho vay trực tuyến trái phép) và những kẻ cho vay nặng lãi (ở Philippines gọi là 5-6) tính lãi 20–100% mỗi tuần, đe dọa người vay và đẩy họ vào vòng xoáy nợ nần. Những bên cho vay như vậy là vấn đề toàn cầu. Hàng trăm triệu người không có hoặc ít được tiếp cận dịch vụ ngân hàng không còn nơi nào khác để tìm tiền khẩn cấp, và rốt cuộc phải trả gấp nhiều lần số tiền đã vay, hết lần này đến lần khác.

Moodeng Credit được xây dựng như một lựa chọn công bằng hơn. Mọi khoản vay đều có cùng một mức giá đơn giản: lãi cố định 10% cho 30 ngày, hiển thị trước khi bạn yêu cầu — không phí ẩn, không chiêu trò lãi chồng lãi, và trả trễ cũng không làm tăng số tiền bạn nợ. Các khoản vay khởi đầu nhỏ đúng với nhu cầu thực tế của người vay trong những tình huống khẩn cấp ngắn hạn, đi kèm hệ thống xây dựng tín dụng: khi bạn chứng minh được sự đáng tin cậy, hạn mức của bạn nhiều khả năng sẽ tăng.

Không cần tài sản thế chấp và không cần tài khoản ngân hàng — chỉ cần một bước xác minh danh tính nhanh (ảnh giấy tờ tùy thân và ảnh selfie, hoặc World ID) và một ví (Instant Wallet của Moodeng, được thiết lập từ tài khoản đăng nhập của bạn, hoặc Base Account nếu bạn muốn). Bất kỳ ai có điện thoại đều có thể vay. Và uy tín luôn đi cùng bạn (gắn với ví và danh tính đã xác minh của bạn), nên bạn xây dựng được lịch sử tín dụng thật sự mà moo-lender tin tưởng — thay vì mắc kẹt trong vòng luẩn quẩn.

Chúng tôi không tuyên bố sẽ thay thế ngân hàng cho tất cả mọi người. Nhưng với những người hiện phải tìm đến app cho vay bất hợp pháp hoặc vay nặng lãi vì không còn lựa chọn nào khác, Moodeng hướng đến một con đường an toàn hơn, công bằng hơn và đàng hoàng hơn.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Khoản vay xây dựng tín dụng (Credit-Building Loan) là gì?',
      answer: `Khoản vay xây dựng tín dụng là khoản vay bạn thực hiện nhằm mục đích tăng hạn mức tín dụng trên Moodeng. Để được tính là khoản vay này, số tiền vay phải bằng toàn bộ hạn mức hiện tại của bạn — không được thấp hơn.

Cách hoạt động như sau. Bạn bắt đầu ở Hạng tín dụng 1 với hạn mức vay nhỏ. Vay toàn bộ hạn mức và trả đúng hạn, hạn mức của bạn nhiều khả năng sẽ tăng, từng chút một. Trang Tổng quan luôn hiển thị hạn mức của bạn và những ngày tốt nhất để trả.

Các khoản vay nhỏ hơn toàn bộ hạn mức được gọi là Trust-Building Loan (khoản vay xây dựng niềm tin). Những khoản vay này vẫn có ích — chúng giúp bạn xây dựng lịch sử trả nợ và uy tín với moo-lender — nhưng không nâng Hạng tín dụng của bạn. Vì vậy, nếu mục tiêu của bạn là xây dựng tín dụng và mở khóa các khoản vay lớn hơn, bạn nên vay và trả các Credit-Building Loan bằng toàn bộ hạn mức.

Khác với thẻ tín dụng ngân hàng hay các sản phẩm xây dựng tín dụng truyền thống, tín dụng trên Moodeng không được báo cáo cho trung tâm thông tin tín dụng. Tín dụng được ghi nhận on-chain, gắn với ví và danh tính đã xác minh của bạn, và có thể mang theo sang bất kỳ nền tảng nào tích hợp với hệ thống.`
   },
   {
      id: 'small-loan',
      question: 'Tôi có thể vay khoản nhỏ với Moodeng không?',
      answer: `Có — khoản vay nhỏ chính là thứ Moodeng được xây dựng để phục vụ. Người vay mới bắt đầu với hạn mức nhỏ, và nền tảng được thiết kế cho các khoản vay ngắn hạn, số tiền nhỏ: tiền khẩn cấp, trang trải trước ngày nhận lương, các khoản chi một lần.

Không có số tiền vay tối thiểu, không có phí thuê bao hằng tháng, không có phí thiết lập và không có bất kỳ khoản phí nào. Bạn yêu cầu số tiền mình cần (trong phạm vi hạn mức của Hạng tín dụng hiện tại); ở Philippines, mọi khoản vay đều kéo dài 30 ngày với mức lãi cố định 10%, và moo-lender sẽ quyết định có cấp vốn cho bạn hay không.

Trả đúng hạn một khoản vay bằng toàn bộ hạn mức, và hạn mức của bạn nhiều khả năng sẽ tăng, từng chút một. Vì vậy, bạn có thể bắt đầu nhỏ để thử nền tảng với rủi ro thấp, xây dựng uy tín, và chỉ chuyển sang các khoản vay lớn hơn khi bạn đã sẵn sàng.`
   }
];

/** The FAQs in their language. */
export function getFaqsForLocale(locale: string): FAQItem[] {
   if (locale === 'fil') return FILIPINO_FAQS;
   if (locale === 'id') return INDONESIAN_FAQS;
   if (locale === 'th') return THAI_FAQS;
   if (locale === 'vi') return VIETNAMESE_FAQS;
   return FAQS;
}
