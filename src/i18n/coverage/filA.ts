// Filipino translations for on-screen English copy that has no entry in screenTranslations.ts,
// keyed by the exact English text. Loaded on demand by LocalizationDomBridge (see ./index.ts).
export const filipinoCoverageA: Record<string, string> = {
   // src/app/account-restricted/page.tsx
   'Loading account support': 'Naglo-load ang account support',
   'Sign in to view account support': 'Mag-sign in para makita ang account support',
   'We could not confirm your account status.': 'Hindi namin ma-confirm ang status ng account mo.',
   'Your account is currently banned.': 'Naka-ban ang account mo sa ngayon.',
   'Your account is currently blocked.': 'Naka-block ang account mo sa ngayon.',
   'Your session is not active in this browser. Sign in again, or message Moodeng Credit support if you need help.':
      'Hindi active ang session mo sa browser na ito. Mag-sign in ulit, o i-message ang Moodeng Credit support kung kailangan mo ng tulong.',
   'We could not load the repayment details for this account. Message Moodeng Credit support so we can review it.':
      'Hindi namin ma-load ang repayment details ng account na ito. I-message ang Moodeng Credit support para ma-review namin ito.',
   'Borrowing is paused while this loan is overdue. You are still signed in, and you can repay now or message support for help.':
      'Naka-pause ang paghiram habang overdue na ang loan na ito. Naka-sign in ka pa rin, at puwede kang magbayad ngayon o i-message ang support para sa tulong.',
   'If you think this is a mistake, message Moodeng Credit support on Messenger. We can review your account from there.':
      'Kung sa tingin mo ay mali ito, i-message ang Moodeng Credit support sa Messenger. Mare-review namin ang account mo mula roon.',
   'Signing out...': 'Nagsa-sign out...',
   'Log out': 'Mag-log out',
   'Your loan is late': 'Late na ang loan mo',
   'Pay it to borrow again.': 'Bayaran ito para makahiram ulit.',
   'Late loan': 'Late na loan',
   'No USDC yet': 'Wala pang USDC',
   'Your Moodeng wallet is empty.': 'Walang laman ang Moodeng wallet mo.',
   '$8.00 in, $9.00 to go': '$8.00 na ang pumasok, $9.00 pa ang kulang',
   'Add the rest to pay your late loan.': 'Idagdag ang kulang para mabayaran ang late na loan mo.',
   '$8.00 of $17.00': '$8.00 sa $17.00',
   'Add $9.00 more': 'Magdagdag pa ng $9.00',
   'Your $20.00 is here': 'Nandito na ang $20.00 mo',
   'Pay your late loan to borrow again.': 'Bayaran ang late na loan mo para makahiram ulit.',
   'Pay $17.00 now': 'Bayaran ang $17.00 ngayon',
   'Account support': 'Suporta sa account',
   'Repay Now': 'Magbayad ngayon',
   'Message Support': 'I-message ang support',

   // src/app/auth-success/page.tsx
   'Open the latest Moodeng email.': 'Buksan ang pinakabagong email mula sa Moodeng.',
   'Sent to': 'Ipinadala sa',
   Tap: 'I-tap ang',
   'inside that email to finish setup.': 'sa loob ng email na iyon para matapos ang setup.',
   'Moodeng holding an envelope': 'Si Moodeng na may hawak na sobre',
   'Welcome to Moodeng': 'Welcome sa Moodeng',
   'Check your email': 'Tingnan ang email mo',
   'Email confirmed': 'Confirmed na ang email',
   'Confirm your email': 'I-confirm ang email mo',
   'Enter the 8-digit code from the latest Moodeng email to set a password for this account.':
      'Ilagay ang 8-digit code mula sa pinakabagong email ng Moodeng para makagawa ng password para sa account na ito.',
   'Enter reset code': 'Ilagay ang reset code',
   'Enter the code from your email': 'Ilagay ang code mula sa email mo',
   'If the email is hard to find, check spam or promotions and open the latest Moodeng email.':
      'Kung hindi mo makita ang email, tingnan ang spam o promotions at buksan ang pinakabagong email ng Moodeng.',

   // src/app/auth/confirm/page.tsx
   'We could not finish checking your email session. Please sign in again.':
      'Hindi namin natapos i-check ang email session mo. Mag-sign in ulit.',
   'This account can’t sign in': 'Hindi makakapag-sign in ang account na ito',
   'It has been suspended. If you think this is a mistake, email us and we’ll look into it.':
      'Na-suspend ito. Kung sa tingin mo ay mali ito, i-email kami at titingnan namin.',
   'Email support@moodeng.app': 'I-email ang support@moodeng.app',
   'Moodeng holding a lock': 'Si Moodeng na may hawak na kandado',
   'This link did not work': 'Hindi gumana ang link na ito',
   'Reset links can be opened only once and expire quickly. Request a fresh 8-digit code and enter it directly — no link needed.':
      'Isang beses lang puwedeng buksan ang reset link at mabilis itong mag-expire. Humingi ng bagong 8-digit code at ilagay ito nang direkta — hindi na kailangan ng link.',
   'Open the latest Moodeng email and enter the 8-digit code below to finish confirming your account.':
      'Buksan ang pinakabagong email mula sa Moodeng at ilagay ang 8-digit code sa ibaba para matapos ang pag-confirm ng account mo.',
   'Open the latest Moodeng email and try again, or sign in to request a new link.':
      'Buksan ang pinakabagong email mula sa Moodeng at subukan ulit, o mag-sign in para humingi ng bagong link.',
   'Request a new reset code': 'Humingi ng bagong reset code',

   // src/app/auth/telegram/callback/page.tsx
   'Missing Telegram auth data. Please try again.': 'Kulang ang Telegram auth data. Subukan ulit.',
   'Telegram login failed.': 'Hindi nagtagumpay ang Telegram login.',
   'Unexpected error during Telegram login.': 'May hindi inaasahang error habang nagla-login sa Telegram.',
   'Telegram login failed': 'Hindi nagtagumpay ang Telegram login',

   // src/app/auth/verify-code/page.tsx
   'Could not resend the code. Try again in a moment.': 'Hindi ma-resend ang code. Subukan ulit maya-maya.',
   'Enter the 8-digit code from the latest Moodeng email to finish setting up your account.':
      'Ilagay ang 8-digit code mula sa pinakabagong email ng Moodeng para matapos ang pag-set up ng account mo.',

   // src/app/data-deletion/page.tsx
   Overview: 'Overview',
   'Moodeng Credit ("Moodeng", "we", "our", or "us") lets you request deletion of the personal information associated with your account, including data obtained when you sign in with a third-party provider such as Facebook, Google, LINE, or Telegram.':
      'Sa Moodeng Credit ("Moodeng", "kami", o "namin"), puwede kang mag-request na burahin ang personal information na naka-link sa account mo, kasama ang data na nakuha noong nag-sign in ka gamit ang third-party provider gaya ng Facebook, Google, LINE, o Telegram.',
   'This page explains how to submit a deletion request and what to expect after you do.':
      'Ipinapaliwanag ng page na ito kung paano mag-submit ng deletion request at kung ano ang aasahan pagkatapos.',
   'How to request deletion': 'Paano mag-request ng pagbura',
   'from the email address on your account, with the subject line': 'mula sa email address ng account mo, gamit ang subject line na',
   '. To help us locate your records, please include:': '. Para mas madali naming mahanap ang records mo, isama ang:',
   'The email address or wallet address associated with your account': 'Ang email address o wallet address na naka-link sa account mo',
   'The login method you used (Facebook, Google, LINE, Telegram, or email)':
      'Ang login method na ginamit mo (Facebook, Google, LINE, Telegram, o email)',
   'Confirmation that you want your personal data deleted': 'Kumpirmasyon na gusto mong burahin ang personal data mo',
   'We will confirm receipt and verify your identity before processing the request.':
      'Kukumpirmahin namin na natanggap namin ang request at ive-verify ang identity mo bago namin ito i-process.',
   'What gets deleted': 'Ano ang buburahin',
   'We delete the personal information we hold about you, including your profile, contact details, and the identifiers received from your login provider. We aim to complete verified requests within 30 days.':
      'Binubura namin ang personal information mo na hawak namin, kasama ang profile mo, contact details, at ang identifiers na natanggap mula sa login provider mo. Sinisikap naming matapos ang mga verified na request sa loob ng 30 araw.',
   'What we may retain': 'Ano ang puwede naming itabi',
   'Some information may be retained where we are legally required or permitted to keep it — for example, to comply with financial, anti-fraud, anti-money-laundering, tax, or recordkeeping obligations, or to resolve disputes and enforce agreements.':
      'Puwedeng itabi ang ilang impormasyon kung kinakailangan o pinapayagan kami ng batas na panatilihin ito — halimbawa, para sumunod sa financial, anti-fraud, anti-money-laundering, tax, o recordkeeping obligations, o para ayusin ang mga dispute at ipatupad ang mga kasunduan.',
   'In addition, certain repayment history, trust metrics, and transaction records may have been recorded on public blockchain networks. Blockchain records are publicly visible and generally cannot be modified or deleted after publication.':
      'Bukod dito, puwedeng naitala na sa public blockchain networks ang ilang repayment history, trust metrics, at transaction records. Nakikita ng publiko ang blockchain records at kadalasang hindi na ito mababago o mabubura kapag na-publish na.',
   'Data deletion and privacy requests:': 'Mga request para sa data deletion at privacy:',
   'General support:': 'Para sa ibang tulong:',
   'Data Deletion Instructions | Moodeng Credit': 'Paano Mag-request ng Data Deletion | Moodeng Credit',
   'How to request deletion of the personal data tied to your Moodeng Credit account, what gets deleted, and what we may retain for legal reasons.':
      'Paano mag-request na burahin ang personal data na naka-link sa Moodeng Credit account mo, ano ang buburahin, at ano ang puwede naming itabi dahil sa legal na dahilan.',
   '← Back to Moodeng Credit': '← Bumalik sa Moodeng Credit',
   'Data Deletion Instructions': 'Paano Mag-request ng Data Deletion',
   'The short version: email': 'Sa madaling salita: i-email ang',
   "and we'll delete the personal data tied to your account, subject to legal retention requirements.":
      'at buburahin namin ang personal data na naka-link sa account mo, maliban sa kailangang itabi ayon sa batas.',
   'Last updated: June 2026': 'Huling na-update: Hunyo 2026',
   'Looking for our Privacy Policy?': 'Hinahanap mo ba ang Privacy Policy namin?',
   'View Privacy Policy →': 'Tingnan ang Privacy Policy →',

   // src/app/forgot-password/page.tsx
   'Could not send a reset code. Try again in a moment.': 'Hindi maipadala ang reset code. Subukan ulit maya-maya.',
   'If an account exists for that email, an 8-digit code is on its way. Enter it below to continue.':
      'Kung may account na naka-link sa email na iyan, papunta na ang 8-digit code. Ilagay ito sa ibaba para magpatuloy.',
   'That code is invalid or expired. Check the latest email or request a new code.':
      'Invalid o expired na ang code na iyan. Tingnan ang pinakabagong email o humingi ng bagong code.',
   'Could not verify that code. Try again in a moment.': 'Hindi ma-verify ang code na iyan. Subukan ulit maya-maya.',
   'A new code is on its way. Use the latest email from Moodeng.':
      'Papunta na ang bagong code. Gamitin ang pinakabagong email mula sa Moodeng.',
   'Back to email entry': 'Bumalik sa paglagay ng email',
   'Enter your email and Moodeng will send an 8-digit code to reset your password.':
      'Ilagay ang email mo at magpapadala ang Moodeng ng 8-digit code para ma-reset ang password mo.',
   'Verifying...': 'Vine-verify...',
   'Verify code': 'I-verify ang code',
   'Send reset code': 'Ipadala ang reset code',

   // src/app/lender/request-board/page.tsx
   'Moo-lender Request Board': 'Request Board ng Moo-lender',

   // src/app/mfa-challenge/page.tsx
   'Enter the 6-digit code from your authenticator app': 'Ilagay ang 6-digit code mula sa authenticator app mo',
   'That code did not work. Try again.': 'Hindi gumana ang code na iyan. Subukan ulit.',
   "Verify it's you": 'I-verify na ikaw ito',
   'Enter the code from your authenticator app to finish signing in.':
      'Ilagay ang code mula sa authenticator app mo para matapos ang pag-sign in.',
   'Lost access to your authenticator app? Contact support': 'Hindi mo na ma-access ang authenticator app mo? Kontakin ang support',
   'Not you? Sign out': 'Hindi ikaw? Mag-sign out',

   // src/app/reset-password/page.tsx
   'Could not open this reset link. Request a new one.': 'Hindi mabuksan ang reset link na ito. Humingi ng bago.',
   'Use at least 8 characters for your new password.': 'Gumamit ng hindi bababa sa 8 character para sa bagong password mo.',
   'Password updated': 'Na-update ang password',
   'Your account is secure now.': 'Secure na ang account mo.',
   'Password updated. Taking you to your dashboard now.': 'Na-update na ang password. Dadalhin ka na namin sa Dashboard mo.',
   'Hide passwords': 'Itago ang mga password',
   'Show passwords': 'Ipakita ang mga password',
   'Reset links can only be used once and expire quickly. Tap below to send yourself a fresh link, then open the newest Moodeng email.':
      'Isang beses lang magagamit ang reset link at mabilis itong mag-expire. I-tap sa ibaba para makapagpadala ng bagong link, tapos buksan ang pinakabagong email ng Moodeng.',
   'This reset link is ready. Enter matching passwords to continue.':
      'Handa na ang reset link na ito. Ilagay nang pareho ang password sa dalawang field para magpatuloy.',
   'Use at least 8 characters.': 'Gumamit ng hindi bababa sa 8 character.',
   'Updating…': 'Nag-a-update…',

   // src/app/simple/page.tsx
   'Simple Page - CSS and Navigation working!': 'Simple Page - gumagana ang CSS at Navigation!',

   // src/app/team/page.tsx
   'Member of Technical Team': 'Miyembro ng Technical Team',
   'Working on Partnerships': 'Humahawak ng partnerships',
   'Working on Building Community': 'Tumutulong bumuo ng komunidad',
   'Repeat founder and product builder working to help people build credit through practical systems that are clear, fair, and useful in real life.':
      'Ilang beses nang naging founder at product builder na tumutulong sa mga tao na bumuo ng credit gamit ang mga praktikal na sistemang malinaw, patas, at kapaki-pakinabang sa totoong buhay.',
   'Former Portfolio Manager': 'Dating Portfolio Manager',
   '2 Prior Startups': '2 naunang startup',
   'Leads growth and community storytelling for Moodeng Credit, turning borrower education, social content, and campaign feedback into clearer trust-building moments.':
      'Siya ang nangunguna sa growth at community storytelling ng Moodeng Credit, at ginagawang mas malinaw na trust-building moments ang borrower education, social content, at campaign feedback.',
   'Borrower Education': 'Edukasyon ng borrower',
   'Community Campaigns': 'Mga community campaign',
   'Backend engineer building scalable APIs, cloud systems, and product flows for Moodeng Credit.':
      'Backend engineer na bumubuo ng scalable APIs, cloud systems, at product flows para sa Moodeng Credit.',
   'Supports Moodeng Credit with partnerships, lender outreach, and growth channels, while also working at':
      'Tumutulong sa Moodeng Credit sa partnerships, lender outreach, at growth channels, habang nagtatrabaho rin sa',
   'helping teams connect with blockchain data infrastructure.':
      'kung saan tinutulungan niya ang mga team na kumonek sa blockchain data infrastructure.',
   'Builds stories and visual direction for Moodeng Credit, helping turn community ideas into growth narratives people can understand, share, and rally around.':
      'Bumubuo ng mga kuwento at visual direction para sa Moodeng Credit, at tumutulong gawing growth narratives ang mga ideya ng community — mga kuwentong madaling maintindihan, maibahagi, at suportahan ng mga tao.',
   'US Army Officer, Mercury Labs founder, and sports/Web3 operator advising Moodeng Credit on investor strategy, brand positioning, and disciplined growth.':
      'US Army Officer, founder ng Mercury Labs, at sports/Web3 operator na nagpapayo sa Moodeng Credit tungkol sa investor strategy, brand positioning, at disiplinadong growth.',
   Writer: 'Manunulat',
   'LinkedIn Profile': 'Profile sa LinkedIn',
   'Our Team | Moodeng Credit': 'Ang Aming Team | Moodeng Credit',
   'Meet the people building Moodeng Credit — co-founders George and Emma, the founding team, and advisors working on fair, portable credit.':
      'Kilalanin ang mga taong bumubuo ng Moodeng Credit — ang co-founders na sina George at Emma, ang founding team, at ang mga advisor na nagtatrabaho para sa patas at portable na credit.',
   'Building a portable trust layer for borrowers who deserve fair credit and moo-lenders who want transparent impact.':
      'Bumubuo ng portable trust layer para sa mga borrower na karapat-dapat sa patas na credit at sa mga moo-lender na gusto ng malinaw na impact.',
   'Additional team members': 'Iba pang miyembro ng team',
   Advisors: 'Mga advisor',

   // src/app/verify-world-id/page.tsx
   'Verify Your Identity': 'I-verify ang identity mo',
   'To keep Moodeng safe and prevent fake or duplicate accounts, borrowers complete a short one-time identity check.':
      'Para manatiling ligtas ang Moodeng at maiwasan ang peke o dobleng account, dumadaan ang mga borrower sa maikling identity check na isang beses lang gagawin.',
   'Quick national ID & selfie check — available in select countries.':
      'Mabilis na national ID at selfie check — available sa ilang bansa.',
   'Supported countries': 'Mga supported na bansa',
   'Not in a supported country?': 'Wala ka sa supported na bansa?',
   'For World App users — verified at an Orb or with a passport.': 'Para sa mga World App user — na-verify sa Orb o gamit ang passport.',

   // src/components/Footer.tsx
   'Moodeng Credit logo': 'Logo ng Moodeng Credit',
   'Social Link': 'Social link',

   // src/components/GuidedTourPreview.tsx
   'Want a quick tour?': 'Gusto mo ng quick tour?',
   "Pick a side and we'll walk you through it — no account needed.": 'Pumili ng side at gagabayan ka namin — hindi kailangan ng account.',
   'See how Moodeng works in under a minute. You can skip this and use everything normally.':
      'Tingnan kung paano gumagana ang Moodeng sa loob ng wala pang isang minuto. Puwede mo itong i-skip at gamitin ang lahat gaya ng dati.',
   'Skip for now': 'I-skip muna',
   'Start the tour': 'Simulan ang tour',
   'Take the tour': 'Mag-tour',
   Skip: 'I-skip',
   Back: 'Bumalik',
   Finished: 'Tapos na',

   // src/components/Header/MobileNav.tsx

   // src/components/InAppBrowserNotice.tsx
   'this app': 'app na ito',
   'Open in Chrome': 'Buksan sa Chrome',
   'Link copied ✓': 'Nakopya ang link ✓',
   'Copy link': 'Kopyahin ang link',
   'Open in your browser': 'Buksan sa browser mo',
   'Open Moodeng in your browser': 'Buksan ang Moodeng sa browser mo',
   "Google sign-in and wallet payments don't work inside": 'Hindi gumagana ang Google sign-in at wallet payments sa loob ng',
   "Your wallet doesn't work inside": 'Hindi gumagana ang wallet mo sa loob ng',
   '. Tap below to continue in Chrome.': '. I-tap sa ibaba para magpatuloy sa Chrome.',
   '. Tap': '. I-tap ang',
   'at the top, choose': 'sa itaas, piliin ang',
   ', or copy the link below.': ', o kopyahin ang link sa ibaba.',
   'Not now': 'Hindi muna',
   "Why isn't this working?": 'Bakit hindi ito gumagana?',
   Dismiss: 'Isara',

   // src/components/IouPointHistoryModal.tsx
   'IOU Point History': 'History ng IOU Points',
   'No IOU points yet. Fund loan requests to start earning.':
      'Wala ka pang IOU points. Pondohan ang mga loan request para magsimulang kumita.',
   From: 'Mula kay',

   // src/components/Loading.tsx
   'Loading Moodeng': 'Naglo-load ang Moodeng',

   // src/components/RepayInAppBrowserGate.tsx
   'Open Moodeng in your browser to repay': 'Buksan ang Moodeng sa browser mo para magbayad',
   'Finish repaying in your browser': 'Tapusin ang pagbabayad sa browser mo',
   "'s in-app browser can't open your wallet, so a repayment gets stuck here. Open this page in Chrome or Safari to pay — it only takes a few seconds.":
      ': hindi kayang buksan ng in-app browser nito ang wallet mo, kaya naiipit dito ang bayad. Buksan ang page na ito sa Chrome o Safari para magbayad — ilang segundo lang ito.',
   'Your repay link': 'Ang repay link mo',
   'Copied ✓': 'Nakopya ✓',
   Copy: 'Kopyahin',
   'Open in Safari': 'Buksan sa Safari',
   "If a button doesn't open your browser, tap": 'Kung hindi mabuksan ng button ang browser mo, i-tap ang',
   'at the top of': 'sa itaas ng',
   'and choose': 'at piliin ang',
   ', then paste the link.': ', tapos i-paste ang link.',
   'Still stuck? Message support': 'Naiipit pa rin? I-message ang support',

   // src/components/SocialContactRequiredNotifier.tsx
   'A message from the Moodeng team': 'Mensahe mula sa Moodeng team',
   "To request a loan, you'll first need to add a verified social media contact — like Facebook or WhatsApp — so we can reach you. Please contact us and we'll help you get set up.":
      'Para makapag-request ng loan, kailangan mo munang magdagdag ng verified na social media contact — gaya ng Facebook o WhatsApp — para ma-contact ka namin. Kontakin kami at tutulungan ka naming i-set up ito.',
   'Contact us': 'Kontakin kami',

   // src/components/ToastSystem/ToastDemo.tsx
   'Operation completed successfully!': 'Matagumpay na natapos!',
   Info: 'Impormasyon',
   'Here is some information.': 'Heto ang ilang impormasyon.',
   'Error!': 'Error!',
   'Something went wrong.': 'May nangyaring mali.',
   'Please check this.': 'Pakitingnan ito.',
   'Example error message': 'Halimbawang error message',
   'Basic Types': 'Mga basic type',
   Errors: 'Mga error',
   Controls: 'Mga control',
   'Clear All': 'I-clear lahat',

   // src/components/UserAvatar.tsx
   'Edit profile photo': 'I-edit ang profile photo',

   // src/components/UserNetwork.tsx
   'Guest User': 'Bisita',
   'View IOU point history': 'Tingnan ang history ng IOU points',

   // src/components/UserPay.tsx
   'Unknown error': 'Hindi kilalang error',
   'Loan Repayment': 'Pagbabayad ng loan',
   'Total Due': 'Kabuuang babayaran',
   'Amount Paid': 'Nabayaran na',
   'Due Date': 'Due date',
   'Repayment Information': 'Detalye ng pagbabayad',
   'Repayment Amount': 'Halagang babayaran',
   'Enter custom amount': 'Maglagay ng sariling halaga',
   'Processing...': 'Pinoproseso...',
   'You can repay any amount at any time before the due date. Ensure full repayment by the due date to maintain your credit score.':
      'Puwede kang magbayad ng kahit anong halaga anumang oras bago ang due date. Siguraduhing buo mo nang nabayaran pagdating ng due date para manatiling maayos ang credit standing mo.',

   // src/components/WalletNetworkBlockNotice.tsx
   'Network is blocking wallet sign-in': 'Bina-block ng network ang wallet sign-in',
   'Trouble connecting? Your network may be blocking it': 'Hirap kumonek? Baka bina-block ito ng network mo',
   "Some networks (PLDT / Smart) block the Base sign-in page, so the wallet screen won't load. The free":
      'May ilang network (PLDT / Smart) na bina-block ang Base sign-in page, kaya hindi naglo-load ang wallet screen. Naaayos ito ng libreng',
   'app fixes it — install it, switch it on, then reconnect. It works on WiFi and mobile data.':
      'app — i-install ito, i-on, tapos kumonek ulit. Gumagana ito sa WiFi at mobile data.',
   'Get the free 1.1.1.1 app': 'Kunin ang libreng 1.1.1.1 app',
   'Checking…': 'Chine-check…',
   "I've turned it on — Retry": 'Naka-on na — Subukan ulit',
   'Still stuck? Message the team': 'Naiipit pa rin? I-message ang team',

   // src/components/auth/AuthErrorAlert.tsx
   "We couldn't sign you in with": 'Hindi ka namin ma-sign in gamit ang',
   'that provider': 'provider na iyon',
   '. This is usually temporary — please try again.': '. Kadalasan ay pansamantala lang ito — subukan ulit.',
   'Try again': 'Subukan ulit',
   "That password didn't work. If you're not sure it's right, resetting it only takes a minute.":
      'Hindi gumana ang password na iyan. Kung hindi ka sigurado kung tama ito, isang minuto lang ang pag-reset.',
   'Reset password': 'I-reset ang password',
   'No account found with this email address.': 'Walang account na nakita para sa email address na ito.',
   'Try a different email': 'Sumubok ng ibang email',
   or: 'o',
   'Looks like you are new to Moodeng.': 'Mukhang bago ka sa Moodeng.',
   'Create an account first, then verify the email code Moodeng sends you.':
      'Gumawa muna ng account, tapos i-verify ang email code na ipapadala ng Moodeng.',
   'Create account': 'Gumawa ng account',
   'Use a different email': 'Gumamit ng ibang email',
   'The email or password you entered is incorrect.': 'Mali ang email o password na inilagay mo.',
   'reset your password': 'i-reset ang password mo',
   "if you've forgotten it.": 'kung nakalimutan mo ito.',

   // src/components/auth/LastUsedBadge.tsx
   'Last used': 'Huling ginamit',

   // src/components/auth/SignUpFormErrorAlert.tsx
   'Password must be longer than 8 characters. Choose a stronger password to continue.':
      'Dapat mas mahaba sa 8 characters ang password. Pumili ng mas matibay na password para magpatuloy.',
   'Passwords do not match. Please re-enter your password.': 'Hindi magkapareho ang mga password. Ilagay ulit ang password mo.',
   'This email address has been permanently locked. Please try a different email or contact support if you believe this is a mistake.':
      'Permanenteng naka-lock ang email address na ito. Sumubok ng ibang email o kontakin ang support kung sa tingin mo ay mali ito.',
   'Why am I seeing this?': 'Bakit ko ito nakikita?',
   'This email is already linked to a Google account. Use a different email address or':
      'Naka-link na ang email na ito sa isang Google account. Gumamit ng ibang email address o',
   'instead.': 'na lang.',
   "You're already signed up with this email. Enter your password above to log straight in, or pick an option below.":
      'Naka-sign up ka na gamit ang email na ito. Ilagay ang password mo sa itaas para diretsong makapag-log in, o pumili ng opsyon sa ibaba.',
   'Log In': 'Mag-log in',
   'Reset Password': 'I-reset ang password',

   // src/components/auth/SocialAuthButtons.tsx
   'Facebook sign-in coming soon': 'Malapit na ang Facebook sign-in',
   'Google sign-up is not configured in this local app. Ask for the .env.keys file, then restart the dev server.':
      'Hindi naka-configure ang Google sign-up sa local app na ito. Hingin ang .env.keys file, tapos i-restart ang dev server.',
   'Google sign-up could not start. Please try again.': 'Hindi masimulan ang Google sign-up. Subukan ulit.',
   'Redirecting...': 'Nire-redirect...',
   Soon: 'Malapit na',

   // src/components/auth/TelegramLoginTile.tsx
   'Sign in with Telegram': 'Mag-sign in gamit ang Telegram',

   // src/app/verify/page.tsx
   'Continue to World ID': 'Magpatuloy sa World ID',
   'Step 1 of 2 done': 'Tapos na ang Hakbang 1 sa 2',
   'No World ID? Verify with your ID instead': 'Walang World ID? I-verify na lang gamit ang ID mo',
   'Need help from our team?': 'Kailangan ng tulong mula sa team namin?',
   'Message us on Telegram': 'I-message kami sa Telegram',
   'Message us on Facebook': 'I-message kami sa Facebook',
   'Something went wrong. Please try again.': 'May nangyaring mali. Subukan ulit.',
   'Ready for face scan': 'Handa na para sa face scan',
   'Setting up…': 'Sine-set up…',
   'Starting your verification. Keep this screen open.': 'Sinisimulan ang verification mo. Panatilihing bukas ang screen na ito.',
   'Before you start': 'Bago ka magsimula',
   'Open verification': 'Buksan ang verification',
   'Waiting for face scan…': 'Hinihintay ang face scan…',
   'More options': 'Iba pang opsyon',
   'Confirming your verification…': 'Kinukumpirma ang verification mo…',
   'Almost there': 'Halos tapos na',
   'Your face scan is still finishing up. This usually takes a moment. Left before finishing the scan? Start over below for a fresh one.':
      'Tinatapos pa ang face scan mo. Karaniwang saglit lang ito. Umalis ka ba bago matapos ang scan? Magsimula ulit sa ibaba para sa bagong scan.',
   'Start over': 'Magsimula ulit',
   'Face scan not finished': 'Hindi natapos ang face scan',
   'It looks like the face scan was closed before it was completed. No problem — start a new scan below. It only takes about 30 seconds.':
      'Mukhang na-close ang face scan bago ito natapos. Walang problema — magsimula ng bagong scan sa ibaba. Mga 30 seconds lang ito.',
   'Start new face scan': 'Magsimula ng bagong face scan',
   'Reviewing your verification…': 'Sinusuri ang verification mo…',
   'Check status': 'Tingnan ang status',
   'Go to dashboard': 'Pumunta sa dashboard',
   'Manual review in progress': 'Isinasagawa ang manual review',
   'Continue verification': 'Ipagpatuloy ang verification',
   'Verified!': 'Verified!',
   'Your identity has been confirmed. Taking you to the next step.': 'Nakumpirma na ang identity mo. Dinadala ka na sa susunod na hakbang.',
   'This identity is already registered': 'Naka-register na ang identity na ito',
   'Our checks found an account already verified with this face. Each person can only verify once. If you think this is a mistake, please contact support.':
      'Nakita ng mga check namin na may account nang na-verify gamit ang mukhang ito. Isang beses lang puwedeng mag-verify ang bawat tao. Kung sa tingin mo ay mali ito, makipag-ugnayan sa support.',
   'Continue to app': 'Magpatuloy sa app',
   'Something went wrong': 'May nangyaring mali',
   'Preparing verification.': 'Inihahanda ang verification.',

   // src/components/Header/MobileNav.tsx
   'Mobile navigation': 'Menu ng mobile',

   // src/components/InAppBrowserNotice.tsx
   'Open in Browser': 'Buksan sa browser',

   // src/components/PowerLenderBadge.tsx
   'Power Moo-lender': 'Power Moo-lender',

   // src/components/UserPay.tsx
   Stablecoin: 'Stablecoin',

   // src/components/filters/DatePicker.tsx
   Clear: 'I-clear',
   Today: 'Ngayon',
   'Pick a date...': 'Pumili ng petsa...',

   // src/components/filters/FilterSidebar.tsx
   Filters: 'Mga filter',
   'Close filters': 'Isara ang mga filter',
   'Swipe right to close filters': 'I-swipe pakanan para isara ang mga filter',
   'Payback is the total amount the borrower agrees to return. This filters the extra payback above the loan principal. Example: a $10 loan with a $13 payback is 30%.':
      'Ang payback ang kabuuang halagang pumayag ang borrower na ibalik. Ang sinasala ng filter na ito ay ang dagdag na payback lampas sa principal ng loan. Halimbawa: 30% ang $10 na loan na may $13 na payback.',
   'Repayment Date': 'Petsa ng pagbabayad',
   'Borrow Type': 'Uri ng paghiram',

   // src/components/filters/SortButtons.tsx
   Lowest: 'Pinakamababa',
   Highest: 'Pinakamataas',
   Oldest: 'Pinakaluma',
   Newest: 'Pinakabago',

   // src/components/marketing/MarketingPageShell.tsx
   'Open App': 'Buksan ang app',
   App: 'App',
   Academy: 'Academy',
   'Benefits navigation': 'Menu ng mga benepisyo',
   'Toggle benefits menu': 'Buksan o isara ang menu ng mga benepisyo',
   'Mobile benefits navigation': 'Menu ng mga benepisyo sa mobile',

   // src/components/support/SupportContactsModal.tsx
   'Contact us via': 'Makipag-ugnayan sa amin sa pamamagitan ng',
   'Live chat': 'Live chat',
   'Fastest — we reply here and by email': 'Pinakamabilis — sasagot kami rito at sa email',
   'Support contacts': 'Mga contact ng support',
   'Here are support contacts. Choose a channel and we will help you with your Moodeng account.':
      'Narito ang mga contact ng support. Pumili ng channel at tutulungan ka namin sa Moodeng account mo.',
   'Here are support contacts for your expired loan request. We can help you connect with a moo-lender or decide whether to post again.':
      'Narito ang mga contact ng support para sa expired mong loan request. Matutulungan ka naming kumonekta sa isang moo-lender o magdesisyon kung mag-post ulit.',
   'Here are support contacts for World ID verification if your status did not update after completing World ID.':
      'Narito ang mga contact ng support para sa World ID verification kung hindi na-update ang status mo pagkatapos tapusin ang World ID.',
   'Close support contacts': 'Isara ang mga contact ng support',

   // src/components/ui/Modal.tsx
   'Close modal': 'Isara ang modal',

   // src/components/ui/YouTubeVideoLightbox.tsx
   'Credit Levelling Guide': 'Gabay sa Credit Leveling',

   // src/components/verification/CountryFlags.tsx
   Vietnam: 'Vietnam',
   Taiwan: 'Taiwan',
   'South Korea': 'South Korea',
   Philippines: 'Pilipinas',
   Malaysia: 'Malaysia',
   Japan: 'Japan',
   Indonesia: 'Indonesia',
   Thailand: 'Thailand',

   // src/components/verification/VerificationUnsuccessfulModal.tsx
   Verification: 'Verification',

   // src/components/verification/VerifyYourselfModal.tsx
   'Verify by scanning your passport with your phone in the World App — no Orb visit needed. You need an':
      'I-verify sa pamamagitan ng pag-scan ng passport mo gamit ang phone mo sa World App — hindi na kailangang bumisita sa Orb. Kailangan mo ng',
   'Get the World App': 'Kunin ang World App',
   'Need help with this step?': 'Kailangan ng tulong sa step na ito?',
   'World ID is verified in person at an Orb — a physical device available only in certain countries — or with a passport scan in the World App. Pick the option that matches you.':
      "Vine-verify ang World ID nang personal sa isang Orb — isang physical device na available lang sa ilang bansa — o sa pag-scan ng passport sa World App. Piliin ang opsyong akma sa'yo.",
   'New to World ID?': 'Bago sa World ID?',
   '1. Download the World App': '1. I-download ang World App',
   '2. Find an Orb near you': "2. Maghanap ng Orb malapit sa'yo",
   'Countries with Orb locations': 'Mga bansang may Orb location',
   'Back to verification options': 'Bumalik sa mga opsyon sa verification',
   'Confirm your identity to unlock your account — a one-time check that takes about 3 minutes.':
      'Kumpirmahin ang identity mo para ma-unlock ang account mo — isang beses lang na check na tumatagal ng mga 3 minuto.',

   // src/components/worldId/WorldIDVerificationStatus.tsx
   "To confirm your identity and show it's really you, we use World ID. This helps keep our community safe, avoids bots, and builds trust for borrowers.":
      'Para kumpirmahin ang identity mo at ipakitang ikaw talaga ito, gumagamit kami ng World ID. Nakakatulong ito na manatiling ligtas ang komunidad namin, maiwasan ang mga bot, at bumuo ng tiwala para sa mga borrower.',
   'Human Verified with World ID': 'Na-verify bilang tao gamit ang World ID',

   // src/components/worldId/WorldIdVerificationOverlays.tsx
   'This may take a few seconds.': 'Baka tumagal ng ilang segundo ito.',
   'Keep waiting': 'Magpatuloy sa paghihintay',
   'Verification status': 'Status ng verification',
   'Having trouble?': 'May problema?',
   'Still stuck? Contact support': 'Naiipit pa rin? Kontakin ang support',
   'Close verification help': 'Isara ang tulong sa verification',

   // src/components/worldId/modal/AlreadyUsedModal.tsx
   'Got it': 'Sige',

   // src/views/about/sections/CreditGrowthSystemSection.tsx
   'CREDIT GROWTH SYSTEM': 'SISTEMA NG PAGLAGO NG CREDIT',
   'Grow Your Credit Limit Through Step Borrowing': 'Palakihin ang credit limit mo sa unti-unting paghiram',
   'Your Credit Limit Grows with Every $20 You Borrow and Repay!':
      'Lumalaki ang credit limit mo sa bawat $20 na hinihiram at binabayaran mo!',
   'The more you borrow and repay, the more you can borrow in the future.':
      'Kung mas marami kang hinihiram at binabayaran, mas marami ka ring mahihiram sa hinaharap.',
   'Borrow + Repay Original $20 to unlock $40': 'Humiram at bayaran ang unang $20 para ma-unlock ang $40',
   Grow: 'Lumago',
   Build: 'Bumuo',
   Expand: 'Palawakin',
   Unlock: 'I-unlock',
   'Ongoing Growth': 'Tuloy-tuloy na paglago',
   'Keep going forever and grow!': 'Tuloy-tuloy lang at lumago!',
   'Build Your Credit, Step by Step': 'Buuin ang credit mo, hakbang-hakbang',
   "Unlock Your Financial Potential with Moodeng's Unique Borrowing System":
      'Abutin ang buong financial potential mo gamit ang natatanging borrowing system ng Moodeng',
   'If I borrow $35 instead of $40 can I unlock $60?': 'Kung $35 ang hiramin ko imbes na $40, ma-u-unlock ko ba ang $60?',
   "Borrowing under $40 won't unlock $60 - it shows you are not ready. But, you can borrow smaller amounts to prove yourself.":
      'Hindi mag-u-unlock ng $60 ang paghiram nang mas mababa sa $40 - ipinapakita nito na hindi ka pa handa. Pero puwede kang humiram ng mas maliit na halaga para patunayan ang sarili mo.',
   'Does borrowing or repaying more unlock the next level??':
      'Ang paghiram o pagbabayad ba ng mas marami ang nag-u-unlock ng susunod na level??',
   'The only thing relevant to unlocking the next level is the amount you borrowed. Not the amount you repaid.':
      'Ang tanging mahalaga para ma-unlock ang susunod na level ay ang halagang hiniram mo. Hindi ang halagang binayaran mo.',
   'Can I skip a level by borrowing more than required?':
      'Puwede ko bang laktawan ang isang level sa pamamagitan ng paghiram nang mas marami kaysa sa kailangan?',
   'No, each level must be unlocked step-by-step with consistent borrowing.':
      'Hindi, kailangang i-unlock ang bawat level nang paisa-isa sa pamamagitan ng regular na paghiram.',
   'Why Our Cumulative System Benefits You': 'Bakit panalo ka sa cumulative system namin',
   'Flexibility to take multiple smaller loans': 'Puwedeng kumuha ng ilang mas maliliit na loan',
   'Build credit at your own pace': 'Bumuo ng credit sa sarili mong bilis',
   'Reward for consistent borrowing and repayment': 'Reward para sa regular na paghiram at pagbabayad',
   'Clear path to accessing larger loan amounts': 'Malinaw na daan para ma-access ang mas malalaking halaga ng loan',

   // src/views/about/sections/DirectLendBorrowSection.tsx
   'How Direct Lend & Borrow Works': 'Paano gumagana ang direktang pagpapahiram at paghiram',
   'Funds in USDT/USDC': 'Pondo sa USDT/USDC',
   'Credit Score Improves': 'Gumaganda ang credit score',

   // src/views/about/sections/MoodengCreditSection.tsx
   'Want to learn more about Moodeng Credit?': 'Gusto mo bang malaman pa ang tungkol sa Moodeng Credit?',
   'Contact us today to learn more about joining our community and unlocking the benefits awaiting you.':
      "Makipag-ugnayan sa amin ngayon para malaman kung paano sumali sa komunidad namin at makuha ang mga benepisyong naghihintay sa'yo.",
   'Contact Us via Email': 'Mag-email sa amin',

   // src/views/about/sections/RulesOfRepayingSection.tsx
   'RULES OF REPAYING': 'MGA PATAKARAN SA PAGBABAYAD',
   'Moodeng offers flexible, blockchain-based microloans. Repay responsibly to build your credit score.':
      'Nag-aalok ang Moodeng ng flexible na microloan na nakabatay sa blockchain. Magbayad nang responsable para mabuo ang credit score mo.',
   'You must pay the moo-lender directly by hitting the repay button.':
      'Kailangan mong bayaran nang direkta ang moo-lender sa pamamagitan ng pag-tap sa repay button.',
   'UP-TO-YOU': 'IKAW ANG BAHALA',
   'Flexible repayments: Any amount up to deadline': 'Flexible na pagbabayad: kahit anong halaga hanggang sa deadline',
   'Build credit score with each on-time payment': 'Bumuo ng credit score sa bawat on-time na bayad',
   'Blockchain records all loan transactions': 'Nire-record ng blockchain ang lahat ng loan transaction',
   'Sign up for notifications about your loans': 'Mag-sign up para sa mga notification tungkol sa mga loan mo',

   // src/views/about/sections/WelcomeHeroSection.tsx
   'To get funded, you need to write why you need it, so someone will fund you.':
      "Para mapondohan ka, kailangan mong isulat kung bakit mo ito kailangan, para may magpondo sa'yo.",
   'Welcome to Moodeng Academy': 'Welcome sa Moodeng Academy',
   'And make sure to submit a request within your credit limit.': 'At siguraduhing mag-submit ng request na nasa loob ng credit limit mo.',
   'Ask For Help': 'Humingi ng tulong',
   'Offer Help': 'Mag-alok ng tulong',
   'How much do you need today? i.e. $15': 'Magkano ang kailangan mo ngayon? hal. $15',
   'Enter how much you will payback? i.e. $17': 'Magkano ang babayaran mo? hal. $17',
   'Type your reason? i.e. an emergency, etc.': 'Ano ang dahilan mo? hal. emergency, atbp.',
   Other: 'Iba pa',
   'Repayment timeline': 'Timeline ng pagbabayad',
   'Submit Request': 'I-submit ang request',
   'Your available credit limit: $15': 'Available na credit limit mo: $15',
   'Set Your Own Terms': 'Ikaw ang magtakda ng terms',
   'Enter amount, i.e. $15': 'Ilagay ang halaga, hal. $15',
   'Enter amount to repay, i.e. $18': 'Ilagay ang halagang babayaran, hal. $18',
   'Enter reason i.e. an emergency, etc.': 'Ilagay ang dahilan, hal. emergency, atbp.',
   'How It Works': 'Paano ito gumagana',
   '1. Enter your loan amount': '1. Ilagay ang halaga ng loan mo',
   '3. Specify payback amount': '3. Ilagay kung magkano ang babayaran',
   '4. Explain your reason for the loan': '4. Ipaliwanag kung para saan ang loan',
   '5. Submit your request': '5. I-submit ang request mo',

   // src/views/academy/AcademyGuide.tsx
   'Set Up Your Instant Wallet': 'I-set up ang Instant Wallet mo',
   Base: 'Base',
   'Set Up Your Wallet': 'I-set up ang wallet mo',
   'Gasless transactions are supported on Base.': 'Suportado ang gasless transactions sa Base.',
   'Available credit limit': 'Available na credit limit',
   '$10 request': '$10 na request',
   'Trust-Building Loan': 'Trust-Building Loan',
   'Any request below your $15 credit limit becomes a trust-building loan.':
      'Ang anumang request na mas mababa sa $15 credit limit mo ay nagiging trust-building loan.',
   '$10 is below your $15 limit': 'Mas mababa ang $10 sa $15 limit mo',
   'Does not raise Credit Level': 'Hindi nagpapataas ng Credit Level',
   '$15 request': '$15 na request',
   'A request for your full $15 credit limit is a credit-building loan.':
      'Credit-building loan ang request na katumbas ng buong $15 credit limit mo.',
   '$15 is your full limit': '$15 ang buong limit mo',
   '$20 request': '$20 na request',
   'Credit-Building Loan': 'Credit-Building Loan',
   'Any request above your $15 credit limit becomes a credit-building loan.':
      'Ang anumang request na mas mataas sa $15 credit limit mo ay nagiging credit-building loan.',
   '$20 is above your $15 limit': 'Mas mataas ang $20 sa $15 limit mo',
   'Your limit will probably go up': 'Malamang tataas ang limit mo',
   'Best when repayment is clear': 'Pinakamainam kapag malinaw ang pagbabayad',
   'Borrow amount': 'Halaga ng hihiramin',
   'Payback amount': 'Halaga ng babayaran',
   Reason: 'Dahilan',
   'Needs money before Friday': 'Kailangan ng pera bago mag-Biyernes',
   'Short term': 'Short-term',
   'Repayment amount': 'Halaga ng bayad',
   'Usual loan size': 'Karaniwang laki ng loan',
   'Typical payment time': 'Karaniwang oras ng bayad',
   'See How Growth Works': 'Tingnan kung paano lumalaki ang limit',
   'Mecha says': 'Sabi ni Mecha',
   'Moodeng Academy': 'Moodeng Academy',
   'Video guide': 'Video na gabay',
   'Want to learn more? Open the step-by-step credit guide.': 'Gusto mo bang matuto pa? Buksan ang step-by-step na credit guide.',
   'Moodeng Academy Quiz': 'Moodeng Academy Quiz',
   'Ready for the check?': 'Handa ka na ba sa check?',
   'Start quiz': 'Simulan ang quiz',
   'Retake quiz': 'Ulitin ang quiz',
   'Submit a loan request': 'Mag-submit ng loan request',
   'Get matched on the request board': 'Ma-match sa request board',
   'Grow your next limit': 'Palaguin ang susunod mong limit',
   'After a full-limit loan repaid on time, your limit will probably go up, helping you build a visible credit record.':
      'Kapag nabayaran mo on time ang full-limit loan, malamang tataas ang limit mo, at nakakatulong itong bumuo ng makikitang credit record.',
   'Level up': 'Mag-level up',
   Quiz: 'Quiz',
   'Why do borrowers verify with World ID?': 'Bakit nagve-verify ang mga borrower gamit ang World ID?',
   'To prove they are unique': 'Para patunayang natatangi sila',
   'Why do borrowers set up a wallet (Instant Wallet or Base Account)?':
      'Bakit nagse-set up ng wallet (Instant Wallet o Base Account) ang mga borrower?',
   'To receive USDC loans and build onchain reputation': 'Para makatanggap ng USDC loan at bumuo ng onchain na reputasyon',
   'Your credit limit is $15. What is a $10 request?': 'Ang credit limit mo ay $15. Ano ang $10 na request?',
   'Your credit limit is $15. What is a $20 request?': 'Ang credit limit mo ay $15. Ano ang $20 na request?',
   'Credit-building': 'Credit-building',
   'What helps a borrower build a stronger record?': 'Ano ang tumutulong sa isang borrower na bumuo ng mas matibay na record?',
   'Repaying clearly and on time': 'Malinaw at on-time na pagbabayad',
   'Nice practice request.': 'Magandang practice request.',
   'Strong repayment move.': 'Magandang hakbang sa pagbabayad.',
   'Nice! Repaying is super important on Moodeng. On-time repayment helps your trust record, keeps moo-lenders confident, and can unlock better borrowing limits over time.':
      'Ang galing! Sobrang importante ang pagbabayad sa Moodeng. Nakakatulong ang on-time na pagbabayad sa trust record mo, pinapanatiling kampante ang mga moo-lender, at puwedeng mag-unlock ng mas mataas na borrowing limit habang tumatagal.',
   'Mecha says: full-limit loans repaid on time are how borrowers build a stronger credit record. Keep repayment clean, and your next limit will probably be higher.':
      'Sabi ni Mecha: ang mga full-limit loan na binayaran on time ang paraan ng mga borrower para bumuo ng mas matibay na credit record. Panatilihing malinis ang pagbabayad, at malamang mas mataas ang susunod mong limit.',
   'Moodeng Academy | Moodeng Credit': 'Moodeng Academy | Moodeng Credit',
   'A step-by-step walkthrough of the Moodeng borrower flow — sign up, verify, set up your Instant Wallet (or connect a Base Account), request a loan, repay, and grow your credit limit.':
      'Hakbang-hakbang na gabay sa borrower flow ng Moodeng — mag-sign up, mag-verify, i-set up ang Instant Wallet mo (o magkonekta ng Base Account), mag-request ng loan, magbayad, at palakihin ang credit limit mo.',
   'Close message': 'Isara ang mensahe',
   'Academy path': 'Landas sa Academy',
   'Close tutorial video': 'Isara ang tutorial video',
   'Moodeng Academy tutorial video': 'Tutorial video ng Moodeng Academy',
   'Moodeng Credit steps': 'Mga hakbang ng Moodeng Credit',
   'Choose reward type': 'Pumili ng uri ng reward',

   // src/views/academy/MoneyGuide.tsx
   'Getting verified, funding your wallet, cashing out, and repaying — in one friendly place.':
      'Pag-verify, pagpondo sa wallet mo, pag-cash out, at pagbabayad — lahat sa iisang madaling lugar.',
   'Read more': 'Magbasa pa',
   'How to verify, add USDC to your wallet, withdraw to your bank, and repay your loan on Moodeng.':
      'Paano mag-verify, magdagdag ng USDC sa wallet mo, mag-withdraw sa bank mo, at magbayad ng loan mo sa Moodeng.',
   'Verify your identity': 'I-verify ang identity mo',
   'A quick national ID photo and selfie check confirms you’re a real, unique person. Most checks finish within minutes.':
      'Kinukumpirma ng mabilis na check ng national ID photo at selfie na totoo at natatanging tao ka. Karamihan sa mga check ay natatapos sa loob ng ilang minuto.',
   Selfie: 'Selfie',
   'Add funds to your wallet': 'Magdagdag ng pondo sa wallet mo',
   'USDC on the Base network': 'USDC sa Base network',
   'Buy USDC on an exchange or with a card, then send it to your wallet — always on Base. Or bridge it from another chain.':
      'Bumili ng USDC sa isang exchange o gamit ang card, tapos ipadala ito sa wallet mo — laging sa Base. O i-bridge ito mula sa ibang chain.',
   'Withdraw to your bank': 'Mag-withdraw sa bank mo',
   'Cash out to bank or e-wallet': 'Mag-cash out sa bank o e-wallet',
   'Send USDC to an exchange or local service, sell it, and withdraw your local currency to your bank or GCash. The full guide has a video walkthrough.':
      'Ipadala ang USDC sa isang exchange o local na serbisyo, ibenta ito, at i-withdraw ang local currency mo sa bank mo o GCash. May video walkthrough ang buong gabay.',
   'Repay your loan': 'Bayaran ang loan mo',
   'On-time repayment builds trust': 'Ang on-time na pagbabayad ay bumubuo ng tiwala',
   'Send USDC to the repayment address shown on the Repay screen — from a wallet, exchange, or local service. Repaying on time raises your Pandesal points and credit limit.':
      'Ipadala ang USDC sa repayment address na nasa Magbayad screen — mula sa wallet, exchange, o local na serbisyo. Kapag nagbayad ka on time, tumataas ang Pandesal points at credit limit mo.',
   'Send USDC to the repayment address shown on the Repay screen — from a wallet, exchange, or local service. Repaying on time earns Pandesal points, and after a full-limit loan repaid on time, your credit limit will probably go up.':
      'Ipadala ang USDC sa repayment address na nasa Magbayad screen — mula sa wallet, exchange, o local na serbisyo. Kikita ka ng Pandesal points kapag nagbayad ka on time, at malamang tataas ang credit limit mo kapag nabayaran mo on time ang isang full-limit loan.',
   'From a wallet': 'Mula sa wallet',
   'From an exchange': 'Mula sa exchange',
   'Base network': 'Base network',

   // src/views/academy/VerifyGuide.tsx
   Money: 'Pera',
   'To keep Moodeng safe and fair, every borrower completes one short identity check. It keeps fake and duplicate accounts out of the community, and it is what lets moo-lenders trust the requests they fund.':
      'Para manatiling ligtas at patas ang Moodeng, dumadaan ang bawat borrower sa isang maikling identity check. Pinipigilan nito ang mga peke at dobleng account sa komunidad, at ito ang dahilan kung bakit makakapagtiwala ang mga moo-lender sa mga request na pinopondohan nila.',
   'The recommended route: Verify Your ID.': 'Ang inirerekomendang paraan: Verify Your ID.',
   'National ID verification is available for these countries.': 'Available ang national ID verification sa mga bansang ito.',
   'Pass on the first try': 'Pumasa sa unang subok',
   'If you are already verified in World App — in person at an Orb, or with a biometric passport — you can choose':
      'Kung verified ka na sa World App — nang personal sa isang Orb, o gamit ang biometric passport — puwede mong piliin ang',
   'Your ID is never stored by Moodeng': 'Hindi kailanman iniimbak ng Moodeng ang ID mo',
   'The check is run by our secure verification partner. Moodeng receives the result — whether you passed — not a copy of your document.':
      'Ang secure na verification partner namin ang gumagawa ng check. Resulta lang ang natatanggap ng Moodeng — kung pumasa ka o hindi — hindi kopya ng dokumento mo.',
   'Ready to verify?': 'Handa ka na bang mag-verify?',
   Read: 'Basahin',
   'Verification makes sure every request comes from a real, unique person. That is what keeps fake and duplicate accounts away from moo-lenders.':
      'Sinisiguro ng verification na galing sa totoo at natatanging tao ang bawat request. Ito ang naglalayo sa mga moo-lender mula sa mga peke at dobleng account.',
   Access: 'Access',
   'Finishing verification is what unlocks loan requests, and it is the point where you start earning Pandesal points.':
      'Ang pagtapos ng verification ang nag-a-unlock ng mga loan request, at dito ka rin magsisimulang kumita ng Pandesal points.',
   Trust: 'Tiwala',
   'Moo-lenders are funding real people, not anonymous accounts. That confidence is what gets requests on the board funded.':
      'Totoong tao ang pinopondohan ng mga moo-lender, hindi mga anonymous na account. Dahil sa kumpiyansang iyon, napopondohan ang mga request sa board.',
   'Your physical national ID': 'Ang physical na national ID mo',
   'The real card in hand, not a photocopy or a picture on another screen.':
      'Ang totoong card sa kamay, hindi photocopy o larawan sa ibang screen.',
   'Avoid glare and hard shadows across the card or your face.': 'Iwasan ang silaw at matitinding anino sa card o sa mukha mo.',
   'Chrome or Safari': 'Chrome o Safari',
   'Not the browser inside Facebook or Messenger — those can stall the check.':
      'Hindi ang browser sa loob ng Facebook o Messenger — puwedeng ma-stuck doon ang check.',
   'How long does verification take?': 'Gaano katagal ang verification?',
   'The check itself takes about 3 minutes. Most results come back within minutes. If yours needs a human review, we notify you as soon as it is done — usually within a few hours, and at most 1 business day.':
      "Ang check mismo ay tumatagal ng mga 3 minuto. Karamihan sa mga resulta ay bumabalik sa loob ng ilang minuto. Kung kailangan ng human review ang sa'yo, aabisuhan ka namin sa sandaling matapos ito — karaniwang sa loob ng ilang oras, at pinakamatagal ay 1 business day.",
   'Does Moodeng store a copy of my ID?': 'Nag-iimbak ba ang Moodeng ng kopya ng ID ko?',
   'No. Your ID is checked by our secure verification partner and is never stored by Moodeng.':
      'Hindi. Sine-check ang ID mo ng secure na verification partner namin at hindi ito kailanman iniimbak ng Moodeng.',
   'Do I have to verify again for every loan?': 'Kailangan ko bang mag-verify ulit sa bawat loan?',
   'No. Verification is a one-time step. Once it is complete you can keep requesting loans without repeating it.':
      'Hindi. Isang beses lang ang verification. Kapag tapos na ito, puwede kang magpatuloy na mag-request ng loan nang hindi na ito uulitin.',
   'Which countries are supported?': 'Aling mga bansa ang supported?',
   'I already use World App — can I use that instead?': 'Gumagamit na ako ng World App — puwede ko ba itong gamitin sa halip?',
   'How to verify your identity on Moodeng Credit': 'Paano i-verify ang identity mo sa Moodeng Credit',
   Breadcrumb: 'Breadcrumb',
   'Why verification matters': 'Bakit mahalaga ang verification',
   'Already use World App?': 'Gumagamit ka na ba ng World App?',
   'Keep going': 'Magpatuloy',

   // src/views/academy/moneyGuideTopics.tsx
   'Your Moodeng wallet works with USDC on the Base network. Besides the in-app options — card purchase and bridging from another chain — here are common ways to get USDC into your wallet.':
      'Gumagana ang wallet mo sa Moodeng gamit ang USDC sa Base network. Bukod sa mga in-app na opsyon — pagbili gamit ang card at pag-bridge mula sa ibang chain — narito ang mga karaniwang paraan para makapaglagay ng USDC sa wallet mo.',
   'Ways to buy and send USDC': 'Mga paraan para bumili at magpadala ng USDC',
   'Buy USDC with local currency directly from other users, then withdraw on the Base network.':
      'Bumili ng USDC gamit ang local currency direkta mula sa ibang user, tapos mag-withdraw sa Base network.',
   'Buy USDC with PHP, then Send Crypto → External Wallet → Base network.':
      'Bumili ng USDC gamit ang PHP, tapos Send Crypto → External Wallet → Base network.',
   'Buy USDC with PHP and withdraw to your wallet on Base.': 'Bumili ng USDC gamit ang PHP at mag-withdraw papunta sa wallet mo sa Base.',
   'If crypto is enabled in your GCash app, buy USDC and withdraw via USDCBASE.':
      'Kung naka-enable ang crypto sa GCash app mo, bumili ng USDC at mag-withdraw gamit ang USDCBASE.',
   'An over-the-counter service some users may use to buy crypto. Follow Moneybees’ instructions directly on their site.':
      'Isang over-the-counter na serbisyo na puwedeng gamitin ng ilang user para bumili ng crypto. Sundin ang mga tagubilin ng Moneybees direkta sa site nila.',
   'Another exchange or wallet': 'Ibang exchange o wallet',
   'Buy USDC on an exchange you already use, or send USDC you hold elsewhere to your wallet address — always USDC on Base.':
      'Bumili ng USDC sa exchange na ginagamit mo na, o ipadala ang USDC na hawak mo sa ibang lugar papunta sa wallet address mo — laging USDC sa Base.',
   'Send USDC to an exchange or local service, sell it, and withdraw your local currency to your bank or GCash.':
      'Ipadala ang USDC sa isang exchange o local na serbisyo, ibenta ito, at i-withdraw ang local currency mo sa bank mo o GCash.',
   'You can cash out by sending your USDC to a supported exchange or service, selling it there, and transferring the local currency to your bank account or e-wallet.':
      'Puwede kang mag-cash out sa pamamagitan ng pagpapadala ng USDC mo sa isang supported na exchange o serbisyo, pagbebenta nito roon, at paglilipat ng local currency sa bank account o e-wallet mo.',
   'Watch: sending USDC from your Base account to Binance': 'Panoorin: pagpapadala ng USDC mula sa Base account mo papunta sa Binance',
   'Common ways to cash out': 'Mga karaniwang paraan para mag-cash out',
   'Send USDC to your Binance account (choose the Base network), sell it through P2P, and receive local currency straight to your bank or e-wallet.':
      'Ipadala ang USDC sa Binance account mo (piliin ang Base network), ibenta ito sa pamamagitan ng P2P, at tumanggap ng local currency direkta sa bank o e-wallet mo.',
   'A BSP-regulated Philippine exchange. Deposit USDC, sell for PHP, and withdraw to your bank account.':
      'Isang BSP-regulated na Philippine exchange. Mag-deposit ng USDC, ibenta para sa PHP, at mag-withdraw papunta sa bank account mo.',
   'Deposit USDC, convert to PHP, and cash out to your bank or GCash.':
      'Mag-deposit ng USDC, i-convert sa PHP, at mag-cash out papunta sa bank o GCash mo.',
   'If crypto is enabled in your GCash app, you can receive supported crypto and convert inside GCash.':
      'Kung naka-enable ang crypto sa GCash app mo, puwede kang tumanggap ng supported na crypto at i-convert ito sa loob ng GCash.',
   'An over-the-counter service some users may use to sell crypto. Follow Moneybees’ instructions directly on their site.':
      'Isang over-the-counter na serbisyo na puwedeng gamitin ng ilang user para magbenta ng crypto. Sundin ang mga tagubilin ng Moneybees direkta sa site nila.',
   'Another wallet or exchange': 'Ibang wallet o exchange',
   'Any wallet or exchange you already use works — just make sure it supports USDC on the Base network before sending.':
      'Gagana ang kahit anong wallet o exchange na ginagamit mo na — siguraduhin lang na sinusuportahan nito ang USDC sa Base network bago magpadala.',
   'Send USDC to the repayment address shown on the Repay screen — from a wallet, exchange, or local service.':
      'Ipadala ang USDC sa repayment address na nasa Magbayad screen — mula sa wallet, exchange, o local na serbisyo.',
   'To repay, send the required USDC amount to the repayment address shown in Moodeng — the Repay screen shows the exact amount and lets you copy the address.':
      'Para magbayad, ipadala ang kailangang halaga ng USDC sa repayment address na nasa Moodeng — makikita sa Magbayad screen ang eksaktong halaga, at doon mo rin makokopya ang address.',
   'Where to buy USDC first': 'Saan muna bibili ng USDC',
   'Buy USDC with local currency from other users, then withdraw on the Base network.':
      'Bumili ng USDC gamit ang local currency mula sa ibang user, tapos mag-withdraw sa Base network.',
   'Buy USDC with PHP, then use Send Crypto → External Wallet → Base network.':
      'Bumili ng USDC gamit ang PHP, tapos gamitin ang Send Crypto → External Wallet → Base network.',

   // src/views/account/AccountSettings.tsx
   "We'll send a verification code to your new email address to confirm the change.":
      'Magpapadala kami ng verification code sa bagong email address mo para kumpirmahin ang pagbabago.',
   'Enter Verification Code': 'Ilagay ang verification code',
   'We sent a 6-digit code to': 'Nagpadala kami ng 6-digit na code sa',
   'Verification Code': 'Verification code',
   'Change Display Name': 'Palitan ang display name',
   'This is the name other users will see on your profile and loan requests.':
      'Ito ang pangalang makikita ng ibang user sa profile mo at sa mga loan request mo.',
   'Display Name': 'Display name',
   'Telegram Alerts': 'Mga alert sa Telegram',
   'Connect private loan alerts to your Telegram account.': 'Ikonekta ang mga pribadong loan alert sa Telegram account mo.',
   'Open Telegram Bot': 'Buksan ang Telegram bot',
   'Check Connection': 'Suriin ang koneksyon',
   'Change Wallet': 'Palitan ang wallet',
   'Approve the connection in your wallet app.': 'Aprubahan ang koneksyon sa wallet app mo.',
   'Dark mode': 'Dark mode',
   Change: 'Palitan',
   'Open wallet': 'Buksan ang wallet',
   'No wallet connected': 'Walang nakakonektang wallet',
   'Connect a wallet to continue': 'Kumonekta ng wallet para magpatuloy',
   'No wallet app? Create one': 'Walang wallet app? Gumawa ng isa',
   'An Instant Wallet is made from your Moodeng login — no app, no seed phrase — and the key is yours to export anytime.':
      "Ginagawa ang Instant Wallet mula sa Moodeng login mo — walang app, walang seed phrase — at sa'yo ang key, na puwede mong i-export anumang oras.",
   'Wallet locked while you have an active loan': 'Naka-lock ang wallet habang may aktibo kang loan',
   'Disconnect wallet?': 'I-disconnect ang wallet?',
   'Confirm your wallet': 'Kumpirmahin ang wallet mo',
   'Confirm wallet': 'Kumpirmahin ang wallet',
   'You have active loans': 'May mga aktibo kang loan',
   'Change anyway': 'Palitan pa rin',
   'Disconnect wallet': 'I-disconnect ang wallet',
   'Add an email in Personal details to receive email alerts.':
      'Magdagdag ng email sa Personal na detalye para makatanggap ng email alert.',
   'Account activity': 'Aktibidad ng account',
   'Security and account updates': 'Security at mga update sa account',
   'Loan activity': 'Aktibidad ng loan',
   'Funding, repayments, and due dates': 'Pagpopondo, pagbabayad, at mga due date',
   'Moodeng news': 'Mga balita ng Moodeng',
   'Occasional product updates': 'Paminsan-minsang update sa produkto',
   'Identity verified': 'Verified ang identity',
   'Your identity check is complete.': 'Kumpleto na ang identity check mo.',
   'Verification in review': 'Nire-review ang verification',
   'Your identity check is being reviewed.': 'Nire-review ang identity check mo.',
   'Verification pending': 'Naghihintay ang verification',
   'Your submitted identity check is processing.': 'Pinoproseso ang isinumite mong identity check.',
   'Verification unfinished': 'Hindi natapos ang verification',
   'Continue where you left off.': 'Ipagpatuloy kung saan ka huminto.',
   'Verification declined': 'Tinanggihan ang verification',
   'Review the result and try again.': 'Suriin ang resulta at subukan ulit.',
   'Verification blocked': 'Naka-block ang verification',
   'Open verification to review the issue.': 'Buksan ang verification para suriin ang isyu.',
   'Identity not verified': 'Hindi pa verified ang identity',
   'Complete an identity check to build account trust.': 'Kumpletuhin ang identity check para bumuo ng tiwala sa account.',
   'Enter your old password': 'Ilagay ang lumang password mo',
   'Enter your new password': 'Ilagay ang bagong password mo',
   'Failed to send verification code': 'Hindi naipadala ang verification code',
   'Failed to resend verification code': 'Hindi naipadala ulit ang verification code',
   'Failed to connect Telegram alerts': 'Hindi nakonekta ang Telegram alerts',
   'Failed to create Telegram connection link': 'Hindi nagawa ang Telegram connection link',
   'Failed to refresh Telegram alerts': 'Hindi na-refresh ang Telegram alerts',
   'Failed to change wallet': 'Hindi napalitan ang wallet',
   'Failed to update wallet.': 'Hindi na-update ang wallet.',
   'Personal details': 'Personal na detalye',
   Preferences: 'Mga preference',
   'Profile photo': 'Profile photo',
   'Display name': 'Display name',
   'About you': 'Tungkol sa iyo',
   Bio: 'Bio',
   Appearance: 'Hitsura',
   'Use dark mode': 'Gamitin ang dark mode',
   'Sign-in': 'Sign-in',
   'Identity verification': 'Identity verification',
   'Connected wallet': 'Nakakonektang wallet',
   'Copy wallet address': 'Kopyahin ang wallet address',
   'Wallet access': 'Access sa wallet',
   Channels: 'Mga channel',
   Connected: 'Nakakonekta',
   'Alert types': 'Mga uri ng alert',
   'Account activity notifications': 'Mga notification sa aktibidad ng account',
   'Loan activity notifications': 'Mga notification sa aktibidad ng loan',
   'Moodeng news notifications': 'Mga notification ng balita mula sa Moodeng',

   // src/views/account/AvatarUploadModal.tsx
   'Change background only': 'Palitan lang ang background',
   'Click to upload': 'I-click para mag-upload',
   'PNG, JPG, WEBP · up to 5 MB': 'PNG, JPG, WEBP · hanggang 5 MB',
   'Drag to reposition · use the slider to zoom': 'I-drag para i-reposition · gamitin ang slider para mag-zoom',
   'Avatar background': 'Background ng avatar',
   'Failed to save avatar.': 'Hindi na-save ang avatar.',
   'Failed to save avatar background.': 'Hindi na-save ang background ng avatar.',
   'Current profile photo': 'Kasalukuyang profile photo',

   // src/views/account/BaseNetworkSheet.tsx
   'Moodeng runs on Base': 'Tumatakbo ang Moodeng sa Base',
   'Base is the blockchain network Moodeng is built on. Your wallet, your USDC, every loan you fund and every repayment you make all live here.':
      'Ang Base ang blockchain network kung saan itinayo ang Moodeng. Nandito lahat ang wallet mo, ang USDC mo, bawat loan na pinopondohan mo, at bawat bayad na ginagawa mo.',
   'Learn more about Base': 'Alamin pa ang tungkol sa Base',
   'Fast and cheap by design': 'Dinisenyong mabilis at mura',
   'Secured by Ethereum': 'Protektado ng Ethereum',
   'Base inherits Ethereum’s security while staying low-cost. Your USDC balance and loan history are recorded on-chain, where they can’t be quietly changed.':
      'Minana ng Base ang security ng Ethereum habang nananatiling mura. Naka-record on-chain ang USDC balance at loan history mo, kaya hindi ito basta mababago nang palihim.',
   'Close overlay': 'Isara ang overlay',

   // src/views/account/EditBioInfoModal.tsx
   'Change Bio Info': 'Baguhin ang bio info',
   'Update the details moo-lenders see about your work, income, and what you typically need help with.':
      'I-update ang mga detalyeng nakikita ng mga moo-lender tungkol sa trabaho mo, kita mo, at kung saan ka karaniwang nangangailangan ng tulong.',
   'What do you do for work?': 'Ano ang trabaho mo?',
   'Any other income sources?': 'May iba ka pa bang pinagkukunan ng kita?',
   'How would you describe your work?': 'Paano mo ilalarawan ang trabaho mo?',
   'Helps moo-lenders see that repayment timing makes sense.':
      'Nakakatulong ito sa mga moo-lender na makita na makatuwiran ang timing ng pagbabayad.',
   'When do you usually get paid?': 'Kailan ka karaniwang nasusweldo?',
   'What is your approximate monthly income?': 'Ano ang tinatayang buwanang kita mo?',
   'What do your recurring expenses cost per month?': 'Magkano ang regular na gastusin mo kada buwan?',
   'Helps moo-lenders understand your financial commitments.':
      'Nakakatulong ito sa mga moo-lender na maintindihan ang mga financial commitment mo.',
   'Pick all that apply.': 'Piliin ang lahat ng naaangkop.',
   'What do you usually need short-term help with?': 'Saan ka karaniwang nangangailangan ng short-term na tulong?',
   // src/components/verification/VerifyYourselfModal.tsx (ID check is the last step of a request)
   "A one-time ID check so moo-lenders know you're a real person — it takes about 3 minutes.":
      'Isang beses lang na ID check para malaman ng moo-lenders na totoong tao ka — mga 3 minuto lang.',

   // Passwordless code login (sign-up/sign-in, code screen, password + email later), PR #1164
   'Sign up to Moodeng': 'Mag-sign up sa Moodeng',
   'No password needed.': 'Walang password.',
   'Used Google before? Type the same Gmail. No code needed now.':
      'Nag-Google ka na dati? I-type ang parehong Gmail. Walang code na kailangan ngayon.',
   "No password needed. We'll send you a code.": 'Walang password. Padadalhan ka namin ng code.',
   "We'll send you a code. No password needed.": 'Padadalhan ka namin ng code. Walang password.',
   'Philippine numbers only.': 'Philippine numbers lang.',
   "Philippine numbers only. We'll text you a code. No password.": 'Philippine numbers lang. Ite-text namin ang code. Walang password.',
   "Used Google before? Type your Gmail and we'll email you a code.":
      'Google ang gamit mo dati? I-type ang Gmail mo at i-email namin ang code.',
   "We'll email you a code.": "I-email namin sa'yo ang code.",
   'Use email instead': 'Email na lang',
   'Use phone number instead': 'Phone number na lang',
   'Use phone instead': 'Phone na lang',
   'Text me a code': 'I-text ang code',
   'Email me a code': 'I-email ang code',
   'Use password instead': 'Password na lang',
   'Signed up with Telegram or LINE?': 'Nag-sign up gamit ang Telegram o LINE?',
   'Enter a Philippine mobile number, like 0917 123 4567.': 'Maglagay ng Philippine mobile number, gaya ng 0917 123 4567.',
   // Phone-first sign-up and the email-or-number sign-in box (UniSMS), 2026-10-19
   'Globe, TM or DITO number. No code needed now.': 'Globe, TM o DITO number. Walang code na kailangan ngayon.',
   "Globe, TM or DITO number. We'll text you a code.": 'Globe, TM o DITO number. Ite-text namin ang code.',
   'Globe or TM number. No code needed now.': 'Globe o TM number. Walang code na kailangan ngayon.',
   "Globe or TM number · we'll text you a code": 'Globe o TM number · ite-text namin ang code',
   'DITO number. No code needed now.': 'DITO number. Walang code na kailangan ngayon.',
   "DITO number · we'll text you a code": 'DITO number · ite-text namin ang code',
   "Smart, TNT and Sun numbers can't get text codes yet.": 'Hindi pa makakatanggap ng text code ang Smart, TNT at Sun numbers.',
   'Use your email, or a Globe, TM or DITO number if you have one.': 'Gamitin ang email mo, o Globe, TM o DITO number kung meron ka.',
   'My number is on Globe, TM or DITO': 'Globe, TM o DITO ang number ko',
   'This number already has a Moodeng account. We can text you a code to sign in.':
      'May Moodeng account na ang number na ito. Ite-text namin ang code para makapag-sign in ka.',
   'Add your email': 'Idagdag ang email mo',
   'One last step before your ID check: add your email, so you can sign in from any phone or browser.':
      'Isang huling hakbang bago ang ID check: idagdag ang email mo para makapag-sign in ka sa kahit anong phone o browser.',
   'Email or mobile number': 'Email o mobile number',
   'Type your full email': 'I-type ang buong email mo',
   'Enter your email or number': 'Ilagay ang email o number mo',
   'No password?': 'Walang password?',
   'Copy the link': 'Kopyahin ang link',
   'Picture': 'Larawan',
   'Then use the menu at the very top of your screen ↑': 'Tapos gamitin ang menu sa pinakataas ng screen mo ↑',
   "The pictures below only show what to tap. They aren't buttons.": 'Larawan lang ang nasa ibaba para makita mo kung ano ang ita-tap. Hindi sila mga button.',
   'If Chrome opens without Moodeng, paste it in the address bar.':
      'Kung bumukas ang Chrome nang walang Moodeng, i-paste ito sa address bar.',
   'If Safari opens without Moodeng, paste it in the address bar.':
      'Kung bumukas ang Safari nang walang Moodeng, i-paste ito sa address bar.',
   'So you can paste it if Chrome opens without Moodeng.':
      'Para ma-paste mo kung bumukas ang Chrome nang walang Moodeng.',
   'So you can paste it if Safari opens without Moodeng.':
      'Para ma-paste mo kung bumukas ang Safari nang walang Moodeng.',
   "Couldn't copy. Press and hold the link, then tap Copy.": 'Hindi nakopya. Pindutin nang matagal ang link, tapos i-tap ang Copy.',
   "Smart number · we can't text Smart yet": 'Smart number · hindi pa namin ma-text ang Smart',
   'Sign up with email': 'Mag-sign up gamit ang email',
   'Log in with email': 'Mag-log in gamit ang email',
   'Log in to my account': 'Mag-log in sa account ko',
   'Enter your email address.': 'Ilagay ang email address mo.',
   'No Moodeng account uses this number.': 'Walang Moodeng account na gumagamit ng number na ito.',
   'No Moodeng account uses this email.': 'Walang Moodeng account na gumagamit ng email na ito.',
   'SMS codes work for Philippine numbers only. Use your email instead':
      'Sa Philippine numbers lang gumagana ang SMS code. Email na lang ang gamitin mo',
   'Please wait a minute before asking for another code.': 'Maghintay muna ng isang minuto bago humingi ulit ng code.',
   'Wait a minute before asking for another code.': 'Maghintay ng isang minuto bago humingi ulit ng code.',
   "We couldn't send a text right now. Use your email instead.": 'Hindi kami makapag-text ngayon. Email na lang ang gamitin mo.',
   'Too many codes today. Use email, or try tomorrow.': 'Sobrang dami nang code ngayong araw. Email na lang, o subukan bukas.',
   'Text codes are busy right now. Use your email instead, or try again later.':
      'Busy ang text codes ngayon. Email na lang, o subukan ulit mamaya.',
   'Text codes are not available right now. Use your email instead.':
      'Hindi available ang text codes ngayon. Email na lang ang gamitin mo.',
   'This account has been closed. If you think this is a mistake, message us on Messenger.':
      'Sarado na ang account na ito. Kung sa tingin mo ay mali ito, i-message kami sa Messenger.',
   'Sign in to access your account.': 'Mag-sign in para mabuksan ang account mo.',
   'Wrong email or password': 'Mali ang email o password',
   'Wrong email or password.': 'Mali ang email o password.',
   'No account with this email': 'Walang account sa email na ito',
   'Too many tries': 'Sobrang daming try',
   'Create one with a code. No password needed.': 'Gumawa gamit ang code. Walang password.',
   'Check your texts': 'Tingnan ang texts mo',
   'Look for a text from Unisoft.': 'Hanapin ang text galing sa Unisoft.',
   "That's the company that sends our codes, so it's safe to type the code here. Never share it with anyone.":
      'Sila ang nagpapadala ng mga code namin, kaya ligtas i-type ang code dito. Huwag itong ibigay kahit kanino.',
   'Type the 8-digit code below, or tap Confirm Email in the latest Moodeng email.':
      'I-type ang 8-digit code sa ibaba, o i-tap ang Confirm Email sa pinakabagong email ng Moodeng.',
   'Code from the text': 'Code mula sa text',
   'Code from the email': 'Code mula sa email',
   'Usually under a minute.': 'Kadalasan wala pang isang minuto.',
   'Not here yet? Look for a text from Unisoft, check your signal and Messages › Spam.':
      'Wala pa? Hanapin ang text galing sa Unisoft, at tingnan ang signal mo at ang Messages › Spam.',
   'Not here yet? Check Spam and Promotions.': 'Wala pa? Tingnan ang Spam at Promotions.',
   'That code is wrong. Check the latest text from Moodeng.': 'Mali ang code. Tingnan ang pinakabagong text mula sa Moodeng.',
   'That code is wrong. Check the latest email from Moodeng.': 'Mali ang code. Tingnan ang pinakabagong email mula sa Moodeng.',
   'This code expired. Tap Resend for a new one.': 'Expired na ang code. I-tap ang Resend para sa bago.',
   'Resend code': 'I-resend ang code',
   'Use phone or password': 'Phone o password na lang',
   'Still no code?': 'Wala pa ring code?',
   'Get the code by email instead': 'Sa email na lang kunin ang code',
   'New code sent. Use the latest text from Moodeng.': 'Naipadala na ang bagong code. Gamitin ang pinakabagong text mula sa Moodeng.',
   'New code sent. Use the latest email from Moodeng.': 'Naipadala na ang bagong code. Gamitin ang pinakabagong email mula sa Moodeng.',
   'Already tapped Confirm Email in the email? Your account is ready.': 'Na-tap mo na ang Confirm Email sa email? Ready na ang account mo.',
   'Log in': 'Mag-log in',
   'Finish logging in: enter your code': 'Tapusin ang pag-log in: ilagay ang code mo',
   'Have you used Moodeng before?': 'Nagamit mo na ba ang Moodeng dati?',
   'New to Moodeng': 'Bago sa Moodeng',
   "I've used Moodeng before": 'Nagamit ko na ang Moodeng dati',
   'Log in the way you did before': 'Mag-log in gaya ng dati',
   'Log in with the phone, email or Google you used before. Your loans and points are there.':
      'Mag-log in gamit ang phone, email o Google na ginamit mo dati. Nandoon ang loans at points mo.',
   'Log in with my phone number': 'Mag-log in gamit ang phone number ko',
   'Log in with my email': 'Mag-log in gamit ang email ko',
   'Log in with Google': 'Mag-log in gamit ang Google',
   "I'm new after all": 'Bago pala ako',
   'Add a password (optional)': 'Magdagdag ng password (optional)',
   'You can always sign in with a code instead.': 'Puwede ka pa ring mag-sign in gamit ang code.',
   'New password': 'Bagong password',
   'Save password': 'I-save ang password',
   'Saving…': 'Sine-save…',
   'Password saved. You can still log in with a code.': 'Na-save ang password. Puwede ka pa ring mag-log in gamit ang code.',
   'Set a password (optional)': 'Maglagay ng password (optional)',
   'A backup way in. Codes keep working.': 'Backup na paraan ng pag-login. Gumagana pa rin ang codes.',
   'Set a password': 'Maglagay ng password',
   'Optional. You can keep logging in with a code; a password is a backup.':
      'Optional. Puwede kang mag-log in gamit ang code; backup lang ang password.',
   'Your email (for your wallet and receipts)': 'Email mo (para sa wallet at resibo mo)',
   "We'll ask you to confirm it later.": 'Ipapa-confirm namin ito mamaya.',
   Confirm: 'I-confirm',
   Resend: 'I-resend',
   'Send code': 'Ipadala ang code',
   'This email already has a Moodeng account. Log in with it instead?':
      'May Moodeng account na ang email na ito. Mag-log in na lang gamit ito?',
   'Phone number': 'Phone number',
   'No phone added': 'Wala pang phone',
   'Add a phone number': 'Magdagdag ng phone number',
   'Log in with a text code too. Philippine mobile numbers only.':
      'Puwede ring mag-log in gamit ang text code. Philippine mobile numbers lang.',
   'Add phone': 'Idagdag ang phone',
   'This number already has a Moodeng account.': 'May Moodeng account na ang number na ito.',
   'Sign in with a code': 'Mag-sign in gamit ang code',
   'You log in with a code sent to your phone or email.': 'Nagla-log in ka gamit ang code na pinapadala sa phone o email mo.'
};
