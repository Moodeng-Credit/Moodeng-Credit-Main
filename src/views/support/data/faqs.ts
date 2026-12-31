export interface FAQItem {
   id: string;
   question: string;
   answer: string;
}

export const FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'What is Moodeng Credit?',
      answer: `Moodeng Credit is a platform for small loans until payday. It is made first for working people in the Philippines, such as virtual assistants and call center staff. You borrow a little, pay it back on the date you pick, and build a credit record you keep.

It is a loan, not an advance on hours you worked. You see what you pay back, and the date, before you send your request. Not everyone is approved.

You also earn Pandesal points when you pay a loan back in full and on time.`
   },
   {
      id: 'who-runs-moodeng-credit',
      question: 'Who runs Moodeng Credit?',
      answer: `A real team runs it, and you can talk to us. Our co-founders are Emma and George. Emma is the one you usually meet on the video call. George builds the app and takes calls too.

Moodeng Credit is operated by Building Credit Asia LLC, a Colorado limited liability company in the United States.

You can reach us on Messenger: tap "Chat on Messenger" at moodeng.app/help. Or email support@moodeng.app. Read our story at moodeng.app/about.`
   },
   {
      id: 'is-this-message-from-moodeng',
      question: 'How do I know a message is really from Moodeng?',
      answer: `Our website is moodeng.app. You sign in, ask for a loan and repay only there. You repay to your own Moodeng wallet, never to a person.

We do message you about your own request or loan, on the channels you gave us. Not sure a message is from us? Do not tap the link. Open moodeng.app/help yourself and tap "Chat on Messenger" to ask us, or email support@moodeng.app.

Never share your sign-in code or your wallet key in a chat or a call, even with someone who says they are from Moodeng. If you already did, tell us right away and do not add USDC to your wallet until we answer.

If you did not share anything and your loan is due, do not wait for our reply. Open moodeng.app/repay yourself and pay there.

See every check at moodeng.app/learn/how-to-check-it-is-really-moodeng-credit`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'How does borrowing on Moodeng work?',
      answer: `You sign up, watch 3 short videos and tell us about your work. Then you join a 15-minute video call with our team. We also ask for your ID and proof of income. Not everyone is approved.

Then you send a loan request. You choose the amount (up to your current limit), the date you pay back (any day, 7 to 31 days away) and the reason. The amount to pay back is filled in for you. Example: borrow $15, pay back $16.50.

Moo-lenders browse open requests and choose which to fund. Funding is not guaranteed. If nobody funds your request before it expires, you owe nothing.

Once a moo-lender funds you, USDC is transferred directly to your wallet. USDC is a digital dollar. In the Philippines, you change it to pesos with GCrypto (inside GCash) or PDAX.

To repay, you change pesos back to USDC and send it to your own Moodeng wallet. Then you pay on the Repay screen in the app by your due date. You are finished only when your loan shows as paid.

Borrow your full limit and pay it back on time, and your limit will probably go up.`
   },
   {
      id: 'what-does-moodeng-ask-for',
      question: 'What does Moodeng ask me for, and why?',
      answer: `We ask for your ID, proof of income and a short video call. You must be 18 or older, with a job or a steady income. Not everyone is approved.

Your ID and a selfie show it is really you. A payslip, or the earnings screen in your work app, shows what you earn. The last 30 days of your GCash, Maya or bank history show your pay coming in. On the video call, you meet our team and can ask your own questions.

We also ask for a Facebook account, and for Messenger so we can message you about your loan. Some requests need more, like your newest electric bill. The app tells you what to send.

Moo-lenders do not see your ID documents or contact details. We never ask for access to your phone's contacts, photos or messages.`
   },
   {
      id: 'cannot-pay-on-my-date',
      question: 'What if I cannot pay on my date?',
      answer: `Message us before the date. Tap "Chat on Messenger" at moodeng.app/help or email support@moodeng.app.

You can pay a part now on the Repay screen. That brings down what is left. The rest is still due on your date.

Paying late is serious. It stays on your record, future moo-lenders can see it, and it can cost you your next loan. We may also lower your limit or pause your access.

The amount never grows by itself. More time costs extra, and only if you choose it. You see the fee first.

Already late? Pay as soon as you can. That is better for your record than not paying. We do not contact your family, friends or coworkers, and we do not shame or threaten you.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'What are Pandesal points and how are they calculated?',
      answer: `Pandesal are Moodeng's points. You earn them when you pay a loan back in full and on time.

Paying late earns no points, and the late payment stays on your Moodeng record.

Pandesal are never bought and never cash. They do not guarantee that your request is funded. We may change, pause or end rewards.`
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
      answer: `Borrowers on Moodeng use the Instant Wallet by default. It is set up from your Moodeng login. There is no app to download and no secret words to write down. Your loan arrives there.

The wallet works on a network called Base. When you move USDC in or out, always pick Base in the other app. USDC sent on another network may be lost.

Moodeng pays the network fee when you send USDC from your Instant Wallet. Outside apps like GCrypto and PDAX can charge their own fee.

You can export your wallet's key in Account Settings. Never show or send that key to anyone, even someone who says they are from Moodeng.

Prefer a Base Account? You can connect one instead. For moo-lenders, we recommend a Base Account. Moo-lenders can also use an Instant Wallet or connect another wallet, like MetaMask.`
   },
   {
      id: 'what-is-usdc',
      question: 'What is USDC, and why does Moodeng use it?',
      answer: `USDC is a digital dollar issued by a company called Circle. One USDC is made to equal one US dollar, so it does not jump up and down like Bitcoin.

Moodeng uses it because it moves from one wallet to another without a bank in the middle. Your loan arrives as USDC, and you repay in USDC.

To get pesos in the Philippines, you sell your USDC in GCrypto (inside GCash) or PDAX. PDAX can send the pesos to a bank, GCash or Maya. These apps can charge their own fee.

USDC is not a bank deposit, and no government insures it. A transfer cannot be reversed, so check the address and pick the Base network before you send.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Does Moodeng charge fees?',
      answer: `A loan is not free, and you see the cost before you ask. Example: borrow $15, pay back $16.50. That is 10%. In this example, the extra $1.50 is the return for the funder of your loan.

The amount never grows by itself. More time costs extra, and only if you choose it. You see the fee first.

Creating an account is free. Moodeng charges nothing to cash out or to repay, and we pay the network fee when you send USDC from your Instant Wallet. Outside apps like GCrypto and PDAX can charge their own fee.

Our future business model is the IOU token, which we'll launch via airdrop to active moo-lenders.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'How does Moodeng help fight illegal OLAs and 5-6?',
      answer: `Illegal OLAs (online lending apps) and 5-6 lenders can charge very high interest, threaten borrowers and trap people in debt. Moodeng Credit is built to be a fairer choice.

You see what you pay back, and the date, before you ask. Example: borrow $15, pay back $16.50. The amount never grows by itself. More time costs extra, and only if you choose it. You see the fee first.

We never ask for access to your phone's contacts, photos or messages. We do not contact your family, friends or coworkers about a loan. No public posts, no shaming, no threats.

We do ask for your ID, proof of income and a short video call. Not everyone is approved.

Every loan you pay back builds your credit record. You can share it with a link, and you choose who gets it.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'What is a credit-building loan?',
      answer: `A credit-building loan is a loan you take out specifically to grow your credit limit on Moodeng. To qualify as one, the loan must be at your full current Credit Level limit, not below it.

Here's how it works. You start at Credit Level 1 with a small borrowing limit. Borrow your full limit and repay it on time, and your limit will probably go up, little by little. Your Dashboard always shows your limit.

Smaller loans below your full limit are called Trust-Building Loans. Those still help. They build your repayment record, but they don't raise your Credit Level. Do not borrow more than you can comfortably repay.

Moodeng does not report to a credit bureau. Your credit record is Moodeng's own record, and it is not a credit score. After your first repayment and your ID check, you can share it with a link.`
   },
   {
      id: 'small-loan',
      question: 'Can I get a small loan with Moodeng?',
      answer: `Yes. Small loans are what Moodeng is built for. Your first limit is small, and you pay back on a date you pick, 7 to 31 days away. People borrow for things like bills, food, fare, or stock for a sideline.

You request what you need, up to your current limit. Example: borrow $15, pay back $16.50. You see what you pay back before you send your request. Then moo-lenders decide whether to fund you. Funding is not guaranteed.

We also ask for your ID, proof of income and a short video call. Not everyone is approved.

Repay a full-limit loan on time and your limit will probably go up, little by little. Do not borrow more than you can comfortably repay.`
   }
];

