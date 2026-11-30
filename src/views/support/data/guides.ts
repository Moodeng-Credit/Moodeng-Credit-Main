import { GUIDE_STAGING_SWAPS, withStagingCopy } from '@/views/support/data/stagingCopy';

export interface GuideArticle {
   slug: string;
   title: string;
   lastUpdated: string;
   body: string;
}

type LocalizedGuideArticle = Pick<GuideArticle, 'title' | 'lastUpdated' | 'body'>;

export const GUIDES: GuideArticle[] = [
   {
      slug: 'how-to-request-your-first-loan',
      title: 'How to Request Your First Loan',
      lastUpdated: 'Jun 9, 2026',
      body: `Follow these streamlined steps to initiate your first loan request on Moodeng Credit. You can also view a video walkthrough of this process here: https://youtube.com/shorts/fKpBC9zD6Hk?si=KoU6NRuIguzLw-Hh.

Step 1: Create Your Account
Register on the Moodeng platform by entering your preferred username, email, and password. Click "Create Account" to proceed.

Step 2: Start Your Loan Application
Once logged in, tap the "Apply for a Loan" button to start the process.

Step 3: Set Up Your Wallet
Secure transactions on Moodeng need a wallet. By default, you use a Moodeng Instant Wallet — it is created from your Moodeng login, with no separate app or seed phrase. If you prefer, you can use a Base Account instead: visit https://account.base.app and follow the registration instructions.

Step 4: Connect Your Wallet
Return to the Moodeng platform and tap "Connect Wallet" to create your Instant Wallet — or securely link your Base Account if you chose one — so it is tied to your Moodeng account.

Step 5: Verify Your Identity
To ensure community safety, tap "Verify Yourself" and complete the quick ID + selfie check ("Verify Your ID") — it takes about 3 minutes. Already a World App user? You can choose "Verify with World ID" instead.

Step 6: Submit Your Request
Tap "Explore the Request Board" to set your specific loan terms. You will need to define:
- The desired loan amount.
- The repayment amount and date.
- A clear reason for your borrowing request to help build trust with potential moo-lenders.`
   },
   {
      slug: 'understanding-your-trust-score',
      title: 'Understanding your Pandesal points',
      lastUpdated: 'Jun 9, 2026',
      body: `Your Pandesal points reflect how reliably you repay loans on Moodeng Credit.

They rise with every on-time repayment and drop when you miss or default. Moo-lenders use them as a quick signal to decide whether to fund your request.

Your Pandesal points stay in your Moodeng account. Pay on time, earn Pandesal, get luckier: more Pandesal means better luck in the Shark Chomp lucky try. Pandesal is only earned by paying on time. It is never spent and never bought.`
   },
   {
      slug: 'how-credit-levels-work',
      title: 'How Credit Levels work',
      lastUpdated: 'Jun 9, 2026',
      body: `Credit Levels determine how much you can borrow at a time.

You start at Level 1 with a small limit. As you borrow and fully repay, each full-limit loan you repay on time raises your limit and unlocks a new level. Your Dashboard always shows your next limit.

You only advance by completing a Credit-Building Loan: a loan at your full current limit, repaid in full and on time.`
   },
   {
      slug: 'trust-building-vs-credit-building-loans',
      title: 'Trust-Building vs Credit-Building loans',
      lastUpdated: 'Jun 9, 2026',
      body: `Moodeng Credit supports two kinds of loans:

Trust-Building Loans are smaller loans below your current limit. They help you demonstrate reliable repayment but don't increase your limit.

Credit-Building Loans are full-limit loans. Repaying one on time raises your limit and unlocks the next Credit Level.

Most borrowers use both — Trust-Building Loans to keep their repayment record active, Credit-Building Loans to grow their limit over time.`
   },
   {
      slug: 'how-repayments-affect-your-trust-score',
      title: 'How Repayments Affect Your Pandesal Points',
      lastUpdated: 'Jun 9, 2026',
      body: `Every repayment for either Credit-Building or Trust-Building loans directly impacts your Pandesal points, which serve as your reputation on the platform. Our system is designed to reward consistent, reliable, and honest behavior; small loans repaid cleanly are more valuable for your reputation than large loans repaid sloppily.

Scoring Breakdown

- On-Time, Full Repayments: Completing a 100% repayment on or before the due date earns the maximum (10 points).

- Partial Repayments: Failing to repay the full amount reduces your points proportionally — 75% = 7 points · 50% = 5 points · 25% = 3 points.

- Late Repayments: Any payment received after the agreed-upon deadline results in 0 points for that transaction.

- Defaults: Unpaid loans leave a permanent mark on your profile that is visible to all future moo-lenders.`
   },
   {
      slug: 'what-happens-when-you-repay-a-loan-on-time',
      title: 'The Benefits of On-Time Repayments',
      lastUpdated: 'Jun 9, 2026',
      body: `Submitting your repayment on or before the scheduled deadline is the most effective way to strengthen your standing within the Moodeng Credit ecosystem. All repayments are confirmed on-chain; once the USDC transfer settles, your loan status is automatically updated to "Successfully Repaid."

When you repay on time, the following benefits are applied to your profile:

- More Pandesal Points: Your Pandesal points increase for either Credit-Building or Trust-Building loans, reflecting your reliability to the community.
- Credit Limit Progression: For Credit-Building loans, your current borrowing limit increases, successfully unlocking the next credit level (your Dashboard shows your next limit).
- Verified Lending History: Your successful repayment history becomes visible to potential moo-lenders, significantly streamlining the funding process for your future requests.

Repayment Scoring Breakdown

Your Pandesal points reflect your reliability and determine your future funding success:

- On-Time, Full Repayment: Awards the maximum 10 points.
- Partial Repayment: Your points are reduced proportionally based on the amount paid (e.g., 75% = 7 points; 50% = 5 points).
- Late Repayment: Any payment made after the deadline results in 0 points, regardless of the amount.
- Default: Unpaid loans result in a permanent mark on your public on-chain profile.`
   },
   {
      slug: 'repaying-your-loan',
      title: 'Ways to repay your loan',
      lastUpdated: 'Jul 3, 2026',
      body: `To repay, send the required USDC amount to the repayment address shown in Moodeng (the Repay screen shows the exact amount and lets you copy the address). You can send from a wallet, an exchange, a P2P platform, or a local crypto service — whatever is available in your country.

Sending from a wallet
If you already hold USDC in any wallet, send the repayment amount to the address shown in Moodeng. Make sure the network is Base.

Sending from an exchange
Withdraw USDC from your exchange account directly to the repayment address. Choose USDC and select Base as the network.

Buying USDC first, then repaying
If you don't hold USDC yet, buy it first and send it to your wallet, then repay from there:
- Binance P2P: buy USDC with local currency from other users, then withdraw on the Base network.
- Coins.ph (temporarily paused): buy USDC with PHP, then use Send Crypto → External Wallet → Base network.
- GCrypto (GCash): if crypto is enabled in your GCash app, buy USDC and withdraw via USDCBASE.
- PDAX: buy USDC with PHP and withdraw to your wallet on Base.
- Moneybees (external option): an over-the-counter service some users may use to buy crypto through Moneybees' own process. Follow their instructions directly at https://www.moneybees.ph/.

The key detail: always select Base as the network when sending USDC. Using the wrong network can result in lost funds.`
   },
   {
      slug: 'adding-funds-to-your-wallet',
      title: 'Ways to add USDC to your wallet',
      lastUpdated: 'Jul 3, 2026',
      body: `Your Moodeng wallet works with USDC on the Base network. Besides the in-app options (card purchase and bridging from another chain), here are common ways to get USDC into your wallet:

Buy on an exchange
Buy USDC on an exchange you already use, then withdraw it to your wallet address. Always select USDC and the Base network when withdrawing.

Binance P2P
Buy USDC with local currency directly from other users, then withdraw on the Base network.

Philippine services
- Coins.ph (temporarily paused): buy USDC with PHP, then Send Crypto → External Wallet → Base network.
- PDAX: buy USDC with PHP and withdraw to your wallet on Base.
- GCrypto (GCash): if crypto is enabled in your GCash app, buy and withdraw via USDCBASE.

Moneybees (external option)
Moneybees is an external over-the-counter service some users may use to buy crypto through Moneybees' own process. You'll need to follow Moneybees' instructions directly at https://www.moneybees.ph/.

Send from another wallet
If you hold USDC elsewhere, send it to your Moodeng wallet address — on the Base network.

The key detail: always choose Base as the network. Sending on the wrong network can result in lost funds.`
   },
   {
      slug: 'withdrawing-to-your-bank',
      title: 'Withdrawing your funds to a bank account',
      lastUpdated: 'Jul 3, 2026',
      body: `You can withdraw by sending your USDC to a supported exchange or service, selling it there, and transferring the local currency to your bank account.

Video walkthrough — sending USDC from your Base Account to Binance: https://www.youtube.com/watch?v=Bqc2u3utbwc

Common options:

Binance P2P
Send USDC to your Binance account (always choose the Base network), then sell it through Binance P2P and receive local currency straight to your bank or e-wallet.

PDAX
A BSP-regulated Philippine exchange. Deposit USDC, sell for PHP, and withdraw to your bank account.

Coins.ph (temporarily paused)
Coins.ph has been temporarily suspended by the Philippine government, so cash-ins and cash-outs there aren't working right now — we'll update this as soon as it's back. Use PDAX or GCrypto in the meantime.
Deposit USDC, convert to PHP, and cash out to your bank or GCash.

GCrypto (GCash)
If crypto is enabled in your GCash app, you can receive supported crypto and convert inside GCash.

Moneybees (external option)
Moneybees is an external over-the-counter service some users may use to buy or sell crypto through Moneybees' own process. You'll need to follow Moneybees' instructions directly at https://www.moneybees.ph/.

Another wallet or exchange
You can always send USDC to any wallet or exchange you already use — just make sure it supports USDC on the Base network before sending.

The key detail: always select Base as the network when depositing to an exchange. Using the wrong network can result in lost funds.`
   },
   {
      slug: 'cash-out-with-your-bank-qr',
      title: 'Cash out to your bank with a QR',
      lastUpdated: 'Nov 11, 2026',
      body: `Turn your USDC into pesos, straight to your own Philippine bank, using the InstaPay / QR Ph Receive QR from your bank app.

1. Open your bank app and save your Receive QR (Receive → QR Ph → Save QR).
2. On Moodeng, go to Withdraw → Your bank's QR and upload it.
3. Type the pesos (₱50 to ₱25,000) and tap Get my price.
4. Check the price and each fee, then tap Confirm.

Moodeng takes ₱0. Stableyard and their payout partner charge about 2–3% in total.`
   },
   {
      slug: 'using-usdc-on-moodeng-credit',
      title: 'Using USDC on Moodeng Credit',
      lastUpdated: 'Jun 9, 2026',
      body: `All loans on Moodeng Credit are denominated in USDC — a regulated stablecoin pegged 1:1 to the US dollar.

Using USDC means loan values stay consistent. A $20 loan today is still a $20 loan when you repay it, regardless of crypto market movement.

Your Instant Wallet (or a Base Account, if you prefer) runs on Base, where USDC transfers are gasless — you pay no network fees.`
   },
   {
      slug: 'verification-and-why-its-required',
      title: 'Verification & Security',
      lastUpdated: 'Jun 9, 2026',
      body: `To keep Moodeng safe and fair, all borrowers complete a short one-time identity verification. This protects the community from fake and duplicate accounts, and it's what lets moo-lenders trust the requests they fund.

Why verify?
- Security: ensures every request comes from a real, unique person, preventing fraud.
- Access: completed verification unlocks loan requests and starts your Pandesal points.

The recommended way: Verify Your ID
1. Tap "Verify Yourself" in the app and choose "Verify Your ID".
2. Have your physical national ID ready and find good, even lighting.
3. Complete the quick ID photo + selfie check — it takes about 3 minutes.
4. Most checks finish in minutes. If yours needs a human review, we'll notify you as soon as it's done (usually within a few hours, at most 1 business day).

Your ID is checked by our secure verification partner and is never stored by Moodeng.

Alternative: Verify with World ID
If you already use World App — verified in person at an Orb or with a biometric passport — you can choose "Verify with World ID" instead and confirm through the World App.`
   },
   {
      slug: 'managing-your-account-and-security-settings',
      title: 'Managing your account and security settings',
      lastUpdated: 'Jun 9, 2026',
      body: `Your account is tied to your wallet, so wallet security is account security.

From the Account screen, you can update your display name, manage your email, change your password, and sign out.`
   }
];

