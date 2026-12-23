// Filipino (simple Taglish) for the proof-of-income screens (/documents and the closed card), keyed by the exact English
// text. The drawn example papers stay in English, as the real ones are (DocExample).
// FIL: native check (the whole file)

// "today 4:25 AM", "Monday 4:25 PM": the page puts the day before the time, Filipino after it.
const DAYS: Record<string, string> = {
   today: 'ngayon',
   tomorrow: 'bukas',
   yesterday: 'kahapon',
   Monday: 'sa Lunes',
   Tuesday: 'sa Martes',
   Wednesday: 'sa Miyerkules',
   Thursday: 'sa Huwebes',
   Friday: 'sa Biyernes',
   Saturday: 'sa Sabado',
   Sunday: 'sa Linggo'
};
const timedLines: Record<string, string> = {};
for (const [day, araw] of Object.entries(DAYS)) {
   const past = araw.replace(/^sa /, 'noong ');
   for (const half of ['AM', 'PM']) {
      // Any time will do: one example teaches every number (phraseTranslation.ts).
      timedLines[`We’ll reply by ${day} 4:25 ${half}`] = `Sasagot kami bago mag-4:25 ${half} ${araw}`;
      timedLines[`Sent ${day} 4:25 ${half}`] = `Na-send ${past} 4:25 ${half}`;
      timedLines[`Sent 1 file ${day} 4:25 ${half}`] = `Na-send ang 1 file ${past} 4:25 ${half}`;
      timedLines[`Sent 2 files ${day} 4:25 ${half}`] = `Na-send ang 2 files ${past} 4:25 ${half}`;
   }
}