// The "will probably go up" lines, in every language below: NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
const FILIPINO_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Ano ang Moodeng Credit?',
      answer: `Ang Moodeng Credit ay platform para sa maliliit na loan hanggang sa araw ng sahod. Una itong ginawa para sa mga nagtatrabaho sa Pilipinas, tulad ng mga virtual assistant at call center staff. Hihiram ka ng maliit na halaga, babayaran mo ito sa petsang pinili mo, at makakabuo ka ng credit record na sa iyo na.

Loan ito, hindi advance sa mga oras na naitrabaho mo na. Makikita mo kung magkano ang babayaran mo, at kung kailan, bago mo i-send ang request mo. Hindi lahat naa-approve.

Makakakuha ka rin ng Pandesal points kapag nabayaran mo ang loan nang buo at on time.`
   },
   {
      id: 'who-runs-moodeng-credit',
      question: 'Sino ang nagpapatakbo ng Moodeng Credit?',
      answer: `Totoong team ang nagpapatakbo nito, at puwede mo kaming kausapin. Sina Emma at George ang mga co-founder namin. Si Emma ang madalas mong makakausap sa video call. Si George ang gumagawa ng app, at humahawak din siya ng mga call.

Ang Moodeng Credit ay pinapatakbo ng Building Credit Asia LLC, isang Colorado limited liability company sa United States.

Makokontak mo kami sa Messenger: i-tap ang "Mag-chat sa Messenger" sa moodeng.app/help. Puwede ka ring mag-email sa support@moodeng.app. Basahin ang kuwento namin sa moodeng.app/about.`
   },
   {
      id: 'is-this-message-from-moodeng',
      question: 'Paano ko malalaman kung galing talaga sa Moodeng ang message?',
      answer: `Ang website namin ay moodeng.app. Doon ka lang magsa-sign in, hihiram at magbabayad. Sa sarili mong Moodeng wallet ka magbabayad, hindi kailanman sa isang tao.

Nagme-message talaga kami tungkol sa sarili mong request o loan, sa mga channel na ibinigay mo sa amin. Hindi ka sigurado kung galing sa amin ang message? Huwag i-tap ang link. Ikaw mismo ang magbukas ng moodeng.app/help at i-tap ang "Mag-chat sa Messenger" para magtanong sa amin, o mag-email sa support@moodeng.app.

Huwag na huwag ibigay ang sign-in code o wallet key mo sa chat o sa call, kahit sa taong nagsasabing taga-Moodeng siya. Kung naibigay mo na, sabihin agad sa amin at huwag magdagdag ng USDC sa wallet mo hangga't hindi kami sumasagot.

Kung wala kang ibinigay na kahit ano at due na ang loan mo, huwag nang hintayin ang sagot namin. Ikaw mismo ang magbukas ng moodeng.app/repay at doon magbayad.

Nandito ang lahat ng puwede mong i-check (nasa English): moodeng.app/learn/how-to-check-it-is-really-moodeng-credit`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'Paano gumagana ang paghiram sa Moodeng?',
      answer: `Mag-sign up ka, manood ng 3 maikling video at ikuwento sa amin ang trabaho mo. Tapos sasali ka sa 15 minutong video call kasama ang team namin. Hihingin din namin ang ID at proof of income mo. Hindi lahat naa-approve.

Tapos magse-send ka ng loan request. Ikaw ang pipili ng halaga (hanggang sa limit mo ngayon), ng petsa ng bayad (kahit anong araw, 7 hanggang 31 araw mula ngayon) at ng dahilan. Nakalagay na para sa iyo ang halagang babayaran. Halimbawa: hiram $15, bayad $16.50.

Titingnan ng mga moo-lender ang mga bukas na request at pipiliin kung alin ang popondohan nila. Hindi garantisado na mapopondohan ka. Kung walang magpondo sa request mo bago ito mag-expire, wala kang babayaran.

Kapag may moo-lender na nagpondo sa iyo, diretsong ipapadala ang USDC sa wallet mo. Ang USDC ay isang digital dollar. Sa Pilipinas, gagawin mo itong piso gamit ang GCrypto (nasa loob ng GCash) o PDAX.

Para magbayad, gagawin mong USDC ulit ang piso at ise-send mo ito sa sarili mong Moodeng wallet. Tapos magbabayad ka sa Magbayad screen ng app sa due date mo o mas maaga. Hindi ka pa tapos hangga't hindi nakalagay na bayad na ang loan mo.

Hiramin ang buong limit mo at bayaran ito on time, at malamang tataas ang limit mo.`
   },
   {
      id: 'what-does-moodeng-ask-for',
      question: 'Ano ang mga hinihingi ng Moodeng sa akin, at bakit?',
      answer: `Hinihingi namin ang ID mo, proof of income at maikling video call. Dapat 18 taong gulang ka pataas, at may trabaho o regular na kita. Hindi lahat naa-approve.

Ipinapakita ng ID at selfie mo na ikaw talaga ito. Ipinapakita ng payslip, o ng earnings screen sa work app mo, kung magkano ang kinikita mo. Ipinapakita ng huling 30 araw ng GCash, Maya o bank history mo na pumapasok ang sahod mo. Sa video call, makikilala mo ang team namin at puwede mong itanong ang mga tanong mo.

Hinihingi rin namin ang Facebook account mo, at ang Messenger para ma-message ka namin tungkol sa loan mo. May mga request na may iba pang kailangan, tulad ng pinakabago mong electric bill. Sasabihin ng app kung ano ang ise-send mo.

Hindi nakikita ng mga moo-lender ang mga ID document o contact details mo. Hindi kami kailanman humihingi ng access sa contacts, photos o messages ng phone mo.`
   },
   {
      id: 'cannot-pay-on-my-date',
      question: 'Paano kung hindi ako makakabayad sa petsa ko?',
      answer: `I-message kami bago ang petsang iyon. I-tap ang "Mag-chat sa Messenger" sa moodeng.app/help o mag-email sa support@moodeng.app.

Puwede kang magbayad ng bahagi ngayon sa Magbayad screen. Mababawasan nito ang natitira. Due pa rin sa petsa mo ang natitira.

Seryoso ang pagbabayad nang late. Mananatili ito sa record mo, makikita ito ng mga susunod na moo-lender, at puwedeng hindi mo makuha ang susunod mong loan. Puwede rin naming babaan ang limit mo o i-pause ang access mo.

Hindi kusang lumalaki ang halaga. May dagdag na bayad ang dagdag na araw, pero kung pipiliin mo lang ito. Makikita mo muna ang fee.

Late ka na? Magbayad ka agad kapag kaya mo na. Mas maganda iyon sa record mo kaysa hindi magbayad. Hindi namin kinokontak ang pamilya, mga kaibigan o mga katrabaho mo, at hindi ka namin ipinapahiya o tinatakot.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'Ano ang Pandesal points at paano ito kinakalkula?',
      answer: `Ang Pandesal ay points ng Moodeng. Makukuha mo ito kapag nabayaran mo ang loan nang buo at on time.

Walang points ang late na bayad, at mananatili ang late na bayad sa Moodeng record mo.

Hindi nabibili ang Pandesal at hindi ito pera. Hindi nito ginagarantiya na mapopondohan ang request mo. Puwede naming baguhin, i-pause o tapusin ang mga reward.`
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
      answer: `Instant Wallet ang default na gamit ng mga borrower sa Moodeng. Ginagawa ito mula sa Moodeng login mo. Walang app na ida-download at walang secret words na isusulat. Dito papasok ang loan mo.

Gumagana ang wallet sa network na tinatawag na Base. Kapag naglilipat ka ng USDC papasok o palabas, laging piliin ang Base sa kabilang app. Puwedeng mawala ang USDC na ipinadala sa ibang network.

Moodeng ang nagbabayad ng network fee kapag nag-send ka ng USDC mula sa Instant Wallet mo. Puwedeng may sariling fee ang ibang app tulad ng GCrypto at PDAX.

Puwede mong i-export ang wallet key mo sa Mga setting ng account. Huwag na huwag ipakita o i-send ang key na iyon kahit kanino, kahit sa taong nagsasabing taga-Moodeng siya.

Mas gusto mo ng Base Account? Puwede mo itong ikonekta sa halip. Para sa mga moo-lender, Base Account ang inirerekomenda namin. Puwede ring gumamit ang mga moo-lender ng Instant Wallet o magkonekta ng ibang wallet, gaya ng MetaMask.`
   },
   {
      id: 'what-is-usdc',
      question: 'Ano ang USDC, at bakit ito ginagamit ng Moodeng?',
      answer: `Ang USDC ay isang digital dollar na ini-issue ng kompanyang Circle. Ginawa ang isang USDC para maging katumbas ng isang US dollar, kaya hindi ito biglang tumataas at bumababa tulad ng Bitcoin.

Ginagamit ito ng Moodeng dahil nalilipat ito mula sa isang wallet papunta sa iba nang walang bangko sa gitna. Darating ang loan mo bilang USDC, at USDC rin ang ibabayad mo.

Para makakuha ng piso sa Pilipinas, ibebenta mo ang USDC mo sa GCrypto (nasa loob ng GCash) o PDAX. Puwedeng ipadala ng PDAX ang piso sa bangko, GCash o Maya. Puwedeng may sariling fee ang mga app na ito.

Hindi bank deposit ang USDC, at walang gobyernong nag-i-insure nito. Hindi na maibabalik ang transfer, kaya i-check ang address at piliin ang Base network bago ka mag-send.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'May fees ba ang Moodeng?',
      answer: `Hindi libre ang loan, at makikita mo kung magkano ang gastos bago ka mag-request. Halimbawa: hiram $15, bayad $16.50. 10% iyon. Sa halimbawang ito, ang dagdag na $1.50 ang kita ng nagpondo ng loan mo.

Hindi kusang lumalaki ang halaga. May dagdag na bayad ang dagdag na araw, pero kung pipiliin mo lang ito. Makikita mo muna ang fee.

Libre ang paggawa ng account. Walang singil ang Moodeng sa pag-cash out o pagbabayad, at kami ang nagbabayad ng network fee kapag nag-send ka ng USDC mula sa Instant Wallet mo. Puwedeng may sariling fee ang ibang app tulad ng GCrypto at PDAX.

Ang future business model namin ay ang IOU token, na ilulunsad namin sa pamamagitan ng airdrop sa mga aktibong moo-lender.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Paano tumutulong ang Moodeng laban sa illegal OLA at 5-6?',
      answer: `Ang mga illegal OLA (online lending app) at 5-6 ay puwedeng maningil ng napakataas na interest, manakot ng mga borrower at magbaon ng mga tao sa utang. Ginawa ang Moodeng Credit para maging mas patas na pagpipilian.

Makikita mo kung magkano ang babayaran mo, at kung kailan, bago ka mag-request. Halimbawa: hiram $15, bayad $16.50. Hindi kusang lumalaki ang halaga. May dagdag na bayad ang dagdag na araw, pero kung pipiliin mo lang ito. Makikita mo muna ang fee.

Hindi kami kailanman humihingi ng access sa contacts, photos o messages ng phone mo. Hindi namin kinokontak ang pamilya, mga kaibigan o mga katrabaho mo tungkol sa loan. Walang pag-post sa publiko, walang pamamahiya, walang pananakot.

Hinihingi namin ang ID mo, proof of income at maikling video call. Hindi lahat naa-approve.

Nadaragdagan ang credit record mo sa bawat loan na binabayaran mo. Puwede mo itong i-share gamit ang link, at ikaw ang pipili kung kanino ito ibibigay.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Ano ang credit-building loan?',
      answer: `Ang credit-building loan ay loan na kinukuha mo para mismo palakihin ang credit limit mo sa Moodeng. Para maituring na credit-building loan, dapat katumbas ito ng buong Credit Level limit mo ngayon, hindi mas mababa.

Ganito ito gumagana. Magsisimula ka sa Credit Level 1 na may maliit na borrowing limit. Hiramin ang buong limit mo at bayaran on time, at malamang tataas ang limit mo, paunti-unti. Laging nasa Dashboard mo ang limit mo.

Ang mas maliliit na loan na mas mababa sa buong limit mo ay tinatawag na Trust-Building Loan. Nakakatulong pa rin ang mga ito. Binubuo nila ang repayment record mo, pero hindi nila tinataas ang Credit Level mo. Huwag humiram nang higit sa kaya mong bayaran nang hindi nahihirapan.

Hindi nagre-report ang Moodeng sa credit bureau. Sariling record ng Moodeng ang credit record mo, at hindi ito credit score. Pagkatapos ng unang bayad mo at ng ID check mo, puwede mo itong i-share gamit ang link.`
   },
   {
      id: 'small-loan',
      question: 'Puwede ba akong makakuha ng maliit na loan sa Moodeng?',
      answer: `Oo. Para talaga sa maliliit na loan ginawa ang Moodeng. Maliit ang unang limit mo, at magbabayad ka sa petsang pinili mo, 7 hanggang 31 araw mula ngayon. Humihiram ang mga tao para sa mga bagay tulad ng bills, pagkain, pamasahe, o paninda para sa sideline.

Ire-request mo ang kailangan mo, hanggang sa limit mo ngayon. Halimbawa: hiram $15, bayad $16.50. Makikita mo kung magkano ang babayaran mo bago mo i-send ang request mo. Tapos ang mga moo-lender ang magpapasya kung popondohan ka nila. Hindi garantisado na mapopondohan ka.

Hinihingi rin namin ang ID mo, proof of income at maikling video call. Hindi lahat naa-approve.

Bayaran on time ang full-limit na loan at malamang tataas ang limit mo, paunti-unti. Huwag humiram nang higit sa kaya mong bayaran nang hindi nahihirapan.`
   }
];

