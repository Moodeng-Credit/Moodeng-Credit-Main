// Filipino (simple Taglish) for sign-in inside Facebook and TikTok, confirming the email, opening the page in Chrome or
// Safari, changing a request, the proof link and the pre-screening's error lines (2026-12-24). Keyed by the exact English
// text. Words on another app's own buttons and menus stay in English, so they match what the person sees there.
// FIL: native check (the whole file)

const byName: Record<string, string> = {};
const APPS = ['Facebook', 'Messenger', 'Instagram', 'TikTok'];
for (const app of APPS) {
   byName[`Google sign-in doesn't work inside ${app}.`] = `Hindi gumagana ang Google sign-in sa loob ng ${app}.`;
   byName[`Works right here in ${app}: we'll email you an 8-digit code.`] =
      `Gumagana rito mismo sa ${app}: ie-email namin sa iyo ang 8-digit code.`;
   byName[`That ${app} name doesn't look right.`] = `Parang mali ang ${app} name na iyan.`;
}
byName["Google sign-in doesn't work inside this app."] = 'Hindi gumagana ang Google sign-in sa loob ng app na ito.';
for (const browser of ['Chrome', 'Safari']) {
   for (const app of APPS) {
      byName[`Google sign-in works in ${browser}, not inside ${app}.`] =
         `Gumagana ang Google sign-in sa ${browser}, hindi sa loob ng ${app}.`;
   }
   byName[`. Moodeng opens in ${browser}, already signed in.`] = `. Magbubukas ang Moodeng sa ${browser}, naka-sign in na.`;
   byName[`If ${browser} opens without Moodeng, paste it in the address bar.`] =
      `Kung bumukas ang ${browser} pero walang Moodeng, i-paste ito sa address bar.`;
   byName[`So you can paste it if ${browser} opens without Moodeng.`] = `Para ma-paste mo kung bumukas ang ${browser} pero walang Moodeng.`;
   byName[`${browser} opens straight on sign-up.`] = `Diretso sa sign-up ang bubuksan ng ${browser}.`;
   byName[`Add them in ${browser}. No sign-in needed.`] = `I-add ang mga ito sa ${browser}. Hindi kailangang mag-sign in.`;
}
for (const icon of ['⋮', '⋯']) byName[`Tap ${icon} at the top right`] = `I-tap ang ${icon} sa kanang itaas`;
for (const item of ['Open in Chrome', 'Open in external browser']) byName[`Tap “${item}”`] = `I-tap ang “${item}”`;
for (const month of ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']) {
   byName[`by ${month} 5, 2026`] = `hanggang ${month} 5, 2026`;
}

