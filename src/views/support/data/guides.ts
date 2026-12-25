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
      lastUpdated: 'Dec 25, 2026',
      body: `Your first loan takes five steps: sign up, answer a few questions, join a video call, send your request, then get your cash and pay it back. Not everyone is approved, and it is not instant.

What you need
- A job or a steady income.
- A Facebook account.
- A valid ID.
- A phone with a camera.
- Proof of income, like a payslip, and the last 30 days of the GCash, Maya or bank account your pay goes into.

Step 1: Sign up
Use Facebook, your mobile number or your email. You do not need a password.

Step 2: Answer a few questions
Watch three short videos and tell us about your work. The app also asks for your proof of income and tells you which papers to send.

Step 3: Join a video call
You pick the time. You talk to a real person from our team for about 15 minutes. Have your ID ready.

Step 4: Send your request
If the team approves you, tap "Apply for a loan". Choose the amount, up to your limit. Pick the date you will pay it back, any day from 7 to 40 days away. Then write a clear reason.
You see the full amount to pay back before you send anything. Example: borrow $15, pay back $16.50.
The app also checks your ID one time. You take a photo of your ID and a selfie.

Step 5: Get your cash, then pay it back
A person has to fund your request. If nobody funds it before it expires, you owe nothing.
If it is funded, the money arrives in your Moodeng wallet as USDC, a digital dollar. You do not need to set up another wallet app. Change the USDC into pesos, then pay the loan back by your date.
Paying late is serious. It stays on your record and can cost you your next loan. If you see a problem coming, message Moodeng before your due date.`
   },
   {
      slug: 'understanding-your-trust-score',
      title: 'Understanding your Pandesal points',
      lastUpdated: 'Dec 25, 2026',
      body: `Pandesal points are Moodeng's points for paying on time. You earn them when you pay a loan back in full by your due date.

A part payment or a late payment does not earn points.

Your points stay in your Moodeng account. They do not promise that your next request will be funded. Pandesal is only earned by paying on time. It is never spent and never bought.`
   },
   {
      slug: 'how-credit-levels-work',
      title: 'How Credit Levels work',
      lastUpdated: 'Dec 25, 2026',
      body: `A Credit Level is how much you can borrow at a time.

Your first limit is small. Repay a full-limit loan on time and your limit will probably go up. Your Dashboard always shows your limit.

Borrow only what you need and can pay back on time.`
   },
   {
      slug: 'trust-building-vs-credit-building-loans',
      title: 'Trust-Building vs Credit-Building loans',
      lastUpdated: 'Dec 25, 2026',
      body: `Moodeng Credit supports two kinds of loans:

Trust-Building Loans are smaller loans, below your current limit. Paying one on time is good for your record, but it does not raise your limit.

Credit-Building Loans are full-limit loans. Repay one on time and your limit will probably go up.

Both kinds go on your Moodeng record. It shows if you paid on time or late. Do not borrow your full limit only to get a bigger one. Borrow what you need and can pay back on time.`
   },
   {
      slug: 'how-repayments-affect-your-trust-score',
      title: 'How Repayments Affect Your Pandesal Points',
      lastUpdated: 'Dec 25, 2026',
      body: `You earn Pandesal points when you pay a loan back in full by your due date. A part payment or a late payment does not earn points.

Paid in full and on time
You earn points, and your record shows the loan as paid on time.

Paid in part
A part payment brings down what you still owe. To count as on time, the whole loan must be paid by your due date.

Paid late
Paying late is serious. It earns no points, it stays on your record, and future funders can see it. It can cost you your next loan. If you are already late, paying is still better for your record than leaving the loan unpaid.

Not paid
An unpaid loan stays on your Moodeng record, and you cannot take a new loan.

If you see a problem coming, message Moodeng before your due date.`
   },
   {
      slug: 'what-happens-when-you-repay-a-loan-on-time',
      title: 'The Benefits of On-Time Repayments',
      lastUpdated: 'Dec 25, 2026',
      body: `When you pay a loan back in full by your due date, it goes on your Moodeng credit record as paid on time, and you earn Pandesal points.

What you get
- A stamp on your credit record, with the date you paid.
- A record that future funders can see. It shows the loans you paid on time and the loans you paid late.
- Pandesal points in your Moodeng account.
- After a full-limit loan, your limit will probably go up. Your Dashboard shows your limit.

What your credit record is
It is Moodeng's own record. It is not a credit score, and Moodeng does not report to a credit bureau.
After your first repayment and your ID check, you can share your record with a link. You choose who gets the link, and you can turn it off. The page does not show how much you borrowed, your pay or your papers. A late payment shows on it too.

Paying on time does not promise that your next request will be funded. A person still has to choose it.`
   },
   {
      slug: 'repaying-your-loan',
      title: 'Ways to repay your loan',
      lastUpdated: 'Dec 25, 2026',
      body: `Two things must happen to pay your loan back. First, USDC (a digital dollar) reaches your own Moodeng wallet. Then you pay the loan with it on the Repay screen.

Step 1: Open the Repay screen
It shows how much is left to pay and your due date. The full amount is filled in for you. Tap "Pay less" if you want to pay only a part now.

Step 2: Buy USDC with pesos
Choose GCash (GCrypto) or PDAX. The app shows you each tap.
- GCrypto is inside the GCash app. You need a fully verified GCash account. Top up pesos, then tap Trade, Buy and USDC (Base). Buy the amount you want to pay plus 0.01 USDC for the send fee, and never less than 1.01 USDC. If GCrypto shows a different send fee, add that number instead.
- PDAX is a separate app. Put in pesos, then buy USDCBASE. Type the peso amount that Moodeng shows you, not the USDC amount. A new PDAX account can take a day or more to be approved, so open it early.

Step 3: Send the USDC to your own Moodeng address
Copy your address from the Repay screen and paste it in GCrypto or PDAX. The coin must say USDC (Base) or USDCBASE. Never send to a person who gives you an address in a chat.

Step 4: Go back and finish
The USDC can take up to 30 minutes to arrive. Open the Repay screen again. If you see a Pay button, tap it. You are finished only when the app shows that your loan is paid. If you paid only a part, check that the amount left went down.

You can pay early, in parts or all at once. Moodeng adds no fee for repaying, but the outside app can charge its own fee.

Start a few days before your due date. Paying late is serious. It stays on your record and can cost you your next loan. If you cannot pay on time, message Moodeng before the date.

Always use the Base network. USDC sent on another network can get stuck or be lost.`
   },
   {
      slug: 'adding-funds-to-your-wallet',
      title: 'Ways to add USDC to your wallet',
      lastUpdated: 'Dec 25, 2026',
      body: `Your Moodeng wallet holds USDC, a digital dollar, on the Base network. To add some, buy USDC with pesos in GCrypto (inside the GCash app) or PDAX, then send it to your own Moodeng address.

If you have a loan to pay
Start on the Repay screen. It gives you your own Moodeng address and shows you each tap. Adding USDC to your wallet and paying your loan are two separate things. When the USDC arrives, go back to the Repay screen. If you see a Pay button, tap it. You are finished only when the app shows that your loan is paid.

GCrypto (GCash)
1. Open GCrypto in the GCash app and top up pesos. You need a fully verified GCash account.
2. Tap Trade, then Buy, then USDC (Base). Buy the amount you need plus 0.01 USDC for the send fee, and never less than 1.01 USDC. If GCrypto shows a different send fee, add that number instead.
3. Tap Send and paste your own Moodeng address. Check that the coin says USDC (Base) before you send.

PDAX
1. Put pesos into your PDAX account.
2. Open Markets and buy USDCBASE. Type the amount in pesos.
3. Open Portfolio, tap Send, choose USDCBASE and paste your own Moodeng address.

From another wallet
If you already have USDC in another wallet, send it to your own Moodeng address on the Base network.

For moo-lenders
Tap "Fund Wallet" on the Request Board to see your options.

Always use the Base network. USDC sent on another network can get stuck or be lost. Never send to a person who gives you an address in a chat.`
   },
   {
      slug: 'withdrawing-to-your-bank',
      title: 'Withdrawing your funds to a bank account',
      lastUpdated: 'Dec 25, 2026',
      body: `Your loan arrives as USDC, a digital dollar. To cash out, send it from Moodeng to GCrypto (inside the GCash app) or PDAX, and sell it there for pesos. GCrypto pays into your GCash. PDAX can pay into a bank, GCash or Maya.

In Moodeng, tap "Cash out" and choose GCrypto or PDAX. The app shows you each step.

GCrypto, to your GCash
1. Open GCrypto in the GCash app. You need a fully verified GCash account.
2. Tap USDC (Base), then Receive, and copy the address.
3. Go back to Moodeng, paste the address, check it and send.
4. When the USDC arrives in GCrypto, tap Trade, then Sell, then USDC (Base).
5. Under Peso Balance, tap Withdraw. The pesos go to your GCash wallet.
This takes about 5 minutes, but it can take longer.

PDAX, to a bank, GCash or Maya
1. In PDAX, open Portfolio, tap Deposit, choose USDCBASE and copy the address.
2. Go back to Moodeng, paste the address, check it and send.
3. PDAX often changes the USDC into pesos for you. If you still see USDCBASE, open Markets, choose USDCBASE/PHP and tap Sell.
4. Open Portfolio, tap Cash out and choose your bank, GCash or Maya.
This takes about 30 minutes, but it can take longer. A new PDAX account can take a day or more to be approved, so open it early.

Fees
Moodeng adds no cash-out fee. The outside app can have its own fee, rate or minimum amount, so read its screen before you confirm.

Before you send
Check the whole address, and check that the coin says USDC (Base) or USDCBASE. A transfer cannot be reversed. USDC sent on another network can get stuck or be lost.`
   },
   {
      slug: 'using-usdc-on-moodeng-credit',
      title: 'Using USDC on Moodeng Credit',
      lastUpdated: 'Dec 25, 2026',
      body: `USDC is a digital dollar. One USDC is made to equal one US dollar. All loans on Moodeng Credit are sent and paid back in USDC.

Your loan amount
You see the full amount to pay back before you send your request. Example: borrow $15, pay back $16.50. The amount never grows by itself. More time costs extra, and only if you choose it. You see the fee first.

Changing USDC into pesos and back
You sell USDC for pesos in GCrypto (inside the GCash app) or PDAX. They set their own rates and fees, so check the screen before you confirm.
To pay your loan back, buy USDC with pesos in one of the same apps and send it to your own Moodeng wallet. Then go back to the Repay screen. If you see a Pay button, tap it. You are finished only when the app shows that your loan is paid.

Your wallet
Your USDC arrives in your Moodeng Instant Wallet, or in your Base Account if you connected one. The Instant Wallet is made from your Moodeng login, so there is no other app to download. When you send USDC from the Instant Wallet, Moodeng covers the network cost.

Always use the Base network. Base is the network your USDC travels on. USDC sent on another network can get stuck or be lost.

Moodeng is not a bank. USDC in your wallet is not a bank deposit, and no government insures it.`
   },
   {
      slug: 'verification-and-why-its-required',
      title: 'Verification & Security',
      lastUpdated: 'Dec 25, 2026',
      body: `Before your first loan, Moodeng checks your ID one time. You take a photo of your ID and a selfie, and it takes a few minutes. This helps keep fake accounts out of Moodeng.

IDs that work in the Philippines
- PhilSys or ePhilID
- UMID
- Driver's license
- Passport
- Voter's ID
- Senior citizen ID
If you have a different ID, tap "My ID isn't listed" in the app and ask us.

How to do the check
1. Open Moodeng in Chrome or Safari. The browser inside Facebook or Messenger can make the check stop.
2. Use an ID that is not expired. Find a bright place with no glare on the ID.
3. Take the photo so the whole ID shows and every word is clear.
4. For the selfie, take off your hat, glasses and mask. Look straight at the camera.

Sometimes a person needs to look at your check. This usually takes a few hours and can take up to 1 business day.

What happens to your ID
Our identity verification provider collects your government ID, a selfie and a liveness video, which is a short video that shows you are a real person. Moodeng receives the result, your name, your date of birth, your ID details, and your ID and selfie images.
We keep identity verification records for up to 5 years after your account closes, or longer if the law requires it.
Moo-lenders do not see your ID documents or your contact details.
We never ask for access to your phone's contacts, photos or messages.

The ID check is only one step. Before your first loan, Moodeng also asks for proof of income and a short video call. Not everyone is approved.`
   },
   {
      slug: 'managing-your-account-and-security-settings',
      title: 'Managing your account and security settings',
      lastUpdated: 'Dec 25, 2026',
      body: `Your Moodeng login opens your account and your wallet, so keep it safe. You can sign in with Facebook, your mobile number or your email. You do not need a password.

What you can change
Open the Account screen, then Account Settings. There you can change your profile photo and display name, manage your email, and set your language and notifications.

Extra protection
In Account Settings, open the security section. You can add an authenticator app there, which adds an extra step when you sign in. On many phones you can also add a passkey, which lets you sign in with your face or your fingerprint. Both are optional.

Keep your account safe
- Type your sign-in code only on moodeng.app.
- Never give your sign-in code or your wallet key to anyone.
- If you think someone else got into your account, email support@moodeng.app right away.

To sign out, open the Account screen and tap Sign Out.`
   }
];

// The "will probably go up" lines, in every language below: NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
const FILIPINO_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'Paano mag-request ng unang loan mo',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Limang hakbang ang unang loan mo: mag-sign up, sumagot ng ilang tanong, sumali sa video call, i-send ang request mo, tapos kunin ang cash at bayaran ito. Hindi lahat naa-approve, at hindi ito instant.

Ang mga kailangan mo
- Trabaho o regular na kita.
- Facebook account.
- Valid ID.
- Phone na may camera.
- Proof of income, tulad ng payslip, at ang huling 30 araw ng GCash, Maya o bank account na pinapasukan ng sahod mo.