const INDONESIAN_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Apa itu Moodeng Credit?',
      answer: `Moodeng Credit adalah platform untuk pinjaman kecil sampai hari gajian. Platform ini dibuat terutama untuk pekerja di Filipina, seperti asisten virtual dan staf call center. Kamu meminjam sedikit, membayarnya kembali pada tanggal yang kamu pilih, dan membangun catatan kredit yang tetap jadi milikmu.

Ini adalah pinjaman, bukan kasbon dari jam kerja yang sudah kamu jalani. Kamu melihat jumlah yang harus dibayar kembali, dan tanggalnya, sebelum mengirim permintaan. Tidak semua orang disetujui.

Kamu juga mendapat poin Pandesal saat melunasi pinjaman tepat waktu.`
   },
   {
      id: 'who-runs-moodeng-credit',
      question: 'Siapa yang menjalankan Moodeng Credit?',
      answer: `Moodeng Credit dijalankan oleh tim sungguhan, dan kamu bisa bicara dengan kami. Co-founder kami adalah Emma dan George. Emma yang biasanya kamu temui di video call. George membuat aplikasinya dan juga ikut menangani video call.

Moodeng Credit dioperasikan oleh Building Credit Asia LLC, perseroan terbatas (LLC) dari Colorado, Amerika Serikat.

Kamu bisa menghubungi kami lewat Messenger: ketuk "Chat di Messenger" di moodeng.app/help. Atau kirim email ke support@moodeng.app. Baca cerita kami di moodeng.app/about.`
   },
   {
      id: 'is-this-message-from-moodeng',
      question: 'Bagaimana aku tahu sebuah pesan benar-benar dari Moodeng?',
      answer: `Situs web kami adalah moodeng.app. Kamu masuk, mengajukan pinjaman, dan membayar kembali hanya di sana. Kamu membayar ke dompet Moodeng milikmu sendiri, tidak pernah ke orang lain.

Kami memang mengirim pesan ke kamu tentang permintaan atau pinjamanmu sendiri, lewat saluran yang kamu berikan. Tidak yakin sebuah pesan dari kami? Jangan ketuk link-nya. Buka sendiri moodeng.app/help dan ketuk "Chat di Messenger" untuk bertanya ke kami, atau kirim email ke support@moodeng.app.

Jangan pernah membagikan kode masuk atau kunci dompetmu lewat chat atau telepon, bahkan ke orang yang mengaku dari Moodeng. Kalau sudah terlanjur, segera beri tahu kami dan jangan tambahkan USDC ke dompetmu sampai kami menjawab.

Kalau kamu tidak membagikan apa pun dan pinjamanmu sudah jatuh tempo, jangan menunggu balasan kami. Buka sendiri moodeng.app/repay dan bayar di sana.

Lihat semua cara memeriksanya di moodeng.app/learn/how-to-check-it-is-really-moodeng-credit`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'Bagaimana cara meminjam di Moodeng?',
      answer: `Kamu mendaftar, menonton 3 video singkat, dan menceritakan pekerjaanmu. Lalu kamu ikut video call 15 menit dengan tim kami. Kami juga meminta ID dan bukti penghasilan. Tidak semua orang disetujui.

Setelah itu kamu mengirim permintaan pinjaman. Kamu memilih jumlahnya (sampai limit kamu saat ini), tanggal membayar kembali (hari apa saja, 7 sampai 31 hari lagi), dan alasannya. Jumlah yang harus dibayar kembali terisi otomatis. Contoh: pinjam $15, bayar kembali $16.50.

Moo-lender melihat permintaan yang terbuka dan memilih mana yang ingin mereka danai. Pendanaan tidak dijamin. Jika tidak ada yang mendanai permintaanmu sampai kedaluwarsa, kamu tidak berutang apa pun.

Setelah moo-lender mendanaimu, USDC dikirim langsung ke dompet kamu. USDC adalah dolar digital. Di Filipina, kamu menukarnya menjadi peso lewat GCrypto (di dalam GCash) atau PDAX.

Untuk membayar kembali, kamu menukar peso menjadi USDC lagi dan mengirimnya ke dompet Moodeng milikmu sendiri. Lalu kamu membayar di layar Bayar di aplikasi, paling lambat pada tanggal jatuh tempo. Kamu baru selesai saat pinjamanmu sudah tertulis lunas.

Pinjam sebesar limit penuhmu dan bayar kembali tepat waktu, lalu limit kamu kemungkinan besar naik.`
   },
   {
      id: 'what-does-moodeng-ask-for',
      question: 'Apa saja yang diminta Moodeng dariku, dan kenapa?',
      answer: `Kami meminta ID, bukti penghasilan, dan video call singkat. Kamu harus berusia 18 tahun ke atas, dan punya pekerjaan atau penghasilan tetap. Tidak semua orang disetujui.

ID dan selfie menunjukkan bahwa ini benar-benar kamu. Slip gaji, atau layar penghasilan di aplikasi kerjamu, menunjukkan berapa penghasilanmu. Riwayat GCash, Maya, atau bank selama 30 hari terakhir menunjukkan gajimu masuk. Di video call, kamu bertemu tim kami dan bisa mengajukan pertanyaanmu sendiri.

Kami juga meminta akun Facebook, dan Messenger supaya kami bisa mengirim pesan tentang pinjamanmu. Beberapa permintaan butuh dokumen lain, seperti tagihan listrik terbarumu. Aplikasi memberi tahu apa yang perlu dikirim.

Moo-lender tidak melihat dokumen ID atau data kontakmu. Kami tidak pernah meminta akses ke kontak, foto, atau pesan di HP-mu.`
   },
   {
      id: 'cannot-pay-on-my-date',
      question: 'Bagaimana kalau aku tidak bisa membayar tepat waktu?',
      answer: `Kirim pesan ke kami sebelum tanggalnya. Ketuk "Chat di Messenger" di moodeng.app/help atau kirim email ke support@moodeng.app.

Kamu bisa membayar sebagian sekarang di layar Bayar. Itu mengurangi sisa utangmu. Sisanya tetap jatuh tempo pada tanggal yang sama.

Terlambat membayar itu serius. Keterlambatan tetap ada di catatanmu, moo-lender berikutnya bisa melihatnya, dan kamu bisa kehilangan pinjaman berikutnya. Kami juga bisa menurunkan limit kamu atau menjeda aksesmu.

Jumlahnya tidak pernah bertambah sendiri. Waktu tambahan ada biayanya, dan hanya jika kamu yang memilihnya. Kamu melihat biayanya lebih dulu.

Sudah terlambat? Bayar secepat yang kamu bisa. Itu lebih baik untuk catatanmu daripada tidak membayar. Kami tidak menghubungi keluarga, teman, atau rekan kerjamu, dan kami tidak mempermalukan atau mengancammu.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'Apa itu poin Pandesal dan bagaimana cara menghitungnya?',
      answer: `Pandesal adalah poin dari Moodeng. Kamu mendapatkannya saat melunasi pinjaman tepat waktu.

Terlambat membayar tidak menghasilkan poin, dan keterlambatan itu tetap ada di catatan Moodeng kamu.

Pandesal tidak pernah dibeli dan bukan uang tunai. Pandesal tidak menjamin permintaanmu didanai. Kami bisa mengubah, menjeda, atau mengakhiri hadiah.`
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
      answer: `Secara default, peminjam di Moodeng memakai Instant Wallet. Dompet ini dibuat dari login Moodeng kamu. Tidak ada aplikasi yang perlu diunduh dan tidak ada kata rahasia yang perlu dicatat. Pinjamanmu masuk ke sana.

Dompet ini berjalan di jaringan bernama Base. Saat memindahkan USDC masuk atau keluar, selalu pilih Base di aplikasi lainnya. USDC yang dikirim lewat jaringan lain bisa hilang.

Moodeng membayar biaya jaringan saat kamu mengirim USDC dari Instant Wallet. Aplikasi luar seperti GCrypto dan PDAX bisa mengenakan biayanya sendiri.

Kamu bisa mengekspor kunci dompetmu di Pengaturan akun. Jangan pernah menunjukkan atau mengirim kunci itu ke siapa pun, bahkan ke orang yang mengaku dari Moodeng.

Lebih suka Base Account? Kamu bisa menghubungkannya sebagai gantinya. Untuk moo-lender, kami merekomendasikan Base Account. Moo-lender juga bisa memakai Instant Wallet atau menghubungkan dompet lain, seperti MetaMask.`
   },
   {
      id: 'what-is-usdc',
      question: 'Apa itu USDC, dan kenapa Moodeng memakainya?',
      answer: `USDC adalah dolar digital yang diterbitkan oleh perusahaan bernama Circle. Satu USDC dibuat agar setara dengan satu dolar AS, jadi nilainya tidak naik-turun seperti Bitcoin.

Moodeng memakainya karena USDC berpindah dari satu dompet ke dompet lain tanpa bank di tengahnya. Pinjamanmu masuk sebagai USDC, dan kamu membayar kembali dengan USDC.

Untuk mendapat peso di Filipina, kamu menjual USDC di GCrypto (di dalam GCash) atau PDAX. PDAX bisa mengirim pesonya ke bank, GCash, atau Maya. Aplikasi ini bisa mengenakan biayanya sendiri.

USDC bukan simpanan bank, dan tidak dijamin oleh pemerintah mana pun. Transfer tidak bisa dibatalkan, jadi periksa alamatnya dan pilih jaringan Base sebelum mengirim.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Apakah Moodeng mengenakan biaya?',
      answer: `Pinjaman tidak gratis, dan kamu melihat biayanya sebelum mengajukan. Contoh: pinjam $15, bayar kembali $16.50. Itu 10%. Dalam contoh ini, tambahan $1.50 adalah imbal hasil untuk orang yang mendanai pinjamanmu.

Jumlahnya tidak pernah bertambah sendiri. Waktu tambahan ada biayanya, dan hanya jika kamu yang memilihnya. Kamu melihat biayanya lebih dulu.

Membuat akun itu gratis. Moodeng tidak mengenakan biaya untuk mencairkan dana atau membayar kembali, dan kami membayar biaya jaringan saat kamu mengirim USDC dari Instant Wallet. Aplikasi luar seperti GCrypto dan PDAX bisa mengenakan biayanya sendiri.

Model bisnis kami ke depan adalah token IOU, yang akan kami luncurkan lewat airdrop untuk moo-lender aktif.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Bagaimana Moodeng membantu melawan pinjol ilegal dan rentenir?',
      answer: `Pinjol ilegal (aplikasi pinjaman online ilegal) dan rentenir (di Filipina disebut 5-6) bisa mengenakan bunga yang sangat tinggi, mengancam peminjam, dan menjebak orang dalam utang. Moodeng Credit dibuat sebagai pilihan yang lebih adil.

Kamu melihat jumlah yang harus dibayar kembali, dan tanggalnya, sebelum mengajukan. Contoh: pinjam $15, bayar kembali $16.50. Jumlahnya tidak pernah bertambah sendiri. Waktu tambahan ada biayanya, dan hanya jika kamu yang memilihnya. Kamu melihat biayanya lebih dulu.

Kami tidak pernah meminta akses ke kontak, foto, atau pesan di HP-mu. Kami tidak menghubungi keluarga, teman, atau rekan kerjamu soal pinjaman. Tidak ada posting publik, tidak ada yang dipermalukan, tidak ada ancaman.

Kami memang meminta ID, bukti penghasilan, dan video call singkat. Tidak semua orang disetujui.

Setiap pinjaman yang kamu bayar kembali membangun catatan kreditmu. Kamu bisa membagikannya lewat link, dan kamu yang memilih siapa yang menerimanya.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Apa itu Credit-Building Loan?',
      answer: `Credit-Building Loan adalah pinjaman yang kamu ambil khusus untuk menaikkan limit kredit kamu di Moodeng. Agar terhitung sebagai Credit-Building Loan, pinjaman harus sebesar limit Level Kredit kamu saat ini secara penuh, bukan di bawahnya.

Begini cara kerjanya. Kamu mulai di Level Kredit 1 dengan limit pinjaman kecil. Pinjam sebesar limit penuhmu dan bayar kembali tepat waktu, lalu limit kamu kemungkinan besar naik, sedikit demi sedikit. Dasbor kamu selalu menampilkan limit kamu.

Pinjaman yang lebih kecil dari limit penuh disebut Trust-Building Loan. Pinjaman ini tetap bermanfaat. Pinjaman ini membangun catatan pembayaran kembali kamu, tetapi tidak menaikkan Level Kredit. Jangan pinjam lebih dari yang bisa kamu bayar kembali dengan nyaman.

Moodeng tidak melapor ke biro kredit. Catatan kreditmu adalah catatan milik Moodeng sendiri, dan bukan skor kredit. Setelah pembayaran kembali pertama dan pemeriksaan ID, kamu bisa membagikannya lewat link.`
   },
   {
      id: 'small-loan',
      question: 'Bisakah aku mendapat pinjaman kecil di Moodeng?',
      answer: `Bisa. Pinjaman kecil memang tujuan utama Moodeng dibuat. Limit pertamamu kecil, dan kamu membayar kembali pada tanggal yang kamu pilih, 7 sampai 31 hari lagi. Orang meminjam untuk hal seperti tagihan, makanan, ongkos, atau stok usaha sampingan.

Kamu mengajukan jumlah yang kamu perlukan, sampai limit kamu saat ini. Contoh: pinjam $15, bayar kembali $16.50. Kamu melihat jumlah yang harus dibayar kembali sebelum mengirim permintaan. Lalu moo-lender memutuskan apakah akan mendanaimu. Pendanaan tidak dijamin.

Kami juga meminta ID, bukti penghasilan, dan video call singkat. Tidak semua orang disetujui.

Bayar kembali pinjaman sebesar limit penuh tepat waktu, dan limit kamu kemungkinan besar naik, sedikit demi sedikit. Jangan pinjam lebih dari yang bisa kamu bayar kembali dengan nyaman.`
   }
];

