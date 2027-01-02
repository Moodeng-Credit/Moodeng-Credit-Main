// Filipino (simple Taglish) for borrower lines a script found still in English on 2026-12-24: call prep, connecting
// Messenger, photo help, pay and cash-out. Keyed by the exact English text; a line with a bold word or a number in the
// middle is several pieces on the page, so each piece has its own entry. Buttons and menus of other apps stay in English.
// FIL: native check (the whole file)

const byApp: Record<string, string> = {};
for (const app of ['GCash', 'GCrypto', 'PDAX', 'Coins.ph', 'Maya', 'Moneybees', 'Binance']) {
   byApp[`Paste your ${app} address`] = `I-paste ang ${app} address mo`;
   byApp[`Your ${app} address`] = `${app} address mo`;
   byApp[`Sending to ${app}…`] = `Sine-send sa ${app}…`;
   byApp[`Sending 5 USDC to ${app}`] = `Sine-send ang 5 USDC sa ${app}`;
   byApp[`To ${app}. Keep this screen open.`] = `Papunta sa ${app}. Huwag isara ang screen na ito.`;
}
for (const app of ['Facebook', 'Messenger', 'Instagram', 'TikTok']) {
   byApp[`Or let ${app} use your photos:`] = `O payagan ang ${app} na gamitin ang photos mo:`;
   byApp[`Or let ${app} use your photos`] = `O payagan ang ${app} na gamitin ang photos mo`;
   byApp[`${app} blocked Chrome. Two taps to fix it:`] = `Hinarang ng ${app} ang Chrome. Dalawang tap lang para maayos:`;
}
for (const browser of ['Chrome', 'Safari']) {
   byApp[`Open in ${browser}`] = `Buksan sa ${browser}`;
   byApp[`Open this page in ${browser}.`] = `Buksan ang page na ito sa ${browser}.`;
   byApp[`Or open this page in ${browser} (you may need to sign in again)`] =
      `O buksan ang page na ito sa ${browser} (baka kailangan mong mag-sign in ulit)`;
}