Hakbang 1: Mag-sign up
Gamitin ang Facebook, mobile number o email mo. Hindi mo kailangan ng password.

Hakbang 2: Sumagot ng ilang tanong
Panoorin ang tatlong maikling video at ikuwento sa amin ang trabaho mo. Hihingin din ng app ang proof of income mo at sasabihin nito kung anong mga papel ang ise-send mo.

Hakbang 3: Sumali sa video call
Ikaw ang pipili ng oras. Makakausap mo ang isang totoong tao mula sa team namin nang mga 15 minuto. Ihanda ang ID mo.

Hakbang 4: I-send ang request mo
Kapag na-approve ka ng team, i-tap ang "Mag-apply ng loan". Piliin ang halaga, hanggang sa limit mo. Piliin ang petsa kung kailan ka magbabayad, kahit anong araw, 7 hanggang 40 araw mula ngayon. Tapos magsulat ng malinaw na dahilan.
Makikita mo ang buong halagang babayaran mo bago ka mag-send ng kahit ano. Halimbawa: hiram $15, bayad $16.50.
Iche-check din ng app ang ID mo nang isang beses. Kukunan mo ng photo ang ID mo at magse-selfie ka.

Hakbang 5: Kunin ang cash, tapos bayaran ito
Kailangang may taong magpondo sa request mo. Kung walang magpondo bago ito mag-expire, wala kang babayaran.
Kapag napondohan ito, papasok ang pera sa Moodeng wallet mo bilang USDC, isang digital dollar. Hindi mo kailangang mag-set up ng ibang wallet app. Gawing piso ang USDC, tapos bayaran ang loan sa petsang pinili mo o mas maaga.
Seryoso ang pagbabayad nang late. Mananatili ito sa record mo at puwedeng hindi mo makuha ang susunod mong loan. Kung sa tingin mo ay magkakaproblema ka, i-message ang Moodeng bago ang due date mo.`
   },
   'understanding-your-trust-score': {
      title: 'Pag-unawa sa Pandesal points mo',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Ang Pandesal points ay points ng Moodeng para sa pagbabayad on time. Makukuha mo ito kapag nabayaran mo nang buo ang loan sa due date mo o mas maaga.

Walang points kapag bahagi lang ang binayaran mo o kapag late ang bayad.

Nasa Moodeng account mo ang points mo. Hindi ito pangako na mapopondohan ang susunod mong request. Nakukuha lang ang Pandesal sa pagbabayad on time. Hindi ito nagagastos at hindi nabibili.`
   },
   'how-credit-levels-work': {
      title: 'Paano gumagana ang Credit Level',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Tinutukoy ng Credit Level mo kung magkano ang puwede mong hiramin sa isang pagkakataon.

Maliit ang unang limit mo. Bayaran on time ang full-limit na loan at malamang tataas ang limit mo. Laging nasa Dashboard mo ang limit mo.

Humiram lang ng kailangan mo at kaya mong bayaran on time.`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan vs Credit-Building Loan',
      lastUpdated: 'Disyembre 25, 2026',
      body: `May dalawang uri ng loan sa Moodeng Credit:

Ang mga Trust-Building Loan ay mas maliliit na loan na mas mababa sa limit mo ngayon. Maganda para sa record mo kapag nabayaran mo ito on time, pero hindi nito tinataas ang limit mo.

Ang mga Credit-Building Loan ay mga loan na katumbas ng buong limit mo. Bayaran ang isa sa mga ito on time at malamang tataas ang limit mo.

Pareho itong nakalagay sa Moodeng record mo. Makikita roon kung on time o late kang nagbayad. Huwag hiramin ang buong limit mo para lang makakuha ng mas malaking limit. Humiram ng kailangan mo at kaya mong bayaran on time.`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'Paano naaapektuhan ng pagbabayad ang Pandesal points mo',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Makakakuha ka ng Pandesal points kapag nabayaran mo nang buo ang loan sa due date mo o mas maaga. Walang points kapag bahagi lang ang binayaran mo o kapag late ang bayad.

Buo at on time ang bayad
Makakakuha ka ng points, at makikita sa record mo na on time mong nabayaran ang loan.

Bahagi lang ang nabayaran
Nababawasan ng bayad na ito ang natitira mong babayaran. Para maituring na on time, dapat bayad na ang buong loan sa due date mo o mas maaga.

Late ang bayad
Seryoso ang pagbabayad nang late. Wala itong points, mananatili ito sa record mo, at makikita ito ng mga susunod na moo-lender. Puwedeng hindi ka na makakuha ng susunod na loan. Kung late ka na, mas maganda pa rin sa record mo ang magbayad kaysa iwanang hindi bayad ang loan.

Hindi nabayaran
Mananatili sa Moodeng record mo ang loan na hindi nabayaran, at hindi ka makakakuha ng bagong loan.

Kung sa tingin mo ay magkakaproblema ka, i-message ang Moodeng bago ang due date mo.`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'Mga benepisyo ng on-time na pagbabayad',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Kapag nabayaran mo nang buo ang loan sa due date mo o mas maaga, ilalagay ito sa Moodeng credit record mo bilang on time na bayad, at makakakuha ka ng Pandesal points.

Ang makukuha mo
- Stamp sa credit record mo, kasama ang petsa kung kailan ka nagbayad.
- Record na makikita ng mga susunod na moo-lender. Nakalagay rito ang mga loan na binayaran mo on time at ang mga loan na binayaran mo nang late.
- Pandesal points sa Moodeng account mo.
- Pagkatapos ng full-limit na loan, malamang tataas ang limit mo. Nasa Dashboard mo ang limit mo.

Ano ang credit record mo
Sariling record ito ng Moodeng. Hindi ito credit score, at hindi nagre-report ang Moodeng sa credit bureau.
Pagkatapos ng unang bayad mo at ng ID check mo, puwede mong i-share ang record mo gamit ang link. Ikaw ang pipili kung kanino ibibigay ang link, at puwede mo itong i-off. Hindi makikita sa page kung magkano ang hiniram mo, ang sahod mo o ang mga papel mo. Makikita rin dito ang late na bayad.

Kahit on time kang magbayad, hindi ito pangako na mapopondohan ang susunod mong request. Kailangan pa rin itong piliin ng isang tao.`
   },
   'repaying-your-loan': {
      title: 'Mga paraan ng pagbabayad ng loan mo',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Dalawang bagay ang kailangang mangyari para mabayaran ang loan mo. Una, papasok ang USDC (isang digital dollar) sa sarili mong Moodeng wallet. Tapos gagamitin mo ito para bayaran ang loan sa Magbayad screen.

Hakbang 1: Buksan ang Magbayad screen
Nakalagay rito kung magkano pa ang babayaran mo at ang due date mo. Nakalagay na ang buong halaga para sa iyo. I-tap ang "Bawasan ang bayad" kung bahagi lang ang gusto mong bayaran ngayon.

Hakbang 2: Bumili ng USDC gamit ang piso
Piliin ang GCash (GCrypto) o PDAX. Ipapakita ng app sa iyo ang bawat tap.
- Nasa loob ng GCash app ang GCrypto. Kailangan mo ng fully verified na GCash account. Mag-top up ng pesos, tapos i-tap ang Trade, Buy at USDC (Base). Bilhin ang halagang gusto mong bayaran at dagdagan ng 0.01 USDC para sa send fee, at huwag bababa sa 1.01 USDC. Kung iba ang send fee na nakalagay sa GCrypto, iyon ang idagdag mo.
- Hiwalay na app ang PDAX. Maglagay ng pesos, tapos bumili ng USDCBASE. I-type ang halaga sa piso na ipinapakita ng Moodeng, hindi ang halaga sa USDC. Puwedeng umabot nang isang araw o higit pa bago ma-approve ang bagong PDAX account, kaya buksan ito nang maaga.

Hakbang 3: I-send ang USDC sa sarili mong Moodeng address
Kopyahin ang address mo mula sa Magbayad screen at i-paste ito sa GCrypto o PDAX. Dapat USDC (Base) o USDCBASE ang nakalagay na coin. Huwag na huwag mag-send sa taong nagbigay ng address sa iyo sa chat.

Hakbang 4: Bumalik at tapusin
Puwedeng umabot nang hanggang 30 minuto bago dumating ang USDC. Buksan ulit ang Magbayad screen. Kung may "Bayaran" na button, i-tap ito. Hindi ka pa tapos hangga't hindi nakalagay sa app na bayad na ang loan mo. Kung bahagi lang ang binayaran mo, i-check kung nabawasan ang natitirang babayaran.

Puwede kang magbayad nang maaga, hati-hati o isang bagsakan. Walang dagdag na fee ang Moodeng sa pagbabayad, pero puwedeng may sariling fee ang ibang app.

Magsimula nang ilang araw bago ang due date mo. Seryoso ang pagbabayad nang late. Mananatili ito sa record mo at puwedeng hindi mo makuha ang susunod mong loan. Kung hindi ka makakabayad on time, i-message ang Moodeng bago ang petsang iyon.

Laging gamitin ang Base network. Puwedeng ma-stuck o mawala ang USDC na ipinadala sa ibang network.`
   },
   'adding-funds-to-your-wallet': {
      title: 'Mga paraan para magdagdag ng USDC sa wallet mo',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Ang laman ng Moodeng wallet mo ay USDC, isang digital dollar, sa Base network. Para magdagdag, bumili ng USDC gamit ang piso sa GCrypto (nasa loob ng GCash app) o PDAX, tapos i-send ito sa sarili mong Moodeng address.

Kung may loan kang babayaran
Magsimula sa Magbayad screen. Nandoon ang sarili mong Moodeng address, at ipapakita nito ang bawat tap. Magkaibang bagay ang pagdagdag ng USDC sa wallet mo at ang pagbabayad ng loan mo. Pagdating ng USDC, bumalik sa Magbayad screen. Kung may "Bayaran" na button, i-tap ito. Hindi ka pa tapos hangga't hindi nakalagay sa app na bayad na ang loan mo.

GCrypto (GCash)
1. Buksan ang GCrypto sa GCash app at mag-top up ng pesos. Kailangan mo ng fully verified na GCash account.
2. I-tap ang Trade, tapos Buy, tapos USDC (Base). Bilhin ang halagang kailangan mo at dagdagan ng 0.01 USDC para sa send fee, at huwag bababa sa 1.01 USDC. Kung iba ang send fee na nakalagay sa GCrypto, iyon ang idagdag mo.
3. I-tap ang Send at i-paste ang sarili mong Moodeng address. Siguraduhing USDC (Base) ang nakalagay na coin bago ka mag-send.

PDAX
1. Maglagay ng pesos sa PDAX account mo.
2. Buksan ang Markets at bumili ng USDCBASE. I-type ang halaga sa piso.
3. Buksan ang Portfolio, i-tap ang Send, piliin ang USDCBASE at i-paste ang sarili mong Moodeng address.

Mula sa ibang wallet
Kung may USDC ka na sa ibang wallet, i-send ito sa sarili mong Moodeng address sa Base network.

Para sa mga moo-lender
I-tap ang "Pondohan ang wallet" sa Request Board para makita ang mga option mo.

Laging gamitin ang Base network. Puwedeng ma-stuck o mawala ang USDC na ipinadala sa ibang network. Huwag na huwag mag-send sa taong nagbigay ng address sa iyo sa chat.`
   },
   'withdrawing-to-your-bank': {
      title: 'Pag-withdraw ng pera mo papunta sa bank account',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Darating ang loan mo bilang USDC, isang digital dollar. Para mag-cash out, i-send ito mula sa Moodeng papunta sa GCrypto (nasa loob ng GCash app) o PDAX, at ibenta ito roon para maging piso. Sa GCrypto, papasok ang piso sa GCash mo. Sa PDAX, puwede itong ipadala sa bangko, GCash o Maya.

Sa Moodeng, i-tap ang "Mag-cash out" at piliin ang GCrypto o PDAX. Ipapakita ng app sa iyo ang bawat hakbang.

GCrypto, papunta sa GCash mo
1. Buksan ang GCrypto sa GCash app. Kailangan mo ng fully verified na GCash account.
2. I-tap ang USDC (Base), tapos Receive, at kopyahin ang address.
3. Bumalik sa Moodeng, i-paste ang address, i-check ito at i-send.
4. Pagdating ng USDC sa GCrypto, i-tap ang Trade, tapos Sell, tapos USDC (Base).
5. Sa ilalim ng Peso Balance, i-tap ang Withdraw. Papasok ang piso sa GCash wallet mo.
Mga 5 minuto ito, pero puwedeng mas matagal.

PDAX, papunta sa bangko, GCash o Maya
1. Sa PDAX, buksan ang Portfolio, i-tap ang Deposit, piliin ang USDCBASE at kopyahin ang address.
2. Bumalik sa Moodeng, i-paste ang address, i-check ito at i-send.
3. Kadalasan, ginagawang piso ng PDAX ang USDC para sa iyo. Kung USDCBASE pa rin ang nakikita mo, buksan ang Markets, piliin ang USDCBASE/PHP at i-tap ang Sell.
4. Buksan ang Portfolio, i-tap ang Cash out at piliin ang bangko mo, GCash o Maya.
Mga 30 minuto ito, pero puwedeng mas matagal. Puwedeng umabot nang isang araw o higit pa bago ma-approve ang bagong PDAX account, kaya buksan ito nang maaga.

Mga fee
Walang dagdag na cash-out fee ang Moodeng. Puwedeng may sariling fee, rate o minimum na halaga ang ibang app, kaya basahin ang screen nito bago ka mag-confirm.

Bago ka mag-send
I-check ang buong address, at siguraduhing USDC (Base) o USDCBASE ang nakalagay na coin. Hindi na maibabalik ang transfer. Puwedeng ma-stuck o mawala ang USDC na ipinadala sa ibang network.`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'Paggamit ng USDC sa Moodeng Credit',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Ang USDC ay isang digital dollar. Ginawa ang isang USDC para maging katumbas ng isang US dollar. Sa USDC ipinapadala at binabayaran ang lahat ng loan sa Moodeng Credit.

Ang halaga ng loan mo
Makikita mo ang buong halagang babayaran mo bago mo i-send ang request mo. Halimbawa: hiram $15, bayad $16.50. Hindi kusang lumalaki ang halaga. May dagdag na bayad ang dagdag na araw, pero kung pipiliin mo lang ito. Makikita mo muna ang fee.

Pagpapalit ng USDC sa piso, at pabalik
Ibebenta mo ang USDC para maging piso sa GCrypto (nasa loob ng GCash app) o PDAX. Sila ang nagtatakda ng sarili nilang rate at fee, kaya i-check ang screen bago ka mag-confirm.
Para bayaran ang loan mo, bumili ng USDC gamit ang piso sa isa sa mga app na iyon at i-send ito sa sarili mong Moodeng wallet. Tapos bumalik sa Magbayad screen. Kung may "Bayaran" na button, i-tap ito. Hindi ka pa tapos hangga't hindi nakalagay sa app na bayad na ang loan mo.

Ang wallet mo
Papasok ang USDC mo sa Moodeng Instant Wallet mo, o sa Base Account mo kung nagkonekta ka ng isa. Ginagawa ang Instant Wallet mula sa Moodeng login mo, kaya walang ibang app na ida-download. Kapag nag-send ka ng USDC mula sa Instant Wallet, sagot ng Moodeng ang network fee.

Laging gamitin ang Base network. Base ang network na dinadaanan ng USDC mo. Puwedeng ma-stuck o mawala ang USDC na ipinadala sa ibang network.

Hindi bangko ang Moodeng. Hindi bank deposit ang USDC sa wallet mo, at walang gobyernong nag-i-insure nito.`
   },
   'verification-and-why-its-required': {
      title: 'Verification at seguridad',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Bago ang unang loan mo, iche-check ng Moodeng ang ID mo nang isang beses. Kukunan mo ng photo ang ID mo at magse-selfie ka, at ilang minuto lang ito. Nakakatulong ito para hindi makapasok ang mga pekeng account sa Moodeng.

Mga ID na puwede sa Pilipinas
- PhilSys o ePhilID
- UMID
- Driver's license
- Passport
- Voter's ID
- Senior citizen ID
Kung iba ang ID mo, i-tap ang "Wala sa listahan ang ID ko" sa app at magtanong sa amin.

Paano gawin ang check
1. Buksan ang Moodeng sa Chrome o Safari. Puwedeng huminto ang check kapag nasa browser ka sa loob ng Facebook o Messenger.
2. Gumamit ng ID na hindi pa expired. Humanap ng maliwanag na lugar na walang silaw sa ID.
3. Kunan ito ng photo nang kita ang buong ID at malinaw ang bawat salita.
4. Para sa selfie, tanggalin ang sumbrero, salamin at mask mo. Tumingin nang diretso sa camera.

Minsan, kailangang tingnan ng isang tao ang check mo. Karaniwang ilang oras ito, at puwedeng umabot nang hanggang 1 business day.

Ano ang nangyayari sa ID mo
Kinukuha ng identity verification provider namin ang government ID mo, isang selfie at isang liveness video, na maikling video na nagpapakitang totoong tao ka. Natatanggap ng Moodeng ang resulta, ang pangalan mo, ang petsa ng kapanganakan mo, ang mga detalye ng ID mo, at ang mga larawan ng ID at selfie mo.
Sine-save namin ang mga record ng identity verification nang hanggang 5 taon pagkatapos isara ang account mo, o mas matagal kung iyon ang hinihingi ng batas.
Hindi nakikita ng mga moo-lender ang mga ID document mo o ang contact details mo.
Hindi kami kailanman humihingi ng access sa contacts, photos o messages ng phone mo.

Isang hakbang lang ang ID check. Bago ang unang loan mo, hihingi rin ang Moodeng ng proof of income at maikling video call. Hindi lahat naa-approve.`
   },
   'managing-your-account-and-security-settings': {
      title: 'Pag-manage ng account at mga security setting mo',
      lastUpdated: 'Disyembre 25, 2026',
      body: `Ang Moodeng login mo ang nagbubukas ng account at wallet mo, kaya ingatan ito. Puwede kang mag-sign in gamit ang Facebook, mobile number o email mo. Hindi mo kailangan ng password.

Ang mga puwede mong palitan
Buksan ang Account screen, tapos ang Mga setting ng account. Doon mo puwedeng palitan ang profile photo at display name mo, i-manage ang email mo, at itakda ang wika at mga notification mo.

Dagdag na proteksyon
Sa Mga setting ng account, buksan ang bahaging Seguridad. Puwede kang magdagdag doon ng authenticator app, na may dagdag na hakbang kapag nagsa-sign in ka. Sa maraming phone, puwede ka ring magdagdag ng passkey, para makapag-sign in ka gamit ang mukha o fingerprint mo. Optional ang dalawang ito.

Panatilihing ligtas ang account mo
- Sa moodeng.app lang i-type ang sign-in code mo.
- Huwag na huwag ibigay kahit kanino ang sign-in code o wallet key mo.
- Kung sa tingin mo ay may ibang nakapasok sa account mo, mag-email agad sa support@moodeng.app.

Para mag-sign out, buksan ang Account screen at i-tap ang Mag-sign out.`
   }
};