const THAI_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Moodeng Credit คืออะไร?',
      answer: `Moodeng Credit คือแพลตฟอร์มเงินกู้ก้อนเล็กสำหรับใช้ระหว่างรอเงินเดือนออก สร้างขึ้นเพื่อคนทำงานในฟิลิปปินส์เป็นกลุ่มแรก เช่น ผู้ช่วยเสมือน (VA) และพนักงานคอลเซ็นเตอร์ คุณยืมจำนวนไม่มาก ชำระคืนในวันที่คุณเลือก และสร้างประวัติเครดิตที่เป็นของคุณ

นี่คือเงินกู้ ไม่ใช่การเบิกค่าจ้างล่วงหน้าจากชั่วโมงที่คุณทำงานไปแล้ว คุณเห็นยอดที่ต้องชำระคืนและวันที่ก่อนส่งคำขอ ไม่ใช่ทุกคนจะได้รับการอนุมัติ

คุณยังได้แต้ม Pandesal เมื่อชำระคืนเงินกู้เต็มจำนวนและตรงเวลา`
   },
   {
      id: 'who-runs-moodeng-credit',
      question: 'ใครเป็นผู้ดูแล Moodeng Credit?',
      answer: `ทีมงานตัวจริงเป็นผู้ดูแล และคุณคุยกับเราได้ ผู้ร่วมก่อตั้งของเราคือ Emma และ George โดยปกติคุณจะได้พบ Emma ในวิดีโอคอล ส่วน George เป็นผู้สร้างแอปและรับคอลด้วย

Moodeng Credit ดำเนินการโดย Building Credit Asia LLC บริษัทจำกัดความรับผิดในรัฐโคโลราโด สหรัฐอเมริกา

ติดต่อเราได้ทาง Messenger โดยแตะ "แชทบน Messenger" ที่ moodeng.app/help หรือส่งอีเมลถึง support@moodeng.app อ่านเรื่องราวของเราได้ที่ moodeng.app/about`
   },
   {
      id: 'is-this-message-from-moodeng',
      question: 'จะรู้ได้อย่างไรว่าข้อความมาจาก Moodeng จริง?',
      answer: `เว็บไซต์ของเราคือ moodeng.app คุณเข้าสู่ระบบ ขอเงินกู้ และชำระคืนที่นั่นเท่านั้น คุณชำระคืนเข้ากระเป๋าเงิน Moodeng ของคุณเอง ไม่ใช่ส่งให้บุคคลใด

เราส่งข้อความหาคุณเกี่ยวกับคำขอหรือเงินกู้ของคุณเอง ทางช่องทางที่คุณให้ไว้กับเรา ไม่แน่ใจว่าข้อความมาจากเราหรือไม่? อย่าแตะลิงก์ ให้เปิด moodeng.app/help ด้วยตัวเองแล้วแตะ "แชทบน Messenger" เพื่อถามเรา หรือส่งอีเมลถึง support@moodeng.app

อย่าบอกรหัสเข้าสู่ระบบหรือคีย์กระเป๋าเงินของคุณในแชทหรือทางโทรศัพท์เด็ดขาด แม้อีกฝ่ายจะบอกว่ามาจาก Moodeng หากบอกไปแล้ว โปรดแจ้งเราทันที และอย่าเติม USDC เข้ากระเป๋าเงินจนกว่าเราจะตอบ

หากคุณไม่ได้บอกข้อมูลอะไรและเงินกู้ของคุณครบกำหนดแล้ว ไม่ต้องรอคำตอบจากเรา ให้เปิด moodeng.app/repay ด้วยตัวเองแล้วชำระที่นั่น

ดูวิธีตรวจสอบทั้งหมด (หน้าภาษาอังกฤษ) ได้ที่ moodeng.app/learn/how-to-check-it-is-really-moodeng-credit`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'การยืมบน Moodeng ทำงานอย่างไร?',
      answer: `คุณสมัคร ดูวิดีโอสั้น 3 คลิป และบอกเราเกี่ยวกับงานของคุณ จากนั้นเข้าร่วมวิดีโอคอล 15 นาทีกับทีมของเรา เราจะขอบัตรประจำตัวและหลักฐานรายได้ด้วย ไม่ใช่ทุกคนจะได้รับการอนุมัติ

จากนั้นคุณส่งคำขอเงินกู้ คุณเลือกจำนวนเงิน (ไม่เกินวงเงินปัจจุบันของคุณ) วันที่จะชำระคืน (วันไหนก็ได้ในอีก 7 ถึง 31 วัน) และเหตุผล ระบบจะกรอกยอดที่ต้องชำระคืนให้ ตัวอย่าง: ยืม $15 ชำระคืน $16.50

Moo-lender จะดูคำขอที่เปิดอยู่และเลือกว่าจะปล่อยกู้ให้คำขอใด ไม่มีการรับประกันว่าจะได้รับการปล่อยกู้ หากไม่มีใครปล่อยกู้ให้คำขอของคุณก่อนหมดอายุ คุณไม่ต้องชำระอะไร

เมื่อ Moo-lender ปล่อยกู้ให้คุณแล้ว USDC จะถูกโอนตรงเข้ากระเป๋าเงินของคุณ USDC คือดอลลาร์ดิจิทัล ในฟิลิปปินส์ คุณแลกเป็นเงินเปโซได้ด้วย GCrypto (อยู่ใน GCash) หรือ PDAX

เมื่อจะชำระคืน คุณแลกเงินเปโซกลับเป็น USDC แล้วส่งเข้ากระเป๋าเงิน Moodeng ของคุณเอง จากนั้นชำระในหน้าจอชำระคืนในแอปภายในวันครบกำหนด จะถือว่าเสร็จก็ต่อเมื่อเงินกู้ของคุณแสดงว่าชำระแล้วเท่านั้น

เมื่อยืมเต็มวงเงินและชำระคืนตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้น`
   },
   {
      id: 'what-does-moodeng-ask-for',
      question: 'Moodeng ขออะไรจากฉันบ้าง และเพราะอะไร?',
      answer: `เราขอบัตรประจำตัว หลักฐานรายได้ และวิดีโอคอลสั้น ๆ คุณต้องมีอายุ 18 ปีขึ้นไป และมีงานทำหรือมีรายได้สม่ำเสมอ ไม่ใช่ทุกคนจะได้รับการอนุมัติ

บัตรและเซลฟี่แสดงว่าเป็นตัวคุณจริง สลิปเงินเดือนหรือหน้าจอรายได้ในแอปที่คุณใช้ทำงานแสดงว่าคุณมีรายได้เท่าไหร่ ประวัติ GCash, Maya หรือธนาคาร 30 วันล่าสุดแสดงว่าค่าจ้างของคุณเข้าบัญชี ในวิดีโอคอล คุณจะได้พบทีมของเราและถามคำถามของคุณได้

เราขอบัญชี Facebook ด้วย และขอ Messenger เพื่อส่งข้อความหาคุณเรื่องเงินกู้ บางคำขอต้องใช้เอกสารเพิ่ม เช่น บิลค่าไฟล่าสุดของคุณ แอปจะบอกว่าต้องส่งอะไร

Moo-lender จะไม่เห็นเอกสารประจำตัวหรือข้อมูลติดต่อของคุณ เราไม่เคยขอสิทธิ์เข้าถึงรายชื่อผู้ติดต่อ รูปภาพ หรือข้อความในโทรศัพท์ของคุณ`
   },
   {
      id: 'cannot-pay-on-my-date',
      question: 'ถ้าฉันชำระตามวันที่กำหนดไม่ได้ ต้องทำอย่างไร?',
      answer: `ส่งข้อความหาเราก่อนถึงวันนั้น แตะ "แชทบน Messenger" ที่ moodeng.app/help หรือส่งอีเมลถึง support@moodeng.app

คุณชำระบางส่วนตอนนี้ได้ในหน้าจอชำระคืน ซึ่งช่วยลดยอดที่เหลือ ส่วนที่เหลือยังครบกำหนดในวันเดิม

การชำระล่าช้าเป็นเรื่องใหญ่ เพราะจะอยู่ในประวัติของคุณ Moo-lender ในอนาคตจะเห็นได้ และอาจทำให้คุณไม่ได้เงินกู้ครั้งต่อไป เราอาจลดวงเงินของคุณหรือระงับการใช้งานชั่วคราวด้วย

ยอดที่ต้องชำระไม่เพิ่มขึ้นเอง การขอเวลาเพิ่มมีค่าใช้จ่ายเพิ่ม เฉพาะเมื่อคุณเลือกเองเท่านั้น และคุณจะเห็นค่าธรรมเนียมก่อน

ล่าช้าไปแล้วใช่ไหม? ชำระให้เร็วที่สุดเท่าที่ทำได้ ซึ่งดีต่อประวัติของคุณมากกว่าการไม่ชำระ เราไม่ติดต่อครอบครัว เพื่อน หรือเพื่อนร่วมงานของคุณ และเราไม่ประจานหรือข่มขู่คุณ`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'แต้ม Pandesal คืออะไร และคำนวณอย่างไร?',
      answer: `Pandesal คือแต้มของ Moodeng คุณจะได้แต้มเมื่อชำระคืนเงินกู้เต็มจำนวนและตรงเวลา

การชำระล่าช้าจะไม่ได้แต้ม และการชำระล่าช้านั้นจะอยู่ในประวัติ Moodeng ของคุณ

Pandesal ซื้อไม่ได้และไม่ใช่เงินสด แต้มไม่ได้รับประกันว่าคำขอของคุณจะได้รับการปล่อยกู้ เราอาจเปลี่ยน หยุดชั่วคราว หรือยุติรางวัลได้`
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
      answer: `ผู้ยืมบน Moodeng ใช้ Instant Wallet เป็นค่าเริ่มต้น กระเป๋าเงินนี้สร้างจากการเข้าสู่ระบบ Moodeng ของคุณ ไม่ต้องดาวน์โหลดแอป และไม่ต้องจดคำลับ เงินกู้ของคุณจะเข้ากระเป๋าเงินนี้

กระเป๋าเงินนี้ทำงานบนเครือข่ายชื่อ Base เมื่อคุณโอน USDC เข้าหรือออก ให้เลือก Base ในอีกแอปทุกครั้ง USDC ที่ส่งผ่านเครือข่ายอื่นอาจสูญหายได้

Moodeng จ่ายค่าธรรมเนียมเครือข่ายให้เมื่อคุณส่ง USDC จาก Instant Wallet ส่วนแอปภายนอกอย่าง GCrypto และ PDAX อาจคิดค่าธรรมเนียมของตัวเอง

คุณส่งออกคีย์กระเป๋าเงินของคุณได้ใน "การตั้งค่าบัญชี" อย่าให้ใครดูหรือส่งคีย์นี้ให้ใครเด็ดขาด แม้อีกฝ่ายจะบอกว่ามาจาก Moodeng

อยากใช้ Base Account มากกว่าใช่ไหม? คุณเชื่อมต่อ Base Account แทนได้ สำหรับ Moo-lender เราแนะนำให้ใช้ Base Account ทั้งนี้ Moo-lender ยังใช้ Instant Wallet หรือเชื่อมต่อกระเป๋าเงินอื่น (เช่น MetaMask) ได้ด้วย`
   },
   {
      id: 'what-is-usdc',
      question: 'USDC คืออะไร และทำไม Moodeng จึงใช้ USDC?',
      answer: `USDC คือดอลลาร์ดิจิทัลที่ออกโดยบริษัทชื่อ Circle โดย 1 USDC ออกแบบให้มีค่าเท่ากับ 1 ดอลลาร์สหรัฐ ราคาจึงไม่ขึ้นลงแรงเหมือน Bitcoin

Moodeng ใช้ USDC เพราะโอนจากกระเป๋าเงินหนึ่งไปอีกกระเป๋าหนึ่งได้โดยไม่มีธนาคารเป็นคนกลาง เงินกู้ของคุณจะเข้ามาเป็น USDC และคุณชำระคืนเป็น USDC

หากต้องการเงินเปโซในฟิลิปปินส์ คุณขาย USDC ใน GCrypto (อยู่ใน GCash) หรือ PDAX โดย PDAX ส่งเงินเปโซเข้า GCash, Maya หรือธนาคารได้ แอปเหล่านี้อาจคิดค่าธรรมเนียมของตัวเอง

USDC ไม่ใช่เงินฝากธนาคาร และไม่มีรัฐบาลใดคุ้มครอง การโอนย้อนกลับไม่ได้ จึงควรตรวจสอบที่อยู่และเลือกเครือข่าย Base ก่อนส่ง`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Moodeng คิดค่าธรรมเนียมหรือไม่?',
      answer: `เงินกู้มีค่าใช้จ่าย และคุณเห็นค่าใช้จ่ายก่อนส่งคำขอ ตัวอย่าง: ยืม $15 ชำระคืน $16.50 นั่นคือ 10% ในตัวอย่างนี้ $1.50 ที่เพิ่มมาคือผลตอบแทนของผู้ที่ปล่อยกู้ให้คุณ

ยอดที่ต้องชำระไม่เพิ่มขึ้นเอง การขอเวลาเพิ่มมีค่าใช้จ่ายเพิ่ม เฉพาะเมื่อคุณเลือกเองเท่านั้น และคุณจะเห็นค่าธรรมเนียมก่อน

สร้างบัญชีได้ฟรี Moodeng ไม่คิดค่าธรรมเนียมในการถอนเงินหรือชำระคืน และเราจ่ายค่าธรรมเนียมเครือข่ายให้เมื่อคุณส่ง USDC จาก Instant Wallet ส่วนแอปภายนอกอย่าง GCrypto และ PDAX อาจคิดค่าธรรมเนียมของตัวเอง

โมเดลธุรกิจในอนาคตของเราคือโทเคน IOU ซึ่งเราจะเปิดตัวด้วยการแจก airdrop ให้ Moo-lender ที่ใช้งานอยู่`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Moodeng ช่วยต่อสู้กับแอปเงินกู้เถื่อนและเงินกู้นอกระบบอย่างไร?',
      answer: `แอปเงินกู้เถื่อน (แอปกู้เงินออนไลน์ผิดกฎหมาย) และเจ้าหนี้นอกระบบ (ในฟิลิปปินส์เรียกว่า 5-6) อาจคิดดอกเบี้ยสูงมาก ข่มขู่ผู้ยืม และทำให้ผู้คนติดกับดักหนี้ Moodeng Credit สร้างขึ้นเพื่อเป็นทางเลือกที่เป็นธรรมกว่า

คุณเห็นยอดที่ต้องชำระคืนและวันที่ก่อนส่งคำขอ ตัวอย่าง: ยืม $15 ชำระคืน $16.50 ยอดนี้ไม่เพิ่มขึ้นเอง การขอเวลาเพิ่มมีค่าใช้จ่ายเพิ่ม เฉพาะเมื่อคุณเลือกเองเท่านั้น และคุณจะเห็นค่าธรรมเนียมก่อน

เราไม่เคยขอสิทธิ์เข้าถึงรายชื่อผู้ติดต่อ รูปภาพ หรือข้อความในโทรศัพท์ของคุณ เราไม่ติดต่อครอบครัว เพื่อน หรือเพื่อนร่วมงานของคุณเรื่องเงินกู้ ไม่โพสต์สาธารณะ ไม่ประจาน ไม่ข่มขู่

เราขอบัตรประจำตัว หลักฐานรายได้ และวิดีโอคอลสั้น ๆ ไม่ใช่ทุกคนจะได้รับการอนุมัติ

เงินกู้ทุกก้อนที่คุณชำระคืนช่วยสร้างประวัติเครดิตของคุณ คุณแชร์ประวัติด้วยลิงก์ได้ และเลือกเองว่าใครจะได้รับ`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Credit-Building Loan คืออะไร?',
      answer: `Credit-Building Loan คือเงินกู้ที่คุณยืมเพื่อเพิ่มวงเงินบน Moodeng โดยเฉพาะ เงินกู้จะนับเป็น Credit-Building Loan ได้ก็ต่อเมื่อเป็นจำนวนเต็มวงเงินตามระดับเครดิตปัจจุบันของคุณ ไม่ใช่ต่ำกว่านั้น

วิธีการทำงานมีดังนี้ คุณเริ่มต้นที่ระดับเครดิต 1 ด้วยวงเงินเล็ก ๆ เมื่อยืมเต็มวงเงินและชำระคืนตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้นทีละนิด แดชบอร์ดของคุณจะแสดงวงเงินของคุณเสมอ

เงินกู้ที่น้อยกว่าวงเงินเต็มเรียกว่า Trust-Building Loan ซึ่งยังคงมีประโยชน์ เพราะช่วยสร้างประวัติการชำระคืนของคุณ แต่ไม่ได้เพิ่มระดับเครดิตของคุณ อย่ายืมเกินกว่าที่คุณชำระคืนได้โดยไม่ลำบาก

Moodeng ไม่ได้รายงานข้อมูลเครดิตไปยังบริษัทข้อมูลเครดิต ประวัติเครดิตของคุณคือประวัติที่ Moodeng จัดทำเอง ไม่ใช่คะแนนเครดิต หลังจากชำระคืนครั้งแรกและตรวจบัตรแล้ว คุณแชร์ประวัติด้วยลิงก์ได้`
   },
   {
      id: 'small-loan',
      question: 'ฉันขอเงินกู้ขนาดเล็กกับ Moodeng ได้ไหม?',
      answer: `ได้ Moodeng ถูกออกแบบมาเพื่อเงินกู้ขนาดเล็กโดยเฉพาะ วงเงินแรกของคุณเป็นวงเงินเล็ก ๆ และคุณชำระคืนในวันที่คุณเลือก ในอีก 7 ถึง 31 วัน ผู้คนยืมไปใช้กับเรื่องต่าง ๆ เช่น ค่าบิล ค่าอาหาร ค่าเดินทาง หรือซื้อของมาขายเป็นรายได้เสริม

คุณขอเท่าที่จำเป็น ไม่เกินวงเงินปัจจุบันของคุณ ตัวอย่าง: ยืม $15 ชำระคืน $16.50 คุณเห็นยอดที่ต้องชำระคืนก่อนส่งคำขอ แล้ว Moo-lender จะตัดสินใจว่าจะปล่อยกู้ให้คุณหรือไม่ ไม่มีการรับประกันว่าจะได้รับการปล่อยกู้

เราขอบัตรประจำตัว หลักฐานรายได้ และวิดีโอคอลสั้น ๆ ด้วย ไม่ใช่ทุกคนจะได้รับการอนุมัติ

เมื่อชำระคืนเงินกู้เต็มวงเงินตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้นทีละนิด อย่ายืมเกินกว่าที่คุณชำระคืนได้โดยไม่ลำบาก`
   }
];