const FILIPINO_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'Paano mag-request ng unang loan mo',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Sundin ang mga simpleng hakbang na ito para masimulan ang unang loan request mo sa Moodeng Credit. Puwede mo ring panoorin ang video walkthrough ng prosesong ito dito: https://youtube.com/shorts/fKpBC9zD6Hk?si=KoU6NRuIguzLw-Hh.

Hakbang 1: Gumawa ng account
Mag-register sa Moodeng gamit ang gusto mong username, email, at password. I-tap ang "Gumawa ng account" para magpatuloy.

Hakbang 2: Simulan ang loan application
Kapag naka-log in ka na, i-tap ang button na "Mag-apply ng loan" para simulan ang proseso.

Hakbang 3: I-set up ang wallet mo
Kailangan ng wallet para sa mga secure na transaksyon sa Moodeng. Bilang default, Moodeng Instant Wallet ang gagamitin mo — ginagawa ito mula sa Moodeng login mo, walang hiwalay na app o seed phrase. Kung mas gusto mo, puwede kang gumamit ng Base Account sa halip: pumunta sa https://account.base.app at sundin ang mga tagubilin sa pag-register.

Hakbang 4: Ikonekta ang wallet mo
Bumalik sa Moodeng at i-tap ang "Ikonekta ang wallet" para magawa ang Instant Wallet mo — o para ligtas na ma-link ang Base Account mo kung iyon ang pinili mo — para nakatali ito sa Moodeng account mo.

Hakbang 5: I-verify ang identity mo
Para mapanatiling ligtas ang komunidad, i-tap ang "Verify Yourself" at kumpletuhin ang mabilis na ID + selfie check ("Verify Your ID") — mga 3 minuto lang ito. Gumagamit ka na ng World App? Puwede mong piliin ang "Verify with World ID" sa halip.