const INDONESIAN_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'Cara mengajukan pinjaman pertama',
      lastUpdated: '25 Desember 2026',
      body: `Pinjaman pertama kamu butuh lima langkah: daftar, jawab beberapa pertanyaan, ikut video call, kirim permintaan, lalu terima uangnya dan bayar kembali. Tidak semua orang disetujui, dan prosesnya tidak instan.

Yang kamu butuhkan
- Pekerjaan atau penghasilan tetap.
- Akun Facebook.
- ID yang masih berlaku.
- HP yang punya kamera.
- Bukti penghasilan, seperti slip gaji, dan riwayat 30 hari terakhir dari akun GCash, Maya, atau rekening bank tempat gajimu masuk.

Langkah 1: Daftar
Pakai Facebook, nomor HP, atau email kamu. Kamu tidak perlu kata sandi.

Langkah 2: Jawab beberapa pertanyaan
Tonton tiga video singkat dan ceritakan pekerjaan kamu. Aplikasi juga meminta bukti penghasilan kamu dan memberi tahu dokumen apa yang perlu dikirim.

Langkah 3: Ikut video call
Kamu yang memilih waktunya. Kamu bicara dengan orang sungguhan dari tim kami selama sekitar 15 menit. Siapkan ID kamu.

Langkah 4: Kirim permintaan
Jika tim menyetujui kamu, ketuk "Ajukan pinjaman". Pilih jumlahnya, sampai limit kamu. Pilih tanggal kamu akan membayar kembali, hari apa saja, 7 sampai 40 hari lagi. Lalu tulis alasan yang jelas.
Kamu melihat jumlah penuh yang harus dibayar kembali sebelum mengirim apa pun. Contoh: pinjam $15, bayar kembali $16.50.
Aplikasi juga memeriksa ID kamu satu kali. Kamu mengambil foto ID dan selfie.

Langkah 5: Terima uangnya, lalu bayar kembali
Harus ada orang yang mendanai permintaan kamu. Jika tidak ada yang mendanai sampai permintaan itu kedaluwarsa, kamu tidak berutang apa pun.
Jika didanai, uangnya masuk ke dompet Moodeng kamu sebagai USDC, yaitu dolar digital. Kamu tidak perlu menyiapkan aplikasi dompet lain. Tukar USDC menjadi peso, lalu bayar kembali pinjamannya paling lambat pada tanggal yang kamu pilih.
Terlambat membayar itu serius. Keterlambatan tetap ada di catatan kamu dan bisa membuat kamu kehilangan pinjaman berikutnya. Jika kamu merasa akan ada masalah, kirim pesan ke Moodeng sebelum jatuh tempo.`
   },
   'understanding-your-trust-score': {
      title: 'Memahami poin Pandesal kamu',
      lastUpdated: '25 Desember 2026',
      body: `Poin Pandesal adalah poin dari Moodeng untuk pembayaran tepat waktu. Kamu mendapatkannya saat melunasi pinjaman paling lambat pada tanggal jatuh tempo.

Pembayaran sebagian atau pembayaran terlambat tidak menghasilkan poin.

Poin kamu tetap ada di akun Moodeng kamu. Poin ini tidak menjanjikan bahwa permintaan kamu berikutnya akan didanai. Pandesal hanya didapat dengan membayar tepat waktu. Pandesal tidak pernah dibelanjakan dan tidak pernah dibeli.`
   },
   'how-credit-levels-work': {
      title: 'Cara kerja Level Kredit',
      lastUpdated: '25 Desember 2026',
      body: `Level Kredit menentukan berapa banyak yang bisa kamu pinjam dalam satu waktu.

Limit pertama kamu kecil. Lunasi pinjaman sebesar limit penuh tepat waktu, dan limit kamu kemungkinan besar naik. Dasbor kamu selalu menampilkan limit kamu.

Pinjam hanya sebanyak yang kamu butuhkan dan bisa kamu bayar kembali tepat waktu.`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan vs Credit-Building Loan',
      lastUpdated: '25 Desember 2026',
      body: `Moodeng Credit mendukung dua jenis pinjaman:

Trust-Building Loan adalah pinjaman yang lebih kecil, di bawah limit kamu saat ini. Melunasinya tepat waktu bagus untuk catatan kamu, tetapi tidak menaikkan limit kamu.

Credit-Building Loan adalah pinjaman sebesar limit penuh. Lunasi tepat waktu dan limit kamu kemungkinan besar naik.

Keduanya masuk ke catatan Moodeng kamu. Catatan itu menunjukkan apakah kamu membayar tepat waktu atau terlambat. Jangan pinjam sebesar limit penuh hanya untuk mendapat limit yang lebih besar. Pinjam sebanyak yang kamu butuhkan dan bisa kamu bayar kembali tepat waktu.`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'Bagaimana pembayaran kembali memengaruhi poin Pandesal kamu',
      lastUpdated: '25 Desember 2026',
      body: `Kamu mendapat poin Pandesal saat melunasi pinjaman paling lambat pada tanggal jatuh tempo. Pembayaran sebagian atau pembayaran terlambat tidak menghasilkan poin.

Lunas dan tepat waktu
Kamu mendapat poin, dan catatan kamu menunjukkan bahwa pinjaman itu dibayar tepat waktu.

Dibayar sebagian
Pembayaran sebagian mengurangi sisa utang kamu. Agar terhitung tepat waktu, seluruh pinjaman harus dilunasi paling lambat pada tanggal jatuh tempo.

Terlambat dibayar
Terlambat membayar itu serius. Kamu tidak mendapat poin, keterlambatan tetap ada di catatan kamu, dan moo-lender berikutnya bisa melihatnya. Kamu bisa kehilangan pinjaman berikutnya. Jika sudah terlambat, tetap membayar lebih baik untuk catatan kamu daripada membiarkan pinjaman tidak dibayar.

Tidak dibayar
Pinjaman yang tidak dibayar tetap ada di catatan Moodeng kamu, dan kamu tidak bisa mengambil pinjaman baru.

Jika kamu merasa akan ada masalah, kirim pesan ke Moodeng sebelum jatuh tempo.`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'Manfaat membayar kembali tepat waktu',
      lastUpdated: '25 Desember 2026',
      body: `Saat kamu melunasi pinjaman paling lambat pada tanggal jatuh tempo, pinjaman itu masuk ke catatan kredit Moodeng kamu sebagai dibayar tepat waktu, dan kamu mendapat poin Pandesal.

Yang kamu dapat
- Stempel di catatan kredit kamu, lengkap dengan tanggal kamu membayar.
- Catatan yang bisa dilihat moo-lender berikutnya. Catatan ini menunjukkan pinjaman yang kamu bayar tepat waktu dan pinjaman yang terlambat kamu bayar.
- Poin Pandesal di akun Moodeng kamu.
- Setelah pinjaman sebesar limit penuh, limit kamu kemungkinan besar naik. Dasbor kamu menampilkan limit kamu.

Apa itu catatan kredit kamu
Ini adalah catatan milik Moodeng sendiri. Ini bukan skor kredit, dan Moodeng tidak melapor ke biro kredit.
Setelah pembayaran kembali pertama dan pemeriksaan ID, kamu bisa membagikan catatan kamu lewat link. Kamu yang memilih siapa yang menerima link itu, dan kamu bisa menonaktifkannya. Halamannya tidak menampilkan berapa yang kamu pinjam, gaji kamu, atau dokumen kamu. Pembayaran terlambat juga terlihat di sana.

Membayar tepat waktu tidak menjanjikan bahwa permintaan kamu berikutnya akan didanai. Tetap harus ada orang yang memilihnya.`
   },
   'repaying-your-loan': {
      title: 'Cara membayar kembali pinjaman kamu',
      lastUpdated: '25 Desember 2026',
      body: `Ada dua hal yang harus terjadi agar pinjaman kamu terbayar. Pertama, USDC (dolar digital) sampai di dompet Moodeng milik kamu sendiri. Lalu kamu membayar pinjaman dengan USDC itu di layar Bayar.

Langkah 1: Buka layar Bayar
Layar ini menampilkan sisa yang harus dibayar dan tanggal jatuh tempo kamu. Jumlah penuhnya sudah terisi otomatis. Ketuk "Bayar sebagian" jika kamu hanya ingin membayar sebagian sekarang.

Langkah 2: Beli USDC dengan peso
Pilih GCash (GCrypto) atau PDAX. Aplikasi menunjukkan setiap tombol yang perlu diketuk.
- GCrypto ada di dalam aplikasi GCash. Kamu butuh akun GCash yang terverifikasi penuh. Isi peso, lalu ketuk Trade, Buy, dan USDC (Base). Beli sejumlah yang ingin kamu bayar ditambah 0.01 USDC untuk biaya kirim, dan jangan pernah kurang dari 1.01 USDC. Jika GCrypto menampilkan biaya kirim yang berbeda, tambahkan angka itu sebagai gantinya.
- PDAX adalah aplikasi terpisah. Masukkan peso, lalu beli USDCBASE. Ketik jumlah peso yang ditampilkan Moodeng, bukan jumlah USDC. Akun PDAX baru bisa butuh sehari atau lebih untuk disetujui, jadi buka akunnya lebih awal.

Langkah 3: Kirim USDC ke alamat Moodeng milik kamu sendiri
Salin alamat kamu dari layar Bayar dan tempel di GCrypto atau PDAX. Koinnya harus bertuliskan USDC (Base) atau USDCBASE. Jangan pernah mengirim ke orang yang memberi kamu alamat lewat chat.

Langkah 4: Kembali dan selesaikan
USDC bisa butuh sampai 30 menit untuk masuk. Buka lagi layar Bayar. Jika ada tombol Bayar, ketuk tombol itu. Kamu baru selesai saat aplikasi menunjukkan bahwa pinjaman kamu sudah lunas. Jika kamu hanya membayar sebagian, periksa apakah sisanya sudah berkurang.

Kamu bisa membayar lebih awal, sebagian-sebagian, atau sekaligus. Moodeng tidak menambahkan biaya untuk membayar kembali, tetapi aplikasi luar bisa mengenakan biayanya sendiri.

Mulailah beberapa hari sebelum jatuh tempo. Terlambat membayar itu serius. Keterlambatan tetap ada di catatan kamu dan bisa membuat kamu kehilangan pinjaman berikutnya. Jika kamu tidak bisa membayar tepat waktu, kirim pesan ke Moodeng sebelum tanggalnya.

Selalu pakai jaringan Base. USDC yang dikirim lewat jaringan lain bisa tersangkut atau hilang.`
   },
   'adding-funds-to-your-wallet': {
      title: 'Cara menambahkan USDC ke dompet kamu',
      lastUpdated: '25 Desember 2026',
      body: `Dompet Moodeng kamu menyimpan USDC, yaitu dolar digital, di jaringan Base. Untuk menambahnya, beli USDC dengan peso di GCrypto (di dalam aplikasi GCash) atau PDAX, lalu kirim ke alamat Moodeng milik kamu sendiri.

Jika kamu punya pinjaman yang harus dibayar
Mulai dari layar Bayar. Layar ini memberi kamu alamat Moodeng milik kamu sendiri dan menunjukkan setiap tombol yang perlu diketuk. Menambahkan USDC ke dompet dan membayar pinjaman adalah dua hal yang terpisah. Setelah USDC masuk, kembali ke layar Bayar. Jika ada tombol Bayar, ketuk tombol itu. Kamu baru selesai saat aplikasi menunjukkan bahwa pinjaman kamu sudah lunas.

GCrypto (GCash)
1. Buka GCrypto di aplikasi GCash dan isi peso. Kamu butuh akun GCash yang terverifikasi penuh.
2. Ketuk Trade, lalu Buy, lalu USDC (Base). Beli sejumlah yang kamu butuhkan ditambah 0.01 USDC untuk biaya kirim, dan jangan pernah kurang dari 1.01 USDC. Jika GCrypto menampilkan biaya kirim yang berbeda, tambahkan angka itu sebagai gantinya.
3. Ketuk Send dan tempel alamat Moodeng milik kamu sendiri. Pastikan koinnya bertuliskan USDC (Base) sebelum mengirim.

PDAX
1. Masukkan peso ke akun PDAX kamu.
2. Buka Markets dan beli USDCBASE. Ketik jumlahnya dalam peso.
3. Buka Portfolio, ketuk Send, pilih USDCBASE, dan tempel alamat Moodeng milik kamu sendiri.

Dari dompet lain
Jika kamu sudah punya USDC di dompet lain, kirim ke alamat Moodeng milik kamu sendiri lewat jaringan Base.

Untuk moo-lender
Ketuk "Isi dompet" di papan permintaan untuk melihat pilihan kamu.

Selalu pakai jaringan Base. USDC yang dikirim lewat jaringan lain bisa tersangkut atau hilang. Jangan pernah mengirim ke orang yang memberi kamu alamat lewat chat.`
   },
   'withdrawing-to-your-bank': {
      title: 'Cara menarik dana ke rekening bank',
      lastUpdated: '25 Desember 2026',
      body: `Pinjaman kamu masuk sebagai USDC, yaitu dolar digital. Untuk mencairkannya, kirim dari Moodeng ke GCrypto (di dalam aplikasi GCash) atau PDAX, lalu jual di sana untuk mendapat peso. GCrypto membayar ke GCash kamu. PDAX bisa membayar ke bank, GCash, atau Maya.

Di Moodeng, ketuk "Cairkan" dan pilih GCrypto atau PDAX. Aplikasi menunjukkan setiap langkahnya.

GCrypto, ke GCash kamu
1. Buka GCrypto di aplikasi GCash. Kamu butuh akun GCash yang terverifikasi penuh.
2. Ketuk USDC (Base), lalu Receive, dan salin alamatnya.
3. Kembali ke Moodeng, tempel alamatnya, periksa, lalu kirim.
4. Setelah USDC masuk di GCrypto, ketuk Trade, lalu Sell, lalu USDC (Base).
5. Di bawah Peso Balance, ketuk Withdraw. Pesonya masuk ke dompet GCash kamu.
Prosesnya sekitar 5 menit, tetapi bisa lebih lama.

PDAX, ke bank, GCash, atau Maya
1. Di PDAX, buka Portfolio, ketuk Deposit, pilih USDCBASE, dan salin alamatnya.
2. Kembali ke Moodeng, tempel alamatnya, periksa, lalu kirim.
3. PDAX sering kali menukar USDC menjadi peso untuk kamu. Jika kamu masih melihat USDCBASE, buka Markets, pilih USDCBASE/PHP, dan ketuk Sell.
4. Buka Portfolio, ketuk Cash out, dan pilih bank, GCash, atau Maya kamu.
Prosesnya sekitar 30 menit, tetapi bisa lebih lama. Akun PDAX baru bisa butuh sehari atau lebih untuk disetujui, jadi buka akunnya lebih awal.

Biaya
Moodeng tidak menambahkan biaya pencairan. Aplikasi luar bisa punya biaya, kurs, atau jumlah minimum sendiri, jadi baca layarnya sebelum kamu mengonfirmasi.

Sebelum mengirim
Periksa seluruh alamatnya, dan pastikan koinnya bertuliskan USDC (Base) atau USDCBASE. Transfer tidak bisa dibatalkan. USDC yang dikirim lewat jaringan lain bisa tersangkut atau hilang.`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'Menggunakan USDC di Moodeng Credit',
      lastUpdated: '25 Desember 2026',
      body: `USDC adalah dolar digital. Satu USDC dibuat agar setara dengan satu dolar AS. Semua pinjaman di Moodeng Credit dikirim dan dibayar kembali dalam USDC.

Jumlah pinjaman kamu
Kamu melihat jumlah penuh yang harus dibayar kembali sebelum mengirim permintaan. Contoh: pinjam $15, bayar kembali $16.50. Jumlahnya tidak pernah bertambah sendiri. Waktu tambahan ada biayanya, dan hanya jika kamu yang memilihnya. Kamu melihat biayanya lebih dulu.

Menukar USDC menjadi peso dan sebaliknya
Kamu menjual USDC untuk mendapat peso di GCrypto (di dalam aplikasi GCash) atau PDAX. Mereka menentukan kurs dan biayanya sendiri, jadi periksa layarnya sebelum kamu mengonfirmasi.
Untuk membayar kembali pinjaman, beli USDC dengan peso di salah satu aplikasi yang sama dan kirim ke dompet Moodeng milik kamu sendiri. Lalu kembali ke layar Bayar. Jika ada tombol Bayar, ketuk tombol itu. Kamu baru selesai saat aplikasi menunjukkan bahwa pinjaman kamu sudah lunas.

Dompet kamu
USDC kamu masuk ke Instant Wallet Moodeng kamu, atau ke Base Account kamu jika kamu sudah menghubungkannya. Instant Wallet dibuat dari login Moodeng kamu, jadi tidak ada aplikasi lain yang perlu diunduh. Saat kamu mengirim USDC dari Instant Wallet, Moodeng menanggung biaya jaringannya.

Selalu pakai jaringan Base. Base adalah jaringan tempat USDC kamu berpindah. USDC yang dikirim lewat jaringan lain bisa tersangkut atau hilang.

Moodeng bukan bank. USDC di dompet kamu bukan simpanan bank, dan tidak dijamin oleh pemerintah mana pun.`
   },
   'verification-and-why-its-required': {
      title: 'Verifikasi dan keamanan',
      lastUpdated: '25 Desember 2026',
      body: `Sebelum pinjaman pertama, Moodeng memeriksa ID kamu satu kali. Kamu mengambil foto ID dan selfie, dan prosesnya beberapa menit. Ini membantu mencegah akun palsu masuk ke Moodeng.

ID yang bisa dipakai di Filipina
- PhilSys atau ePhilID
- UMID
- SIM
- Paspor
- Kartu pemilih (Voter's ID)
- Kartu lansia (Senior citizen ID)
Jika ID kamu berbeda, ketuk "ID-ku tidak ada di daftar" di aplikasi dan tanyakan ke kami.

Cara melakukan pemeriksaan
1. Buka Moodeng di Chrome atau Safari. Browser di dalam Facebook atau Messenger bisa membuat pemeriksaan terhenti.
2. Pakai ID yang belum kedaluwarsa. Cari tempat yang terang tanpa pantulan cahaya di ID.
3. Ambil foto sampai seluruh ID terlihat dan setiap kata terbaca jelas.
4. Untuk selfie, lepas topi, kacamata, dan masker kamu. Lihat lurus ke kamera.

Kadang pemeriksaan kamu perlu dilihat oleh petugas. Biasanya ini butuh beberapa jam dan bisa sampai 1 hari kerja.

Apa yang terjadi dengan ID kamu
Penyedia verifikasi identitas kami mengumpulkan ID resmi kamu, selfie, dan video liveness, yaitu video singkat yang menunjukkan bahwa kamu orang sungguhan. Moodeng menerima hasilnya, nama kamu, tanggal lahir kamu, data ID kamu, serta foto ID dan selfie kamu.
Kami menyimpan catatan verifikasi identitas sampai 5 tahun setelah akun kamu ditutup, atau lebih lama jika diwajibkan oleh hukum.
Moo-lender tidak melihat dokumen ID atau data kontak kamu.
Kami tidak pernah meminta akses ke kontak, foto, atau pesan di HP kamu.

Pemeriksaan ID hanyalah satu langkah. Sebelum pinjaman pertama, Moodeng juga meminta bukti penghasilan dan video call singkat. Tidak semua orang disetujui.`
   },
   'managing-your-account-and-security-settings': {
      title: 'Mengelola akun dan pengaturan keamanan',
      lastUpdated: '25 Desember 2026',
      body: `Login Moodeng kamu membuka akun dan dompet kamu, jadi jaga baik-baik. Kamu bisa masuk dengan Facebook, nomor HP, atau email kamu. Kamu tidak perlu kata sandi.

Yang bisa kamu ubah
Buka layar Akun, lalu Pengaturan akun. Di sana kamu bisa mengubah foto profil dan nama tampilan, mengelola email, serta mengatur bahasa dan notifikasi.

Perlindungan tambahan
Di Pengaturan akun, buka bagian keamanan. Di sana kamu bisa menambahkan aplikasi autentikator, yang memberi satu langkah tambahan saat kamu masuk. Di banyak HP kamu juga bisa menambahkan passkey, sehingga kamu bisa masuk dengan wajah atau sidik jari. Keduanya opsional.

Jaga akun kamu tetap aman
- Ketik kode masuk kamu hanya di moodeng.app.
- Jangan pernah memberikan kode masuk atau kunci dompet kamu ke siapa pun.
- Jika kamu merasa orang lain masuk ke akun kamu, segera kirim email ke support@moodeng.app.

Untuk keluar, buka layar Akun dan ketuk Keluar.`
   }
};