export const filipinoCoverageGaps: Record<string, string> = {
   ...byApp,

   // Get ready for the call, and the call card
   'Be inside': 'Nasa loob ka',
   'A quiet room, not the street': 'Tahimik na kuwarto, hindi sa kalsada',
   'Bright room': 'Maliwanag na kuwarto',
   'We need to see your face': 'Kailangan naming makita ang mukha mo',
   'Look neat': 'Maayos ang itsura',
   'Like a job interview': 'Parang job interview',
   'Zoom ready': 'Handa ang Zoom',
   'Install it before the call': 'I-install bago ang call',
   'Good internet': 'Malakas na internet',
   'Wi-Fi or strong data': 'Wi-Fi o malakas na data',
   'For your call': 'Para sa call mo',
   "I'll be ready — show times": 'Handa ako, ipakita ang oras',
   'Not yet': 'Hindi pa',
   'Not yet 🦛': 'Hindi pa 🦛',
   'We start with one borrower per home, and someone in your home already applied. Our team will check and message you.':
      'Isang borrower muna sa bawat bahay, at may nag-apply na sa bahay ninyo. Titingnan ito ng team at ime-message ka namin.',
   "We start with one borrower per home. Once the first one has repaid on time, we'll message you to book your call.":
      'Isang borrower muna sa bawat bahay. Kapag nakapagbayad na on time ang una, ime-message ka namin para mag-book ng call.',
   '⭐ Recommended times': '⭐ Mga oras na bagay sa’yo',
   "None of these work? New times open every day. Come back when you're free.":
      'Walang puwede? May bagong oras araw-araw. Bumalik ka kapag libre ka na.',
   "You're booked with George or Emma!": 'Naka-book ka na kay George o Emma!',
   'Yeahh! You’re booked 🎉': 'Yehey! Naka-book ka na 🎉',
   'Pick a new time for your 15-min call.': 'Pumili ng bagong oras para sa 15-min call mo.',
   'Pick a new time for your 15-min call with Emma.': 'Pumili ng bagong oras para sa 15-min call mo kay Emma.',
   'Quick 15-min call with Emma before your first loan.': 'Mabilis na 15-min call kay Emma bago ang una mong loan.',
   'We meet every borrower — approval within a day.': 'Kinakausap namin ang bawat borrower. May sagot sa loob ng isang araw.',
   'Great work — moo-lenders will see it beside your request.': 'Ayos! Makikita ito ng moo-lenders sa tabi ng request mo.',
   "That's okay. Pick a new time below. Miss 2 calls and you can't book again.":
      'Okay lang. Pumili ng bagong oras sa baba. Kapag 2 calls ang na-miss mo, hindi ka na makakapag-book ulit.',
   '🦈 Play Shark Chomp while you wait': '🦈 Laruin ang Shark Chomp habang naghihintay',
   '3 things to know before your call': '3 bagay na dapat malaman bago ang call mo',
   '1 hour before your call.': '1 oras bago ang call mo.',
   '📱 Get a text reminder': '📱 Magpa-remind sa text',

   // TikTok sign-ups: their number
   'Where should we text you?': 'Saan ka namin ite-text?',
   'TikTok doesn’t share your number, so add it here for loan updates and reminders.':
      'Hindi ibinibigay ng TikTok ang number mo, kaya ilagay ito rito para sa loan updates at reminders.',
   'Enter the 6-digit code we texted to 0917 123 4567.': 'Ilagay ang 6-digit code na tinext namin sa 0917 123 4567.',
   'Also message me on': 'I-message din ako sa',
   'at this number': 'sa number na ito',
   'Not in the Philippines? Skip': 'Wala sa Pilipinas? I-skip',
   'Please wait…': 'Sandali lang…',
   'Could not send a code. Try again in a minute.': 'Hindi na-send ang code. Subukan ulit pagkalipas ng isang minuto.',
   'Enter the code from the text message.': 'Ilagay ang code na nasa text.',
   'That code did not work. Check the latest text from Moodeng.': 'Hindi gumana ang code. Tingnan ang pinakabagong text mula sa Moodeng.',
   'Enter the code from the email.': 'Ilagay ang code na nasa email.',
   'That code did not work. Check the latest email from Moodeng, or resend it.':
      'Hindi gumana ang code. Tingnan ang pinakabagong email mula sa Moodeng, o ipa-send ulit.',

   // Signing in again from a link
   'Signed up with Facebook? Tap it below. Otherwise use your number or email and we’ll send you a code.':
      'Facebook ang ginamit mo sa pag-sign up? I-tap ito sa baba. Kung hindi, gamitin ang number o email mo at magse-send kami ng code.',
   'Use the number or email you signed up with. We’ll send you a code.':
      'Gamitin ang number o email na ginamit mo sa pag-sign up. Magse-send kami ng code.',
   'Your account is with Google': 'Google ang gamit ng account mo',
   'Google doesn’t work in this browser. Open Moodeng in Chrome to continue.': 'Hindi gumagana ang Google sa browser na ito. Buksan ang Moodeng sa Chrome para magpatuloy.',
   'Google doesn’t work in this browser. Open Moodeng in Safari to continue.': 'Hindi gumagana ang Google sa browser na ito. Buksan ang Moodeng sa Safari para magpatuloy.',
   'Tap the Google button to continue.': 'I-tap ang Google button para magpatuloy.',
   'Your account is the one with your phone number.': 'Ang account mo ay yung gamit ang phone number mo.',
   'Your account is the one with your email.': 'Ang account mo ay yung gamit ang email mo.',
   'Nothing opened? Tap ⋮ at the top right, then “Open in Chrome”.': 'Walang bumukas? I-tap ang ⋮ sa kanang itaas, tapos “Open in Chrome”.',
   'Nothing opened? Tap ••• at the top, then “Open in Browser”.': 'Walang bumukas? I-tap ang ••• sa itaas, tapos “Open in Browser”.',
   'Started in the': 'Nagsimula ka sa',
   "app? You can also just go back there: it's already updated.": 'app? Puwede ka ring bumalik doon: updated na ito.',
   'or your number': 'o ang number mo',
   'Enter the email address the code was sent to.': 'Ilagay ang email address kung saan na-send ang code.',
   'Enter the 6-digit code from the text.': 'Ilagay ang 6-digit code na nasa text.',
   'Resend in 30s': 'I-resend pagkatapos ng 30s',
   'No code yet?': 'Wala pang code?',
   'Get help on Messenger': 'Humingi ng tulong sa Messenger',
   'Use Facebook instead': 'Facebook na lang ang gamitin',
   'Get it by email': 'Kunin sa email',
   'Enter the 6-digit code we sent to you@example.com.': 'Ilagay ang 6-digit code na na-send namin sa you@example.com.',
   'Wrong email? Change it': 'Maling email? Palitan ito',
   'Resend code in 30s': 'I-resend ang code pagkatapos ng 30s',
   'Saved on this phone as you go — you can leave and finish later.':
      'Naka-save na ito sa phone mo. Puwede kang umalis at tapusin ito mamaya.',
   'how you describe your work': 'klase ng trabaho mo',
   'your payday': 'araw ng sahod mo',
   'Connecting securely…': 'Kumokonekta nang ligtas…',
   'Saving it to your account…': 'Sine-save sa account mo…',
   'Done — your wallet is ready!': 'Tapos na, handa na ang wallet mo!',
   'Drag to move': 'I-drag para ilipat',

   // Messenger: sending the code by hand
   "Messenger didn't open?": 'Hindi bumukas ang Messenger?',
   'Leave TikTok and open the': 'Umalis sa TikTok at buksan ang',
   'Search for': 'I-search ang',
   Paste: 'I-paste',
   'the code and tap': 'ang code at i-tap ang',
   ', then come back here': ', tapos bumalik dito',
   'it in our chat, then': 'ito sa chat namin, tapos',
   '📋 Code copied:': '📋 Na-copy ang code:',
   "Copy didn't work here. Press and hold the code above, then tap Copy.":
      'Hindi gumana ang copy dito. Pindutin nang matagal ang code sa itaas, tapos i-tap ang Copy.',
   'Or open in Safari': 'O buksan sa Safari',
   'Open Messenger (5)': 'Buksan ang Messenger (5)',
   "This phone doesn't have the Messenger app.": 'Walang Messenger app ang phone na ito.',
   'Or on Facebook: open': 'O sa Facebook: buksan ang',
   'our Facebook page': 'Facebook page namin',
   ', tap Message, and send': ', i-tap ang Message, at i-send ang',
   'No Messenger app? Open our Facebook page below in your browser, tap':
      'Walang Messenger app? Buksan ang Facebook page namin sa baba gamit ang browser mo, i-tap ang',
   'and paste the code.': 'at i-paste ang code.',
   "I don't have WhatsApp": 'Wala akong WhatsApp',
   "You're connected ✓": 'Connected ka na ✓',
   '✓ Connected!': '✓ Connected na!',
   'To go back, swipe right along the bottom edge of the screen, or tap':
      'Para bumalik, mag-swipe pakanan sa pinakababa ng screen, o i-tap ang',
   'at the top left.': 'sa kaliwang itaas.',
   "This link doesn't look right": 'Parang may mali sa link na ito',
   'again for a new code.': 'ulit para sa bagong code.',
   'Tap the button. Our chat opens in Messenger — tap': 'I-tap ang button. Bubukas ang chat namin sa Messenger. I-tap ang',
   "or say hi, and you're connected.": 'o mag-hi, at connected ka na.',
   'Not green after a minute? Paste this code in the chat (we copied it for you) and send it:':
      'Hindi pa green pagkalipas ng isang minuto? I-paste ang code na ito sa chat (na-copy na namin) at i-send:',
   'No Messenger app? Open Facebook, search': 'Walang Messenger app? Buksan ang Facebook, i-search ang',
   ', tap Message, and send the code there.': ', i-tap ang Message, at i-send ang code doon.',
   'if it asks.': 'kung lumabas ito.',
   "Didn't work? Send this code to": 'Hindi gumana? I-send ang code na ito kay',
   'on Messenger:': 'sa Messenger:',
   '(copied)': '(nakopya na)',
   'Then go back to Moodeng': 'Tapos bumalik sa Moodeng',
   '— it turns green on its own.': '— kusa itong magiging green.',
   'Send your code on Messenger': 'I-send ang code mo sa Messenger',
   'Open your Messenger app': 'Buksan ang Messenger app mo',
   'Search “Moodeng Credit”': 'I-search ang “Moodeng Credit”',
   'Paste the code, then Send': 'I-paste ang code, tapos Send',
   'Come back to Facebook. It turns green by itself.': 'Bumalik sa Facebook. Kusa itong magiging green.',
   "WhatsApp didn't open? Send this code to": 'Hindi bumukas ang WhatsApp? I-send ang code na ito sa',
   'on WhatsApp yourself:': 'sa WhatsApp:',
   'This app won’t let us copy. Hold your finger on the code to copy it, or type it in WhatsApp.':
      'Hindi pumapayag ang app na ito na mag-copy. Pindutin nang matagal ang code para ma-copy, o i-type ito sa WhatsApp.',

   // Opening the page in a browser
   'Tap ⋮ up here': 'I-tap ang ⋮ dito sa itaas',
   'at the top right of the screen': 'sa kanang itaas ng screen',
   'No menu? Copy the link and paste it into Chrome.': 'Walang menu? Kopyahin ang link at i-paste sa Chrome.',
   'Chrome didn’t open?': 'Hindi bumukas ang Chrome?',
   'Open Moodeng in': 'Buksan ang Moodeng sa',
   "Don't see it? It may say": 'Hindi mo makita? Baka ang nakasulat ay',
   'Tap ••• at the top right': 'I-tap ang ••• sa kanang itaas',
   'Tap ⋮ at the top right': 'I-tap ang ⋮ sa itaas sa kanan',
   'Your repay link is copied, so you can also paste it into Chrome.':
      'Na-copy na ang repay link mo, kaya puwede mo rin itong i-paste sa Chrome.',

   // Photos: when the picker will not open
   'Can’t open your photos? No problem 🙂': 'Hindi mabuksan ang photos mo? Okay lang 🙂',
   '📷 Take a photo of it instead': '📷 Kunan na lang ng photo',
   'Like your payslip on paper, or your GCash screen on another phone.':
      'Tulad ng payslip mong papel, o ng GCash screen mo sa ibang phone.',
   'Then come back and tap again.': 'Tapos bumalik dito at i-tap ulit.',
   '. Then come back and tap again.': '. Tapos bumalik dito at i-tap ulit.',

   // The next step (verificationJourney.ts), on home and on the Pay page before a first loan
   'See your check': 'Tingnan ang check mo',
   'We’re checking your proof': 'Tinitingnan namin ang proof mo',
   'Show us your income': 'Ipakita ang kita mo',
   'Usually a few minutes — we’ll message you.': 'Kadalasan ilang minuto lang. Magme-message kami.',
   '1 month of income + 3 short videos.': '1 buwan ng kita + 3 maikling video.',
   'See details': 'Tingnan ang detalye',
   'About your application': 'Tungkol sa application mo',
   "Thank you for applying. We can't offer you a loan yet.": 'Salamat sa pag-apply. Hindi ka pa namin mabibigyan ng loan.',
   "Thank you for applying. We can't offer you a loan.": 'Salamat sa pag-apply. Hindi ka namin mabibigyan ng loan.',
   'Step 1 of 3:': 'Hakbang 1 sa 3:',
   'Repayments will show here after a moo-lender funds your first loan.':
      'Lalabas dito ang mga bayad kapag napondohan na ng moo-lender ang unang loan mo.',

   // Pay page
   'Next loan: up to $15': 'Susunod na loan: hanggang $15',
   'New limit: $': 'Bagong limit: $',
   'Pandesal points +': 'Pandesal points +',
   'Part paid': 'May kulang pa',
   'No new app': 'Walang bagong app',
   'New account? Up to 24h': 'Bagong account? Hanggang 24 oras',
   'Not sure? Ask us': 'Hindi sigurado? Magtanong',
   'Your wallet is empty': 'Walang laman ang wallet mo',
   'Your wallet is empty. Do these steps ↓': 'Walang laman ang wallet mo. Sundin ang steps ↓',
   'Your Moodeng wallet has': 'Ang laman ng Moodeng wallet mo ay',
   '. Add': '. Mag-add ng',
   'Send this to pay': 'I-send ito para makabayad',
   'Just sent it? Can take up to 30 minutes.': 'Kaka-send lang? Puwedeng umabot ng 30 minuto.',
   'I already sent it': 'Na-send ko na',
   'USDC arrived': 'USDC ang dumating',
   'Next · Pay': 'Susunod · Magbayad',
   'Pay $12.50': 'Bayaran ang $12.50',
   'Pay ₱1,250': 'Bayaran ang ₱1,250',
   'Confirming…': 'Kinukumpirma…',
   '⏳ Pay from': '⏳ Magbayad simula',
   'to raise your limit with this loan.': 'para tumaas ang limit mo sa loan na ito.',
   'to raise your limit — keep loans at least 2 days.': 'para tumaas ang limit mo. Huwag bayaran bago ang ika-2 araw.',
   'Buy a little extra to cover the fee': 'Bumili ng may kaunting sobra para sa fee',
   'You need $': 'Kailangan mo ng $',
   '→ buy about': '→ bumili ng mga',
   'of USDC': 'na USDC',
   'keeps about': 'ay kumukuha ng mga',
   'to send it.': 'para i-send ito.',
   'Add $5.00 first': 'Mag-add muna ng $5.00',
   'Using GCash? See GCrypto steps with pictures': 'GCash ang gamit mo? Tingnan ang GCrypto steps na may pictures',
   'Could not copy. Press and hold the address to copy it.': 'Hindi na-copy. Pindutin nang matagal ang address para ma-copy.',
   'Paste the transaction ID. It starts with 0x.': 'I-paste ang transaction ID. Nagsisimula ito sa 0x.',
   "Got it: $5.00 paid. You're all paid up.": 'Natanggap na: $5.00 ang nabayaran. Bayad na ang lahat.',
   "You're all paid up.": 'Bayad na ang lahat.',
   'Got it: $5.00 paid. $2.00 left.': 'Natanggap na: $5.00 ang nabayaran. $2.00 na lang ang kulang.',
   'Wallet paused': 'Naka-pause ang wallet',
   'Top up pesos': 'Mag-top up ng pesos',
   'Tap Top Up and add pesos from GCash.': 'I-tap ang Top Up at maglagay ng pesos mula sa GCash.',
   'Tap Trade → Buy → USDCBASE. Pesos can’t be sent, only USDC.':
      'I-tap ang Trade → Buy → USDCBASE. Hindi puwedeng i-send ang pesos, USDC lang.',
   'Send to your Moodeng wallet': 'I-send sa Moodeng wallet mo',
   'Open Send USDCBASE. Paste your Moodeng address, then tap MAX.':
      'Buksan ang Send USDCBASE. I-paste ang Moodeng address mo, tapos i-tap ang MAX.',
   'Buy $': 'Bumili ng $',
   'USDC. That includes GCrypto’s 0.01 USDC send fee.': 'USDC. Kasama na ang 0.01 USDC na send fee ng GCrypto.',
   "Copy didn't work here. Type it in.": 'Hindi gumana ang copy dito. I-type na lang.',
   'Pick the Base network in': 'Piliin ang Base network sa',

   // Cash out
   Address: 'Address',
   'Cash out': 'Mag-cash out',
   'Cash out your USDC': 'I-cash out ang USDC mo',
   'Read the cash-out guide': 'Basahin ang cash-out guide',
   'Message Moodeng': 'I-message ang Moodeng',
   'Sending 5 USDC…': 'Sine-send ang 5 USDC…',
   'Sending your USDC…': 'Sine-send ang USDC mo…',
   'USDC sent to': 'USDC ang na-send sa',
   'You have 5 USDC': 'May 5 USDC ka',
   'Available: 5 USDC': 'Magagamit: 5 USDC',
   'Get your pesos': 'Kunin ang pesos mo',
   'Get your money': 'Kunin ang pera mo',
   'Open PDAX → Deposit': 'Buksan ang PDAX → Deposit',
   'Open Coins.ph → Receive': 'Buksan ang Coins.ph → Receive',
   "Since this is your first cash-out, we ask for a ten-second face check to confirm it's really you. We never store your photo.":
      'Unang cash-out mo ito, kaya may sampung segundong face check para makumpirma na ikaw nga ito. Hindi namin sine-save ang photo mo.',
   'Open Maya → Crypto': 'Buksan ang Maya → Crypto',
   'Tap ⋯ next to Sell': 'I-tap ang ⋯ sa tabi ng Sell',
   'Tap Receive': 'I-tap ang Receive',
   'Search usdc → USD Coin': 'I-search ang usdc → USD Coin',
   'Pick Solana': 'Piliin ang Solana',
   'Copy your address': 'Kopyahin ang address mo',
   'Tap the copy icon.': 'I-tap ang copy icon.',
   'Paste it here': 'I-paste dito',
   'That’s the Ethereum address. Pick Solana in Maya, then copy again.':
      'Ethereum address iyan. Piliin ang Solana sa Maya, tapos kopyahin ulit.',
   '⚠️ Solana network only': '⚠️ Solana network lang',
   'Save Maya address': 'I-save ang Maya address',
   'Once only.': 'Isang beses lang.',
   'The Maya address didn’t match. Nothing was sent. Reload the page.': 'Hindi tugma ang Maya address. Walang na-send. I-reload ang page.',
   'Not sent. Your money is safe — nothing was lost.': 'Hindi na-send. Ligtas ang pera mo, walang nawala.',
   'Send to Maya isn’t open yet.': 'Hindi pa bukas ang pag-send sa Maya.',
   'Confirming — don’t send again': 'Kinukumpirma. Huwag mag-send ulit',
   'On its way to Maya…': 'Papunta na sa Maya…',
   'Taking a little longer. Your money is safe — we keep checking.': 'Medyo matagal. Ligtas ang pera mo — chine-check pa rin namin.',
   'Your payment was approved. Wait here and don’t send it again.':
      'Na-approve na ang payment mo. Maghintay dito at huwag nang mag-send ulit.',
   'Usually a few seconds.': 'Kadalasan ilang segundo lang.',
   'No update yet': 'Wala pang update',
   'Arrived in Maya ✅': 'Dumating na sa Maya ✅',
   'In Maya: Crypto → USDC →': 'Sa Maya: Crypto → USDC →',
   'to get pesos.': 'para makuha ang pesos.',
   'Money refunded': 'Naibalik ang pera',
   'Transfer problem': 'May problema sa transfer',
   'To your Maya (Solana)': 'Sa Maya mo (Solana)',
   'Balance: $5.00': 'Balance: $5.00',
   'Maya gets': 'Matatanggap sa Maya',
   'Getting ready…': 'Inihahanda…',
   'Send to Maya': 'I-send sa Maya',

   // Loan request and its card
   'Before you send': 'Bago mo i-send',
   'Your last 30 days': 'Huling 30 araw mo',
   'Add your Facebook and WhatsApp': 'I-add ang Facebook at WhatsApp mo',
   'Add your Facebook and WhatsApp so we can reach you. We also have a':
      'I-add ang Facebook at WhatsApp mo para makausap ka namin. Mayroon din kaming',
   'added. Thanks for telling us!': 'na-add na. Salamat sa pagsasabi!',
   'added. You both earn rewards when you repay.': 'na-add na. Pareho kayong may reward kapag nagbayad ka.',
   'How will you pay it back?': 'Paano mo ito babayaran?',
   'Checking...': 'Chine-check...',
   'Our team is checking this request': 'Tinitingnan ng team ang request na ito',
   "We can't send this request": 'Hindi namin mai-send ang request na ito',
   "We're sending you a message about it now.": 'Magme-message kami sa’yo tungkol dito ngayon.',
   'Edit request': 'I-edit ang request',
   'Last payment': 'Huling bayad',
   'Your loan arrives here. It takes a few seconds.': 'Dito darating ang loan mo. Ilang segundo lang.',
   'Last step: your wallet': 'Huling hakbang: wallet mo',
   'Make my wallet & send': 'Gawin ang wallet ko at i-send',

   // Paydays
   'Your payday?': 'Payday mo?',
   'Tap your 2 paydays': 'I-tap ang 2 payday mo',
   'Tap your 2nd payday': 'I-tap ang ika-2 payday mo',
   'Or tap your day': 'O i-tap ang araw mo',
   'Paid once a month': 'Isang beses sa isang buwan',
   '2 other days': 'Ibang 2 araw',
   'My pay day changes': 'Nag-iiba ang payday ko',

   // Proof before the first loan
   'We couldn’t use the last one. Please send it again.': 'Hindi namin nagamit ang huling na-send mo. Paki-send ulit.',
   'The team couldn’t accept the last one. Send another.': 'Hindi na-accept ng team ang huling na-send mo. Mag-send ng iba.',
   '📱 GCash, Maya or bank history (last 30 days)': '📱 GCash, Maya o bank history (huling 30 araw)',
   '🧾 or your payslip': '🧾 o payslip mo',
   '🛵 or your earnings screen (Grab, Shopee, Upwork…)': '🛵 o ang screen ng kita mo (Grab, Shopee, Upwork…)',
   'Checking your proof…': 'Tinitingnan ang proof mo…',
   'The team is looking at it. We’ll message you, usually within a day.':
      'Tinitingnan na ito ng team. Magme-message kami, kadalasan sa loob ng isang araw.',
   'Usually a few minutes. You can close this — we’ll message you.':
      'Kadalasan ilang minuto lang. Puwede mo itong isara, magme-message kami.',
   'See what I sent': 'Tingnan ang na-send ko',
   'Watch this': 'Panoorin ito',

   // Reminders and notifications
   'We’ll remind you on Telegram before your due date.': 'Ire-remind ka namin sa Telegram bago ang due date mo.',
   'We’ll remind you on Viber before your due date.': 'Ire-remind ka namin sa Viber bago ang due date mo.',
   'Getting your link…': 'Kinukuha ang link mo…',
   'Open Telegram and tap Start': 'Buksan ang Telegram at i-tap ang Start',
   'Keep this screen open. It turns green as soon as you tap Start.':
      'Huwag isara ang screen na ito. Magiging green ito pagka-tap mo ng Start.',
   'Couldn’t save your number. Try again in a moment.': 'Hindi na-save ang number mo. Subukan ulit maya-maya.',
   'Is your Viber on this number? Change it if not. We’ll send your payment reminders there.':
      'Nasa number na ito ba ang Viber mo? Palitan kung hindi. Doon namin ise-send ang payment reminders mo.',
   'Your Viber number. We’ll send your payment reminders there.': 'Viber number mo. Doon namin ise-send ang payment reminders mo.',
   'Tap the icon next to the address at the top': 'I-tap ang icon sa tabi ng address sa itaas',
   'Tap Notifications': 'I-tap ang Notifications',
   'Switch it to Allow': 'Ilipat sa Allow',
   'Push notifications': 'Push notifications',
   'This device': 'Device na ito',
   'Alerts on this phone or computer only': 'Alerts sa phone o computer na ito lang',
   'Blocked in your browser settings. Allow notifications there, then come back.':
      'Naka-block sa settings ng browser mo. I-allow ang notifications doon, tapos bumalik dito.',
   'Not available in this browser. Try Chrome, or add Moodeng to your home screen.':
      'Hindi puwede sa browser na ito. Subukan ang Chrome, o i-add ang Moodeng sa home screen mo.',
   'Could not turn on notifications. Please try again.': 'Hindi na-on ang notifications. Subukan ulit.',
   'For loan receipts and payment reminders.': 'Para sa loan receipts at payment reminders.',
   "We'll send a code to confirm it.": 'Magse-send kami ng code para i-confirm ito.',

   // Photo of themselves, profile photo
   'Change Profile Photo': 'Palitan ang profile photo',
   'Crop Photo': 'I-crop ang photo',
   'Save Photo': 'I-save ang photo',
   'Image must be under 5 MB.': 'Dapat mas maliit sa 5 MB ang photo.',
   'Could not load the image. Please try a different file.': 'Hindi mabuksan ang photo. Subukan ang ibang file.',
   'Failed to process the image. Please try again.': 'Hindi na-save ang photo. Subukan ulit.',

   // Add-money sheet
   only: 'lang',
   'Visa / Mastercard · Apple Pay · no account needed': 'Visa / Mastercard · Apple Pay · hindi kailangan ng account',
   'SOL and USDC to Base · opens Superbridge': 'SOL at USDC papuntang Base · magbubukas ang Superbridge',

   // Interview start and the Messenger step (job F, 2026-12-25). FIL: native check
   'Then connect Facebook and answer a few questions. About 30 minutes.':
      'Tapos i-connect ang Facebook at sagutin ang ilang tanong. Mga 30 minuto.',
   'About 30 minutes. It helps the team get to know you before you apply.': 'Mga 30 minuto. Para makilala ka ng team bago ka mag-apply.',
   'About 15 minutes. It helps the team get to know you before you apply.': 'Mga 15 minuto. Para makilala ka ng team bago ka mag-apply.',
   'Have ready: 1 month of proof of income, like payslips or your GCash history.':
      'Ihanda: 1 buwan ng proof of income, tulad ng payslip o GCash history mo.',
   'Need a break? Come back within 20 hours. Your answers are saved.':
      'Kailangan mo ng pahinga? Bumalik sa loob ng 20 oras. Naka-save ang mga sagot mo.',
   'Open our Facebook page, tap Message, and send this code:':
      'Buksan ang Facebook page namin, i-tap ang Message, at i-send ang code na ito:',
   'This page turns green by itself when we get your code.': 'Kusang magiging green ang page na ito kapag natanggap namin ang code mo.',
   'Your earlier answers ran out after 20 hours. Please start again.':
      'Nag-expire na ang mga dating sagot mo pagkalipas ng 20 oras. Magsimula ulit.',
   'About 30 minutes, then the team takes a look.': 'Mga 30 minuto, tapos titingnan ng team.',

   // The "next step" card on home, the screen after the interview (words: src/lib/nextStepCopy.ts)
   'Finish signing up': 'Tapusin ang pag-sign up mo',
   'A few short questions about you.': 'Ilang maikling tanong tungkol sa iyo.',
   'Connect Messenger so we can reach you': 'I-connect ang Messenger para ma-message ka namin',
   'Our team sends you your next steps there.': 'Doon ipapadala ng team namin ang mga susunod mong gagawin.',
   'Next: your short interview': 'Susunod: ang maikling interview mo',
   'A few videos and questions about your work.': 'Ilang video at tanong tungkol sa trabaho mo.',
   'Finish your interview': 'Tapusin ang interview mo',
   'Continue where you stopped.': 'Ituloy kung saan ka huminto.',
   'We got your answers. Our team is looking at them.': 'Natanggap namin ang mga sagot mo. Tinitingnan na ito ng team namin.',
   'We have a question for you': 'May tanong kami sa iyo',
   'Your application is waiting, not rejected.': 'Naghihintay ang application mo, hindi ito rejected.',
   'This page did not open': 'Hindi bumukas ang page na ito',
   'Check your connection and try again.': 'I-check ang internet mo at subukan ulit.',
   'We asked you a question on Messenger': 'May tanong kami sa iyo sa Messenger',
   'Please answer there, so our team can decide.': 'Pakisagot doon, para makapag-decide ang team namin.',
   'Pick a time for your call': 'Pumili ng oras para sa call mo',
   'A short video call with our team.': 'Maikling video call kasama ang team namin.',
   'Pick a time': 'Pumili ng oras',
   'We missed you on the call': 'Hindi ka namin naabutan sa call',
   'Pick a new time to keep going.': 'Pumili ng bagong oras para matuloy.',
   'Pick a new time': 'Pumili ng bagong oras',
   'Your call is on now': 'Nagsimula na ang call mo',
   'Join the call': 'Sumali sa call',
   'Your phone’s time. Join here when it is time.': 'Oras sa phone mo. Dito ka sasali pagdating ng oras.',
   'See my call': 'Tingnan ang call ko',
   'Thanks for joining the call. Our team is deciding.': 'Salamat sa pagsali sa call. Nagde-decide na ang team namin.',
   'Your call time was not confirmed': 'Hindi na-confirm ang oras ng call mo',
   'The time of your call has passed': 'Lampas na ang oras ng call mo',
   'You can request now': 'Puwede ka nang mag-request',
   'You started a request but did not send it': 'May sinimulan kang request pero hindi mo pa nase-send',
   'Have these ready. Then open the form and send your request.': 'Ihanda ang mga ito. Tapos buksan ang form at i-send ang request mo.',
   'Open the form and send it.': 'Buksan ang form at i-send ito.',
   'Open the form': 'Buksan ang form',
   'Have these ready. Then send your request.': 'Ihanda ang mga ito. Tapos i-send ang request mo.',
   'Reloan now': 'Mag-reloan na',
   'Your request needs your papers': 'Kailangan ng papers ang request mo',
   'Send papers': 'I-send ang papers',
   'We are checking your papers': 'Chine-check namin ang papers mo',
   'We are checking your request': 'Chine-check namin ang request mo',
   'Our team is checking your request': 'Chine-check ng team namin ang request mo',
   'Moo-lenders can see your request': 'Nakikita na ng moo-lenders ang request mo',
   'We’ll tell you if a moo-lender funds it.': 'Sasabihan ka namin kapag may nag-fund.',
   'Answer it': 'Sagutin',
   '3 of 8 done. Continue where you stopped.': '3 sa 8 ang tapos. Ituloy kung saan ka huminto.',
   'Send it': 'I-send',
   'Send them': 'I-send',
   'Moo-lenders can’t see your request until you send it.': 'Hindi makikita ng moo-lenders ang request mo hangga’t hindi mo ito nase-send.',
   'Moo-lenders can’t see your request until you send them.':
      'Hindi makikita ng moo-lenders ang request mo hangga’t hindi mo nase-send ang mga ito.',
   'Nothing to do now. We will message you.': 'Wala kang kailangang gawin ngayon. Magme-message kami sa iyo.',
   'Nothing to do now. We will message you, usually within a day.':
      'Wala kang kailangang gawin ngayon. Magme-message kami sa iyo, kadalasan sa loob ng isang araw.',
   'Nothing to do now. We will message you, usually within 2 days.':
      'Wala kang kailangang gawin ngayon. Magme-message kami sa iyo, kadalasan sa loob ng 2 araw.',
   'This is taking longer than usual. Nothing to do now. We will message you.':
      'Mas matagal ito kaysa karaniwan. Wala kang kailangang gawin ngayon. Magme-message kami sa iyo.',
   'Sorry for the wait. Nothing to do now. We will message you.':
      'Pasensya na sa paghihintay. Wala kang kailangang gawin ngayon. Magme-message kami sa iyo.',
   'We got your answers.': 'Natanggap namin ang mga sagot mo.',
   'Nothing to do now.': 'Wala kang kailangang gawin ngayon.',
   'Your last request has ended': 'Tapos na ang huling request mo',
   'A request stays open for 7 days. You can send a new one.': 'Bukas ang request nang 7 araw. Puwede kang mag-send ng bago.',
   'You told us you can’t get a paper': 'Sinabi mo sa amin na hindi mo makuha ang isang papel',
   'Our team will tell you what to do.': 'Sasabihin sa iyo ng team namin ang gagawin.',
   'One more thing for our team': 'Isa pang bagay para sa team namin',
   'Slide down to send': 'I-slide pababa para mag-send',
   'Slide down to pay': 'I-slide pababa para magbayad',
   Sent: 'Naipadala',
   Reading: 'Binabasa',
   Deciding: 'Nagdedesisyon'
};