export const filipinoCoverageAccount: Record<string, string> = {
   ...byName,
   'Your wallet is not ready yet': 'Hindi pa handa ang wallet mo', // FIL: native check
   'Your request is saved.': 'Naka-save ang request mo.', // FIL: native check
   'This is taking too long. Your request is saved.': 'Masyado nang matagal. Naka-save ang request mo.', // FIL: native check
   'Still working. Keep this page open.': 'Ginagawa pa. Huwag isara ang page na ito.', // FIL: native check
   'No wallet yet': 'Wala pang wallet', // FIL: native check
   'We make it when you send a loan request.': 'Ginagawa namin ito kapag nag-send ka ng loan request.', // FIL: native check
   'Your loan shows here when it arrives': 'Makikita rito ang loan mo kapag dumating na', // FIL: native check
   'Here to borrow instead?': 'Gusto mo palang humiram?', // FIL: native check
   'We could not load your loans': 'Hindi namin ma-load ang mga loan mo', // FIL: native check
   'Nothing here': 'Walang laman dito', // FIL: native check
   'Show all': 'Ipakita lahat', // FIL: native check
   'We couldn’t load your dashboard. Check your internet, then try again.': 'Hindi namin ma-load ang dashboard mo. I-check ang internet mo, tapos subukan ulit.', // FIL: native check
   'Press and hold the box, then tap Paste.': 'Pindutin nang matagal ang box, tapos i-tap ang Paste.', // FIL: native check
   'Too big. Send a screenshot of it.': 'Masyadong malaki. Screenshot nito ang i-send.', // FIL: native check
   'All ✓': 'Lahat ✓', // FIL: native check
   'Your address': 'Address mo', // FIL: native check
   'Tick the box first': 'I-tick muna ang box', // FIL: native check
   'Paste your address first': 'I-paste muna ang address mo', // FIL: native check
   'Around': 'Mga', // FIL: native check
   'Not in Maya yet? Ask us': 'Wala pa sa Maya? Tanong lang', // FIL: native check
   'The page was loaded again. Please record this answer again.': 'Na-load ulit ang page. Paki-record ulit ang sagot na ito.', // FIL: native check
   'The page was loaded again. Please pick your file again.': 'Na-load ulit ang page. Piliin ulit ang file mo.', // FIL: native check
   'The page was loaded again. Please take or pick your photo again.': 'Na-load ulit ang page. Kumuha o pumili ulit ng photo.', // FIL: native check
   'The page was loaded again. Pick your photo again.': 'Na-load ulit ang page. Piliin ulit ang photo mo.', // FIL: native check
   'Your payment was sent.': 'Na-send na ang bayad mo.', // FIL: native check
   'We are writing it down. Do not pay again.': 'Isinusulat na namin ito. Huwag nang magbayad ulit.', // FIL: native check
   'Our team is checking it. Do not pay again.': 'Tinitingnan ito ng team namin. Huwag nang magbayad ulit.', // FIL: native check
   'Your payment went through. We are still writing it down. Do not pay again.': 'Pumasok na ang bayad mo. Isinusulat pa namin ito. Huwag nang magbayad ulit.', // FIL: native check
   'Look at your balance first, then try again.': 'Tingnan muna ang balance mo, tapos subukan ulit.', // FIL: native check
   'In your wallet:': 'Nasa wallet mo:', // FIL: native check
   'Still to add:': 'Idadagdag pa:', // FIL: native check
   'A short call with our team.': 'Maikling call kasama ang team namin.', // FIL: native check
   'Cash out your loan': 'I-cash out ang loan mo', // FIL: native check
   'Send it to GCash or your bank.': 'Ipadala sa GCash o bangko mo.', // FIL: native check
   'That code is wrong. Look at the newest text from Unisoft.': 'Mali ang code. Tingnan ang pinakabagong text mula sa Unisoft.', // FIL: native check
   'New code sent. Use the newest text from Unisoft.': 'Naipadala na ang bagong code. Gamitin ang pinakabagong text mula sa Unisoft.', // FIL: native check
   'No signal. Keep this page open: your answer goes out by itself.': 'Walang signal. Huwag isara ang page na ito: kusang maipapadala ang sagot mo.', // FIL: native check
   'Please tap an answer first.': 'Pumili muna ng sagot.', // FIL: native check
   'Please write your answer first.': 'Isulat muna ang sagot mo.', // FIL: native check
   'Couldn\'t book that time. Check your signal and try again.': 'Hindi na-book ang oras na iyan. I-check ang signal mo at subukan ulit.', // FIL: native check
   'Type a smaller amount.': 'Mag-type ng mas maliit na halaga.', // FIL: native check
   'Please write this in English so moo-lenders can read it.': 'Isulat ito sa English para mabasa ng mga moo-lender.', // FIL: native check
   'Can’t make it? Message us for a new time': 'Hindi ka puwede? I-message kami para sa bagong oras', // FIL: native check
   'Go to my dashboard': 'Pumunta sa dashboard ko', // FIL: native check
   'Your answers are saved. Press Back again to leave.': 'Naka-save ang mga sagot mo. Pindutin ulit ang Back para umalis.', // FIL: native check
   'This answer is not sent yet. Press Back again to go back without it.': 'Hindi pa naipapadala ang sagot na ito. Pindutin ulit ang Back para bumalik nang wala ito.', // FIL: native check
   'This code is too old': 'Luma na ang code na ito', // FIL: native check
   'We took the first 6. Message us to send the rest.': 'Kinuha namin ang unang 6. I-message kami para ipadala ang iba.', // FIL: native check
   'We took the first 6. Please add the rest too.': 'Kinuha namin ang unang 6. Paki-add din ang iba.', // FIL: native check

   // The interview: no signal, a browser that can't record, a file that is not a video, too many papers (2027-01-01)
   'Could not start. Check your connection and tap Start again.': 'Hindi nakapagsimula. Tingnan ang internet mo at i-tap ulit ang Start.', // FIL: native check
   'This browser can’t record. Use your phone’s camera, or type your answer.': 'Hindi makapag-record ang browser na ito. Gamitin ang camera ng phone mo, o i-type ang sagot mo.', // FIL: native check
   'That is not a video. Please record one.': 'Hindi ito video. Mag-record ng isa.', // FIL: native check
   'That video is empty. Please record it again.': 'Walang laman ang video. I-record ulit.', // FIL: native check
   'We can’t open that video. Please record it again.': 'Hindi namin mabuksan ang video. I-record ulit.', // FIL: native check
   'You can add 6 files here. We took the first 6.': '6 files lang ang puwede rito. Kinuha namin ang unang 6.', // FIL: native check
   // Sign in with Google from inside another app
   'at the top right, choose': 'sa kanang itaas, piliin ang',
   ', then tap Google there. Or use email below.': ', tapos i-tap ang Google doon. O gamitin ang email sa ibaba.',
   ', then tap Google there.': ', tapos i-tap ang Google doon.',
   'For Google, tap': 'Para sa Google, i-tap ang',
   'TikTok and email work here.': 'Gumagana rito ang TikTok at email.',

   // Confirm the email, then a password (accounts that started without one)
   'Email confirmed ✅': 'Na-confirm na ang email ✅',
   'Last step: set a password so you can sign in from any phone or browser.':
      'Huling hakbang: gumawa ng password para makapag-sign in ka sa kahit anong phone o browser.',
   'At least 8 characters': 'Hindi bababa sa 8 characters',
   'Open your email app and find our email sent to': 'Buksan ang email app mo at hanapin ang email namin na ipinadala sa',
   'Your email': 'Email mo',
   'your email': 'email mo',
   'Type the 8-digit code from the email we sent to': 'I-type ang 8-digit code mula sa email na ipinadala namin sa',
   'Or type the 8-digit code from the email we sent to': 'O i-type ang 8-digit code mula sa email na ipinadala namin sa',
   '(check spam too).': '(tingnan din ang spam).',
   'Confirm email': 'I-confirm ang email',

   // Add a phone number, saving
   'Enter the code we texted to 0917 123 4567.': 'Ilagay ang code na tinext namin sa 0917 123 4567.',
   'Saving...': 'Sine-save...',
   'Resending...': 'Ipinapadala ulit...',
   'Notifications are blocked in your browser settings. Allow them there, then try again.':
      'Naka-block ang notifications sa settings ng browser mo. I-allow doon, tapos subukan ulit.',
   'Push notifications on this device': 'Push notifications sa device na ito',

   // Instagram or TikTok name
   'Add your Instagram or TikTok. One is enough.': 'Ilagay ang Instagram o TikTok mo. Kahit isa lang.',
   'Check it': 'Tingnan',
   "I don't use these": 'Hindi ko ginagamit ang mga ito',

   // Change a request
   'Edit your request': 'I-edit ang request mo',
   'Close edit request': 'Isara',
   'How much (USDC)': 'Magkano (USDC)',
   "What it's for": 'Para saan ito',
   'Borrow $20.00, pay back': 'Hihiram ng $20.00, magbabayad ng',
   'in 2 parts:': 'sa 2 hati:',
   'You can only lower the amount here (up to $20). To borrow more, delete this request and ask again.':
      'Babaan lang ang puwede rito (hanggang $20). Para humiram ng mas malaki, i-delete ang request na ito at mag-request ulit.',
   'Pick a date 7 to 31 days from today.': 'Pumili ng petsa na 7 hanggang 31 araw mula ngayon.',

   // Loan request: what they pay back is low
   'For $20.00 over a month or less, moo-lenders usually look for at least':
      'Para sa $20.00 na isang buwan o mas maikli, kadalasang hanap ng moo-lenders ang hindi bababa sa',
   'For $20.00 over about 2 months, moo-lenders usually look for at least':
      'Para sa $20.00 na mga 2 buwan, kadalasang hanap ng moo-lenders ang hindi bababa sa',
   'For $20.00 over about 1.5 months, moo-lenders usually look for at least':
      'Para sa $20.00 na mga 1.5 buwan, kadalasang hanap ng moo-lenders ang hindi bababa sa',
   'back — about 10% a month. Requests below that rarely get funded.':
      'na ibabalik, mga 10% kada buwan. Bihirang mapondohan ang mas mababa roon.',
   'Use $24.00': 'Gamitin ang $24.00',
   'Keep $24.00 and send': 'Hayaan sa $24.00 at i-send',

   // The proof link
   'Please sign your promise first, above.': 'Pirmahan muna ang pangako mo sa itaas.',
   'This link is closed. Message us on Facebook and we’ll help.':
      'Sarado na ang link na ito. I-message kami sa Facebook at tutulungan ka namin.',
   'Message us on Facebook and we’ll send you a new one.': 'I-message kami sa Facebook at padadalhan ka namin ng bago.',
   'Tell us why, or what you can send instead': 'Sabihin kung bakit, o kung ano ang puwede mong i-send',
   '1 file sent before': '1 file na na-send dati',
   '2 files sent before': '2 files na na-send dati',
   'That’s 10, the most here at one time. Send these first, then add the rest.':
      '10 na iyan, ang pinakamarami rito nang sabay. I-send muna ang mga ito, tapos idagdag ang iba.',
   'Uploading 2 of 5': 'Ina-upload ang 2 sa 5',
   'Signed ✅': 'Pirmado na ✅',

   // Pre-screening: photos of them at work
   'We can’t see you in this photo yet. A photo of you at your farm, or your crops, works great 🙂':
      'Hindi ka pa namin makita sa photo. Ayos ang photo mo sa bukid, o ang mga tanim mo 🙂',
   'Too many tries. Take the photo now.': 'Masyado nang maraming subok. Kunan na ang photo ngayon.',
   'Could not start. Check your connection.': 'Hindi nakapagsimula. Tingnan ang internet mo.',
   'Your camera didn’t start. Tap the button again.': 'Hindi bumukas ang camera mo. I-tap ulit ang button.',
   'Tap the button again to open your camera.': 'I-tap ulit ang button para buksan ang camera mo.',
   'Could not take the photo. Try again.': 'Hindi nakunan ang photo. Subukan ulit.',
   'That photo is older than 2 months. Pick a newer one, or take a new one.':
      'Mahigit 2 buwan na ang photo na iyan. Pumili ng mas bago, o kumuha ng bago.',
   'That photo is old. Please take a new one now.': 'Luma na ang photo na iyan. Kumuha ng bago ngayon.',
   'Could not open that photo. Try again.': 'Hindi mabuksan ang photo na iyan. Subukan ulit.',
   'Your camera won’t open in this app. Tap “Continue” below to go on.':
      'Hindi mabuksan ang camera mo sa app na ito. I-tap ang “Magpatuloy” sa ibaba.',
   'Your camera won’t open in this app. Tap “Skip for now” below to go on.':
      'Hindi mabuksan ang camera mo sa app na ito. I-tap ang “I-skip muna” sa ibaba.',
   'Try another photo': 'Ibang photo',
   'Use this one': 'Gamitin ito',

   // Pre-screening: its other lines
   'Your camera didn’t start. Use your phone’s camera, or type your answer.':
      'Hindi bumukas ang camera mo. Gamitin ang camera ng phone mo, o i-type ang sagot mo.',
   'Tap Record again to open your camera.': 'I-tap ulit ang button para buksan ang camera mo.',
   'Too short. Please answer the question.': 'Masyadong maikli. Sagutin ang tanong.',
   'Write 2–3 sentences, like you would say it': 'Magsulat ng 2–3 pangungusap, parang sinasabi mo lang',
   'Your photo at work didn’t reach us. Take it again, then tap Next.':
      'Hindi dumating ang photo mo sa trabaho. Kunan ulit, tapos i-tap ang Susunod.',
   'Tell us which bills, like electricity or rent, so we understand.':
      'Sabihin kung anong bills, tulad ng kuryente o upa, para maintindihan namin.',
   'Could not send. Check your connection and tap Next again.': 'Hindi na-send. Tingnan ang internet mo at i-tap ulit ang Susunod.',
   'Could not send your files. Check your connection and tap Send again.':
      'Hindi na-send ang files mo. Tingnan ang internet mo at i-send ulit.',
   'Could not load the next step. Check your connection and tap Next again.':
      'Hindi mabuksan ang susunod na hakbang. Tingnan ang internet mo at i-tap ulit ang Susunod.',
   'You can still sign up.': 'Puwede ka pa ring mag-sign up.',
   'The team says you can keep going.': 'Sabi ng team, puwede kang magpatuloy.',
   'You’re all set here': 'Okay na ang lahat dito',
   'Go to Moodeng': 'Pumunta sa Moodeng',
   '🤳 Record a short video of yourself (camera needed)': '🤳 Mag-record ng maikling video ng sarili mo (kailangan ng camera)',
   '💼 Show us your job with your camera': '💼 Ipakita ang trabaho mo gamit ang camera',
   '📄 Send 1 month of proof of income': '📄 Mag-send ng 1 buwang proof of income',
   '💰 A few taps about your money, and proof of your income': '💰 Ilang tap tungkol sa pera mo, at proof ng kita mo',
   '🩺 One health question': '🩺 Isang tanong tungkol sa kalusugan',
   'Video 1 of 3': 'Video 1 sa 3',
   'So we know who we’ll meet on the call.': 'Para kilala namin kung sino ang makakausap sa call.',
   'A bit more please — 1 or 2 sentences.': 'Dagdagan pa nang kaunti, 1 o 2 pangungusap.',
   'Is this loan for it?': 'Para ba roon ang loan na ito?',
   'Add it above, then tap Next.': 'Idagdag sa itaas, tapos i-tap ang Susunod.',
   'Send my permit': 'I-send ang permit ko',
   'Send my COE': 'I-send ang COE ko',
   'Continue with the one I sent': 'Ituloy gamit ang na-send ko',
   'Say:': 'Sabihin:',
   'Earn $5 per friend': 'Kumita ng $5 bawat kaibigan',
   'Invite friends who borrow and repay.': 'Mag-invite ng kaibigang hihiram at magbabayad.',
   'Chomp the illegal OLA sharks!': 'Kagatin ang illegal OLA!',
   'Illegal OLAs and 5-6 lenders trap people with huge interest. Help Moodeng chase them away.':
      'Binabaon ng illegal OLA at 5-6 ang mga tao sa laki ng interest. Tulungan si Moodeng na palayasin sila.',
   'Move your finger to swim · tap to chomp · grab snacks for power':
      'Igalaw ang daliri para lumangoy · i-tap para kumagat · kumuha ng snacks para lumakas',
   'Move your finger to swim · tap to chomp': 'Igalaw ang daliri para lumangoy · i-tap para kumagat',
   'The sharks got you!': 'Nahuli ka ng mga pating!',
   '🎉 New best!': '🎉 Bagong best score!',
   'In real life, say no to illegal OLAs and 5-6. Moodeng has your back.':
      'Sa totoong buhay, tumanggi sa illegal OLA at 5-6. Kasama mo si Moodeng.',
   'Affiliate dashboard': 'Dashboard ng affiliate',
   'Your code isn’t ready yet': 'Hindi pa handa ang code mo',
   "Try again in a minute. If it still doesn't show, message us and we'll set it up.":
      'Subukan ulit pagkalipas ng isang minuto. Kung wala pa rin, i-message kami at aayusin namin.',
   'Profile not found': 'Hindi makita ang profile',
   'Sign in to see this profile': 'Mag-sign in para makita ang profile',
   'Profiles are for people with a Moodeng account.': 'Para sa mga may Moodeng account ang mga profile.',
   'Confirm your email first': 'I-confirm muna ang email mo',
   'Profiles open once your email is confirmed.': 'Makikita mo ang mga profile kapag na-confirm na ang email mo.',
   'Check the link and try again.': 'I-check ang link at subukan ulit.',
   'Optional. A photo or PDF of your COE.': 'Optional. Photo o PDF ng COE mo.',
   'The page with your name and the end date.': 'Ang page na may pangalan mo at petsa kung hanggang kailan.',
   'Screenshots or PDF. Up to 6 files.': 'Screenshots o PDF. Hanggang 6 na files.',
   'Send 1 file': 'I-send ang 1 file',
   'Send 2 files': 'I-send ang 2 files',
   '✓ 1 file sent': '✓ 1 file na-send na',
   '✓ 2 files sent': '✓ 2 files na-send na'
};