const THAI_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'วิธีขอเงินกู้ครั้งแรก',
      lastUpdated: '25 ธ.ค. 2026',
      body: `เงินกู้ครั้งแรกของคุณมีห้าขั้นตอน: สมัคร ตอบคำถามสั้น ๆ เข้าร่วมวิดีโอคอล ส่งคำขอ แล้วรับเงินและชำระคืน ไม่ใช่ทุกคนจะได้รับการอนุมัติ และไม่ได้เงินในทันที

สิ่งที่คุณต้องมี
- งานที่ทำอยู่หรือรายได้สม่ำเสมอ
- บัญชี Facebook
- บัตรประจำตัวที่ยังไม่หมดอายุ
- โทรศัพท์ที่มีกล้อง
- หลักฐานรายได้ เช่น สลิปเงินเดือน และประวัติ 30 วันล่าสุดของบัญชี GCash, Maya หรือธนาคารที่ค่าจ้างของคุณเข้า

ขั้นตอนที่ 1: สมัคร
ใช้ Facebook เบอร์มือถือ หรืออีเมลของคุณ ไม่ต้องใช้รหัสผ่าน

ขั้นตอนที่ 2: ตอบคำถามสั้น ๆ
ดูวิดีโอสั้นสามคลิป และบอกเราเกี่ยวกับงานของคุณ แอปจะขอหลักฐานรายได้ด้วย และบอกว่าต้องส่งเอกสารอะไรบ้าง

ขั้นตอนที่ 3: เข้าร่วมวิดีโอคอล
คุณเลือกเวลาเอง คุณจะได้คุยกับทีมงานตัวจริงของเราประมาณ 15 นาที เตรียมบัตรของคุณให้พร้อม

ขั้นตอนที่ 4: ส่งคำขอ
หากทีมงานอนุมัติ ให้แตะ "ขอเงินกู้" เลือกจำนวนเงินไม่เกินวงเงินของคุณ เลือกวันที่จะชำระคืน วันไหนก็ได้ในอีก 7 ถึง 40 วัน แล้วเขียนเหตุผลให้ชัดเจน
คุณจะเห็นยอดเต็มที่ต้องชำระคืนก่อนส่งคำขอ ตัวอย่าง: ยืม $15 ชำระคืน $16.50
แอปจะตรวจบัตรของคุณหนึ่งครั้งด้วย โดยคุณถ่ายรูปบัตรและเซลฟี่

ขั้นตอนที่ 5: รับเงิน แล้วชำระคืน
ต้องมีคนปล่อยกู้ให้คำขอของคุณ หากไม่มีใครปล่อยกู้ก่อนคำขอหมดอายุ คุณไม่ต้องชำระอะไร
หากมีคนปล่อยกู้ เงินจะเข้ากระเป๋าเงิน Moodeng ของคุณเป็น USDC ซึ่งเป็นดอลลาร์ดิจิทัล คุณไม่ต้องตั้งค่าแอปกระเป๋าเงินอื่น แลก USDC เป็นเงินเปโซ แล้วชำระคืนเงินกู้ภายในวันที่กำหนด
การชำระล่าช้าเป็นเรื่องใหญ่ เพราะจะอยู่ในประวัติของคุณและอาจทำให้คุณไม่ได้เงินกู้ครั้งต่อไป หากเห็นว่าอาจมีปัญหา โปรดส่งข้อความหา Moodeng ก่อนวันครบกำหนด`
   },
   'understanding-your-trust-score': {
      title: 'ทำความเข้าใจแต้ม Pandesal ของคุณ',
      lastUpdated: '25 ธ.ค. 2026',
      body: `แต้ม Pandesal คือแต้มของ Moodeng สำหรับการชำระตรงเวลา คุณจะได้แต้มเมื่อชำระคืนเงินกู้เต็มจำนวนภายในวันครบกำหนด

การชำระบางส่วนหรือชำระล่าช้าจะไม่ได้แต้ม

แต้มของคุณจะอยู่ในบัญชี Moodeng ของคุณ แต้มไม่ได้รับประกันว่าคำขอครั้งต่อไปจะได้รับการปล่อยกู้ Pandesal ได้จากการชำระคืนตรงเวลาเท่านั้น ใช้จ่ายไม่ได้และซื้อไม่ได้`
   },
   'how-credit-levels-work': {
      title: 'ระดับเครดิตทำงานอย่างไร',
      lastUpdated: '25 ธ.ค. 2026',
      body: `ระดับเครดิตกำหนดว่าคุณยืมได้มากเท่าใดในแต่ละครั้ง

วงเงินแรกของคุณเป็นวงเงินเล็ก ๆ เมื่อชำระคืนเงินกู้เต็มวงเงินตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้น แดชบอร์ดของคุณจะแสดงวงเงินของคุณเสมอ

ยืมเฉพาะเท่าที่จำเป็นและชำระคืนได้ตรงเวลา`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan กับ Credit-Building Loan',
      lastUpdated: '25 ธ.ค. 2026',
      body: `Moodeng Credit มีเงินกู้สองประเภท:

Trust-Building Loan คือเงินกู้ขนาดเล็กที่ต่ำกว่าวงเงินปัจจุบันของคุณ การชำระตรงเวลาดีต่อประวัติของคุณ แต่ไม่ได้เพิ่มวงเงิน

Credit-Building Loan คือเงินกู้เต็มวงเงิน เมื่อชำระคืนตรงเวลา วงเงินของคุณน่าจะเพิ่มขึ้น

เงินกู้ทั้งสองประเภทจะอยู่ในประวัติ Moodeng ของคุณ ซึ่งแสดงว่าคุณชำระตรงเวลาหรือล่าช้า อย่ายืมเต็มวงเงินเพียงเพื่อให้ได้วงเงินที่สูงขึ้น ยืมเท่าที่จำเป็นและชำระคืนได้ตรงเวลา`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'การชำระคืนส่งผลต่อแต้ม Pandesal อย่างไร',
      lastUpdated: '25 ธ.ค. 2026',
      body: `คุณจะได้แต้ม Pandesal เมื่อชำระคืนเงินกู้เต็มจำนวนภายในวันครบกำหนด การชำระบางส่วนหรือชำระล่าช้าจะไม่ได้แต้ม

ชำระเต็มจำนวนและตรงเวลา
คุณได้แต้ม และประวัติของคุณจะแสดงว่าเงินกู้ก้อนนี้ชำระตรงเวลา

ชำระบางส่วน
การชำระบางส่วนช่วยลดยอดที่คุณยังค้างชำระ แต่จะนับว่าตรงเวลาก็ต่อเมื่อชำระเงินกู้ทั้งก้อนภายในวันครบกำหนด

ชำระล่าช้า
การชำระล่าช้าเป็นเรื่องใหญ่ คุณจะไม่ได้แต้ม การชำระล่าช้าจะอยู่ในประวัติของคุณ และผู้ให้กู้ในอนาคตจะเห็นได้ ซึ่งอาจทำให้คุณไม่ได้เงินกู้ครั้งต่อไป หากคุณล่าช้าไปแล้ว การชำระก็ยังดีต่อประวัติของคุณมากกว่าการปล่อยเงินกู้ค้างไว้

ไม่ได้ชำระ
เงินกู้ที่ไม่ได้ชำระจะอยู่ในประวัติ Moodeng ของคุณ และคุณจะขอเงินกู้ใหม่ไม่ได้

หากเห็นว่าอาจมีปัญหา โปรดส่งข้อความหา Moodeng ก่อนวันครบกำหนด`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'ประโยชน์ของการชำระคืนตรงเวลา',
      lastUpdated: '25 ธ.ค. 2026',
      body: `เมื่อคุณชำระคืนเงินกู้เต็มจำนวนภายในวันครบกำหนด ประวัติเครดิต Moodeng ของคุณจะบันทึกว่าชำระตรงเวลา และคุณจะได้แต้ม Pandesal

สิ่งที่คุณได้รับ
- ตราประทับในประวัติเครดิตของคุณ พร้อมวันที่คุณชำระ
- ประวัติที่ผู้ให้กู้ในอนาคตเห็นได้ ซึ่งแสดงทั้งเงินกู้ที่คุณชำระตรงเวลาและเงินกู้ที่คุณชำระล่าช้า
- แต้ม Pandesal ในบัญชี Moodeng ของคุณ
- หลังชำระคืนเงินกู้เต็มวงเงิน วงเงินของคุณน่าจะเพิ่มขึ้น แดชบอร์ดของคุณจะแสดงวงเงินของคุณ

ประวัติเครดิตของคุณคืออะไร
คือประวัติที่ Moodeng จัดทำเอง ไม่ใช่คะแนนเครดิต และ Moodeng ไม่ได้รายงานข้อมูลไปยังบริษัทข้อมูลเครดิต
หลังจากชำระคืนครั้งแรกและตรวจบัตรแล้ว คุณแชร์ประวัติด้วยลิงก์ได้ คุณเลือกเองว่าใครจะได้รับลิงก์ และปิดลิงก์ได้ หน้านี้ไม่แสดงจำนวนเงินที่คุณยืม รายได้ หรือเอกสารของคุณ แต่จะแสดงการชำระล่าช้าด้วย

การชำระตรงเวลาไม่ได้รับประกันว่าคำขอครั้งต่อไปของคุณจะได้รับการปล่อยกู้ ยังต้องมีคนเลือกคำขอนั้น`
   },
   'repaying-your-loan': {
      title: 'วิธีชำระคืนเงินกู้',
      lastUpdated: '25 ธ.ค. 2026',
      body: `การชำระคืนเงินกู้มีสองส่วน ส่วนแรก USDC (ดอลลาร์ดิจิทัล) ต้องเข้ากระเป๋าเงิน Moodeng ของคุณเองก่อน จากนั้นคุณจึงใช้ USDC นั้นชำระเงินกู้ในหน้าจอชำระคืน

ขั้นตอนที่ 1: เปิดหน้าจอชำระคืน
หน้าจอนี้แสดงยอดที่ยังต้องชำระและวันครบกำหนดของคุณ ระบบกรอกยอดเต็มให้แล้ว แตะ "ชำระน้อยกว่านี้" หากตอนนี้คุณต้องการชำระเพียงบางส่วน

ขั้นตอนที่ 2: ซื้อ USDC ด้วยเงินเปโซ
เลือก GCash (GCrypto) หรือ PDAX แอปจะแสดงให้เห็นว่าต้องแตะตรงไหนทีละขั้น
- GCrypto อยู่ในแอป GCash คุณต้องมีบัญชี GCash ที่ยืนยันตัวตนครบแล้ว เติมเงินเปโซ แล้วแตะ Trade, Buy และ USDC (Base) ซื้อเท่ากับจำนวนที่คุณต้องการชำระบวก 0.01 USDC สำหรับค่าส่ง และต้องไม่น้อยกว่า 1.01 USDC หาก GCrypto แสดงค่าส่งเป็นจำนวนอื่น ให้บวกจำนวนนั้นแทน
- PDAX เป็นแอปแยกต่างหาก ใส่เงินเปโซ แล้วซื้อ USDCBASE พิมพ์จำนวนเงินเปโซที่ Moodeng แสดงให้คุณ ไม่ใช่จำนวน USDC บัญชี PDAX ใหม่อาจใช้เวลาหนึ่งวันหรือนานกว่านั้นกว่าจะได้รับอนุมัติ จึงควรเปิดบัญชีแต่เนิ่น ๆ

ขั้นตอนที่ 3: ส่ง USDC ไปยังที่อยู่ Moodeng ของคุณเอง
คัดลอกที่อยู่ของคุณจากหน้าจอชำระคืน แล้ววางใน GCrypto หรือ PDAX เหรียญต้องเป็น USDC (Base) หรือ USDCBASE อย่าส่งให้คนที่ให้ที่อยู่กับคุณในแชทเด็ดขาด

ขั้นตอนที่ 4: กลับไปชำระให้เสร็จ
USDC อาจใช้เวลาถึง 30 นาทีกว่าจะเข้า เปิดหน้าจอชำระคืนอีกครั้ง หากเห็นปุ่ม "ชำระ" ให้แตะปุ่มนั้น จะถือว่าเสร็จก็ต่อเมื่อแอปแสดงว่าชำระเงินกู้ของคุณแล้วเท่านั้น หากคุณชำระเพียงบางส่วน ให้ตรวจสอบว่ายอดที่เหลือลดลงแล้ว

คุณชำระก่อนกำหนด แบ่งชำระ หรือชำระครั้งเดียวทั้งหมดก็ได้ Moodeng ไม่คิดค่าธรรมเนียมในการชำระคืน แต่แอปภายนอกอาจคิดค่าธรรมเนียมของตัวเอง

เริ่มล่วงหน้าสักสองสามวันก่อนวันครบกำหนด การชำระล่าช้าเป็นเรื่องใหญ่ เพราะจะอยู่ในประวัติของคุณและอาจทำให้คุณไม่ได้เงินกู้ครั้งต่อไป หากคุณชำระตรงเวลาไม่ได้ โปรดส่งข้อความหา Moodeng ก่อนถึงวันนั้น

ใช้เครือข่าย Base ทุกครั้ง USDC ที่ส่งผ่านเครือข่ายอื่นอาจติดค้างหรือสูญหายได้`
   },
   'adding-funds-to-your-wallet': {
      title: 'วิธีเติม USDC เข้ากระเป๋าเงิน',
      lastUpdated: '25 ธ.ค. 2026',
      body: `กระเป๋าเงิน Moodeng ของคุณเก็บ USDC ซึ่งเป็นดอลลาร์ดิจิทัล บนเครือข่าย Base หากต้องการเติม ให้ซื้อ USDC ด้วยเงินเปโซใน GCrypto (อยู่ในแอป GCash) หรือ PDAX แล้วส่งไปยังที่อยู่ Moodeng ของคุณเอง

หากคุณมีเงินกู้ที่ต้องชำระ
เริ่มที่หน้าจอชำระคืน ซึ่งจะให้ที่อยู่ Moodeng ของคุณเองและแสดงให้เห็นว่าต้องแตะตรงไหนทีละขั้น การเติม USDC เข้ากระเป๋าเงินกับการชำระเงินกู้เป็นคนละเรื่องกัน เมื่อ USDC เข้าแล้ว ให้กลับไปที่หน้าจอชำระคืน หากเห็นปุ่ม "ชำระ" ให้แตะปุ่มนั้น จะถือว่าเสร็จก็ต่อเมื่อแอปแสดงว่าชำระเงินกู้ของคุณแล้วเท่านั้น

GCrypto (GCash)
1. เปิด GCrypto ในแอป GCash แล้วเติมเงินเปโซ คุณต้องมีบัญชี GCash ที่ยืนยันตัวตนครบแล้ว
2. แตะ Trade แล้ว Buy แล้ว USDC (Base) ซื้อเท่ากับจำนวนที่คุณต้องใช้บวก 0.01 USDC สำหรับค่าส่ง และต้องไม่น้อยกว่า 1.01 USDC หาก GCrypto แสดงค่าส่งเป็นจำนวนอื่น ให้บวกจำนวนนั้นแทน
3. แตะ Send แล้ววางที่อยู่ Moodeng ของคุณเอง ตรวจสอบว่าเหรียญเป็น USDC (Base) ก่อนส่ง

PDAX
1. ใส่เงินเปโซเข้าบัญชี PDAX ของคุณ
2. เปิด Markets แล้วซื้อ USDCBASE พิมพ์จำนวนเป็นเงินเปโซ
3. เปิด Portfolio แตะ Send เลือก USDCBASE แล้ววางที่อยู่ Moodeng ของคุณเอง

จากกระเป๋าเงินอื่น
หากคุณมี USDC ในกระเป๋าเงินอื่นอยู่แล้ว ให้ส่งไปยังที่อยู่ Moodeng ของคุณเองบนเครือข่าย Base

สำหรับ Moo-lender
แตะ "เติมเงินเข้ากระเป๋า" บนกระดานคำขอเพื่อดูตัวเลือกของคุณ

ใช้เครือข่าย Base ทุกครั้ง USDC ที่ส่งผ่านเครือข่ายอื่นอาจติดค้างหรือสูญหายได้ อย่าส่งให้คนที่ให้ที่อยู่กับคุณในแชทเด็ดขาด`
   },
   'withdrawing-to-your-bank': {
      title: 'การถอนเงินเข้าบัญชีธนาคาร',
      lastUpdated: '25 ธ.ค. 2026',
      body: `เงินกู้ของคุณจะเข้ามาเป็น USDC ซึ่งเป็นดอลลาร์ดิจิทัล หากต้องการถอนเงิน ให้ส่งจาก Moodeng ไปยัง GCrypto (อยู่ในแอป GCash) หรือ PDAX แล้วขายที่นั่นเป็นเงินเปโซ GCrypto จ่ายเข้า GCash ของคุณ ส่วน PDAX จ่ายเข้า GCash, Maya หรือธนาคารได้

ใน Moodeng แตะ "ถอนเงิน" แล้วเลือก GCrypto หรือ PDAX แอปจะแสดงแต่ละขั้นตอนให้คุณ

GCrypto เข้า GCash ของคุณ
1. เปิด GCrypto ในแอป GCash คุณต้องมีบัญชี GCash ที่ยืนยันตัวตนครบแล้ว
2. แตะ USDC (Base) แล้ว Receive แล้วคัดลอกที่อยู่
3. กลับไปที่ Moodeng วางที่อยู่ ตรวจสอบ แล้วส่ง
4. เมื่อ USDC เข้า GCrypto แล้ว ให้แตะ Trade แล้ว Sell แล้ว USDC (Base)
5. ใต้ Peso Balance แตะ Withdraw เงินเปโซจะเข้ากระเป๋า GCash ของคุณ
ใช้เวลาประมาณ 5 นาที แต่อาจนานกว่านั้น

PDAX เข้า GCash, Maya หรือธนาคาร
1. ใน PDAX เปิด Portfolio แตะ Deposit เลือก USDCBASE แล้วคัดลอกที่อยู่
2. กลับไปที่ Moodeng วางที่อยู่ ตรวจสอบ แล้วส่ง
3. PDAX มักแลก USDC เป็นเงินเปโซให้คุณเอง หากยังเห็น USDCBASE ให้เปิด Markets เลือก USDCBASE/PHP แล้วแตะ Sell
4. เปิด Portfolio แตะ Cash out แล้วเลือก GCash, Maya หรือธนาคารของคุณ
ใช้เวลาประมาณ 30 นาที แต่อาจนานกว่านั้น บัญชี PDAX ใหม่อาจใช้เวลาหนึ่งวันหรือนานกว่านั้นกว่าจะได้รับอนุมัติ จึงควรเปิดบัญชีแต่เนิ่น ๆ

ค่าธรรมเนียม
Moodeng ไม่คิดค่าธรรมเนียมในการถอนเงิน แอปภายนอกอาจมีค่าธรรมเนียม อัตราแลกเปลี่ยน หรือจำนวนขั้นต่ำของตัวเอง โปรดอ่านหน้าจอของแอปนั้นก่อนยืนยัน

ก่อนส่ง
ตรวจสอบที่อยู่ทั้งหมด และตรวจสอบว่าเหรียญเป็น USDC (Base) หรือ USDCBASE การโอนย้อนกลับไม่ได้ USDC ที่ส่งผ่านเครือข่ายอื่นอาจติดค้างหรือสูญหายได้`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'การใช้ USDC บน Moodeng Credit',
      lastUpdated: '25 ธ.ค. 2026',
      body: `USDC คือดอลลาร์ดิจิทัล โดย 1 USDC ออกแบบให้มีค่าเท่ากับ 1 ดอลลาร์สหรัฐ เงินกู้ทั้งหมดบน Moodeng Credit ส่งและชำระคืนเป็น USDC

ยอดเงินกู้ของคุณ
คุณเห็นยอดเต็มที่ต้องชำระคืนก่อนส่งคำขอ ตัวอย่าง: ยืม $15 ชำระคืน $16.50 ยอดนี้ไม่เพิ่มขึ้นเอง การขอเวลาเพิ่มมีค่าใช้จ่ายเพิ่ม เฉพาะเมื่อคุณเลือกเองเท่านั้น และคุณจะเห็นค่าธรรมเนียมก่อน

การแลก USDC เป็นเงินเปโซและแลกกลับ
คุณขาย USDC เป็นเงินเปโซใน GCrypto (อยู่ในแอป GCash) หรือ PDAX แอปเหล่านี้กำหนดอัตราแลกเปลี่ยนและค่าธรรมเนียมเอง โปรดดูหน้าจอก่อนยืนยัน
หากต้องการชำระคืนเงินกู้ ให้ซื้อ USDC ด้วยเงินเปโซในแอปใดแอปหนึ่งนี้ แล้วส่งเข้ากระเป๋าเงิน Moodeng ของคุณเอง จากนั้นกลับไปที่หน้าจอชำระคืน หากเห็นปุ่ม "ชำระ" ให้แตะปุ่มนั้น จะถือว่าเสร็จก็ต่อเมื่อแอปแสดงว่าชำระเงินกู้ของคุณแล้วเท่านั้น

กระเป๋าเงินของคุณ
USDC ของคุณจะเข้า Instant Wallet ของ Moodeng หรือเข้า Base Account หากคุณเชื่อมต่อไว้ Instant Wallet สร้างจากการเข้าสู่ระบบ Moodeng ของคุณ จึงไม่ต้องดาวน์โหลดแอปอื่น Moodeng ออกค่าธรรมเนียมเครือข่ายให้เมื่อคุณส่ง USDC จาก Instant Wallet

ใช้เครือข่าย Base ทุกครั้ง ซึ่งเป็นเครือข่ายที่ใช้โอน USDC ของคุณ หากส่ง USDC ผ่านเครือข่ายอื่น อาจติดค้างหรือสูญหายได้

Moodeng ไม่ใช่ธนาคาร USDC ในกระเป๋าเงินของคุณไม่ใช่เงินฝากธนาคาร และไม่มีรัฐบาลใดคุ้มครอง`
   },
   'verification-and-why-its-required': {
      title: 'การยืนยันตัวตนและความปลอดภัย',
      lastUpdated: '25 ธ.ค. 2026',
      body: `ก่อนเงินกู้ครั้งแรก Moodeng จะตรวจบัตรของคุณหนึ่งครั้ง คุณถ่ายรูปบัตรและเซลฟี่ ซึ่งใช้เวลาไม่กี่นาที ขั้นตอนนี้ช่วยป้องกันไม่ให้มีบัญชีปลอมใน Moodeng

บัตรที่ใช้ได้ในฟิลิปปินส์
- PhilSys หรือ ePhilID
- UMID
- ใบขับขี่
- หนังสือเดินทาง
- บัตรผู้มีสิทธิเลือกตั้ง
- บัตรผู้สูงอายุ
หากคุณมีบัตรแบบอื่น ให้แตะ "ไม่มีบัตรของฉันในรายการ" ในแอปแล้วสอบถามเรา

วิธีตรวจบัตร
1. เปิด Moodeng ใน Chrome หรือ Safari เพราะเบราว์เซอร์ในแอป Facebook หรือ Messenger อาจทำให้การตรวจหยุดกลางคัน
2. ใช้บัตรที่ยังไม่หมดอายุ หาที่สว่างและไม่มีแสงสะท้อนบนบัตร
3. ถ่ายรูปให้เห็นบัตรทั้งใบและอ่านทุกตัวอักษรได้ชัด
4. ตอนถ่ายเซลฟี่ ให้ถอดหมวก แว่นตา และหน้ากากออก แล้วมองตรงไปที่กล้อง

บางครั้งต้องให้เจ้าหน้าที่ตรวจสอบเพิ่มเติม ปกติใช้เวลาไม่กี่ชั่วโมง และอาจใช้เวลาถึง 1 วันทำการ

เราทำอะไรกับข้อมูลบัตรของคุณ
ผู้ให้บริการยืนยันตัวตนของเราจะเก็บบัตรประจำตัวที่ออกโดยรัฐ เซลฟี่ และวิดีโอ liveness ซึ่งเป็นวิดีโอสั้นที่แสดงว่าคุณเป็นคนจริง Moodeng จะได้รับผลการตรวจ ชื่อ วันเกิด ข้อมูลบัตร รวมถึงรูปบัตรและเซลฟี่ของคุณ
เราเก็บข้อมูลการยืนยันตัวตนไว้สูงสุด 5 ปีหลังบัญชีของคุณปิด หรือนานกว่านั้นหากกฎหมายกำหนด
Moo-lender จะไม่เห็นเอกสารประจำตัวหรือข้อมูลติดต่อของคุณ
เราไม่เคยขอสิทธิ์เข้าถึงรายชื่อผู้ติดต่อ รูปภาพ หรือข้อความในโทรศัพท์ของคุณ

การตรวจบัตรเป็นเพียงขั้นตอนหนึ่ง ก่อนเงินกู้ครั้งแรก Moodeng จะขอหลักฐานรายได้และวิดีโอคอลสั้น ๆ ด้วย ไม่ใช่ทุกคนจะได้รับการอนุมัติ`
   },
   'managing-your-account-and-security-settings': {
      title: 'จัดการบัญชีและการตั้งค่าความปลอดภัย',
      lastUpdated: '25 ธ.ค. 2026',
      body: `การเข้าสู่ระบบ Moodeng ของคุณใช้เปิดทั้งบัญชีและกระเป๋าเงิน จึงควรดูแลให้ปลอดภัย คุณเข้าสู่ระบบด้วย Facebook เบอร์มือถือ หรืออีเมลได้ ไม่ต้องใช้รหัสผ่าน

สิ่งที่คุณเปลี่ยนได้
เปิดหน้า "บัญชี" แล้วไปที่ "การตั้งค่าบัญชี" ที่นั่นคุณเปลี่ยนรูปโปรไฟล์และชื่อที่แสดง จัดการอีเมล และตั้งค่าภาษากับการแจ้งเตือนได้

การป้องกันเพิ่มเติม
ใน "การตั้งค่าบัญชี" ให้เปิดส่วนความปลอดภัย คุณเพิ่มแอปยืนยันตัวตนได้ที่นั่น ซึ่งจะเพิ่มอีกหนึ่งขั้นตอนเมื่อคุณเข้าสู่ระบบ ในโทรศัพท์หลายรุ่น คุณยังเพิ่มพาสคีย์ได้ด้วย ซึ่งช่วยให้คุณเข้าสู่ระบบด้วยใบหน้าหรือลายนิ้วมือ ทั้งสองอย่างนี้ไม่บังคับ

ดูแลบัญชีของคุณให้ปลอดภัย
- กรอกรหัสเข้าสู่ระบบของคุณบน moodeng.app เท่านั้น
- อย่าให้รหัสเข้าสู่ระบบหรือคีย์กระเป๋าเงินของคุณกับใครเด็ดขาด
- หากคิดว่ามีคนอื่นเข้าบัญชีของคุณ โปรดส่งอีเมลถึง support@moodeng.app ทันที

หากต้องการออกจากระบบ ให้เปิดหน้า "บัญชี" แล้วแตะ "ออกจากระบบ"`
   }
};