export const filipinoCoverageDocuments: Record<string, string> = {
   ...timedLines,

   // How do you earn?
   'A $60 loan needs proof of income. Pick one first.': 'Kailangan ng proof of income ang $60 loan. Pumili muna ng isa.',
   'I drive or deliver': 'Nagda-drive o nagde-deliver ako',
   'I sell online': 'Nagbebenta ako online',
   'I freelance online': 'Nagfe-freelance ako online',
   'Family sends me money': 'Pinapadalhan ako ng pamilya ko',

   // What can you send?
   'What can you send?': 'Ano ang puwede mong i-send?',
   'Send your pay paper and your money history.': 'I-send ang papel ng sahod mo at ang history ng pera mo.',
   'Says your pay': 'Sinasabi ang sahod mo',
   'Says what you earn': 'Sinasabi ang kinikita mo',
   'Shows it land': 'Kita na pumasok ito',
   'From your employer': 'Galing sa employer mo',
   'Screenshot from the My.SSS app': 'Screenshot mula sa My.SSS app',
   'Showing your salary coming in': 'Kita ang pagpasok ng sahod mo',
   'Showing your payouts coming in': 'Kita ang pagpasok ng payouts mo',
   'Showing your sales coming in': 'Kita ang pagpasok ng benta mo',
   'Showing customers paying you': 'Kita ang bayad ng mga customer mo',
   'Showing the money arriving': 'Kita ang pagdating ng pera',
   'Showing money coming in': 'Kita ang pagpasok ng pera',
   'Earnings screen': 'Screen ng kita mo sa app',
   'Shop income screen': 'Screen ng kita ng shop mo',
   'Barangay or DTI': 'Barangay o DTI',
   'PayPal, Wise or Payoneer': 'PayPal, Wise o Payoneer',
   'Your payment history': 'Payment history mo',
   'Remittance receipts': 'Mga resibo ng padala',
   'From your bank app or branch': 'Mula sa bank app o branch mo',

   // One document: what to send
   'A photo or screenshot of your latest payslip.': 'Photo o screenshot ng pinakabagong payslip mo.',
   'Your last 2–3 payslips.': 'Ang huling 2–3 payslips mo.',
   'A screenshot of your contributions list in the My.SSS app.': 'Screenshot ng listahan ng contributions mo sa My.SSS app.',
   'A screenshot of your contributions list showing the last 3 months.':
      'Screenshot ng listahan ng contributions mo, kita ang huling 3 buwan.',
   'Screenshots of your recent transaction history.': 'Screenshots ng transaction history mo nitong mga huling araw.',
   'Screenshots of your last 2–3 months of transaction history.': 'Screenshots ng transaction history mo sa huling 2–3 buwan.',
   'A screenshot of your earnings in the app, last 4 weeks.': 'Screenshot ng kita mo sa app, huling 4 na linggo.',
   'Screenshots of your earnings in the app, last 8 weeks or more.': 'Screenshots ng kita mo sa app, huling 8 linggo o higit pa.',
   'A screenshot of “My Income” or payouts in your seller app.': 'Screenshot ng “My Income” o payouts sa seller app mo.',
   'Screenshots of “My Income” or payouts for the last 2–3 months.': 'Screenshots ng “My Income” o payouts sa huling 2–3 buwan.',
   'A clear photo of your barangay or DTI permit, all 4 corners showing.':
      'Malinaw na photo ng barangay o DTI permit mo, kita ang 4 na sulok.',
   'A screenshot of your earnings or payments received.': 'Screenshot ng kita mo o ng mga natanggap mong bayad.',
   'Screenshots of your earnings for the last 2–3 months.': 'Screenshots ng kita mo sa huling 2–3 buwan.',
   'Screenshots of the payments you received recently.': 'Screenshots ng mga bayad na natanggap mo nitong huli.',
   'Screenshots of the payments you received in the last 2–3 months.': 'Screenshots ng mga bayad na natanggap mo sa huling 2–3 buwan.',
   'Your latest receipt or claim slip.': 'Ang pinakabagong resibo o claim slip mo.',
   'Your last 2–3 receipts, one for each month.': 'Ang huling 2–3 resibo mo, isa sa bawat buwan.',
   'Your latest statement, or screenshots from your bank app.': 'Ang pinakabagong statement mo, o screenshots mula sa bank app mo.',
   'Statements or screenshots for the last 2–3 months.': 'Statements o screenshots sa huling 2–3 buwan.',
   'Like this': 'Ganito',
   'Your name': 'Pangalan mo',
   'The dates': 'Mga petsa',
   'The money coming in': 'Ang pumapasok na pera',
   'Whole month': 'Buong buwan',
   'Net pay': 'Net pay',
   'This year': 'Ngayong taon',
   'All 4 corners': 'Lahat ng 4 na sulok',
   'Not only your balance': 'Hindi lang balance mo',
   'Not cropped or blurry': 'Hindi putol o malabo',
   'Not only one half': 'Hindi lang kalahati',
   'Not only one day': 'Hindi lang isang araw',
   'Not only orders or likes': 'Hindi lang orders o likes',
   'Not only your profile': 'Hindi lang profile mo',
   'Use a photo or PDF': 'Photo o PDF lang',
   'Max 10 MB': 'Hanggang 10 MB',
   'Too small to read': 'Masyadong maliit',
   'Add more': 'Magdagdag pa',
   'Add photos': 'Mag-add ng photos',
   'Add a photo or PDF': 'Mag-add ng photo o PDF',
   'Opening your photos…': 'Binubuksan ang photos mo…',
   'Can’t open your photos?': 'Hindi mabuksan ang photos mo?',
   'One photo is too small to read. Send the full screenshot, not a preview.':
      'Masyadong maliit ang isang photo. I-send ang buong screenshot, hindi ang preview.',
   'Add more screenshots until 3 months show.': 'Magdagdag pa ng screenshots hanggang makita ang 3 buwan.',
   '⚡ Clear photo = approved in about a minute.': '⚡ Malinaw na photo = approved sa loob ng mga 1 minuto.',
   'Note for the team': 'Note para sa team',
   'e.g. I get paid on the 15th and 30th': 'hal. Sumasahod ako tuwing 15 at 30',
   'Add a note': 'Mag-add ng note',
   'Send something else': 'Iba ang i-send ko',
   'Send 1 photo': 'I-send ang 1 photo',
   'Send 2 photos': 'I-send ang 2 photos',
   'Please sign in again, then send.': 'Mag-sign in ulit, tapos i-send.',
   'You’ve sent a lot today. Try again tomorrow, or message us.': 'Marami ka nang na-send ngayon. Subukan ulit bukas, o i-message kami.',
   'Couldn’t send. Check your connection and try again.': 'Hindi na-send. I-check ang internet mo at subukan ulit.',

   // Sending and checking
   'Uploading…': 'Ina-upload…',
   'Keep this screen open for a moment.': 'Huwag munang isara ang screen na ito.',
   'Uploading 1 of 3…': 'Ina-upload ang 1 sa 3…',
   'Checking your document': 'Tinitingnan ang document mo',
   'About a minute. Then your loan request goes out by itself.': 'Mga 1 minuto. Tapos kusang mase-send ang loan request mo.',
   'This takes about a minute. You can leave this page.': 'Mga 1 minuto ito. Puwede kang umalis sa page na ito.',
   'Reading your document 🔍': 'Binabasa ang document mo 🔍',
   'Checking the details…': 'Tinitingnan ang mga detalye…',
   'Stamping it ✓': 'Tinatatakan ✓',
   'Filing it safely 📁': 'Itinatabi nang maayos 📁',
   'All done! ✅': 'Tapos na! ✅',
   Uploaded: 'Na-upload na',
   'Reading your document': 'Binabasa ang document mo',
   'Checking the details': 'Tinitingnan ang mga detalye',
   'Read and checked': 'Nabasa at na-check na',

   // Their answers
   '1 quick question': '1 mabilis na tanong',
   '2 quick questions': '2 mabilis na tanong',
   'About your document. Your answer helps the team decide faster.':
      'Tungkol sa document mo. Mas mabilis makakapagdesisyon ang team kapag sumagot ka.',
   '1 quick question about your document, for the team.': '1 mabilis na tanong ng team tungkol sa document mo.',
   '2 quick questions about your document, for the team.': '2 mabilis na tanong ng team tungkol sa document mo.',
   'Add screenshot': 'Mag-add ng screenshot',
   'Send screenshot': 'I-send ang screenshot',
   'Send answer': 'I-send ang sagot',
   'Your answer': 'Sagot mo',
   'Add files instead': 'Files na lang ang i-add',
   'Or answer on Messenger: send “DOCS”': 'O sumagot sa Messenger: i-send ang “DOCS”',
   'Send “DOCS” on Messenger': 'I-message ang “DOCS”',
   'Thanks for your answers!': 'Salamat sa mga sagot mo!',

   // Where it stands
   'The team is reviewing your document.': 'Tinitingnan na ng team ang document mo.',
   'We’ll reply within 24 hours': 'Sasagot kami sa loob ng 24 na oras',
   'on Messenger and here. You don’t need to do anything until then.': 'sa Messenger at dito. Wala ka nang kailangang gawin hanggang doon.',
   'The team can check your document while lenders see it.': 'Puwedeng tingnan ng team ang document mo habang nakikita ito ng lenders.',
   'This is taking longer than usual.': 'Mas matagal ito kaysa karaniwan.',
   'Sorry! Message us on Facebook and we’ll check it right away.': 'Pasensya na! I-message kami sa Facebook at titingnan namin agad.',
   'Send my loan request': 'I-send ang loan request ko',
   'Send another document': 'Mag-send ng iba',
   'Back to my steps': 'Balik sa steps ko',
   'You’re approved! ✅': 'Approved ka na! ✅',
   'Your proof of income is verified.': 'Na-verify na ang proof of income mo.',
   'Approved by the team': 'In-approve ng team',
   'It helps your loan requests get funded. Repay on time to keep raising your limit.':
      'Nakakatulong ito para ma-fund ang loan requests mo. Magbayad on time para tuloy ang pagtaas ng limit mo.',

   // Send it again
   'Let’s try a clearer one': 'Subukan natin ang mas malinaw',
   'Let’s try that again': 'Subukan natin ulit',
   'We couldn’t confirm your income from this document for this loan.':
      'Hindi namin makumpirma ang kita mo sa document na ito para sa loan na ito.',
   'Sorry, please send it again': 'Pasensya na, paki-send ulit',
   'We couldn’t read your document — the problem was on our side.': 'Hindi namin nabasa ang document mo. Sa amin ang problema.',
   'We need a clearer document before the team can review it.': 'Kailangan namin ng mas malinaw na document bago ito tingnan ng team.',
   'What to send:': 'Ano ang ise-send:',
   'Why:': 'Bakit:',
   'Your latest payslip, or your GCash, Maya or bank history showing your name and the money you receive.':
      'Ang pinakabagong payslip mo, o GCash, Maya o bank history na kita ang pangalan mo at ang perang natatanggap mo.',
   'One recent GCash or Maya screenshot, bank statement or payslip, showing your name and the money you receive.':
      'Isang bagong GCash o Maya screenshot, bank statement o payslip, kita ang pangalan mo at ang perang natatanggap mo.',
   'Your last 2–3 months of GCash, Maya or bank history (screenshots are fine), or your latest payslips, showing your name and the money you receive.':
      'Ang huling 2–3 buwan ng GCash, Maya o bank history mo (okay ang screenshots), o ang pinakabagong payslips mo, kita ang pangalan mo at ang perang natatanggap mo.',
   'Send again': 'I-send ulit',
   'We can’t use this photo': 'Hindi namin magagamit ang photo na ito',
   'Message us and we’ll help you continue.': 'I-message kami at tutulungan ka naming magpatuloy.',
   'We couldn’t open your PDF: it is locked with a password. Please send screenshots of your history instead.':
      'Hindi namin mabuksan ang PDF mo: may password ito. Screenshots na lang ng history mo ang i-send.',
   'We couldn’t read your PDF. Please send screenshots of your history instead.':
      'Hindi namin mabasa ang PDF mo. Screenshots na lang ng history mo ang i-send.',
   'We couldn’t open that photo type. Please send a screenshot or a JPG/PNG photo instead.':
      'Hindi namin mabuksan ang ganyang klase ng photo. Screenshot o JPG/PNG photo ang i-send.',
   'We couldn’t read it clearly. Please retake it in good light with all 4 corners showing and the numbers sharp.':
      'Hindi namin mabasa nang malinaw. Kunan ulit sa maliwanag, kita ang 4 na sulok at malinaw ang mga numero.',
   'The amounts are cut off on this. Please send the PDF file from your app itself, not a screenshot of it. No PDF? Send the whole page, with the amount and balance showing on every line.':
      'Putol ang mga halaga rito. I-send ang PDF file mismo mula sa app mo, hindi ang screenshot nito. Walang PDF? I-send ang buong page, kita ang halaga at balance sa bawat linya.',
   'Some printed words on this photo came out wrong. Please message us on Facebook to continue.':
      'May mga salitang mali ang pagkaka-print sa photo na ito. I-message kami sa Facebook para magpatuloy.',
   'This isn’t a money paper. Send your payslip, or your GCash or bank history.':
      'Hindi ito papel tungkol sa pera. I-send ang payslip mo, o ang GCash o bank history mo.',
   'This is more than 2 months old. Please send your latest one.': 'Mahigit 2 buwan na ito. I-send ang pinakabago mo.',
   'This shows less than 2 months. Please send your last 2–3 months of history.':
      'Kulang sa 2 buwan ang nakikita rito. I-send ang huling 2–3 buwan ng history mo.',
   'We couldn’t see money coming in. Please send a history or statement that shows the money you receive.':
      'Wala kaming nakitang pumapasok na pera. I-send ang history o statement na kita ang perang natatanggap mo.',
   'We couldn’t approve it': 'Hindi namin ito ma-approve',
   'You can send a different document.': 'Puwede kang mag-send ng ibang document.',
   'Send a different document': 'Mag-send ng iba',

   // A locked PDF
   'Your PDF is locked 🔒': 'Naka-lock ang PDF mo 🔒',
   'Type its password and we’ll open it.': 'I-type ang password nito at bubuksan namin.',
   'From GCash?': 'Galing sa GCash?',
   'It is your surname in small letters + the last 4 digits of your number. Example: delacruz1234':
      'Apelyido mo sa maliliit na letra + huling 4 na numero ng number mo. Halimbawa: delacruz1234',
   'PDF password': 'Password ng PDF',
   'That didn’t open it. 1 try left.': 'Hindi ito nabuksan. 1 subok na lang.',
   'That didn’t open it. 4 tries left.': 'Hindi ito nabuksan. 4 na subok pa.',
   'We couldn’t check it. Please try again.': 'Hindi namin na-check. Subukan ulit.',
   'Used once to open this file. We never save it.': 'Isang beses lang gagamitin para buksan ang file. Hindi namin ito sine-save.',
   'Send screenshots instead': 'Screenshots na lang ang i-send',

   // The closed card (closedWords.ts): kind and final, never a reason
   'Your account': 'Account mo',
   'Thank you for repaying your loan 💜': 'Salamat sa pagbabayad ng loan mo 💜',
   'Thank you for being with Moodeng 💜': 'Salamat sa pagsama sa Moodeng 💜',
   'Thank you for applying 💜': 'Salamat sa pag-apply 💜',
   "We can't offer you another loan. We know that's not the news you wanted.":
      'Hindi ka na namin mabibigyan ng panibagong loan. Alam naming hindi ito ang balitang gusto mo.',
   "We can't offer you a loan. We know that's not the news you wanted.":
      'Hindi ka namin mabibigyan ng loan. Alam naming hindi ito ang balitang gusto mo.',
   "We can't offer you a new loan. We know that's not the news you wanted.":
      'Hindi ka namin mabibigyan ng bagong loan. Alam naming hindi ito ang balitang gusto mo.',
   "You don't owe us anything, and you don't need to send anything more.": 'Wala kang utang sa amin, at wala ka nang kailangang i-send.',
   "Please repay your current loan by its due date. You don't need to send us any more papers.":
      'Bayaran ang kasalukuyang loan mo bago ang due date. Wala ka nang kailangang i-send na papel.',
   "You don't need to send anything more.": 'Wala ka nang kailangang i-send.',
   "You don't need to send us any more papers. If you have a loan with us, please repay it by its due date.":
      'Wala ka nang kailangang i-send na papel. Kung may loan ka sa amin, bayaran ito bago ang due date.',
   "We can't offer you a loan yet": 'Hindi ka pa namin mabibigyan ng loan',
   'Please repay your current loan by its due date.': 'Bayaran ang kasalukuyang loan mo bago ang due date.',
   "You don't need to send anything until then.": 'Wala ka munang kailangang i-send hanggang doon.'
};

// "You can ask again from January 23."
const MONTHS: Record<string, string> = {
   January: 'Enero',
   February: 'Pebrero',
   March: 'Marso',
   April: 'Abril',
   May: 'Mayo',
   June: 'Hunyo',
   July: 'Hulyo',
   August: 'Agosto',
   September: 'Setyembre',
   October: 'Oktubre',
   November: 'Nobyembre',
   December: 'Disyembre'
};
for (const [month, buwan] of Object.entries(MONTHS))
   filipinoCoverageDocuments[`You can ask again from ${month} 23.`] = `Puwede kang mag-request ulit simula ${buwan} 23.`;