Hakbang 6: I-submit ang request mo
I-tap ang "I-explore ang Request Board" para itakda ang loan terms mo. Kailangan mong ilagay ang:
- Halaga ng loan na gusto mo.
- Halagang babayaran at petsa ng pagbabayad.
- Malinaw na dahilan ng paghiram mo, para makatulong na bumuo ng tiwala sa mga posibleng moo-lender.`
   },
   'understanding-your-trust-score': {
      title: 'Pag-unawa sa Pandesal points mo',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Ipinapakita ng Pandesal points mo kung gaano ka maaasahan sa pagbabayad ng mga loan sa Moodeng Credit.

Tumataas ito sa bawat on-time na bayad at bumababa kapag may hindi ka nabayaran o nag-default ka. Ginagamit ito ng mga moo-lender bilang mabilis na senyales para magpasya kung popondohan nila ang request mo.

Nasa Moodeng account mo ang Pandesal points mo. Magbayad on time, mag-ipon ng Pandesal, mas suwertehin: mas maraming Pandesal, mas maganda ang suwerte mo sa Shark Chomp lucky try. Nakukuha lang ang Pandesal sa pagbabayad on time. Hindi ito nagagastos at hindi nabibili.`
   },
   'how-credit-levels-work': {
      title: 'Paano gumagana ang Credit Level',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Tinutukoy ng Credit Level mo kung magkano ang puwede mong hiramin sa isang pagkakataon.

Magsisimula ka sa Level 1 na may maliit na limit. Habang humihiram ka at nagbabayad nang buo, bawat full-limit na loan na nabayaran mo on time ay nagpapataas ng limit mo at nag-a-unlock ng bagong level. Laging nasa Dashboard mo ang susunod mong limit.

Aakyat ka lang ng level kapag nakumpleto mo ang isang Credit-Building Loan: loan na katumbas ng buong current limit mo, na binayaran nang buo at on time.`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan vs Credit-Building Loan',
      lastUpdated: 'Hunyo 9, 2026',
      body: `May dalawang uri ng loan sa Moodeng Credit:

Ang mga Trust-Building Loan ay mas maliliit na loan na mas mababa sa current limit mo. Tinutulungan ka nitong ipakita na maaasahan ka sa pagbabayad, pero hindi nito tinataas ang limit mo.

Ang mga Credit-Building Loan ay mga loan na katumbas ng buong limit mo. Kapag nabayaran mo on time ang isa sa mga ito, tataas ang limit mo at maa-unlock ang susunod na Credit Level.

Karamihan ng mga borrower ay gumagamit ng dalawa — Trust-Building Loan para manatiling aktibo ang record nila ng pagbabayad, at Credit-Building Loan para unti-unting palakihin ang limit nila.`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'Paano naaapektuhan ng pagbabayad ang Pandesal points mo',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Bawat bayad para sa Credit-Building o Trust-Building loan ay direktang nakakaapekto sa Pandesal points mo, na nagsisilbing reputasyon mo sa platform. Ginawa ang sistema namin para i-reward ang tuloy-tuloy, maaasahan, at tapat na pag-uugali; mas mahalaga para sa reputasyon mo ang maliliit na loan na malinis ang pagbabayad kaysa sa malalaking loan na palpak ang pagbabayad.

Paano binibilang ang points

- On-time at buong bayad: Kapag nabayaran mo nang 100% sa o bago ang due date, makukuha mo ang maximum (10 points).

- Partial na bayad: Kapag hindi mo nabayaran ang buong halaga, nababawasan ang points mo ayon sa proporsyon — 75% = 7 points · 50% = 5 points · 25% = 3 points.

- Late na bayad: Anumang bayad na natanggap pagkatapos ng napagkasunduang deadline ay 0 points para sa transaksyong iyon.

- Default: Nag-iiwan ang hindi nabayarang loan ng permanenteng marka sa profile mo na makikita ng lahat ng susunod na moo-lender.`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'Mga benepisyo ng on-time na pagbabayad',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Ang pagbabayad sa o bago ang nakatakdang deadline ang pinakaepektibong paraan para palakasin ang standing mo sa Moodeng Credit. Kinukumpirma on-chain ang lahat ng bayad; kapag na-settle na ang USDC transfer, awtomatikong maa-update ang status ng loan mo sa "Successfully Repaid."

Kapag nagbayad ka on time, ito ang mga benepisyong makukuha ng profile mo:

- Mas maraming Pandesal points: Tumataas ang Pandesal points mo para sa Credit-Building o Trust-Building loan, na nagpapakita sa komunidad na maaasahan ka.
- Pagtaas ng credit limit: Para sa Credit-Building Loan, tataas ang current borrowing limit mo at maa-unlock ang susunod na Credit Level (nasa Dashboard mo ang susunod mong limit).
- Verified na lending history: Makikita ng mga posibleng moo-lender ang matagumpay mong repayment history, kaya mas mabilis mapondohan ang mga susunod mong request.

Paano binibilang ang points sa pagbabayad

Ipinapakita ng Pandesal points mo kung gaano ka maaasahan, at ito ang nagtatakda kung gaano kadaling mapondohan ang mga susunod mong request:

- On-time at buong bayad: Makukuha mo ang maximum na 10 points.
- Partial na bayad: Nababawasan ang points mo ayon sa proporsyon ng halagang nabayaran (halimbawa, 75% = 7 points; 50% = 5 points).
- Late na bayad: Anumang bayad pagkatapos ng deadline ay 0 points, kahit magkano pa ang halaga.
- Default: Mag-iiwan ang hindi nabayarang loan ng permanenteng marka sa public on-chain profile mo.`
   },
   'repaying-your-loan': {
      title: 'Mga paraan ng pagbabayad ng loan mo',
      lastUpdated: 'Hulyo 3, 2026',
      body: `Para magbayad, ipadala ang kailangang halaga ng USDC sa repayment address na makikita sa Moodeng (ipinapakita ng Magbayad screen ang eksaktong halaga, at doon mo rin makokopya ang address). Puwede kang magpadala mula sa wallet, exchange, P2P platform, o local crypto service — kung ano ang available sa bansa mo.

Pagpapadala mula sa wallet
Kung may USDC ka na sa kahit anong wallet, ipadala ang halaga ng bayad sa address na nakalagay sa Moodeng. Siguraduhing Base ang network.

Pagpapadala mula sa exchange
I-withdraw ang USDC mula sa exchange account mo diretso sa repayment address. Piliin ang USDC at piliin ang Base bilang network.

Bumili muna ng USDC, saka magbayad
Kung wala ka pang USDC, bumili muna at ipadala ito sa wallet mo, saka magbayad mula roon:
- Binance P2P: bumili ng USDC gamit ang local currency mula sa ibang user, tapos i-withdraw sa Base network.
- Coins.ph (pansamantalang naka-pause): bumili ng USDC gamit ang PHP, tapos gamitin ang Send Crypto → External Wallet → Base network.
- GCrypto (GCash): kung naka-enable ang crypto sa GCash app mo, bumili ng USDC at i-withdraw gamit ang USDCBASE.
- PDAX: bumili ng USDC gamit ang PHP at i-withdraw sa wallet mo sa Base.
- Moneybees (external na opsyon): over-the-counter service na ginagamit ng ilang user para bumili ng crypto sa sariling proseso ng Moneybees. Sundin nang direkta ang mga tagubilin nila sa https://www.moneybees.ph/.

Ang pinakamahalaga: laging piliin ang Base bilang network kapag nagpapadala ng USDC. Kapag mali ang network, puwedeng mawala ang pera mo.`
   },
   'adding-funds-to-your-wallet': {
      title: 'Mga paraan para magdagdag ng USDC sa wallet mo',
      lastUpdated: 'Hulyo 3, 2026',
      body: `Gumagana ang Moodeng wallet mo gamit ang USDC sa Base network. Bukod sa mga opsyon sa loob ng app (pagbili gamit ang card at pag-bridge mula sa ibang chain), ito ang mga karaniwang paraan para makapaglagay ng USDC sa wallet mo:

Bumili sa exchange
Bumili ng USDC sa exchange na ginagamit mo na, tapos i-withdraw ito sa wallet address mo. Laging piliin ang USDC at ang Base network kapag nagwi-withdraw.

Binance P2P
Bumili ng USDC gamit ang local currency diretso mula sa ibang user, tapos i-withdraw sa Base network.

Mga serbisyo sa Pilipinas
- Coins.ph (pansamantalang naka-pause): bumili ng USDC gamit ang PHP, tapos Send Crypto → External Wallet → Base network.
- PDAX: bumili ng USDC gamit ang PHP at i-withdraw sa wallet mo sa Base.
- GCrypto (GCash): kung naka-enable ang crypto sa GCash app mo, bumili at i-withdraw gamit ang USDCBASE.

Moneybees (external na opsyon)
Ang Moneybees ay external na over-the-counter service na ginagamit ng ilang user para bumili ng crypto sa sariling proseso ng Moneybees. Kailangan mong sundin nang direkta ang mga tagubilin ng Moneybees sa https://www.moneybees.ph/.

Magpadala mula sa ibang wallet
Kung may USDC ka sa ibang wallet, ipadala ito sa Moodeng wallet address mo — sa Base network.

Ang pinakamahalaga: laging piliin ang Base bilang network. Kapag mali ang network na ginamit sa pagpapadala, puwedeng mawala ang pera mo.`
   },
   'withdrawing-to-your-bank': {
      title: 'Pag-withdraw ng pera mo papunta sa bank account',
      lastUpdated: 'Hulyo 3, 2026',
      body: `Puwede kang mag-withdraw sa pamamagitan ng pagpapadala ng USDC mo sa isang supported na exchange o serbisyo, pagbebenta nito roon, at paglilipat ng local currency sa bank account mo.

Video walkthrough — pagpapadala ng USDC mula sa Base Account mo papunta sa Binance: https://www.youtube.com/watch?v=Bqc2u3utbwc

Mga karaniwang opsyon:

Binance P2P
Ipadala ang USDC sa Binance account mo (laging piliin ang Base network), tapos ibenta ito sa Binance P2P at matanggap ang local currency diretso sa bank o e-wallet mo.

PDAX
Isang Philippine exchange na regulated ng BSP. Mag-deposit ng USDC, ibenta ito para sa PHP, at i-withdraw sa bank account mo.

Coins.ph (pansamantalang naka-pause)
Pansamantalang sinuspinde ng gobyerno ng Pilipinas ang Coins.ph, kaya hindi gumagana ngayon ang cash-in at cash-out doon — mag-a-update kami agad kapag bumalik na ito. Gamitin muna ang PDAX o GCrypto.
Mag-deposit ng USDC, i-convert sa PHP, at i-cash out sa bank o GCash mo.

GCrypto (GCash)
Kung naka-enable ang crypto sa GCash app mo, puwede kang tumanggap ng supported na crypto at i-convert ito sa loob ng GCash.

Moneybees (external na opsyon)
Ang Moneybees ay external na over-the-counter service na ginagamit ng ilang user para bumili o magbenta ng crypto sa sariling proseso ng Moneybees. Kailangan mong sundin nang direkta ang mga tagubilin ng Moneybees sa https://www.moneybees.ph/.

Ibang wallet o exchange
Puwede ka ring magpadala ng USDC sa kahit anong wallet o exchange na ginagamit mo na — siguraduhin lang na sinusuportahan nito ang USDC sa Base network bago ka magpadala.

Ang pinakamahalaga: laging piliin ang Base bilang network kapag nagde-deposit sa exchange. Kapag mali ang network, puwedeng mawala ang pera mo.`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'Paggamit ng USDC sa Moodeng Credit',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Lahat ng loan sa Moodeng Credit ay nasa USDC — isang regulated stablecoin na naka-peg 1:1 sa US dollar.

Dahil USDC ang gamit, hindi nagbabago ang halaga ng loan. Ang $20 loan ngayon ay $20 loan pa rin kapag binayaran mo ito, kahit gumalaw pa ang crypto market.

Tumatakbo sa Base ang Instant Wallet mo (o ang Base Account mo, kung iyon ang gusto mo), kung saan gasless ang mga USDC transfer — wala kang babayarang network fee.`
   },
   'verification-and-why-its-required': {
      title: 'Verification at seguridad',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Para mapanatiling ligtas at patas ang Moodeng, lahat ng borrower ay dumadaan sa maikli at one-time na identity verification. Pinoprotektahan nito ang komunidad laban sa mga peke at dobleng account, at ito ang dahilan kung bakit napagkakatiwalaan ng mga moo-lender ang mga request na pinopondohan nila.

Bakit kailangan mag-verify?
- Seguridad: sinisiguro na galing sa totoo at iisang tao ang bawat request, para maiwasan ang fraud.
- Access: kapag tapos na ang verification, puwede ka nang mag-request ng loan at magsisimula na ang Pandesal points mo.

Ang inirerekomendang paraan: Verify Your ID
1. I-tap ang "Verify Yourself" sa app at piliin ang "Verify Your ID".
2. Ihanda ang physical na national ID mo at pumuwesto sa lugar na maliwanag at pantay ang ilaw.
3. Kumpletuhin ang mabilis na ID photo + selfie check — mga 3 minuto lang ito.
4. Karamihan ng check ay natatapos sa loob ng ilang minuto. Kung kailangan ng review ng tao, aabisuhan ka namin agad kapag tapos na ito (kadalasan sa loob ng ilang oras, pinakamatagal na ang 1 business day).

Sinusuri ang ID mo ng secure na verification partner namin, at hindi ito kailanman iniimbak ng Moodeng.

Alternatibo: Verify with World ID
Kung gumagamit ka na ng World App — na-verify nang personal sa isang Orb o gamit ang biometric passport — puwede mong piliin ang "Verify with World ID" sa halip at kumpirmahin ito sa World App.`
   },
   'managing-your-account-and-security-settings': {
      title: 'Pag-manage ng account at mga security setting mo',
      lastUpdated: 'Hunyo 9, 2026',
      body: `Nakatali ang account mo sa wallet mo, kaya ang seguridad ng wallet mo ay seguridad din ng account mo.

Sa Account screen, puwede mong i-update ang display name mo, i-manage ang email mo, palitan ang password mo, at mag-sign out.`
   }
};

const INDONESIAN_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'Cara mengajukan pinjaman pertama',
      lastUpdated: '9 Juni 2026',
      body: `Ikuti langkah-langkah praktis ini untuk membuat permintaan pinjaman pertama kamu di Moodeng Credit. Kamu juga bisa menonton video panduan prosesnya di sini: https://youtube.com/shorts/fKpBC9zD6Hk?si=KoU6NRuIguzLw-Hh.

Langkah 1: Buat akun
Daftar di platform Moodeng dengan memasukkan nama pengguna, email, dan kata sandi pilihan kamu. Klik "Buat akun" untuk melanjutkan.

Langkah 2: Mulai pengajuan pinjaman
Setelah masuk, ketuk tombol "Ajukan pinjaman" untuk memulai prosesnya.

Langkah 3: Siapkan dompet
Transaksi yang aman di Moodeng membutuhkan dompet. Secara default, kamu memakai Instant Wallet Moodeng. Dompet ini dibuat dari login Moodeng kamu, tanpa aplikasi terpisah dan tanpa seed phrase. Jika lebih suka, kamu bisa memakai Base Account: kunjungi https://account.base.app dan ikuti petunjuk pendaftarannya.

Langkah 4: Hubungkan dompet
Kembali ke platform Moodeng dan ketuk "Hubungkan dompet" untuk membuat Instant Wallet kamu, atau untuk menautkan Base Account kamu dengan aman jika kamu memilihnya, agar terhubung ke akun Moodeng kamu.

Langkah 5: Verifikasi identitas
Demi keamanan komunitas, ketuk "Verifikasi Diri" lalu selesaikan pemeriksaan singkat foto ID + selfie ("Verifikasi ID Kamu"). Prosesnya sekitar 3 menit. Sudah memakai World App? Kamu bisa memilih "Verifikasi dengan World ID" sebagai gantinya.

Langkah 6: Kirim permintaan
Ketuk "Jelajahi Papan Permintaan" untuk menentukan syarat pinjaman kamu. Kamu perlu menentukan:
- Jumlah pinjaman yang kamu inginkan.
- Jumlah dan tanggal pembayaran kembali.
- Alasan meminjam yang jelas, untuk membantu membangun kepercayaan dengan calon pemberi pinjaman.`
   },
   'understanding-your-trust-score': {
      title: 'Memahami poin Pandesal kamu',
      lastUpdated: '9 Juni 2026',
      body: `Poin Pandesal kamu menunjukkan seberapa andal kamu membayar kembali pinjaman di Moodeng Credit.

Poin ini naik setiap kali kamu membayar tepat waktu dan turun saat kamu terlambat atau gagal bayar. Pemberi pinjaman memakai poin ini sebagai sinyal cepat untuk memutuskan apakah akan mendanai permintaan kamu.

Karena poin Pandesal tertaut ke dompet kamu, poin ini ikut ke mana pun kamu pergi. Poin ini tidak terkunci di satu aplikasi saja.`
   },
   'how-credit-levels-work': {
      title: 'Cara kerja Level Kredit',
      lastUpdated: '9 Juni 2026',
      body: `Level Kredit menentukan berapa banyak yang bisa kamu pinjam dalam satu waktu.

Kamu mulai di Level 1 dengan limit kecil. Saat kamu meminjam dan melunasi pinjaman, setiap pinjaman sebesar limit penuh yang kamu lunasi tepat waktu menaikkan limit kamu dan membuka level baru. Dashboard kamu selalu menampilkan limit berikutnya.

Kamu hanya bisa naik level dengan menyelesaikan Credit-Building Loan: pinjaman sebesar limit penuh kamu saat ini, yang dibayar kembali secara penuh dan tepat waktu.`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan vs Credit-Building Loan',
      lastUpdated: '9 Juni 2026',
      body: `Moodeng Credit mendukung dua jenis pinjaman:

Trust-Building Loan adalah pinjaman yang lebih kecil, di bawah limit kamu saat ini. Pinjaman ini membantu kamu menunjukkan bahwa kamu membayar kembali dengan andal, tetapi tidak menaikkan limit kamu.

Credit-Building Loan adalah pinjaman sebesar limit penuh. Melunasinya tepat waktu akan menaikkan limit kamu dan membuka Level Kredit berikutnya.

Sebagian besar peminjam memakai keduanya: Trust-Building Loan untuk menjaga aktivitas tetap sehat, dan Credit-Building Loan untuk menaikkan limit dari waktu ke waktu.`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'Bagaimana pembayaran kembali memengaruhi poin Pandesal kamu',
      lastUpdated: '9 Juni 2026',
      body: `Setiap pembayaran kembali, baik untuk Credit-Building Loan maupun Trust-Building Loan, langsung memengaruhi poin Pandesal kamu, yang menjadi reputasi kamu di platform. Sistem kami dirancang untuk menghargai perilaku yang konsisten, andal, dan jujur. Pinjaman kecil yang dilunasi dengan rapi lebih berharga bagi reputasi kamu daripada pinjaman besar yang dibayar asal-asalan.

Rincian poin

- Pembayaran penuh tepat waktu: Melunasi 100% pada atau sebelum jatuh tempo memberi poin maksimum (10 poin).

- Pembayaran sebagian: Jika kamu tidak membayar jumlah penuh, poin kamu berkurang secara proporsional: 75% = 7 poin · 50% = 5 poin · 25% = 3 poin.

- Pembayaran terlambat: Pembayaran apa pun yang diterima setelah batas waktu yang disepakati mendapat 0 poin untuk transaksi itu.

- Gagal bayar: Pinjaman yang tidak dibayar meninggalkan tanda permanen di profil kamu, yang terlihat oleh semua pemberi pinjaman berikutnya.`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'Manfaat membayar kembali tepat waktu',
      lastUpdated: '9 Juni 2026',
      body: `Membayar kembali pada atau sebelum jatuh tempo adalah cara paling efektif untuk memperkuat posisi kamu di ekosistem Moodeng Credit. Semua pembayaran kembali dikonfirmasi secara on-chain. Setelah transfer USDC selesai, status pinjaman kamu otomatis berubah menjadi "Lunas".

Saat kamu membayar kembali tepat waktu, manfaat berikut diterapkan ke profil kamu:

- Poin Pandesal bertambah: Poin Pandesal kamu naik, baik untuk Credit-Building Loan maupun Trust-Building Loan, sebagai cerminan keandalan kamu di mata komunitas.
- Kenaikan limit kredit: Untuk Credit-Building Loan, limit pinjaman kamu saat ini naik dan Level Kredit berikutnya terbuka.
- Riwayat pinjaman terverifikasi: Riwayat pembayaran kembali kamu yang berhasil terlihat oleh calon pemberi pinjaman, sehingga permintaan kamu berikutnya jauh lebih mudah didanai.

Rincian poin pembayaran kembali

Poin Pandesal mencerminkan keandalan kamu dan menentukan peluang kamu mendapat pendanaan di masa depan:

- Pembayaran penuh tepat waktu: Mendapat poin maksimum, yaitu 10 poin.
- Pembayaran sebagian: Poin kamu berkurang secara proporsional sesuai jumlah yang dibayar (misalnya, 75% = 7 poin; 50% = 5 poin).
- Pembayaran terlambat: Pembayaran apa pun setelah batas waktu mendapat 0 poin, berapa pun jumlahnya.
- Gagal bayar: Pinjaman yang tidak dibayar meninggalkan tanda permanen di profil on-chain publik kamu.`
   },
   'repaying-your-loan': {
      title: 'Cara membayar kembali pinjaman kamu',
      lastUpdated: '3 Juli 2026',
      body: `Untuk membayar kembali, kirim jumlah USDC yang diminta ke alamat pembayaran yang ditampilkan di Moodeng (layar Bayar menampilkan jumlah persisnya dan memungkinkan kamu menyalin alamatnya). Kamu bisa mengirim dari dompet, exchange, platform P2P, atau layanan kripto lokal, mana pun yang tersedia di negaramu.

Mengirim dari dompet
Jika kamu sudah menyimpan USDC di dompet mana pun, kirim jumlah pembayaran ke alamat yang ditampilkan di Moodeng. Pastikan jaringannya Base.

Mengirim dari exchange
Tarik USDC dari akun exchange kamu langsung ke alamat pembayaran. Pilih USDC, lalu pilih Base sebagai jaringannya.

Beli USDC dulu, lalu bayar kembali
Jika kamu belum punya USDC, beli dulu dan kirim ke dompet kamu, lalu bayar kembali dari sana:
- Binance P2P: beli USDC dengan mata uang lokal dari pengguna lain, lalu tarik di jaringan Base.
- Exchange atau aplikasi lain yang mendukung USDC di jaringan Base: beli USDC dengan mata uang lokal, lalu tarik ke dompet kamu di jaringan Base. Pastikan dulu layanan tersebut mendukung jaringan Base sebelum mengirim.

Yang paling penting: selalu pilih Base sebagai jaringan saat mengirim USDC. Jaringan yang salah bisa membuat dana kamu hilang.`
   },
   'adding-funds-to-your-wallet': {
      title: 'Cara menambahkan USDC ke dompet kamu',
      lastUpdated: '3 Juli 2026',
      body: `Dompet Moodeng kamu bekerja dengan USDC di jaringan Base. Selain opsi di dalam aplikasi (beli dengan kartu dan bridge dari jaringan lain), berikut cara umum untuk memasukkan USDC ke dompet kamu:

Beli di exchange
Beli USDC di exchange yang sudah kamu pakai, lalu tarik ke alamat dompet kamu. Saat menarik, selalu pilih USDC dan jaringan Base.

Binance P2P
Beli USDC dengan mata uang lokal langsung dari pengguna lain, lalu tarik di jaringan Base.

Layanan lokal
Kamu juga bisa memakai exchange atau aplikasi lain yang mendukung USDC di jaringan Base: beli USDC dengan mata uang lokal, lalu tarik ke dompet kamu di jaringan Base. Pastikan dulu layanan tersebut mendukung jaringan Base sebelum mengirim.

Kirim dari dompet lain
Jika kamu menyimpan USDC di tempat lain, kirim ke alamat dompet Moodeng kamu, di jaringan Base.

Yang paling penting: selalu pilih Base sebagai jaringan. Mengirim di jaringan yang salah bisa membuat dana kamu hilang.`
   },
   'withdrawing-to-your-bank': {
      title: 'Cara menarik dana ke rekening bank',
      lastUpdated: '3 Juli 2026',
      body: `Kamu bisa menarik dana dengan mengirim USDC ke exchange atau layanan yang didukung, menjualnya di sana, lalu mentransfer mata uang lokal ke rekening bank kamu.

Video panduan, cara mengirim USDC dari Base Account ke Binance: https://www.youtube.com/watch?v=Bqc2u3utbwc

Pilihan yang umum:

Binance P2P
Kirim USDC ke akun Binance kamu (selalu pilih jaringan Base), lalu jual lewat Binance P2P dan terima mata uang lokal langsung ke rekening bank atau dompet digital kamu.

Exchange atau aplikasi lokal
Kamu juga bisa memakai exchange atau aplikasi yang mendukung USDC di jaringan Base: setor USDC, jual ke mata uang lokal, lalu tarik ke rekening bank kamu. Pastikan dulu layanan tersebut mendukung jaringan Base sebelum mengirim.

Dompet atau exchange lain
Kamu selalu bisa mengirim USDC ke dompet atau exchange mana pun yang sudah kamu pakai. Pastikan saja layanan itu mendukung USDC di jaringan Base sebelum mengirim.

Yang paling penting: selalu pilih Base sebagai jaringan saat menyetor ke exchange. Jaringan yang salah bisa membuat dana kamu hilang.`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'Menggunakan USDC di Moodeng Credit',
      lastUpdated: '9 Juni 2026',
      body: `Semua pinjaman di Moodeng Credit dinyatakan dalam USDC, stablecoin teregulasi yang dipatok 1:1 ke dolar AS.

Dengan USDC, nilai pinjaman tetap stabil. Pinjaman $20 hari ini tetap pinjaman $20 saat kamu membayarnya kembali, apa pun pergerakan pasar kripto.

Instant Wallet kamu (atau Base Account, jika kamu lebih suka) berjalan di Base, tempat transfer USDC bebas biaya gas, jadi kamu tidak membayar biaya jaringan.`
   },
   'verification-and-why-its-required': {
      title: 'Verifikasi dan keamanan',
      lastUpdated: '9 Juni 2026',
      body: `Agar Moodeng tetap aman dan adil, semua peminjam menyelesaikan verifikasi identitas singkat yang cukup dilakukan sekali. Verifikasi ini melindungi komunitas dari akun palsu dan akun ganda, dan inilah yang membuat pemberi pinjaman bisa memercayai permintaan yang mereka danai.

Mengapa perlu verifikasi?
- Keamanan: memastikan setiap permintaan berasal dari orang sungguhan yang unik, sehingga mencegah penipuan.
- Akses: setelah verifikasi selesai, kamu bisa mengajukan pinjaman dan mulai mengumpulkan poin Pandesal.

Cara yang disarankan: Verifikasi ID Kamu
1. Ketuk "Verifikasi Diri" di aplikasi, lalu pilih "Verifikasi ID Kamu".
2. Siapkan KTP atau kartu identitas nasional fisik kamu, dan cari tempat dengan pencahayaan yang terang dan merata.
3. Selesaikan pemeriksaan singkat foto ID + selfie. Prosesnya sekitar 3 menit.
4. Sebagian besar pemeriksaan selesai dalam hitungan menit. Jika punyamu perlu ditinjau oleh petugas, kami akan memberi tahu kamu begitu selesai (biasanya dalam beberapa jam, paling lama 1 hari kerja).

ID kamu diperiksa oleh mitra verifikasi kami yang aman dan tidak pernah disimpan oleh Moodeng.

Alternatif: Verifikasi dengan World ID
Jika kamu sudah memakai World App (terverifikasi langsung di Orb atau dengan paspor biometrik), kamu bisa memilih "Verifikasi dengan World ID" sebagai gantinya dan mengonfirmasinya lewat World App.`
   },
   'managing-your-account-and-security-settings': {
      title: 'Mengelola akun dan pengaturan keamanan',
      lastUpdated: '9 Juni 2026',
      body: `Akun kamu tertaut ke dompet kamu, jadi keamanan dompet adalah keamanan akun.

Dari layar Akun, kamu bisa memperbarui nama tampilan, mengelola email, mengganti kata sandi, dan keluar.`
   }
};

const THAI_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'วิธีขอเงินกู้ครั้งแรก',
      lastUpdated: '9 มิ.ย. 2026',
      body: `ทำตามขั้นตอนง่าย ๆ ต่อไปนี้เพื่อเริ่มส่งคำขอเงินกู้ครั้งแรกบน Moodeng Credit คุณยังดูวิดีโอสาธิตขั้นตอนทั้งหมดได้ที่นี่: https://youtube.com/shorts/fKpBC9zD6Hk?si=KoU6NRuIguzLw-Hh

ขั้นตอนที่ 1: สร้างบัญชี
สมัครสมาชิกบนแพลตฟอร์ม Moodeng โดยกรอกชื่อผู้ใช้ อีเมล และรหัสผ่านที่ต้องการ แล้วแตะ "สร้างบัญชี" เพื่อดำเนินการต่อ

ขั้นตอนที่ 2: เริ่มยื่นขอเงินกู้
หลังเข้าสู่ระบบ แตะปุ่ม "ขอเงินกู้" เพื่อเริ่มขั้นตอน

ขั้นตอนที่ 3: ตั้งค่ากระเป๋าเงิน
ธุรกรรมที่ปลอดภัยบน Moodeng ต้องใช้กระเป๋าเงิน โดยค่าเริ่มต้นคุณจะใช้ Instant Wallet ของ Moodeng ซึ่งสร้างจากการเข้าสู่ระบบ Moodeng ของคุณ ไม่ต้องใช้แอปแยกและไม่ต้องมี seed phrase หากต้องการ คุณใช้ Base Account แทนได้ โดยไปที่ https://account.base.app แล้วทำตามขั้นตอนการลงทะเบียน

ขั้นตอนที่ 4: เชื่อมต่อกระเป๋าเงิน
กลับมาที่แพลตฟอร์ม Moodeng แล้วแตะ "เชื่อมต่อกระเป๋าเงิน" เพื่อสร้าง Instant Wallet หรือเชื่อมต่อ Base Account อย่างปลอดภัยหากคุณเลือกใช้ เพื่อให้กระเป๋าเงินผูกกับบัญชี Moodeng ของคุณ

ขั้นตอนที่ 5: ยืนยันตัวตน
เพื่อความปลอดภัยของชุมชน แตะ "ยืนยันตัวตน" แล้วทำการตรวจสอบบัตรประชาชนและเซลฟี่ ("ยืนยันด้วยบัตรประชาชน") ซึ่งใช้เวลาประมาณ 3 นาที หากคุณใช้ World App อยู่แล้ว สามารถเลือก "ยืนยันด้วย World ID" แทนได้

ขั้นตอนที่ 6: ส่งคำขอ
แตะ "สำรวจกระดานคำขอ" เพื่อกำหนดเงื่อนไขเงินกู้ของคุณ โดยต้องระบุ:
- จำนวนเงินกู้ที่ต้องการ
- ยอดที่ต้องชำระคืนและวันชำระคืน
- เหตุผลในการยืมที่ชัดเจน เพื่อช่วยสร้างความน่าเชื่อถือกับผู้ให้กู้ที่อาจสนใจ`
   },
   'understanding-your-trust-score': {
      title: 'ทำความเข้าใจแต้ม Pandesal ของคุณ',
      lastUpdated: '9 มิ.ย. 2026',
      body: `แต้ม Pandesal สะท้อนว่าคุณชำระคืนเงินกู้บน Moodeng Credit ได้สม่ำเสมอเพียงใด

แต้มจะเพิ่มขึ้นทุกครั้งที่คุณชำระคืนตรงเวลา และลดลงเมื่อคุณพลาดการชำระหรือผิดนัดชำระ ผู้ให้กู้ใช้แต้มนี้เป็นตัวชี้วัดเบื้องต้นในการตัดสินใจว่าจะปล่อยกู้ตามคำขอของคุณหรือไม่

เนื่องจากแต้ม Pandesal ผูกกับกระเป๋าเงินของคุณ แต้มจึงติดตัวคุณไปได้ทุกที่ ไม่ได้ถูกจำกัดไว้ในแอปใดแอปหนึ่ง`
   },
   'how-credit-levels-work': {
      title: 'ระดับเครดิตทำงานอย่างไร',
      lastUpdated: '9 มิ.ย. 2026',
      body: `ระดับเครดิตกำหนดว่าคุณยืมได้มากเท่าใดในแต่ละครั้ง

วงเงินแรกของคุณมีขนาดเล็ก เมื่อคุณยืมและชำระคืนครบถ้วน เงินกู้เต็มวงเงินแต่ละครั้งที่ชำระคืนตรงเวลาจะเพิ่มวงเงินของคุณทีละนิดและปลดล็อกระดับใหม่ Dashboard ของคุณจะแสดงวงเงินถัดไปเสมอ

คุณจะเลื่อนระดับได้ด้วยการทำ Credit-Building Loan ให้สำเร็จเท่านั้น นั่นคือเงินกู้เต็มวงเงินปัจจุบันที่ชำระคืนครบเต็มจำนวนและตรงเวลา`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan กับ Credit-Building Loan',
      lastUpdated: '9 มิ.ย. 2026',
      body: `Moodeng Credit มีเงินกู้สองประเภท:

Trust-Building Loan คือเงินกู้ขนาดเล็กที่ต่ำกว่าวงเงินปัจจุบันของคุณ ช่วยแสดงให้เห็นว่าคุณชำระคืนได้อย่างน่าเชื่อถือ แต่ไม่ได้เพิ่มวงเงิน

Credit-Building Loan คือเงินกู้เต็มวงเงิน เมื่อชำระคืนตรงเวลา วงเงินของคุณจะเพิ่มขึ้นและปลดล็อกระดับเครดิตถัดไป

ผู้ยืมส่วนใหญ่ใช้ทั้งสองแบบ: ใช้ Trust-Building Loan เพื่อรักษาความต่อเนื่องของประวัติการชำระคืน และใช้ Credit-Building Loan เพื่อเพิ่มวงเงินไปเรื่อย ๆ`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'การชำระคืนส่งผลต่อแต้ม Pandesal อย่างไร',
      lastUpdated: '9 มิ.ย. 2026',
      body: `การชำระคืนทุกครั้ง ไม่ว่าจะเป็น Credit-Building Loan หรือ Trust-Building Loan ส่งผลโดยตรงต่อแต้ม Pandesal ซึ่งเป็นตัวแทนความน่าเชื่อถือของคุณบนแพลตฟอร์ม ระบบของเราออกแบบมาเพื่อให้รางวัลกับพฤติกรรมที่สม่ำเสมอ น่าเชื่อถือ และซื่อสัตย์ เงินกู้ขนาดเล็กที่ชำระคืนอย่างเรียบร้อยมีคุณค่าต่อความน่าเชื่อถือของคุณมากกว่าเงินกู้ก้อนใหญ่ที่ชำระคืนอย่างไม่เรียบร้อย

การคิดแต้ม

- ชำระคืนเต็มจำนวนตรงเวลา: การชำระคืนครบ 100% ภายในวันครบกำหนดจะได้แต้มสูงสุด (10 แต้ม)

- ชำระคืนบางส่วน: หากชำระไม่ครบจำนวน แต้มจะลดลงตามสัดส่วน: 75% = 7 แต้ม · 50% = 5 แต้ม · 25% = 3 แต้ม

- ชำระคืนล่าช้า: การชำระใด ๆ ที่ได้รับหลังกำหนดที่ตกลงกันไว้ จะได้ 0 แต้มสำหรับธุรกรรมนั้น

- ผิดนัดชำระ: เงินกู้ที่ไม่ได้ชำระจะทิ้งประวัติผิดนัดชำระถาวรไว้บนโปรไฟล์ของคุณ ซึ่งผู้ให้กู้ทุกคนในอนาคตจะมองเห็นได้`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'ประโยชน์ของการชำระคืนตรงเวลา',
      lastUpdated: '9 มิ.ย. 2026',
      body: `การชำระคืนภายในกำหนดเวลาเป็นวิธีที่ได้ผลที่สุดในการเสริมสถานะของคุณในระบบของ Moodeng Credit การชำระคืนทั้งหมดได้รับการยืนยันแบบออนเชน เมื่อการโอน USDC เสร็จสมบูรณ์ สถานะเงินกู้ของคุณจะอัปเดตเป็น "ชำระคืนสำเร็จ" โดยอัตโนมัติ

เมื่อคุณชำระคืนตรงเวลา โปรไฟล์ของคุณจะได้รับประโยชน์ดังนี้:

- แต้ม Pandesal เพิ่มขึ้น: แต้ม Pandesal ของคุณจะเพิ่มขึ้นทั้งจาก Credit-Building Loan และ Trust-Building Loan สะท้อนความน่าเชื่อถือของคุณต่อชุมชน
- วงเงินเพิ่มขึ้น: สำหรับ Credit-Building Loan วงเงินกู้ปัจจุบันของคุณจะเพิ่มขึ้นและปลดล็อกระดับเครดิตถัดไป
- ประวัติการกู้ยืมที่ตรวจสอบได้: ประวัติการชำระคืนที่ดีของคุณจะแสดงให้ผู้ให้กู้ที่สนใจเห็น ช่วยให้คำขอครั้งต่อไปได้รับการปล่อยกู้ง่ายขึ้นมาก

การคิดแต้มจากการชำระคืน

แต้ม Pandesal สะท้อนความน่าเชื่อถือของคุณ และมีผลต่อโอกาสได้รับการปล่อยกู้ในอนาคต:

- ชำระคืนเต็มจำนวนตรงเวลา: ได้แต้มสูงสุด 10 แต้ม
- ชำระคืนบางส่วน: แต้มจะลดลงตามสัดส่วนของยอดที่ชำระ (เช่น 75% = 7 แต้ม; 50% = 5 แต้ม)
- ชำระคืนล่าช้า: การชำระหลังกำหนดจะได้ 0 แต้ม ไม่ว่าจะชำระเป็นจำนวนเท่าใด
- ผิดนัดชำระ: เงินกู้ที่ไม่ได้ชำระจะทิ้งประวัติผิดนัดชำระถาวรไว้บนโปรไฟล์ออนเชนสาธารณะของคุณ`
   },
   'repaying-your-loan': {
      title: 'วิธีชำระคืนเงินกู้',
      lastUpdated: '3 ก.ค. 2026',
      body: `หากต้องการชำระคืน ให้ส่ง USDC ตามยอดที่ต้องชำระไปยังที่อยู่สำหรับชำระคืนที่แสดงใน Moodeng (หน้า "ชำระคืน" จะแสดงยอดที่แน่นอนและให้คุณคัดลอกที่อยู่ได้) คุณส่งได้จากกระเป๋าเงิน แพลตฟอร์มแลกเปลี่ยนคริปโต แพลตฟอร์ม P2P หรือบริการคริปโตในประเทศ แล้วแต่ว่าในประเทศของคุณมีช่องทางใดบ้าง

ส่งจากกระเป๋าเงิน
หากคุณมี USDC อยู่ในกระเป๋าเงินใดอยู่แล้ว ให้ส่งยอดที่ต้องชำระคืนไปยังที่อยู่ที่แสดงใน Moodeng และตรวจสอบให้แน่ใจว่าเลือกเครือข่าย Base

ส่งจากแพลตฟอร์มแลกเปลี่ยนคริปโต
ถอน USDC จากบัญชีแพลตฟอร์มแลกเปลี่ยนของคุณไปยังที่อยู่สำหรับชำระคืนโดยตรง โดยเลือก USDC และเลือกเครือข่าย Base

ซื้อ USDC ก่อน แล้วจึงชำระคืน
หากคุณยังไม่มี USDC ให้ซื้อก่อนแล้วส่งเข้ากระเป๋าเงินของคุณ จากนั้นจึงชำระคืนจากกระเป๋าเงินนั้น:
- Binance P2P: ซื้อ USDC ด้วยเงินสกุลท้องถิ่นจากผู้ใช้คนอื่น แล้วถอนผ่านเครือข่าย Base
- แพลตฟอร์มแลกเปลี่ยนคริปโตหรือแอปที่รองรับ USDC บนเครือข่าย Base: ซื้อ USDC ด้วยเงินสกุลท้องถิ่น แล้วถอนไปยังกระเป๋าเงินของคุณบนเครือข่าย Base โดยตรวจสอบก่อนทุกครั้งว่าแพลตฟอร์มนั้นรองรับการถอน USDC บนเครือข่าย Base

ข้อสำคัญ: เลือกเครือข่าย Base ทุกครั้งเมื่อส่ง USDC หากเลือกเครือข่ายผิด เงินอาจสูญหายได้`
   },
   'adding-funds-to-your-wallet': {
      title: 'วิธีเติม USDC เข้ากระเป๋าเงิน',
      lastUpdated: '3 ก.ค. 2026',
      body: `กระเป๋าเงิน Moodeng ของคุณใช้งานกับ USDC บนเครือข่าย Base นอกจากตัวเลือกในแอป (ซื้อด้วยบัตรและบริดจ์จากเชนอื่น) ยังมีวิธีทั่วไปในการนำ USDC เข้ากระเป๋าเงินของคุณดังนี้

ซื้อบนแพลตฟอร์มแลกเปลี่ยนคริปโต
ซื้อ USDC บนแพลตฟอร์มแลกเปลี่ยนคริปโตหรือแอปที่คุณใช้อยู่แล้ว แล้วถอนไปยังที่อยู่กระเป๋าเงินของคุณ ตรวจสอบก่อนว่าแพลตฟอร์มนั้นรองรับ USDC บนเครือข่าย Base และเลือก USDC กับเครือข่าย Base ทุกครั้งเมื่อถอน

Binance P2P
ซื้อ USDC ด้วยเงินสกุลท้องถิ่นจากผู้ใช้คนอื่นโดยตรง แล้วถอนผ่านเครือข่าย Base

ส่งจากกระเป๋าเงินอื่น
หากคุณมี USDC อยู่ที่อื่น ให้ส่งไปยังที่อยู่กระเป๋าเงิน Moodeng ของคุณผ่านเครือข่าย Base

ข้อสำคัญ: เลือกเครือข่าย Base ทุกครั้ง หากส่งผ่านเครือข่ายผิด เงินอาจสูญหายได้`
   },
   'withdrawing-to-your-bank': {
      title: 'การถอนเงินเข้าบัญชีธนาคาร',
      lastUpdated: '3 ก.ค. 2026',
      body: `คุณถอนเงินได้โดยส่ง USDC ไปยังแพลตฟอร์มแลกเปลี่ยนคริปโตหรือบริการที่รองรับ ขาย USDC ที่นั่น แล้วโอนเงินสกุลท้องถิ่นเข้าบัญชีธนาคารของคุณ

วิดีโอสาธิตการส่ง USDC จาก Base Account ไปยัง Binance: https://www.youtube.com/watch?v=Bqc2u3utbwc

ตัวเลือกที่ใช้กันทั่วไป:

Binance P2P
ส่ง USDC เข้าบัญชี Binance ของคุณ (เลือกเครือข่าย Base ทุกครั้ง) แล้วขายผ่าน Binance P2P และรับเงินสกุลท้องถิ่นเข้าบัญชีธนาคารหรือ e-wallet ของคุณโดยตรง

แพลตฟอร์มแลกเปลี่ยนคริปโตหรือแอปอื่น
ใช้แพลตฟอร์มแลกเปลี่ยนคริปโตหรือแอปที่รองรับ USDC บนเครือข่าย Base โดยฝาก USDC ขายเป็นเงินสกุลท้องถิ่น แล้วถอนเข้าบัญชีธนาคารของคุณ ตรวจสอบก่อนส่งทุกครั้งว่าแพลตฟอร์มนั้นรองรับการฝาก USDC บนเครือข่าย Base

กระเป๋าเงินหรือแพลตฟอร์มแลกเปลี่ยนอื่น
คุณส่ง USDC ไปยังกระเป๋าเงินหรือแพลตฟอร์มแลกเปลี่ยนใดก็ได้ที่คุณใช้อยู่แล้ว เพียงตรวจสอบให้แน่ใจว่ารองรับ USDC บนเครือข่าย Base ก่อนส่ง

ข้อสำคัญ: เลือกเครือข่าย Base ทุกครั้งเมื่อฝากเข้าแพลตฟอร์มแลกเปลี่ยน หากเลือกเครือข่ายผิด เงินอาจสูญหายได้`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'การใช้ USDC บน Moodeng Credit',
      lastUpdated: '9 มิ.ย. 2026',
      body: `เงินกู้ทั้งหมดบน Moodeng Credit คิดเป็น USDC ซึ่งเป็น stablecoin ที่อยู่ภายใต้การกำกับดูแลและตรึงมูลค่า 1:1 กับดอลลาร์สหรัฐ

การใช้ USDC ทำให้มูลค่าเงินกู้คงที่ เงินกู้ $20 ในวันนี้ก็ยังเป็นเงินกู้ $20 เมื่อคุณชำระคืน ไม่ว่าตลาดคริปโตจะเคลื่อนไหวอย่างไร

Instant Wallet ของคุณ (หรือ Base Account หากคุณเลือกใช้) ทำงานบน Base ซึ่งการโอน USDC ไม่มีค่า gas คุณจึงไม่ต้องจ่ายค่าธรรมเนียมเครือข่าย`
   },
   'verification-and-why-its-required': {
      title: 'การยืนยันตัวตนและความปลอดภัย',
      lastUpdated: '9 มิ.ย. 2026',
      body: `เพื่อให้ Moodeng ปลอดภัยและเป็นธรรม ผู้ยืมทุกคนต้องยืนยันตัวตนสั้น ๆ เพียงครั้งเดียว ขั้นตอนนี้ช่วยปกป้องชุมชนจากบัญชีปลอมและบัญชีซ้ำ และทำให้ผู้ให้กู้มั่นใจในคำขอที่ตนปล่อยกู้

ทำไมต้องยืนยันตัวตน?
- ความปลอดภัย: ทำให้มั่นใจว่าทุกคำขอมาจากบุคคลจริงที่ไม่ซ้ำกัน และช่วยป้องกันการฉ้อโกง
- การเข้าถึง: เมื่อยืนยันตัวตนเสร็จ คุณจะส่งคำขอเงินกู้ได้และเริ่มสะสมแต้ม Pandesal

วิธีที่แนะนำ: ยืนยันด้วยบัตรประชาชน
1. แตะ "ยืนยันตัวตน" ในแอป แล้วเลือก "ยืนยันด้วยบัตรประชาชน"
2. เตรียมบัตรประชาชนตัวจริงให้พร้อม และหาที่ที่มีแสงสว่างเพียงพอและสม่ำเสมอ
3. ถ่ายรูปบัตรประชาชนและเซลฟี่ให้เสร็จ ใช้เวลาประมาณ 3 นาที
4. การตรวจสอบส่วนใหญ่เสร็จภายในไม่กี่นาที หากต้องให้เจ้าหน้าที่ตรวจสอบเพิ่มเติม เราจะแจ้งให้คุณทราบทันทีที่เสร็จ (โดยปกติภายในไม่กี่ชั่วโมง และไม่เกิน 1 วันทำการ)

บัตรประชาชนของคุณได้รับการตรวจสอบโดยพาร์ทเนอร์ด้านการยืนยันตัวตนที่ปลอดภัยของเรา และ Moodeng จะไม่จัดเก็บข้อมูลบัตรของคุณ

ทางเลือกอื่น: ยืนยันด้วย World ID
หากคุณใช้ World App อยู่แล้ว (ยืนยันตัวตนแบบพบหน้าที่ Orb หรือด้วยหนังสือเดินทางแบบไบโอเมตริกซ์) คุณเลือก "ยืนยันด้วย World ID" แทนได้ แล้วยืนยันผ่าน World App`
   },
   'managing-your-account-and-security-settings': {
      title: 'จัดการบัญชีและการตั้งค่าความปลอดภัย',
      lastUpdated: '9 มิ.ย. 2026',
      body: `บัญชีของคุณผูกกับกระเป๋าเงิน ดังนั้นความปลอดภัยของกระเป๋าเงินก็คือความปลอดภัยของบัญชี

จากหน้า "บัญชี" คุณอัปเดตชื่อที่แสดง จัดการอีเมล เปลี่ยนรหัสผ่าน และออกจากระบบได้`
   }
};

const VIETNAMESE_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'Cách yêu cầu khoản vay đầu tiên',
      lastUpdated: '9 tháng 6, 2026',
      body: `Làm theo các bước đơn giản sau để gửi yêu cầu vay đầu tiên trên Moodeng Credit. Bạn cũng có thể xem video hướng dẫn quy trình này tại đây: https://youtube.com/shorts/fKpBC9zD6Hk?si=KoU6NRuIguzLw-Hh.

Bước 1: Tạo tài khoản
Đăng ký trên nền tảng Moodeng bằng cách nhập tên người dùng, email và mật khẩu bạn muốn. Nhấn "Tạo tài khoản" để tiếp tục.

Bước 2: Bắt đầu đăng ký vay
Sau khi đăng nhập, nhấn nút "Đăng ký vay" để bắt đầu.

Bước 3: Thiết lập ví
Để giao dịch an toàn trên Moodeng, bạn cần có ví. Mặc định, bạn dùng Moodeng Instant Wallet — ví được tạo từ tài khoản đăng nhập Moodeng của bạn, không cần ứng dụng riêng hay cụm từ khôi phục (seed phrase). Nếu muốn, bạn có thể dùng Base Account thay thế: truy cập https://account.base.app và làm theo hướng dẫn đăng ký.

Bước 4: Kết nối ví
Quay lại Moodeng và nhấn "Kết nối ví" để tạo Instant Wallet — hoặc liên kết an toàn Base Account nếu bạn đã chọn dùng — để ví được gắn với tài khoản Moodeng của bạn.

Bước 5: Xác minh danh tính
Để đảm bảo an toàn cho cộng đồng, nhấn "Xác minh danh tính" và hoàn tất bước kiểm tra nhanh bằng giấy tờ tùy thân + ảnh selfie ("Xác minh bằng giấy tờ tùy thân") — chỉ mất khoảng 3 phút. Đã dùng World App? Bạn có thể chọn "Xác minh bằng World ID".

Bước 6: Gửi yêu cầu
Nhấn "Khám phá Bảng yêu cầu" để đặt các điều khoản cho khoản vay của bạn. Bạn cần xác định:
- Số tiền muốn vay.
- Số tiền trả và ngày trả.
- Lý do vay rõ ràng, giúp bạn tạo dựng niềm tin với những người cho vay tiềm năng.`
   },
   'understanding-your-trust-score': {
      title: 'Hiểu về điểm Pandesal của bạn',
      lastUpdated: '9 tháng 6, 2026',
      body: `Điểm Pandesal phản ánh mức độ đáng tin cậy trong việc trả nợ của bạn trên Moodeng Credit.

Điểm tăng sau mỗi lần bạn trả nợ đúng hạn và giảm khi bạn lỡ hạn trả hoặc vỡ nợ. Người cho vay dùng điểm này như một tín hiệu nhanh để quyết định có cấp vốn cho yêu cầu của bạn hay không.

Vì điểm Pandesal gắn với ví của bạn, điểm sẽ luôn đi cùng bạn — không bị khóa trong một ứng dụng duy nhất.`
   },
   'how-credit-levels-work': {
      title: 'Hạng tín dụng hoạt động như thế nào',
      lastUpdated: '9 tháng 6, 2026',
      body: `Hạng tín dụng xác định số tiền tối đa bạn có thể vay mỗi lần.

Hạn mức đầu tiên của bạn nhỏ. Khi bạn vay và trả đủ, mỗi khoản vay bằng toàn bộ hạn mức mà bạn trả đúng hạn sẽ giúp hạn mức tăng thêm một chút và mở khóa hạng mới. Dashboard luôn hiển thị hạn mức tiếp theo của bạn.

Bạn chỉ lên hạng khi hoàn thành một Credit-Building Loan (khoản vay xây dựng tín dụng): khoản vay bằng toàn bộ hạn mức hiện tại, được trả đủ và đúng hạn.`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan và Credit-Building Loan',
      lastUpdated: '9 tháng 6, 2026',
      body: `Moodeng Credit có hai loại khoản vay:

Trust-Building Loan (khoản vay xây dựng niềm tin) là các khoản vay nhỏ hơn hạn mức hiện tại của bạn. Chúng giúp bạn chứng minh mình trả nợ đáng tin cậy, nhưng không làm tăng hạn mức.

Credit-Building Loan (khoản vay xây dựng tín dụng) là khoản vay bằng toàn bộ hạn mức. Trả đúng hạn một khoản vay như vậy sẽ nâng hạn mức và mở khóa Hạng tín dụng tiếp theo.

Hầu hết người vay dùng cả hai: khoản vay xây dựng niềm tin để duy trì hoạt động đều đặn, và khoản vay xây dựng tín dụng để tăng hạn mức theo thời gian.`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'Việc trả nợ ảnh hưởng đến điểm Pandesal như thế nào',
      lastUpdated: '9 tháng 6, 2026',
      body: `Mỗi lần trả nợ, dù là cho Credit-Building Loan hay Trust-Building Loan, đều ảnh hưởng trực tiếp đến điểm Pandesal — thước đo uy tín của bạn trên nền tảng. Hệ thống của chúng tôi được thiết kế để ghi nhận hành vi nhất quán, đáng tin cậy và trung thực; những khoản vay nhỏ được trả đầy đủ, đúng hạn có giá trị với uy tín của bạn hơn những khoản vay lớn trả chậm hoặc trả thiếu.

Cách tính điểm

- Trả đủ, đúng hạn: Trả 100% vào hoặc trước ngày đến hạn giúp bạn nhận số điểm tối đa (10 điểm).

- Trả một phần: Nếu không trả đủ, số điểm sẽ giảm theo tỷ lệ — 75% = 7 điểm · 50% = 5 điểm · 25% = 3 điểm.

- Trả trễ hạn: Mọi khoản trả nhận được sau thời hạn đã thỏa thuận đều được 0 điểm cho giao dịch đó.

- Vỡ nợ: Khoản vay không được trả sẽ để lại dấu vết vĩnh viễn trên hồ sơ của bạn, hiển thị với mọi người cho vay trong tương lai.`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'Lợi ích của việc trả nợ đúng hạn',
      lastUpdated: '9 tháng 6, 2026',
      body: `Trả nợ vào hoặc trước thời hạn là cách hiệu quả nhất để củng cố vị thế của bạn trong hệ sinh thái Moodeng Credit. Mọi khoản trả nợ đều được xác nhận on-chain; khi giao dịch USDC hoàn tất, trạng thái khoản vay sẽ tự động chuyển thành "Đã trả thành công".

Khi bạn trả đúng hạn, hồ sơ của bạn nhận được các lợi ích sau:

- Thêm điểm Pandesal: Điểm Pandesal của bạn tăng lên với cả Credit-Building Loan lẫn Trust-Building Loan, thể hiện sự đáng tin cậy của bạn với cộng đồng.
- Tăng hạn mức tín dụng: Với Credit-Building Loan, hạn mức vay hiện tại của bạn sẽ tăng, mở khóa Hạng tín dụng tiếp theo.
- Lịch sử vay được xác thực: Lịch sử trả nợ thành công của bạn hiển thị với những người cho vay tiềm năng, giúp các yêu cầu vay sau này được cấp vốn nhanh chóng hơn nhiều.

Cách tính điểm trả nợ

Điểm Pandesal phản ánh mức độ đáng tin cậy của bạn và quyết định khả năng được cấp vốn trong tương lai:

- Trả đủ, đúng hạn: Nhận tối đa 10 điểm.
- Trả một phần: Điểm giảm theo tỷ lệ số tiền đã trả (ví dụ: 75% = 7 điểm; 50% = 5 điểm).
- Trả trễ hạn: Mọi khoản trả sau thời hạn đều được 0 điểm, bất kể số tiền.
- Vỡ nợ: Khoản vay không được trả sẽ để lại dấu vết vĩnh viễn trên hồ sơ on-chain công khai của bạn.`
   },
   'repaying-your-loan': {
      title: 'Các cách trả khoản vay',
      lastUpdated: '3 tháng 7, 2026',
      body: `Để trả nợ, hãy gửi đúng số USDC cần trả đến địa chỉ trả nợ hiển thị trong Moodeng (màn hình "Trả nợ" hiển thị chính xác số tiền và cho phép bạn sao chép địa chỉ). Bạn có thể gửi từ ví, sàn giao dịch, nền tảng P2P hoặc dịch vụ crypto địa phương — bất kỳ lựa chọn nào có ở quốc gia của bạn.

Gửi từ ví
Nếu bạn đã có USDC trong một ví bất kỳ, hãy gửi số tiền cần trả đến địa chỉ hiển thị trong Moodeng. Hãy đảm bảo mạng được chọn là Base.

Gửi từ sàn giao dịch
Rút USDC từ tài khoản sàn giao dịch thẳng đến địa chỉ trả nợ. Chọn USDC và chọn mạng Base.

Mua USDC trước, rồi trả nợ
Nếu bạn chưa có USDC, hãy mua trước và gửi về ví của bạn, sau đó trả nợ từ ví đó:
- Binance P2P: mua USDC bằng tiền địa phương từ người dùng khác, sau đó rút về qua mạng Base.
- Sàn giao dịch hoặc ứng dụng khác: mua USDC trên một sàn giao dịch hoặc ứng dụng hỗ trợ USDC trên mạng Base, rồi rút về ví của bạn qua mạng Base. Hãy kiểm tra xem nền tảng đó có hỗ trợ mạng Base không trước khi gửi.

Điều quan trọng: luôn chọn mạng Base khi gửi USDC. Chọn sai mạng có thể khiến bạn mất tiền.`
   },
   'adding-funds-to-your-wallet': {
      title: 'Các cách nạp USDC vào ví',
      lastUpdated: '3 tháng 7, 2026',
      body: `Ví Moodeng của bạn dùng USDC trên mạng Base. Ngoài các tùy chọn ngay trong ứng dụng (mua bằng thẻ và chuyển USDC từ chuỗi khác qua cầu nối), dưới đây là những cách phổ biến để nạp USDC vào ví:

Mua trên sàn giao dịch
Mua USDC trên sàn giao dịch bạn đang dùng, sau đó rút về địa chỉ ví của bạn. Khi rút, luôn chọn USDC và mạng Base.

Binance P2P
Mua USDC bằng tiền địa phương trực tiếp từ người dùng khác, sau đó rút về qua mạng Base.

Sàn giao dịch hoặc ứng dụng khác
Bạn cũng có thể mua USDC trên một sàn giao dịch hoặc ứng dụng hỗ trợ USDC trên mạng Base, rồi rút về ví của bạn. Hãy kiểm tra xem nền tảng đó có hỗ trợ mạng Base không trước khi gửi.

Gửi từ ví khác
Nếu bạn có USDC ở nơi khác, hãy gửi đến địa chỉ ví Moodeng của bạn — qua mạng Base.

Điều quan trọng: luôn chọn mạng Base. Gửi qua sai mạng có thể khiến bạn mất tiền.`
   },
   'withdrawing-to-your-bank': {
      title: 'Rút tiền về tài khoản ngân hàng',
      lastUpdated: '3 tháng 7, 2026',
      body: `Bạn có thể rút tiền bằng cách gửi USDC đến một sàn giao dịch hoặc dịch vụ được hỗ trợ, bán USDC tại đó, rồi chuyển tiền địa phương về tài khoản ngân hàng của bạn.

Video hướng dẫn — gửi USDC từ Base Account sang Binance: https://www.youtube.com/watch?v=Bqc2u3utbwc

Các lựa chọn phổ biến:

Binance P2P
Gửi USDC vào tài khoản Binance của bạn (luôn chọn mạng Base), sau đó bán qua Binance P2P và nhận tiền địa phương thẳng vào tài khoản ngân hàng hoặc ví điện tử.

Sàn giao dịch hoặc ứng dụng hỗ trợ USDC trên mạng Base
Nạp USDC, bán lấy tiền địa phương rồi rút về tài khoản ngân hàng của bạn. Hãy kiểm tra xem nền tảng đó có hỗ trợ mạng Base không trước khi gửi.

Ví hoặc sàn giao dịch khác
Bạn luôn có thể gửi USDC đến bất kỳ ví hoặc sàn giao dịch nào bạn đang dùng — chỉ cần đảm bảo nơi đó hỗ trợ USDC trên mạng Base trước khi gửi.

Điều quan trọng: luôn chọn mạng Base khi nạp tiền vào sàn giao dịch. Chọn sai mạng có thể khiến bạn mất tiền.`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'Dùng USDC trên Moodeng Credit',
      lastUpdated: '9 tháng 6, 2026',
      body: `Tất cả khoản vay trên Moodeng Credit đều được tính bằng USDC — một stablecoin được quản lý chặt chẽ, neo giá 1:1 với đô la Mỹ.

Dùng USDC giúp giá trị khoản vay luôn ổn định. Khoản vay $20 hôm nay vẫn là khoản vay $20 khi bạn trả, bất kể thị trường crypto biến động ra sao.

Instant Wallet của bạn (hoặc Base Account, nếu bạn muốn) chạy trên Base, nơi chuyển USDC không mất phí gas — bạn không phải trả phí mạng.`
   },
   'verification-and-why-its-required': {
      title: 'Xác minh và bảo mật',
      lastUpdated: '9 tháng 6, 2026',
      body: `Để giữ Moodeng an toàn và công bằng, mọi người vay đều cần hoàn tất một bước xác minh danh tính ngắn, chỉ một lần. Việc này bảo vệ cộng đồng khỏi tài khoản giả và tài khoản trùng lặp, đồng thời giúp người cho vay tin tưởng các yêu cầu mà họ cấp vốn.

Vì sao cần xác minh?
- Bảo mật: đảm bảo mỗi yêu cầu đến từ một người thật, duy nhất, giúp ngăn chặn gian lận.
- Quyền truy cập: xác minh xong sẽ mở khóa tính năng yêu cầu vay và bắt đầu tích lũy điểm Pandesal của bạn.

Cách được khuyên dùng: Xác minh bằng giấy tờ tùy thân
1. Nhấn "Xác minh danh tính" trong ứng dụng và chọn "Xác minh bằng giấy tờ tùy thân".
2. Chuẩn bị sẵn thẻ căn cước bản gốc và tìm nơi có ánh sáng tốt, đều.
3. Hoàn tất bước chụp ảnh giấy tờ + selfie nhanh — chỉ mất khoảng 3 phút.
4. Hầu hết lượt xác minh hoàn tất trong vài phút. Nếu hồ sơ của bạn cần được xét duyệt thủ công, chúng tôi sẽ thông báo ngay khi xong (thường trong vài giờ, tối đa 1 ngày làm việc).

Giấy tờ tùy thân của bạn được kiểm tra bởi đối tác xác minh bảo mật của chúng tôi và không bao giờ được Moodeng lưu trữ.

Cách khác: Xác minh bằng World ID
Nếu bạn đã dùng World App — đã được xác minh trực tiếp tại một Orb hoặc bằng hộ chiếu sinh trắc học — bạn có thể chọn "Xác minh bằng World ID" và xác nhận qua World App.`
   },
   'managing-your-account-and-security-settings': {
      title: 'Quản lý tài khoản và cài đặt bảo mật',
      lastUpdated: '9 tháng 6, 2026',
      body: `Tài khoản của bạn gắn với ví, nên bảo mật ví cũng chính là bảo mật tài khoản.

Từ màn hình "Tài khoản", bạn có thể cập nhật tên hiển thị, quản lý email, đổi mật khẩu và đăng xuất.`
   }
};

/**
 * The guides in their language. `ladderLive` = the ladder gate is open (src/lib/ladderGate.ts); false (the
 * default, and while it is closed) = staging's wording ($15 start, no lucky try): stagingCopy.ts.
 */
export function getGuidesForLocale(locale: string, ladderLive = false): GuideArticle[] {
   const guides = getReleaseGuidesForLocale(locale);
   return ladderLive ? guides : withStagingCopy(guides, GUIDE_STAGING_SWAPS);
}

function getReleaseGuidesForLocale(locale: string): GuideArticle[] {
   if (!['fil', 'id', 'th', 'vi'].includes(locale)) return GUIDES;
   const localizedGuides =
      locale === 'fil' ? FILIPINO_GUIDES : locale === 'id' ? INDONESIAN_GUIDES : locale === 'th' ? THAI_GUIDES : VIETNAMESE_GUIDES;

   return GUIDES.map((guide) => ({
      ...guide,
      ...(localizedGuides[guide.slug] ?? {})
   }));
}

/**
 * The one guide line the Pandesal bakery makes untrue ("never spent"; voucher-mode follow-up). The guide's text above
 * stays as it is (the bakery is off for most people); the screen swaps in `bakery` while the bakery is on for the
 * reader (GuideDetail, my_pandesal().on.bakery), and the support bot's knowledge base, which cannot know the reader's
 * switch, gets `kb`, which is true either way (tools/build-support-knowledge.mjs fails if `was` is not found).
 * Filipino is a DRAFT for the native check.
 */
export const PANDESAL_SPEND_GUIDE = {
   slug: 'understanding-your-trust-score',
   was: {
      en: 'Pandesal is only earned by paying on time. It is never spent and never bought.',
      fil: 'Nakukuha lang ang Pandesal sa pagbabayad on time. Hindi ito nagagastos at hindi nabibili.'
   } as Record<string, string>,
   bakery: {
      en: 'Your Pandesal earned grows when you pay on time. It is never bought and never cash. You can trade Pandesal at the bakery: that uses your Pandesal to spend and never lowers your Pandesal earned.',
      fil: 'Lumalaki ang Pandesal earned mo kapag nagbayad ka on time. Hindi ito nabibili at hindi ito pera. Puwede mong i-trade ang Pandesal sa bakery: Pandesal to spend ang nagagamit doon at hindi nababawasan ang Pandesal earned mo.'
   } as Record<string, string>,
   kb: 'Pandesal is never bought and never cash. Your Pandesal earned (the number lenders see) grows when you pay on time. If the Pandesal bakery is open for someone, they also have Pandesal to spend: they can trade it at the bakery, and trading never lowers their Pandesal earned. If the bakery is not open for them, their Pandesal is not spent at all.'
};

/** The public (SEO) page's both-ways line: it cannot know the reader either. Filipino is a DRAFT for the native check. */
export const PANDESAL_SPEND_PUBLIC: Record<string, string> = {
   en: PANDESAL_SPEND_GUIDE.kb,
   fil: 'Hindi nabibili ang Pandesal at hindi ito pera. Lumalaki ang Pandesal earned mo (ang nakikita ng mga lender) kapag nagbayad ka on time. Kung bukas ang Pandesal bakery para sa isang tao, may Pandesal to spend din siya: puwede niya itong i-trade sa bakery, at hindi nababawasan ng trade ang Pandesal earned niya. Kung hindi bukas ang bakery para sa kanya, hindi nagagastos ang Pandesal niya.'
};

/** The public guide page's body: the "never spent" line becomes the both-ways line (other guides unchanged). Pure. */
export const guideBodyPublic = (guide: GuideArticle, locale: string): string => {
   if (guide.slug !== PANDESAL_SPEND_GUIDE.slug) return guide.body;
   const lang = locale === 'fil' ? 'fil' : 'en';
   const was = PANDESAL_SPEND_GUIDE.was[lang];
   return guide.body.includes(was) ? guide.body.replace(was, PANDESAL_SPEND_PUBLIC[lang]) : guide.body;
};

/** The guide's body for a reader with the bakery on (unchanged for any other guide or language). Pure. */
export const guideBodyWithBakery = (guide: GuideArticle, locale: string): string => {
   if (guide.slug !== PANDESAL_SPEND_GUIDE.slug) return guide.body;
   const lang = locale === 'fil' ? 'fil' : 'en';
   const was = PANDESAL_SPEND_GUIDE.was[lang];
   return guide.body.includes(was) ? guide.body.replace(was, PANDESAL_SPEND_GUIDE.bakery[lang]) : guide.body;
};

export function getGuideForLocale(slug: string | undefined, locale: string, ladderLive = false): GuideArticle | undefined {
   return getGuidesForLocale(locale, ladderLive).find((guide) => guide.slug === slug);
}