const VIETNAMESE_GUIDES: Record<string, LocalizedGuideArticle> = {
   'how-to-request-your-first-loan': {
      title: 'Cách yêu cầu khoản vay đầu tiên',
      lastUpdated: '25 tháng 12, 2026',
      body: `Khoản vay đầu tiên của bạn gồm năm bước: đăng ký, trả lời vài câu hỏi, tham gia một cuộc gọi video, gửi yêu cầu, rồi nhận tiền và trả lại. Không phải ai cũng được duyệt, và việc này không diễn ra ngay lập tức.

Bạn cần có
- Một công việc hoặc thu nhập ổn định.
- Một tài khoản Facebook.
- Giấy tờ tùy thân còn hiệu lực.
- Một chiếc điện thoại có camera.
- Bằng chứng thu nhập, ví dụ phiếu lương, và lịch sử giao dịch 30 ngày gần nhất của tài khoản GCash, Maya hoặc ngân hàng mà bạn nhận lương.

Bước 1: Đăng ký
Dùng Facebook, số điện thoại hoặc email của bạn. Bạn không cần mật khẩu.

Bước 2: Trả lời vài câu hỏi
Xem ba video ngắn và kể cho chúng tôi về công việc của bạn. Ứng dụng cũng cần bằng chứng thu nhập và cho bạn biết phải gửi giấy tờ nào.

Bước 3: Tham gia cuộc gọi video
Bạn chọn giờ gọi. Bạn nói chuyện với một người thật trong đội ngũ của chúng tôi trong khoảng 15 phút. Hãy chuẩn bị sẵn giấy tờ tùy thân.

Bước 4: Gửi yêu cầu
Nếu đội ngũ duyệt cho bạn, hãy nhấn "Đăng ký vay". Chọn số tiền, tối đa bằng hạn mức của bạn. Chọn ngày bạn sẽ trả lại, bất kỳ ngày nào từ 7 đến 40 ngày sau. Rồi viết một lý do rõ ràng.
Bạn thấy toàn bộ số tiền phải trả lại trước khi gửi bất cứ thứ gì. Ví dụ: vay $15, trả lại $16.50.
Ứng dụng cũng kiểm tra giấy tờ tùy thân của bạn một lần. Bạn chụp ảnh giấy tờ tùy thân và chụp một ảnh selfie.

Bước 5: Nhận tiền, rồi trả lại
Phải có một người cấp vốn cho yêu cầu của bạn. Nếu không ai cấp vốn trước khi yêu cầu hết hạn, bạn không nợ gì cả.
Nếu yêu cầu được cấp vốn, tiền sẽ vào ví Moodeng của bạn dưới dạng USDC, một loại đô la kỹ thuật số. Bạn không cần cài thêm ứng dụng ví nào khác. Đổi USDC ra peso, rồi trả khoản vay chậm nhất vào ngày bạn đã chọn.
Trả trễ là chuyện nghiêm trọng. Việc này được lưu lại trong hồ sơ của bạn và có thể khiến bạn mất khoản vay tiếp theo. Nếu bạn thấy có thể gặp khó khăn, hãy nhắn cho Moodeng trước ngày đến hạn.`
   },
   'understanding-your-trust-score': {
      title: 'Hiểu về điểm Pandesal của bạn',
      lastUpdated: '25 tháng 12, 2026',
      body: `Điểm Pandesal là điểm của Moodeng dành cho việc trả đúng hạn. Bạn nhận điểm khi trả đủ khoản vay chậm nhất vào ngày đến hạn.

Trả một phần hoặc trả trễ thì không được điểm.

Điểm của bạn nằm trong tài khoản Moodeng của bạn. Điểm không đảm bảo yêu cầu tiếp theo của bạn sẽ được cấp vốn. Pandesal chỉ có được khi bạn trả đúng hạn. Pandesal không bao giờ bị tiêu đi và không thể mua.`
   },
   'how-credit-levels-work': {
      title: 'Hạng tín dụng hoạt động như thế nào',
      lastUpdated: '25 tháng 12, 2026',
      body: `Hạng tín dụng xác định số tiền tối đa bạn có thể vay mỗi lần.

Hạn mức đầu tiên của bạn nhỏ. Trả đúng hạn một khoản vay bằng toàn bộ hạn mức thì hạn mức của bạn nhiều khả năng sẽ tăng. Trang Tổng quan luôn hiển thị hạn mức của bạn.

Chỉ vay số tiền bạn cần và có thể trả lại đúng hạn.`
   },
   'trust-building-vs-credit-building-loans': {
      title: 'Trust-Building Loan và Credit-Building Loan',
      lastUpdated: '25 tháng 12, 2026',
      body: `Moodeng Credit có hai loại khoản vay:

Trust-Building Loan (khoản vay xây dựng niềm tin) là các khoản vay nhỏ hơn hạn mức hiện tại của bạn. Trả đúng hạn một khoản như vậy là tốt cho hồ sơ của bạn, nhưng không làm tăng hạn mức.

Credit-Building Loan (khoản vay xây dựng tín dụng) là khoản vay bằng toàn bộ hạn mức. Trả đúng hạn một khoản vay như vậy thì hạn mức của bạn nhiều khả năng sẽ tăng.

Cả hai loại đều được ghi vào hồ sơ Moodeng của bạn. Hồ sơ cho thấy bạn trả đúng hạn hay trả trễ. Đừng vay hết hạn mức chỉ để có hạn mức lớn hơn. Hãy vay số tiền bạn cần và có thể trả lại đúng hạn.`
   },
   'how-repayments-affect-your-trust-score': {
      title: 'Việc trả nợ ảnh hưởng đến điểm Pandesal như thế nào',
      lastUpdated: '25 tháng 12, 2026',
      body: `Bạn nhận điểm Pandesal khi trả đủ khoản vay chậm nhất vào ngày đến hạn. Trả một phần hoặc trả trễ thì không được điểm.

Trả đủ và đúng hạn
Bạn nhận điểm, và hồ sơ của bạn ghi khoản vay là đã trả đúng hạn.

Trả một phần
Trả một phần làm giảm số tiền bạn còn nợ. Để được tính là đúng hạn, toàn bộ khoản vay phải được trả chậm nhất vào ngày đến hạn.

Trả trễ
Trả trễ là chuyện nghiêm trọng. Bạn không được điểm nào, việc trả trễ được lưu lại trong hồ sơ, và những người cấp vốn sau này có thể thấy. Việc này có thể khiến bạn mất khoản vay tiếp theo. Nếu bạn đã trễ, trả nợ vẫn tốt cho hồ sơ của bạn hơn là không trả.

Không trả
Khoản vay chưa trả vẫn nằm trong hồ sơ Moodeng của bạn, và bạn không thể vay khoản mới.

Nếu bạn thấy có thể gặp khó khăn, hãy nhắn cho Moodeng trước ngày đến hạn.`
   },
   'what-happens-when-you-repay-a-loan-on-time': {
      title: 'Lợi ích của việc trả nợ đúng hạn',
      lastUpdated: '25 tháng 12, 2026',
      body: `Khi bạn trả đủ khoản vay chậm nhất vào ngày đến hạn, khoản đó được ghi vào hồ sơ tín dụng Moodeng của bạn là đã trả đúng hạn, và bạn nhận điểm Pandesal.

Bạn nhận được gì
- Một con dấu trên hồ sơ tín dụng, có ghi ngày bạn trả.
- Một hồ sơ mà những người cấp vốn sau này có thể xem. Hồ sơ cho thấy các khoản bạn trả đúng hạn và các khoản bạn trả trễ.
- Điểm Pandesal trong tài khoản Moodeng của bạn.
- Sau một khoản vay bằng toàn bộ hạn mức, hạn mức của bạn nhiều khả năng sẽ tăng. Trang Tổng quan hiển thị hạn mức của bạn.

Hồ sơ tín dụng của bạn là gì
Đó là hồ sơ của riêng Moodeng. Đó không phải là điểm tín dụng, và Moodeng không báo cáo cho trung tâm thông tin tín dụng.
Sau lần trả nợ đầu tiên và bước kiểm tra giấy tờ, bạn có thể chia sẻ hồ sơ bằng một đường link. Bạn chọn ai nhận link, và bạn có thể tắt link. Trang hồ sơ không hiển thị số tiền bạn đã vay, lương hay giấy tờ của bạn. Lần trả trễ cũng hiện trên trang đó.

Trả đúng hạn không đảm bảo yêu cầu tiếp theo của bạn sẽ được cấp vốn. Vẫn phải có một người chọn yêu cầu đó.`
   },
   'repaying-your-loan': {
      title: 'Các cách trả khoản vay',
      lastUpdated: '25 tháng 12, 2026',
      body: `Để trả khoản vay, cần xong hai việc. Trước hết, USDC (một loại đô la kỹ thuật số) phải vào ví Moodeng của chính bạn. Sau đó bạn dùng số USDC đó để trả khoản vay trên màn hình "Trả nợ".

Bước 1: Mở màn hình "Trả nợ"
Màn hình cho thấy bạn còn phải trả bao nhiêu và ngày đến hạn. Toàn bộ số tiền được điền sẵn cho bạn. Nhấn "Trả ít hơn" nếu bây giờ bạn chỉ muốn trả một phần.

Bước 2: Mua USDC bằng peso
Chọn GCash (GCrypto) hoặc PDAX. Ứng dụng hướng dẫn bạn từng bước.
- GCrypto nằm trong ứng dụng GCash. Bạn cần tài khoản GCash đã xác minh đầy đủ. Nạp peso, rồi nhấn Trade, Buy và USDC (Base). Mua số USDC bạn muốn trả, cộng thêm 0.01 USDC phí gửi, và không bao giờ dưới 1.01 USDC. Nếu GCrypto hiển thị phí gửi khác, hãy cộng phí đó thay cho 0.01 USDC.
- PDAX là một ứng dụng riêng. Nạp peso, rồi mua USDCBASE. Nhập số peso mà Moodeng hiển thị cho bạn, không phải số USDC. Tài khoản PDAX mới có thể mất một ngày hoặc hơn để được duyệt, nên hãy mở sớm.

Bước 3: Gửi USDC đến địa chỉ Moodeng của chính bạn
Sao chép địa chỉ của bạn từ màn hình "Trả nợ" và dán vào GCrypto hoặc PDAX. Đồng coin phải ghi là USDC (Base) hoặc USDCBASE. Đừng bao giờ gửi cho người đưa địa chỉ cho bạn trong tin nhắn.

Bước 4: Quay lại và hoàn tất
USDC có thể mất đến 30 phút để tới nơi. Mở lại màn hình "Trả nợ". Nếu bạn thấy nút "Trả", hãy nhấn vào. Chỉ khi ứng dụng cho thấy khoản vay của bạn đã được trả thì mới là xong. Nếu bạn chỉ trả một phần, hãy kiểm tra xem số tiền còn lại đã giảm chưa.

Bạn có thể trả sớm, trả từng phần hoặc trả hết một lần. Moodeng không thu thêm phí khi trả nợ, nhưng ứng dụng bên ngoài có thể thu phí riêng.

Hãy bắt đầu vài ngày trước ngày đến hạn. Trả trễ là chuyện nghiêm trọng. Việc này được lưu lại trong hồ sơ của bạn và có thể khiến bạn mất khoản vay tiếp theo. Nếu bạn không thể trả đúng hạn, hãy nhắn cho Moodeng trước ngày đó.

Luôn dùng mạng Base. USDC gửi qua mạng khác có thể bị kẹt hoặc bị mất.`
   },
   'adding-funds-to-your-wallet': {
      title: 'Các cách nạp USDC vào ví',
      lastUpdated: '25 tháng 12, 2026',
      body: `Ví Moodeng của bạn giữ USDC, một loại đô la kỹ thuật số, trên mạng Base. Để nạp thêm, hãy mua USDC bằng peso trong GCrypto (nằm trong ứng dụng GCash) hoặc PDAX, rồi gửi đến địa chỉ Moodeng của chính bạn.

Nếu bạn có khoản vay phải trả
Hãy bắt đầu từ màn hình "Trả nợ". Màn hình này cho bạn địa chỉ Moodeng của chính bạn và hướng dẫn bạn từng bước. Nạp USDC vào ví và trả khoản vay là hai việc riêng. Khi USDC tới nơi, hãy quay lại màn hình "Trả nợ". Nếu bạn thấy nút "Trả", hãy nhấn vào. Chỉ khi ứng dụng cho thấy khoản vay của bạn đã được trả thì mới là xong.

GCrypto (GCash)
1. Mở GCrypto trong ứng dụng GCash và nạp peso. Bạn cần tài khoản GCash đã xác minh đầy đủ.
2. Nhấn Trade, rồi Buy, rồi USDC (Base). Mua số USDC bạn cần, cộng thêm 0.01 USDC phí gửi, và không bao giờ dưới 1.01 USDC. Nếu GCrypto hiển thị phí gửi khác, hãy cộng phí đó thay cho 0.01 USDC.
3. Nhấn Send và dán địa chỉ Moodeng của chính bạn. Kiểm tra đồng coin ghi là USDC (Base) trước khi gửi.

PDAX
1. Nạp peso vào tài khoản PDAX của bạn.
2. Mở Markets và mua USDCBASE. Nhập số tiền bằng peso.
3. Mở Portfolio, nhấn Send, chọn USDCBASE và dán địa chỉ Moodeng của chính bạn.

Từ ví khác
Nếu bạn đã có USDC trong ví khác, hãy gửi đến địa chỉ Moodeng của chính bạn trên mạng Base.

Dành cho moo-lender
Nhấn "Nạp tiền vào ví" trên Bảng yêu cầu để xem các lựa chọn của bạn.

Luôn dùng mạng Base. USDC gửi qua mạng khác có thể bị kẹt hoặc bị mất. Đừng bao giờ gửi cho người đưa địa chỉ cho bạn trong tin nhắn.`
   },
   'withdrawing-to-your-bank': {
      title: 'Rút tiền về tài khoản ngân hàng',
      lastUpdated: '25 tháng 12, 2026',
      body: `Khoản vay của bạn đến dưới dạng USDC, một loại đô la kỹ thuật số. Để rút tiền, hãy gửi USDC từ Moodeng sang GCrypto (nằm trong ứng dụng GCash) hoặc PDAX, rồi bán lấy peso ở đó. GCrypto chuyển tiền vào GCash của bạn. PDAX có thể chuyển vào ngân hàng, GCash hoặc Maya.

Trong Moodeng, nhấn "Rút tiền" và chọn GCrypto hoặc PDAX. Ứng dụng hướng dẫn bạn từng bước.

GCrypto, về GCash của bạn
1. Mở GCrypto trong ứng dụng GCash. Bạn cần tài khoản GCash đã xác minh đầy đủ.
2. Nhấn USDC (Base), rồi Receive, và sao chép địa chỉ.
3. Quay lại Moodeng, dán địa chỉ, kiểm tra rồi gửi.
4. Khi USDC vào GCrypto, nhấn Trade, rồi Sell, rồi USDC (Base).
5. Ở mục Peso Balance, nhấn Withdraw. Số peso sẽ vào ví GCash của bạn.
Việc này mất khoảng 5 phút, nhưng có thể lâu hơn.

PDAX, về ngân hàng, GCash hoặc Maya
1. Trong PDAX, mở Portfolio, nhấn Deposit, chọn USDCBASE và sao chép địa chỉ.
2. Quay lại Moodeng, dán địa chỉ, kiểm tra rồi gửi.
3. PDAX thường tự đổi USDC ra peso cho bạn. Nếu bạn vẫn thấy USDCBASE, hãy mở Markets, chọn USDCBASE/PHP và nhấn Sell.
4. Mở Portfolio, nhấn Cash out và chọn ngân hàng, GCash hoặc Maya.
Việc này mất khoảng 30 phút, nhưng có thể lâu hơn. Tài khoản PDAX mới có thể mất một ngày hoặc hơn để được duyệt, nên hãy mở sớm.

Phí
Moodeng không thu thêm phí rút tiền. Ứng dụng bên ngoài có thể có phí, tỷ giá hoặc số tiền tối thiểu riêng, nên hãy đọc màn hình của họ trước khi xác nhận.

Trước khi gửi
Kiểm tra toàn bộ địa chỉ, và kiểm tra đồng coin ghi là USDC (Base) hoặc USDCBASE. Giao dịch đã gửi thì không thể lấy lại. USDC gửi qua mạng khác có thể bị kẹt hoặc bị mất.`
   },
   'using-usdc-on-moodeng-credit': {
      title: 'Dùng USDC trên Moodeng Credit',
      lastUpdated: '25 tháng 12, 2026',
      body: `USDC là một loại đô la kỹ thuật số. Một USDC được tạo ra để có giá bằng một đô la Mỹ. Tất cả khoản vay trên Moodeng Credit đều được gửi và trả lại bằng USDC.

Số tiền vay của bạn
Bạn thấy toàn bộ số tiền phải trả lại trước khi gửi yêu cầu. Ví dụ: vay $15, trả lại $16.50. Số tiền này không bao giờ tự tăng. Gia hạn thì mất thêm phí, và chỉ khi bạn tự chọn gia hạn. Bạn thấy phí trước khi chọn.

Đổi USDC ra peso và ngược lại
Bạn bán USDC lấy peso trong GCrypto (nằm trong ứng dụng GCash) hoặc PDAX. Họ tự đặt tỷ giá và phí, nên hãy xem kỹ màn hình trước khi xác nhận.
Để trả khoản vay, hãy mua USDC bằng peso trong một trong hai ứng dụng đó và gửi đến ví Moodeng của chính bạn. Rồi quay lại màn hình "Trả nợ". Nếu bạn thấy nút "Trả", hãy nhấn vào. Chỉ khi ứng dụng cho thấy khoản vay của bạn đã được trả thì mới là xong.

Ví của bạn
USDC của bạn sẽ vào Moodeng Instant Wallet, hoặc vào Base Account nếu bạn đã kết nối. Instant Wallet được tạo từ tài khoản đăng nhập Moodeng của bạn, nên không cần tải thêm ứng dụng nào. Khi bạn gửi USDC từ Instant Wallet, Moodeng trả phí mạng.

Luôn dùng mạng Base. Base là mạng mà USDC của bạn được chuyển qua. USDC gửi qua mạng khác có thể bị kẹt hoặc bị mất.

Moodeng không phải là ngân hàng. USDC trong ví của bạn không phải là tiền gửi ngân hàng, và không được chính phủ nào bảo hiểm.`
   },
   'verification-and-why-its-required': {
      title: 'Xác minh và bảo mật',
      lastUpdated: '25 tháng 12, 2026',
      body: `Trước khoản vay đầu tiên, Moodeng kiểm tra giấy tờ tùy thân của bạn một lần. Bạn chụp ảnh giấy tờ tùy thân và chụp một ảnh selfie, chỉ mất vài phút. Việc này giúp ngăn tài khoản giả vào Moodeng.

Giấy tờ dùng được ở Philippines
- PhilSys hoặc ePhilID
- UMID
- Bằng lái xe
- Hộ chiếu
- Thẻ cử tri
- Thẻ người cao tuổi
Nếu bạn có loại giấy tờ khác, hãy nhấn "Không thấy loại giấy tờ của tôi" trong ứng dụng và hỏi chúng tôi.

Cách làm bước kiểm tra
1. Mở Moodeng bằng Chrome hoặc Safari. Trình duyệt bên trong Facebook hoặc Messenger có thể làm bước kiểm tra bị dừng.
2. Dùng giấy tờ chưa hết hạn. Tìm chỗ sáng và không để giấy tờ bị lóa.
3. Chụp sao cho thấy toàn bộ giấy tờ và mọi chữ đều rõ.
4. Khi chụp selfie, hãy bỏ mũ, kính và khẩu trang. Nhìn thẳng vào camera.

Đôi khi cần một người xem lại bước kiểm tra của bạn. Việc này thường mất vài giờ và có thể mất tối đa 1 ngày làm việc.

Giấy tờ của bạn được xử lý thế nào
Đối tác xác minh danh tính của chúng tôi thu thập giấy tờ tùy thân do chính phủ cấp, một ảnh selfie và một video xác nhận người thật, tức là một video ngắn cho thấy bạn là người thật. Moodeng nhận kết quả, tên, ngày sinh, thông tin trên giấy tờ, cùng ảnh giấy tờ và ảnh selfie của bạn.
Chúng tôi giữ hồ sơ xác minh danh tính tối đa 5 năm sau khi tài khoản của bạn đóng, hoặc lâu hơn nếu pháp luật yêu cầu.
Moo-lender không thấy giấy tờ tùy thân hay thông tin liên hệ của bạn.
Chúng tôi không bao giờ xin quyền truy cập danh bạ, ảnh hay tin nhắn trên điện thoại của bạn.

Kiểm tra giấy tờ chỉ là một bước. Trước khoản vay đầu tiên, Moodeng còn cần bằng chứng thu nhập và một cuộc gọi video ngắn. Không phải ai cũng được duyệt.`
   },
   'managing-your-account-and-security-settings': {
      title: 'Quản lý tài khoản và cài đặt bảo mật',
      lastUpdated: '25 tháng 12, 2026',
      body: `Thông tin đăng nhập Moodeng mở cả tài khoản lẫn ví của bạn, nên hãy giữ cẩn thận. Bạn có thể đăng nhập bằng Facebook, số điện thoại hoặc email. Bạn không cần mật khẩu.

Bạn có thể thay đổi gì
Mở màn hình "Tài khoản", rồi vào "Cài đặt tài khoản". Ở đó bạn có thể đổi ảnh đại diện và tên hiển thị, quản lý email, cài đặt ngôn ngữ và thông báo.

Bảo vệ thêm
Trong "Cài đặt tài khoản", mở phần bảo mật. Bạn có thể thêm ứng dụng xác thực ở đó, tức là có thêm một bước khi đăng nhập. Trên nhiều điện thoại, bạn cũng có thể thêm passkey, giúp bạn đăng nhập bằng khuôn mặt hoặc vân tay. Cả hai đều không bắt buộc.

Giữ tài khoản an toàn
- Chỉ nhập mã đăng nhập trên moodeng.app.
- Đừng bao giờ đưa mã đăng nhập hoặc khóa ví cho bất kỳ ai.
- Nếu bạn nghĩ có người khác đã vào tài khoản của mình, hãy gửi email cho support@moodeng.app ngay.

Để đăng xuất, mở màn hình "Tài khoản" và nhấn "Đăng xuất".`
   }
};