const VIETNAMESE_FAQS: FAQItem[] = [
   {
      id: 'what-is-moodeng-credit',
      question: 'Moodeng Credit là gì?',
      answer: `Moodeng Credit là nền tảng vay những khoản nhỏ trong lúc chờ ngày lương. Nền tảng trước hết dành cho người đi làm ở Philippines, như trợ lý ảo và nhân viên tổng đài. Bạn vay một ít, trả lại vào ngày bạn chọn, và xây dựng một hồ sơ tín dụng của riêng bạn.

Đây là một khoản vay, không phải tiền ứng trước cho giờ bạn đã làm. Bạn thấy số tiền phải trả lại, và ngày trả, trước khi gửi yêu cầu. Không phải ai cũng được duyệt.

Bạn cũng nhận điểm Pandesal khi trả khoản vay đủ và đúng hạn.`
   },
   {
      id: 'who-runs-moodeng-credit',
      question: 'Ai điều hành Moodeng Credit?',
      answer: `Moodeng do một đội ngũ có thật điều hành, và bạn có thể nói chuyện với chúng tôi. Hai người đồng sáng lập là Emma và George. Emma là người bạn thường gặp trong cuộc gọi video. George xây dựng ứng dụng và cũng tham gia các cuộc gọi.

Moodeng Credit do Building Credit Asia LLC vận hành, một công ty trách nhiệm hữu hạn ở bang Colorado, Hoa Kỳ.

Bạn có thể liên hệ với chúng tôi qua Messenger: nhấn "Chat trên Messenger" tại moodeng.app/help. Hoặc gửi email đến support@moodeng.app. Đọc câu chuyện của chúng tôi tại moodeng.app/about.`
   },
   {
      id: 'is-this-message-from-moodeng',
      question: 'Làm sao biết một tin nhắn thật sự đến từ Moodeng?',
      answer: `Trang web của chúng tôi là moodeng.app. Bạn chỉ đăng nhập, yêu cầu vay và trả nợ ở đó. Bạn trả nợ vào ví Moodeng của chính bạn, không bao giờ trả cho một cá nhân nào.

Chúng tôi có nhắn cho bạn về yêu cầu hoặc khoản vay của chính bạn, qua những kênh bạn đã cho chúng tôi. Không chắc tin nhắn là của chúng tôi? Đừng nhấn vào link. Hãy tự mở moodeng.app/help và nhấn "Chat trên Messenger" để hỏi chúng tôi, hoặc gửi email đến support@moodeng.app.

Đừng bao giờ chia sẻ mã đăng nhập hoặc khóa ví trong tin nhắn hay cuộc gọi, kể cả với người nói rằng họ là người của Moodeng. Nếu bạn đã lỡ chia sẻ, hãy báo cho chúng tôi ngay và đừng nạp USDC vào ví cho đến khi chúng tôi trả lời.

Nếu bạn chưa chia sẻ gì và khoản vay của bạn đã đến hạn, đừng chờ chúng tôi trả lời. Hãy tự mở moodeng.app/repay và trả ở đó.

Xem mọi cách kiểm tra (bằng tiếng Anh) tại moodeng.app/learn/how-to-check-it-is-really-moodeng-credit`
   },
   {
      id: 'how-does-borrowing-work',
      question: 'Việc vay trên Moodeng hoạt động như thế nào?',
      answer: `Bạn đăng ký, xem 3 video ngắn và kể cho chúng tôi về công việc của bạn. Sau đó bạn tham gia một cuộc gọi video 15 phút với đội ngũ của chúng tôi. Chúng tôi cũng cần giấy tờ tùy thân và bằng chứng thu nhập. Không phải ai cũng được duyệt.

Rồi bạn gửi yêu cầu vay. Bạn chọn số tiền (tối đa bằng hạn mức hiện tại), ngày trả lại (bất kỳ ngày nào, từ 7 đến 31 ngày sau) và lý do vay. Số tiền phải trả lại được điền sẵn cho bạn. Ví dụ: vay $15, trả lại $16.50.

Moo-lender xem các yêu cầu đang mở và chọn yêu cầu muốn cấp vốn. Không đảm bảo yêu cầu sẽ được cấp vốn. Nếu không ai cấp vốn trước khi yêu cầu hết hạn, bạn không nợ gì cả.

Khi một moo-lender cấp vốn cho bạn, USDC sẽ được chuyển thẳng vào ví của bạn. USDC là một loại đô la kỹ thuật số. Ở Philippines, bạn đổi USDC ra peso bằng GCrypto (nằm trong GCash) hoặc PDAX.

Để trả nợ, bạn đổi peso lại thành USDC và gửi đến ví Moodeng của chính bạn. Sau đó bạn trả trên màn hình "Trả nợ" trong ứng dụng, chậm nhất vào ngày đến hạn. Chỉ khi ứng dụng cho thấy khoản vay của bạn đã được trả thì mới là xong.

Vay toàn bộ hạn mức và trả đúng hạn, hạn mức của bạn nhiều khả năng sẽ tăng.`
   },
   {
      id: 'what-does-moodeng-ask-for',
      question: 'Moodeng cần gì ở tôi, và vì sao?',
      answer: `Chúng tôi cần giấy tờ tùy thân, bằng chứng thu nhập và một cuộc gọi video ngắn. Bạn phải từ 18 tuổi trở lên, có việc làm hoặc thu nhập ổn định. Không phải ai cũng được duyệt.

Giấy tờ tùy thân và ảnh selfie cho thấy đó đúng là bạn. Phiếu lương, hoặc màn hình thu nhập trong ứng dụng công việc của bạn, cho thấy bạn kiếm được bao nhiêu. Lịch sử giao dịch 30 ngày gần nhất của GCash, Maya hoặc ngân hàng cho thấy tiền lương của bạn được chuyển vào. Trong cuộc gọi video, bạn gặp đội ngũ của chúng tôi và có thể hỏi những điều bạn muốn biết.

Chúng tôi cũng cần tài khoản Facebook, và Messenger để có thể nhắn cho bạn về khoản vay. Một số yêu cầu cần thêm giấy tờ, như hóa đơn tiền điện mới nhất. Ứng dụng cho bạn biết cần gửi gì.

Moo-lender không thấy giấy tờ tùy thân hay thông tin liên hệ của bạn. Chúng tôi không bao giờ xin quyền truy cập danh bạ, ảnh hay tin nhắn trên điện thoại của bạn.`
   },
   {
      id: 'cannot-pay-on-my-date',
      question: 'Nếu tôi không thể trả đúng ngày thì sao?',
      answer: `Hãy nhắn cho chúng tôi trước ngày đó. Nhấn "Chat trên Messenger" tại moodeng.app/help hoặc gửi email đến support@moodeng.app.

Bạn có thể trả một phần ngay bây giờ trên màn hình "Trả nợ". Việc đó làm giảm số tiền còn lại. Phần còn lại vẫn đến hạn vào ngày bạn đã chọn.

Trả trễ là chuyện nghiêm trọng. Việc này được lưu lại trong hồ sơ của bạn, những moo-lender sau này có thể thấy, và bạn có thể mất khoản vay tiếp theo. Chúng tôi cũng có thể giảm hạn mức hoặc tạm dừng quyền sử dụng của bạn.

Số tiền không bao giờ tự tăng. Gia hạn thì mất thêm phí, và chỉ khi bạn tự chọn gia hạn. Bạn thấy phí trước khi chọn.

Đã trễ rồi? Hãy trả ngay khi có thể. Như vậy tốt cho hồ sơ của bạn hơn là không trả. Chúng tôi không liên hệ với gia đình, bạn bè hay đồng nghiệp của bạn, và chúng tôi không bêu xấu hay đe dọa bạn.`
   },
   {
      id: 'what-is-a-trust-score',
      question: 'Điểm Pandesal là gì và được tính như thế nào?',
      answer: `Pandesal là điểm của Moodeng. Bạn nhận điểm khi trả khoản vay đủ và đúng hạn.

Trả trễ thì không được điểm, và lần trả trễ được lưu lại trong hồ sơ Moodeng của bạn.

Pandesal không thể mua và không phải là tiền mặt. Điểm không đảm bảo yêu cầu của bạn sẽ được cấp vốn. Chúng tôi có thể thay đổi, tạm dừng hoặc kết thúc chương trình thưởng.`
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
      answer: `Người vay trên Moodeng mặc định dùng Instant Wallet. Ví được tạo từ tài khoản đăng nhập Moodeng của bạn. Không cần tải ứng dụng và không có từ bí mật nào phải ghi lại. Khoản vay của bạn sẽ vào ví này.

Ví chạy trên một mạng gọi là Base. Khi bạn chuyển USDC vào hoặc ra, luôn chọn Base trong ứng dụng kia. USDC gửi qua mạng khác có thể bị mất.

Moodeng trả phí mạng khi bạn gửi USDC từ Instant Wallet. Các ứng dụng bên ngoài như GCrypto và PDAX có thể thu phí riêng.

Bạn có thể xuất khóa ví trong "Cài đặt tài khoản". Đừng bao giờ cho ai xem hoặc gửi khóa đó cho ai, kể cả người nói rằng họ là người của Moodeng.

Bạn thích dùng Base Account hơn? Bạn có thể kết nối Base Account thay cho Instant Wallet. Với moo-lender, chúng tôi khuyến nghị dùng Base Account. Moo-lender cũng có thể dùng Instant Wallet hoặc kết nối ví khác, như MetaMask.`
   },
   {
      id: 'what-is-usdc',
      question: 'USDC là gì và vì sao Moodeng sử dụng USDC?',
      answer: `USDC là một loại đô la kỹ thuật số do công ty Circle phát hành. Một USDC được tạo ra để có giá bằng một đô la Mỹ, nên giá không lên xuống thất thường như Bitcoin.

Moodeng dùng USDC vì nó chuyển từ ví này sang ví khác mà không cần ngân hàng ở giữa. Khoản vay của bạn đến dưới dạng USDC, và bạn trả nợ bằng USDC.

Để có peso ở Philippines, bạn bán USDC trong GCrypto (nằm trong GCash) hoặc PDAX. PDAX có thể chuyển peso đến ngân hàng, GCash hoặc Maya. Các ứng dụng này có thể thu phí riêng.

USDC không phải là tiền gửi ngân hàng, và không được chính phủ nào bảo hiểm. Giao dịch đã gửi thì không thể lấy lại, nên hãy kiểm tra địa chỉ và chọn mạng Base trước khi gửi.`
   },
   {
      id: 'does-moodeng-charge-fees',
      question: 'Moodeng có tính phí không?',
      answer: `Khoản vay không miễn phí, và bạn thấy chi phí trước khi yêu cầu. Ví dụ: vay $15, trả lại $16.50. Tức là 10%. Trong ví dụ này, $1.50 trả thêm là phần lợi nhuận của người cấp vốn cho khoản vay của bạn.

Số tiền không bao giờ tự tăng. Gia hạn thì mất thêm phí, và chỉ khi bạn tự chọn gia hạn. Bạn thấy phí trước khi chọn.

Tạo tài khoản là miễn phí. Moodeng không thu gì khi bạn rút tiền hoặc trả nợ, và chúng tôi trả phí mạng khi bạn gửi USDC từ Instant Wallet. Các ứng dụng bên ngoài như GCrypto và PDAX có thể thu phí riêng.

Mô hình kinh doanh tương lai của chúng tôi là token IOU, sẽ được ra mắt qua hình thức airdrop cho các moo-lender tích cực.`
   },
   {
      id: 'fight-loan-sharks',
      question: 'Moodeng giúp chống app cho vay bất hợp pháp và cho vay nặng lãi như thế nào?',
      answer: `App cho vay bất hợp pháp (ứng dụng cho vay trực tuyến trái phép) và những người cho vay nặng lãi (ở Philippines gọi là 5-6) có thể tính lãi rất cao, đe dọa người vay và khiến họ mắc kẹt trong nợ nần. Moodeng Credit được xây dựng để là một lựa chọn công bằng hơn.

Bạn thấy số tiền phải trả lại, và ngày trả, trước khi yêu cầu. Ví dụ: vay $15, trả lại $16.50. Số tiền không bao giờ tự tăng. Gia hạn thì mất thêm phí, và chỉ khi bạn tự chọn gia hạn. Bạn thấy phí trước khi chọn.

Chúng tôi không bao giờ xin quyền truy cập danh bạ, ảnh hay tin nhắn trên điện thoại của bạn. Chúng tôi không liên hệ với gia đình, bạn bè hay đồng nghiệp của bạn về khoản vay. Không đăng công khai, không bêu xấu, không đe dọa.

Chúng tôi vẫn cần giấy tờ tùy thân, bằng chứng thu nhập và một cuộc gọi video ngắn. Không phải ai cũng được duyệt.

Mỗi khoản vay bạn trả xong đều giúp xây dựng hồ sơ tín dụng của bạn. Bạn có thể chia sẻ hồ sơ bằng một đường link, và bạn chọn ai nhận link.`
   },
   {
      id: 'what-is-credit-building-loan',
      question: 'Khoản vay xây dựng tín dụng (Credit-Building Loan) là gì?',
      answer: `Khoản vay xây dựng tín dụng là khoản vay bạn thực hiện nhằm mục đích tăng hạn mức tín dụng trên Moodeng. Để được tính là khoản vay này, số tiền vay phải bằng toàn bộ hạn mức của Hạng tín dụng hiện tại, không được thấp hơn.

Cách hoạt động như sau. Bạn bắt đầu ở Hạng tín dụng 1 với hạn mức vay nhỏ. Vay toàn bộ hạn mức và trả đúng hạn, hạn mức của bạn nhiều khả năng sẽ tăng, từng chút một. Trang Tổng quan luôn hiển thị hạn mức của bạn.

Các khoản vay nhỏ hơn toàn bộ hạn mức được gọi là Trust-Building Loan (khoản vay xây dựng niềm tin). Những khoản vay này vẫn có ích. Chúng giúp bạn xây dựng lịch sử trả nợ, nhưng không nâng Hạng tín dụng của bạn. Đừng vay nhiều hơn số tiền bạn có thể thoải mái trả lại.

Moodeng không báo cáo cho trung tâm thông tin tín dụng. Hồ sơ tín dụng của bạn là hồ sơ của riêng Moodeng, và đó không phải là điểm tín dụng. Sau lần trả nợ đầu tiên và bước kiểm tra giấy tờ, bạn có thể chia sẻ hồ sơ bằng một đường link.`
   },
   {
      id: 'small-loan',
      question: 'Tôi có thể vay khoản nhỏ với Moodeng không?',
      answer: `Có. Moodeng được xây dựng chính là cho các khoản vay nhỏ. Hạn mức đầu tiên của bạn nhỏ, và bạn trả lại vào ngày bạn chọn, từ 7 đến 31 ngày sau. Mọi người vay cho những việc như hóa đơn, đồ ăn, tiền đi lại, hoặc hàng để bán thêm.

Bạn yêu cầu số tiền mình cần, tối đa bằng hạn mức hiện tại. Ví dụ: vay $15, trả lại $16.50. Bạn thấy số tiền phải trả lại trước khi gửi yêu cầu. Sau đó moo-lender quyết định có cấp vốn cho bạn hay không. Không đảm bảo yêu cầu sẽ được cấp vốn.

Chúng tôi cũng cần giấy tờ tùy thân, bằng chứng thu nhập và một cuộc gọi video ngắn. Không phải ai cũng được duyệt.

Trả đúng hạn một khoản vay bằng toàn bộ hạn mức, và hạn mức của bạn nhiều khả năng sẽ tăng, từng chút một. Đừng vay nhiều hơn số tiền bạn có thể thoải mái trả lại.`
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