/** The guides in their language. */
export function getGuidesForLocale(locale: string): GuideArticle[] {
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
 * The Filipino, Indonesian, Thai and Vietnamese lines are DRAFTS for the native check.
 */
export const PANDESAL_SPEND_GUIDE = {
   slug: 'understanding-your-trust-score',
   was: {
      en: 'Pandesal is only earned by paying on time. It is never spent and never bought.',
      fil: 'Nakukuha lang ang Pandesal sa pagbabayad on time. Hindi ito nagagastos at hindi nabibili.',
      id: 'Pandesal hanya didapat dengan membayar tepat waktu. Pandesal tidak pernah dibelanjakan dan tidak pernah dibeli.',
      th: 'Pandesal ได้จากการชำระคืนตรงเวลาเท่านั้น ใช้จ่ายไม่ได้และซื้อไม่ได้',
      vi: 'Pandesal chỉ có được khi bạn trả đúng hạn. Pandesal không bao giờ bị tiêu đi và không thể mua.'
   } as Record<string, string>,
   bakery: {
      en: 'Your Pandesal earned grows when you pay on time. It is never bought and never cash. You can trade Pandesal at the bakery: that uses your Pandesal to spend and never lowers your Pandesal earned.',
      fil: 'Lumalaki ang Pandesal earned mo kapag nagbayad ka on time. Hindi ito nabibili at hindi ito pera. Puwede mong i-trade ang Pandesal sa bakery: Pandesal to spend ang nagagamit doon at hindi nababawasan ang Pandesal earned mo.',
      id: 'Pandesal yang kamu dapat bertambah saat kamu membayar tepat waktu. Pandesal tidak bisa dibeli dan bukan uang tunai. Kamu bisa menukar Pandesal di toko roti: yang terpakai adalah Pandesal untuk dibelanjakan, dan Pandesal yang kamu dapat tidak pernah berkurang.',
      th: 'Pandesal ที่คุณได้รับจะเพิ่มขึ้นเมื่อคุณชำระคืนตรงเวลา Pandesal ซื้อไม่ได้และไม่ใช่เงินสด คุณแลก Pandesal ที่ร้านเบเกอรี่ได้: การแลกจะใช้ Pandesal สำหรับใช้จ่าย และไม่ทำให้ Pandesal ที่คุณได้รับลดลง',
      vi: 'Pandesal bạn nhận được tăng lên khi bạn trả đúng hạn. Pandesal không thể mua và không phải là tiền mặt. Bạn có thể đổi Pandesal ở tiệm bánh: việc đổi dùng Pandesal để tiêu và không bao giờ làm giảm Pandesal bạn nhận được.'
   } as Record<string, string>,
   kb: 'Pandesal is never bought and never cash. Your Pandesal earned (the number lenders see) grows when you pay on time. If the Pandesal bakery is open for someone, they also have Pandesal to spend: they can trade it at the bakery, and trading never lowers their Pandesal earned. If the bakery is not open for them, their Pandesal is not spent at all.'
};

/** The public (SEO) page's both-ways line: it cannot know the reader either. The translations are DRAFTS for the native check. */
export const PANDESAL_SPEND_PUBLIC: Record<string, string> = {
   en: PANDESAL_SPEND_GUIDE.kb,
   fil: 'Hindi nabibili ang Pandesal at hindi ito pera. Lumalaki ang Pandesal earned mo (ang nakikita ng mga lender) kapag nagbayad ka on time. Kung bukas ang Pandesal bakery para sa isang tao, may Pandesal to spend din siya: puwede niya itong i-trade sa bakery, at hindi nababawasan ng trade ang Pandesal earned niya. Kung hindi bukas ang bakery para sa kanya, hindi nagagastos ang Pandesal niya.',
   id: 'Pandesal tidak bisa dibeli dan bukan uang tunai. Pandesal yang kamu dapat (angka yang dilihat moo-lender) bertambah saat kamu membayar tepat waktu. Kalau toko roti Pandesal terbuka untuk seseorang, dia juga punya Pandesal untuk dibelanjakan: Pandesal itu bisa ditukar di toko roti, dan penukaran tidak pernah mengurangi Pandesal yang dia dapat. Kalau toko roti tidak terbuka untuknya, Pandesal-nya sama sekali tidak dibelanjakan.',
   th: 'Pandesal ซื้อไม่ได้และไม่ใช่เงินสด Pandesal ที่คุณได้รับ (ตัวเลขที่ Moo-lender เห็น) จะเพิ่มขึ้นเมื่อคุณชำระคืนตรงเวลา หากร้านเบเกอรี่ Pandesal เปิดให้ใคร คนนั้นจะมี Pandesal สำหรับใช้จ่ายด้วย โดยนำไปแลกที่ร้านเบเกอรี่ได้ และการแลกไม่ทำให้ Pandesal ที่ได้รับลดลง หากร้านเบเกอรี่ไม่ได้เปิดให้ Pandesal ของคนนั้นจะไม่ถูกใช้เลย',
   vi: 'Pandesal không thể mua và không phải là tiền mặt. Pandesal bạn nhận được (con số moo-lender nhìn thấy) tăng lên khi bạn trả đúng hạn. Nếu tiệm bánh Pandesal mở cho ai đó, người đó cũng có Pandesal để tiêu: họ có thể đổi ở tiệm bánh, và việc đổi không bao giờ làm giảm Pandesal họ nhận được. Nếu tiệm bánh không mở cho họ, Pandesal của họ hoàn toàn không bị tiêu.'
};

/** The public guide page's body: the "never spent" line becomes the both-ways line (other guides unchanged). Pure. */
export const guideBodyPublic = (guide: GuideArticle, locale: string): string => {
   if (guide.slug !== PANDESAL_SPEND_GUIDE.slug) return guide.body;
   const lang = PANDESAL_SPEND_GUIDE.was[locale] ? locale : 'en';
   const was = PANDESAL_SPEND_GUIDE.was[lang];
   return guide.body.includes(was) ? guide.body.replace(was, PANDESAL_SPEND_PUBLIC[lang]) : guide.body;
};

/** The guide's body for a reader with the bakery on (unchanged for any other guide or language). Pure. */
export const guideBodyWithBakery = (guide: GuideArticle, locale: string): string => {
   if (guide.slug !== PANDESAL_SPEND_GUIDE.slug) return guide.body;
   const lang = PANDESAL_SPEND_GUIDE.was[locale] ? locale : 'en';
   const was = PANDESAL_SPEND_GUIDE.was[lang];
   return guide.body.includes(was) ? guide.body.replace(was, PANDESAL_SPEND_GUIDE.bakery[lang]) : guide.body;
};

export function getGuideForLocale(slug: string | undefined, locale: string): GuideArticle | undefined {
   return getGuidesForLocale(locale).find((guide) => guide.slug === slug);
}
