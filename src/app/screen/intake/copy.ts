// Income questions: every word on the screens, English and Filipino (Taglish). Few words, one idea per
// screen; never "wallet"; nothing that says other people get other questions. The Filipino needs a check by
// a native speaker before launch.
import { BIZ_PHOTO_CARDS, bizAskFor, bizPhotoFor, CASH_PHOTO, PERMIT_PHOTO, PERMIT_TITLE, Q_BIZ_TITLE } from '@/lib/intake/business';
import {
   askPeriodDay,
   BANDS,
   bandRouteOf,
   type CardId,
   evidenceOn,
   famnameOk,
   type IntakeAnswers,
   type IntakeReads,
   isAbroad,
   type Lang,
   onMoneyIn,
   onPayroll,
   payMatchView,
   proofOnlyPhp,
   proofRead,
   richAppCard,
   type Text
} from '@/lib/intake/cards';
import { accountName } from '@/lib/intake/payroll';
import type { HowToStep } from '@/lib/statement/howto';

const t = (en: string, fil: string): Text => ({ en, fil });
const MONTHS: Record<Lang, string[]> = {
   en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Set', 'Okt', 'Nob', 'Dis']
};
/** "2026-12-15" → "Dec 15" (the payslip's payday on the one ask); unknown → "your last payday". */
const monthDay = (d: string | null, lang: Lang) =>
   d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${MONTHS[lang][Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : lang === 'fil' ? 'huling sahod mo' : 'your last payday';

export const langOf = (locale: string): Lang => (locale === 'fil' ? 'fil' : 'en');

export const CARD_COPY: Record<CardId, { title: Text; sub?: Text }> = {
   work: { title: t('What do you do for money?', 'Saan galing ang pera mo?') },
   famwho: { title: t('Who sends it?', 'Sino ang nagpapadala?') },
   famoften: { title: t('How often does it come?', 'Gaano kadalas ito dumarating?') },
   famwhen: { title: t('When does it usually arrive?', 'Kailan ito kadalasang dumarating?') },
   payday: { title: t('When is your payday?', 'Kailan ang sweldo mo?') },
   worktime: { title: t('How much do you work?', 'Gaano ka kadalas nagtatrabaho?') },
   sales: { title: t('About how much comes in from sales each month?', 'Mga magkano ang pumapasok mula sa benta kada buwan?') },
   mismatch: { title: t('Help us understand', 'Tulungan mo kaming maintindihan') },
   mismatch2: { title: t('Help us understand', 'Tulungan mo kaming maintindihan') },
   band: {
      title: t('How much comes in each month?', 'Magkano ang pumapasok kada buwan?'),
      sub: t('Your best guess is fine. You’ll show proof soon.', 'Okay lang kahit tantya. Magpapakita ka ng proof mamaya.')
   },
   side: { title: t('Any other money coming in?', 'May iba ka pa bang kita?') },
   proof: { title: t('Show your payslips', 'Ipakita ang payslips mo') }, // FIL: native check
   rent: {
      title: t('How much is your rent each month?', 'Magkano ang renta mo kada buwan?'), // FIL: native check
      sub: t('Thanks. A few more so your loan fits you.', 'Salamat. Ilan pa para tama ang loan mo.')
   },
   bills: {
      title: t('About how much are your bills each month?', 'Mga magkano ang bills mo kada buwan?'),
      sub: t('Electricity, water, internet, phone.', 'Kuryente, tubig, internet, load.')
   },
   billsby: { title: t('Who pays the bills where you live?', 'Sino ang nagbabayad ng bills kung saan ka nakatira?') },
   late: { title: t('Is any bill late right now?', 'May bill ka bang late ngayon?') },
   debts: {
      title: t('Do you owe money to anyone right now?', 'May utang ka ba ngayon?'),
      sub: t('So your loan fits you.', 'Para tama ang loan mo.')
   },
   appdebt: { title: t('About the lending app', 'Tungkol sa lending app') },
   bill: {
      title: t('Show one bill', 'Ipakita ang isang bill'),
      sub: t('Any recent bill with your name or address.', 'Kahit anong bagong bill na may pangalan o address mo.')
   },
   gcash: {
      title: t('Show your last 30 days in GCash', 'Ipakita ang huling 30 araw mo sa GCash'),
      sub: t('GCash → Transactions → screenshot.', 'GCash → Transactions → screenshot.')
   },
   g1: {
      title: t('Some payments look like betting. About how much a month?', 'May mga bayad na mukhang sugal. Mga magkano kada buwan?'),
      sub: t('No wrong answer.', 'Walang maling sagot.')
   },
   g2: { title: t('Has it ever made you miss a bill?', 'May bill ka na bang hindi nabayaran dahil dito?') },
   people: { title: t('Who do you support?', 'Sino ang sinusuportahan mo?') },
   purpose: { title: t('What is this loan for?', 'Para saan ang loan na ito?') },
   payback: { title: t('How will you pay it back?', 'Paano mo ito babayaran?') },
   backup: { title: t('If we can’t lend this time, what will you do?', 'Kung hindi kami makapagpautang ngayon, ano ang gagawin mo?') },
   // FULL LIST (switch signup_full_list): lending apps used before (people who do not owe one now).
   apphist: {
      title: t('Have you borrowed from a lending app before?', 'Nakautang ka na ba sa lending app dati?') // FIL: native check
   },
   // EVIDENCE cards (switch evidence_signup). **…** is drawn bold (boldText). The sellers' Q-START: EVIDENCE.runIt.
   jobstart: {
      title: t(
         'When did you **start** this job?',
         'Kailan ka **nagsimula** sa trabahong ito?' // FIL: native check
      )
   },
   lands: {
      title: t(
         'Where does your **pay land**?',
         'Saan **pumapasok** ang sweldo mo?' // FIL: native check
      )
   },
   gcredit: {
      title: t(
         'Do you use **GCredit or GLoan**?',
         'Gumagamit ka ba ng **GCredit o GLoan**?' // FIL: native check
      )
   },
   gscore: {
      title: t(
         'Take a screenshot of your **GScore**.',
         'Mag-screenshot ng **GScore** mo.' // FIL: native check
      )
   },
   // EVIDENCE business branch (switch evidence_business). The words live in the one table (src/lib/intake/business.ts);
   // a photo card's and a question's title come from it for their kind of business (cardTitle).
   biztype: { title: Q_BIZ_TITLE },
   biz0: { title: Q_BIZ_TITLE },
   biz1: { title: Q_BIZ_TITLE },
   biz2: { title: Q_BIZ_TITLE },
   biz3: { title: Q_BIZ_TITLE },
   bizq0: { title: Q_BIZ_TITLE },
   bizq1: { title: Q_BIZ_TITLE },
   permit: { title: PERMIT_TITLE },
   bizp: { title: PERMIT_PHOTO.title },
   bizc: { title: CASH_PHOTO.title },
   // SIGN-UP PAYROLL PATH (switch signup_payroll_path, people with a job). The cards' other words: PAYROLL below.
   jobkind: { title: t('What kind of job?', 'Anong klaseng trabaho?') }, // FIL: NEEDS A NATIVE SPEAKER CHECK
   payroute: { title: t('How do you get paid?', 'Paano ka sinasahuran?') }, // FIL: NEEDS A NATIVE SPEAKER CHECK
   payer: { title: t('Who pays you?', 'Sino ang nagbabayad sa iyo?') }, // FIL: NEEDS A NATIVE SPEAKER CHECK
   // Their client's pay, never our loan ("how do we reach Upwork?" was the first reading of the old title).
   abroad: {
      title: t('How does your client pay you?', 'Paano ka binabayaran ng client mo?'), // FIL: NEEDS A NATIVE SPEAKER CHECK
      sub: t('Your pay, not your loan.', 'Ang sahod mo, hindi ang loan mo.') // FIL: NEEDS A NATIVE SPEAKER CHECK
   },
   paymatch: { title: t('We found your pay', 'Nakita namin ang sahod mo') }, // FIL: NEEDS A NATIVE SPEAKER CHECK
   famsend: { title: t('Do you send money to family each month?', 'Nagpapadala ka ba ng pera sa pamilya buwan-buwan?') }, // FIL: NEEDS A NATIVE SPEAKER CHECK
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   famname: { title: t('Who sends it? Their first name', 'Sino ang nagpapadala? Ang first name nila'), sub: t('As it shows when they send.', 'Kung paano ito lumalabas kapag nagpapadala sila.') },
   // EVIDENCE apps recording (switch evidence_apps_recording). The card's own words: APPS below.
   apps: {
      title: t(
         '**Record your phone screen**. Swipe through all your apps, slowly.',
         '**I-record ang screen ng phone mo**. Dahan-dahang i-swipe ang lahat ng app mo.' // FIL: native check
      )
   }
};

/**
 * EVIDENCE apps recording (switch evidence_apps_recording): the recording card, its "Why?" line and its fallbacks
 * (screenshots, then the call). Never says what is looked for beyond "the money apps you use"; never a human check.
 * Steps per phone (src/lib/intake/apps.ts appsOsOf); the iPhone and Android steps are unverified on real phones.
 */
const APPS_SWIPE = t(
   'Swipe slowly through every page and folder of apps.',
   'Dahan-dahang i-swipe ang bawat page at folder ng apps.' // FIL: native check
);
export const APPS = {
   steps: {
      ios: [
         {
            ...t(
               'Open Control Centre and tap the record button.',
               'Buksan ang Control Centre at i-tap ang record button.' // FIL: native check
            ),
            pic: 'menu'
         },
         { ...APPS_SWIPE, pic: 'shot' },
         {
            ...t(
               'Tap the red time at the top to stop, then send it.',
               'I-tap ang pulang oras sa itaas para huminto, saka i-send.' // FIL: native check
            ),
            pic: 'file'
         }
      ],
      android: [
         {
            ...t(
               'Swipe down from the top and tap Screen record.',
               'Mag-swipe pababa mula sa itaas at i-tap ang Screen record.' // FIL: native check
            ),
            pic: 'menu'
         },
         { ...APPS_SWIPE, pic: 'shot' },
         {
            ...t(
               'Tap stop in the notification, then send it.',
               'I-tap ang stop sa notification, saka i-send.' // FIL: native check
            ),
            pic: 'file'
         }
      ],
      other: [
         {
            ...t(
               'Start your phone’s screen recording.',
               'Simulan ang screen recording ng phone mo.' // FIL: native check
            ),
            pic: 'menu'
         },
         { ...APPS_SWIPE, pic: 'shot' },
         {
            ...t(
               'Stop the recording, then send it.',
               'Itigil ang recording, saka i-send.' // FIL: native check
            ),
            pic: 'file'
         }
      ]
   } satisfies Record<'ios' | 'android' | 'other', HowToStep[]>,
   keepShort: t(
      'Keep it under 20 seconds.',
      'Hanggang 20 segundo lang.' // FIL: native check
   ),
   privacy: t(
      'We never post it or show it to anyone outside our team.',
      'Hindi namin ito ipo-post o ipapakita sa kahit sino sa labas ng team namin.' // FIL: native check
   ),
   sendRecording: t(
      'Send recording',
      'I-send ang recording' // FIL: native check
   ),
   why: t(
      'Why?',
      'Bakit?' // FIL: native check
   ),
   whyLine: t(
      'We look at the money apps you use.',
      'Tinitingnan namin ang mga money app na gamit mo.' // FIL: native check
   ),
   cantRecord: t(
      'I can’t record',
      'Hindi ako maka-record' // FIL: native check
   ),
   shotsLine: t(
      '**Take screenshots of every page of apps** (up to 8).',
      '**I-screenshot ang bawat page ng apps** (hanggang 8).' // FIL: native check
   ),
   sendShots: t(
      'Send screenshots',
      'I-send ang mga screenshot' // FIL: native check
   ),
   callLine: t(
      'Still stuck? **Show us in your call**.',
      'Hindi pa rin? **Ipakita sa amin sa call mo**.' // FIL: native check
   ),
   // Variety: the fallback's own line in the speech bubble (the body then has only the button).
   callTitle: t(
      'No problem. **Show us** in your call.',
      'Okay lang. **Ipakita sa amin** sa call mo.' // FIL: native check
   ),
   tooBig: t(
      'That recording is too big. Record again, under 15 seconds.',
      'Masyadong malaki ang recording. Mag-record ulit, hanggang 15 segundo.' // FIL: native check
   ),
   stillTooBig: t(
      'Still too big. Screenshots work too.',
      'Masyado pa ring malaki. Puwede rin ang screenshots.' // FIL: native check
   ),
   tooFast: t(
      'Too fast to read. Record again, a bit slower.',
      'Masyadong mabilis para mabasa. Mag-record ulit, mas mabagal.' // FIL: native check
   ),
   notHome: t(
      'Show your home screen with your apps.',
      'Ipakita ang home screen na may mga app mo.' // FIL: native check
   ),
   badVideo: t(
      'Please send a video from your gallery.',
      'Magpadala ng video mula sa gallery mo.' // FIL: native check
   )
};

/** EVIDENCE business branch: the photo cards' buttons and the questions' boxes. */
export const BIZ = {
   takePhoto: t(
      'Take photo',
      'Kumuha ng picture' // FIL: native check
   ),
   record: t(
      'Record',
      'Mag-record' // FIL: native check
   ),
   inPesos: t(
      'In pesos',
      'Sa piso' // FIL: native check
   ),
   howMany: t(
      'Number',
      'Bilang' // FIL: native check
   ),
   otherWhat: t(
      'What is it?',
      'Ano ito?' // FIL: native check
   ),
   tooBigVideo: t(
      'That video is too long. Keep it to 20 seconds.',
      'Masyadong mahaba ang video. 20 segundo lang.' // FIL: native check
   )
};

/**
 * EVIDENCE business branch: the online-selling question's figure, from a photo the server read as asked (the orders
 * this month on the seller dashboard or the orders list). Null = ask without a figure.
 */
export const bizFigureOf = (card: 'bizq0' | 'bizq1', answers: IntakeAnswers, reads: IntakeReads): number | null => {
   const ask = bizAskFor(card, answers.biztype);
   if (!ask?.figure) return null;
   for (const id of ask.figure.photos)
      for (const c of BIZ_PHOTO_CARDS.slice(0, 4)) {
         const b = reads[c]?.biz;
         const n = b?.photo === id && b.matches_ask ? b.numbers[ask.figure.number] : null;
         if (typeof n === 'number' && Number.isFinite(n) && n > 0) return n;
      }
   return null;
};

/** EVIDENCE (switch evidence_signup): the words of the new cards. Every Filipino line still needs a native speaker's read. */
export const EVIDENCE = {
   runIt: t(
      'How long have you **run** it?',
      'Gaano mo na ito katagal **pinapatakbo**?' // FIL: native check
   ),
   months: {
      en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      // FIL: native check
      fil: ['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre']
   },
   shortMonths: {
      en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      // FIL: native check
      fil: ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Set', 'Okt', 'Nob', 'Dis']
   },
   // The proof card's exact action: what to send, for which month; the button repeats it.
   // FIL: native check (these names are kept in English in Filipino too)
   what: {
      gcash: t('GCash history', 'GCash history'),
      maya: t('Maya history', 'Maya history'),
      bank: t('bank statement', 'bank statement'),
      payslip: t('payslip', 'payslip')
   },
   sendTitle: (what: Text, month: Text) =>
      t(
         `Send your **${what.en}** for **${month.en}**.`,
         `I-send ang **${what.fil}** mo para sa **${month.fil}**.` // FIL: native check
      ),
   sendButton: (what: Text) =>
      t(
         `Send ${what.en}`,
         `I-send ang ${what.fil}` // FIL: native check
      ),
   otherApp: t(
      'I use another app',
      'Iba ang app ko' // FIL: native check
   ),
   otherThing: t(
      'Send something else',
      'Iba ang ipapadala ko' // FIL: native check
   ),
   // R-SEEN: after a read.
   seenTitle: t(
      'Got it. Here is **what I see**.',
      'Natanggap. Ito ang **nakikita ko**.' // FIL: native check
   ),
   seenWrong: t(
      'This is wrong',
      'Mali ito' // FIL: native check
   ),
   moneyIn: (peso: string) =>
      t(
         `Money in: ${peso}`,
         `Pumasok: ${peso}` // FIL: native check
      ),
   payIs: (peso: string) =>
      t(
         `Pay: ${peso}`,
         `Sweldo: ${peso}` // FIL: native check
      ),
   // FIL: native check (document names kept in English in Filipino too)
   kinds: {
      gcash_history: t('GCash history', 'GCash history'),
      maya_history: t('Maya history', 'Maya history'),
      bank_statement: t('Bank statement', 'Bank statement'),
      payslip: t('Payslip', 'Payslip'),
      remittance: t('Remittance', 'Remittance'),
      business_permit: t('Business permit', 'Business permit'),
      gig_earnings: t('Earnings screen', 'Earnings screen'),
      seller_payout: t('Seller payouts', 'Seller payouts'),
      freelance_earnings: t('Freelance earnings', 'Freelance earnings'),
      sss_contributions: t('SSS contributions', 'SSS contributions')
   } as Record<string, Text>,
   // S-GSCORE and its fallbacks (spec section 5; the emailed history is not offered for GScore).
   sendScreenshot: t(
      'Send screenshot',
      'I-send ang screenshot' // FIL: native check
   ),
   cant: t(
      'I can’t',
      'Hindi ko kaya' // FIL: native check
   ),
   photoLine: t(
      'Screenshot blocked? Ask someone to **take a photo of your screen** with their phone.',
      'Ayaw mag-screenshot? Magpa-**picture ng screen mo** gamit ang phone ng iba.' // FIL: native check
   ),
   sendPhoto: t(
      'Send photo',
      'I-send ang photo' // FIL: native check
   ),
   callLine: t(
      'Still stuck? **Show it to us in your call**. Keep the app open on another phone.',
      'Hindi pa rin? **Ipakita sa amin sa call mo**. Buksan ang app sa ibang phone.' // FIL: native check
   ),
   // Variety: the GScore fallback's own line in the speech bubble, and the one line left under it.
   callTitle: t(
      'No problem. **Show it to us** in your call.',
      'Okay lang. **Ipakita sa amin** sa call mo.' // FIL: native check
   ),
   callKeepOpen: t(
      'Keep the app open on another phone.',
      'Buksan ang app sa ibang phone.' // FIL: native check
   ),
   inTheCall: t(
      'Okay, in the call',
      'Sige, sa call' // FIL: native check
   ),
   readAgain: t(
      'We couldn’t read that. Try again.',
      'Hindi namin ito mabasa. Subukan ulit.' // FIL: native check
   ),
   // The how-to steps that say "30 days", made the month the title asks for ({m} = month name, {d} = its last day).
   stepLoadTo: (m: Text): Text =>
      t(
         `Tap Load More until you see ${m.en} 1`,
         `I-tap ang Load More hanggang makita ang ${m.fil} 1` // FIL: native check
      ),
   stepShot: (m: Text, d: number): Text =>
      t(
         `Screenshot every page from ${m.en} 1 to ${m.en} ${d}`,
         `I-screenshot ang bawat page mula ${m.fil} 1 hanggang ${m.fil} ${d}` // FIL: native check
      ),
   stepChoose: (m: Text, d: number): Text =>
      t(
         `Choose ${m.en} 1 to ${m.en} ${d}`,
         `Piliin ang ${m.fil} 1 hanggang ${m.fil} ${d}` // FIL: native check
      ),
   // Read-then-ask follow-ups (src/lib/intake/followups.ts). Amount, date and name come from the read, never an AI.
   askSender: (peso: string, date: Text, sender: string) =>
      t(
         `**${peso}** came in on **${date.en}** from **${sender}**. Who is that?`,
         `**${peso}** ang pumasok noong **${date.fil}** mula kay **${sender}**. Sino iyon?` // FIL: native check
      ),
   askCashIn: (peso: string, date: Text) =>
      t(
         `You put in **${peso} cash** on **${date.en}**. Where was it from?`,
         `Nag-cash in ka ng **${peso}** noong **${date.fil}**. Saan ito galing?` // FIL: native check
      ),
   askDeduct: (peso: string, label: string) =>
      t(
         `**${peso}** goes to **${label}** each payday. Still paying it?`,
         `**${peso}** ang napupunta sa **${label}** kada sweldo. Binabayaran mo pa ba?` // FIL: native check
      ),
   askLump: (peso: string) =>
      t(
         `**${peso}** was taken from your pay. What is the **biggest part**?`,
         `**${peso}** ang kinaltas sa sweldo mo. Ano ang **pinakamalaking parte**?` // FIL: native check
      ),
   askLumpAmount: t(
      'How much goes to it each payday?',
      'Magkano ang napupunta rito kada sweldo?' // FIL: native check
   ),
   askOtherWho: t(
      'Who is it?',
      'Sino ito?' // FIL: native check
   ),
   askOtherFrom: t(
      'Where was it from?',
      'Saan ito galing?' // FIL: native check
   ),
   // F-HALF: the "send the other half" payslip step, in the spec's words (only with the switch on).
   half: (got: string, need: string) =>
      t(
         `This payslip is **${got}**. Now send **${need}**.`,
         `Ang payslip na ito ay **${got}**. Ngayon, i-send ang **${need}**.` // FIL: native check
      ),
   halfButton: t(
      'Send the other half',
      'I-send ang kabilang kalahati' // FIL: native check
   ),
   halfOnce: t(
      'I am paid once a month',
      'Isang beses lang ako sinasahuran kada buwan' // FIL: native check
   )
};
/**
 * EVIDENCE variety (switch evidence_signup): the "part done" screens between the parts of sign-up and the "Photo 1 of 5"
 * label (src/lib/intake/variety.ts). No meter, no percentage. Every line says what really follows for this person.
 */
export const PARTS = {
   names: {
      about: t(
         'Your work',
         'Ang trabaho mo' // FIL: native check
      ),
      papers: t(
         'Your money',
         'Ang pera mo' // FIL: native check
      )
   },
   // The photos part is named by what is in it.
   photosName: {
      photos: t(
         'A few photos',
         'Ilang photo' // FIL: native check
      ),
      recording: t(
         'A screen recording',
         'Isang screen recording' // FIL: native check
      ),
      both: t(
         'Photos and a recording',
         'Mga photo at isang recording' // FIL: native check
      ),
      video: t(
         'A short video',
         'Isang maikling video' // FIL: native check
      ),
      videoBoth: t(
         'A video and a recording',
         'Isang video at isang recording' // FIL: native check
      )
   },
   done: (k: number, n: number) =>
      t(
         `**Part ${k} of ${n}** done.`,
         `Tapos na ang **Part ${k} ng ${n}**.` // FIL: native check
      ),
   nextMoneyLine: t(
      'Next: your money.',
      'Susunod: ang pera mo.' // FIL: native check
   ),
   onlyPhotos: t(
      'Only photos left.',
      'Mga photo na lang ang natitira.' // FIL: native check
   ),
   photosAndRecording: t(
      'Photos and one screen recording left.',
      'Mga photo at isang screen recording na lang ang natitira.' // FIL: native check
   ),
   oneRecording: t(
      'One screen recording left.',
      'Isang screen recording na lang ang natitira.' // FIL: native check
   ),
   onlyVideo: t(
      'Only a short video left.',
      'Isang maikling video na lang.' // FIL: native check
   ),
   videoAndRecording: t(
      'A short video and one screen recording left.',
      'Isang maikling video at isang screen recording na lang ang natitira.' // FIL: native check
   ),
   nextMoney: t(
      'Next: your money',
      'Susunod: ang pera mo' // FIL: native check
   ),
   nextRecording: t(
      'Next: screen recording',
      'Susunod: screen recording' // FIL: native check
   ),
   nextPhotos: (n: number) =>
      n === 1
         ? t(
              'Next: 1 photo',
              'Susunod: 1 photo' // FIL: native check
           )
         : t(
              `Next: ${n} photos`,
              `Susunod: ${n} photo` // FIL: native check
           ),
   nextVideo: t(
      'Next: a short video',
      'Susunod: isang maikling video' // FIL: native check
   ),
   photoOf: (i: number, n: number) =>
      t(
         `Photo ${i} of ${n}`,
         `Photo ${i} ng ${n}` // FIL: native check
      )
};
type PhotoPart = { photos: number; video: boolean; apps: boolean };
/** The photos part's name, by what is in it. */
export const photosPartName = (p: PhotoPart) =>
   p.photos > 0
      ? p.apps
         ? PARTS.photosName.both
         : PARTS.photosName.photos
      : p.video
        ? p.apps
           ? PARTS.photosName.videoBoth
           : PARTS.photosName.video
        : PARTS.photosName.recording;
/** A part-done screen's words: the line after "Part k of n done." and the button. */
export const partDoneCopy = (pd: PhotoPart & { done: number; first: 'photo' | 'video' | 'recording' | null }) => {
   if (pd.done === 1) return { tail: PARTS.nextMoneyLine, button: PARTS.nextMoney };
   const tail =
      pd.photos > 0
         ? pd.apps
            ? PARTS.photosAndRecording
            : PARTS.onlyPhotos
         : pd.video
           ? pd.apps
              ? PARTS.videoAndRecording
              : PARTS.onlyVideo
           : PARTS.oneRecording;
   const button = pd.first === 'video' ? PARTS.nextVideo : pd.first === 'recording' ? PARTS.nextRecording : PARTS.nextPhotos(pd.photos);
   return { tail, button };
};
/** The month name for the upload card (month = 0..11, from src/lib/intake/evidence.ts lastFullMonth). */
export const monthText = (month: number): Text => t(EVIDENCE.months.en[month] ?? '', EVIDENCE.months.fil[month] ?? '');
/**
 * The exact-action card's how-to steps (src/lib/statement/howto.ts) with every "30 days" step made the same month
 * the title asks for: "Choose November 1 to November 30". Only the evidence card calls this; howto.ts is unchanged.
 */
export const monthSteps = (steps: readonly HowToStep[], month: number, days: number): HowToStep[] =>
   steps.map((s) => {
      if (!/30 days/.test(s.en)) return s;
      const m = monthText(month);
      const words = /Load More/.test(s.en) ? EVIDENCE.stepLoadTo(m) : s.pic === 'shot' ? EVIDENCE.stepShot(m, days) : EVIDENCE.stepChoose(m, days);
      return { pic: s.pic, en: words.en, fil: words.fil };
   });
/** "Nov 1 – Nov 30" from two YYYY-MM-DD dates. */
export const datesText = (from: string, to: string, lang: Lang) => {
   const d = (iso: string) => `${EVIDENCE.shortMonths[lang][Number(iso.slice(5, 7)) - 1] ?? ''} ${Number(iso.slice(8, 10))}`;
   return from === to ? d(from) : `${d(from)} – ${d(to)}`;
};
/** ₱8,400 (whole pesos), as the read recap shows money. */
export const pesoText = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/**
 * A read-then-ask follow-up's question (src/lib/intake/followups.ts), with the read's own amount, date and name filled
 * in. **…** is drawn bold.
 */
export const followupTitle = (f: { kind: 'sender' | 'cash_in' | 'deduct' | 'lump'; php: number; date: string | null; text: string | null }, lang: Lang): string => {
   const day: Text = f.date ? t(datesText(f.date, f.date, 'en'), datesText(f.date, f.date, 'fil')) : t('', '');
   const peso = pesoText(f.php);
   if (f.kind === 'sender') return EVIDENCE.askSender(peso, day, f.text ?? '')[lang];
   if (f.kind === 'cash_in') return EVIDENCE.askCashIn(peso, day)[lang];
   if (f.kind === 'deduct') return EVIDENCE.askDeduct(peso, f.text ?? '')[lang];
   return EVIDENCE.askLump(peso)[lang];
};

/** The proof card follows their money: one payslip / money coming in / the money coming in (family). */
export const PROOF_COPY: Record<'job' | 'sell' | 'family', { title: Text; needs: Text[]; cta: Text }> = {
   job: {
      // George 2026-12-20: people send one half. "Payslips" + the ✓ / ✗ pictures (both: 1–15 and 16–30) under these.
      title: t('Show your payslips', 'Ipakita ang payslips mo'), // FIL: native check
      needs: [
         t('A photo or a screenshot', 'Photo o screenshot'),
         t('The whole page', 'Buong page'),
         t('From this month or last month', 'Ngayong buwan o last month')
      ],
      cta: t('Add your payslips', 'Ilagay ang payslips mo') // FIL: native check
   },
   sell: {
      title: t('Show money coming in', 'Ipakita ang perang pumapasok'),
      needs: [
         t('A payslip, or a screenshot of money you receive', 'Payslip, o screenshot ng perang natatanggap mo'),
         t('The whole page', 'Buong page'),
         t('From this month or last month', 'Ngayong buwan o last month')
      ],
      cta: t('Add your proof', 'Ilagay ang proof mo')
   },
   family: {
      title: t('Show the money coming in', 'Ipakita ang perang dumarating'),
      needs: [
         t('GCash or remittance history', 'GCash o remittance history'),
         t('The last 2 or 3 months', 'Huling 2 o 3 buwan'),
         t('With the sender’s name showing', 'Kita ang pangalan ng nagpadala')
      ],
      cta: t('Add your history', 'Ilagay ang history mo')
   }
};

/**
 * SIGN-UP PAYROLL PATH (switch signup_payroll_path): the job card, "How do you get paid?", the one "we look at" line on
 * each paper, "Your pay", and money sent to family. Never says how limits work.
 */
// FIL: NEEDS A NATIVE SPEAKER CHECK (every Filipino line in PAYROLL).
export const PAYROLL = {
   company: t('Company name', 'Pangalan ng kumpanya'),
   companyHint: t('As it shows on your payslip.', 'Kung ano ang nakasulat sa payslip mo.'),
   companyBad: t('Type the real name. “Okay” or “my company” won’t work.', 'I-type ang totoong pangalan. Hindi puwede ang “okay” o “kumpanya ko”.'),
   // Review P9: a link typed as a name (the company, the bank, who sends family money). FIL: NEEDS A NATIVE SPEAKER CHECK
   companyLink: t('Type the company’s name, not a link.', 'I-type ang pangalan ng kumpanya, hindi link.'),
   nameLink: t('Type the name, not a link.', 'I-type ang pangalan, hindi link.'),
   // Review A8 (corrected): only a legal form, nothing else ("Inc", "Co.", "Philippines Inc"). FIL: NEEDS A NATIVE SPEAKER CHECK
   companyGeneral: t('Type the company’s name.', 'I-type ang pangalan ng kumpanya.'),
   clientGeneral: t('Type your client’s name.', 'I-type ang pangalan ng client mo.'),
   // Review A6: the client's name typed as a link. FIL: NEEDS A NATIVE SPEAKER CHECK
   clientLink: t('Type your client’s name, not a link.', 'I-type ang pangalan ng client mo, hindi link.'),
   // The job asked once: what they typed before the cards, asked back as one tap.
   jobRight: (kind: { en: string; fil: string }, company: string) => {
      const end = company.endsWith('.') ? '' : '.';
      return t(`${kind.en} at ${company}${end} Right?`, `${kind.fil} sa ${company}${end} Tama ba?`);
   },
   yes: t('Yes', 'Oo'),
   change: t('Change', 'Palitan'),
   when: t('How often?', 'Gaano kadalas?'),
   often: {
      once: t('Once a month', 'Isang beses sa buwan'),
      twice: t('Twice a month', 'Dalawang beses sa buwan'),
      weekly: t('Every week', 'Linggo-linggo'),
      changes: t('It changes', 'Paiba-iba')
   },
   day: t('What day?', 'Anong araw?'),
   days: t('Tap your 2 paydays', 'I-tap ang 2 araw ng sahod mo'),
   lastDay: t('Last day', 'Huling araw'),
   amount: t('How much each time?', 'Magkano kada sahod?'),
   amountMonth: t('How much in a normal month?', 'Magkano sa karaniwang buwan?'),
   amountHint: t('What you actually receive.', 'Ang talagang natatanggap mo.'),
   amountOne: t('Just one payday, not the whole month.', 'Isang sahod lang, hindi ang buong buwan.'),
   monthTwice: (each: string, month: string) => t(`${each} each time = ${month} a month. Right?`, `${each} kada sahod = ${month} sa isang buwan. Tama ba?`),
   monthWeekly: (each: string, month: string) =>
      t(`${each} every week = about ${month} a month. Right?`, `${each} kada linggo = mga ${month} sa isang buwan. Tama ba?`),
   monthYes: t('Yes, that’s right', 'Oo, tama'),
   monthNo: t('No, change it', 'Hindi, babaguhin ko'),
   // One line on each paper: what we look at.
   proofLook: t('We look at your take-home pay.', 'Tinitingnan namin ang take-home pay mo.'),
   // A CLIENT ABROAD: the papers card, the client's name and the button.
   abroadProof: t('Show your contract, invoice or earnings screen', 'Ipakita ang contract, invoice o earnings screen mo'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   abroadProofLook: t('We look at who pays you and how much.', 'Tinitingnan namin kung sino ang nagbabayad sa iyo at magkano.'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   abroadProofCta: t('Add it', 'Idagdag'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   // Its own three lines (review A11: never the payslip's "From this month or last month"). FIL: NEEDS A NATIVE SPEAKER CHECK
   abroadProofNeeds: [
      t('A photo or a screenshot', 'Photo o screenshot'),
      t('Shows the client’s name', 'Kita ang pangalan ng client'),
      t('Shows what they pay you', 'Kita kung magkano ang bayad nila sa iyo')
   ],
   client: t('Client or company name', 'Pangalan ng client o kumpanya'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   clientHint: t('As it shows when they pay you.', 'Kung paano ito lumalabas kapag binabayaran ka nila.'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   // A client abroad: the money sits in Wise / PayPal / Upwork first; we ask where they take it out in pesos.
   takeOut: t('Where do you take it out?', 'Saan mo ito kinukuha?'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   takeOutHint: t('GCash, Maya or bank: where it lands in pesos.', 'GCash, Maya o bangko: kung saan ito pumapasok bilang piso.'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   pesosEach: t('About how much lands each time, in pesos?', 'Mga magkano ang pumapasok kada bayad, sa piso?'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   pesosMonth: t('About how much in a normal month, in pesos?', 'Mga magkano sa karaniwang buwan, sa piso?'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   // Always the last 30 days (a payday 31 days back would fall off a "from your last payday" history).
   historyTitle: (account: string) => t(`Show your ${account} history, last 30 days`, `Ipakita ang ${account} history mo, huling 30 araw`), // FIL: NEEDS A NATIVE SPEAKER CHECK
   historyLook: t('We look for your pay coming in.', 'Hinahanap namin ang pagpasok ng sahod mo.'),
   // "Your pay": found, or not seen.
   found: t('We found your pay', 'Nakita namin ang sahod mo'),
   foundThanks: t('Thank you.', 'Salamat.'),
   notSeen: t('We can’t see your pay here.', 'Hindi namin makita ang sahod mo dito.'),
   // Unnamed pay: the payslip's payday is not on the history (asked once), or it waits for a person (nothing said).
   showDay: (day: string) => t(`Add the history that shows ${day}`, `Idagdag ang history na may ${day}`), // FIL: NEEDS A NATIVE SPEAKER CHECK
   gotIt: t('Got it. Thank you.', 'Natanggap na. Salamat.'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   addShot: t('Add another screenshot', 'Magdagdag ng isa pang screenshot'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   addShotSub: t('Make sure your last payday is on it.', 'Siguraduhing nandoon ang huling sahod mo.'), // FIL: NEEDS A NATIVE SPEAKER CHECK
   notAccount: (account: string) => t(`Not ${account}? Change it`, `Hindi ${account}? Palitan`),
   anyway: t('Continue anyway', 'Tuloy pa rin'),
   continue: t('Continue', 'Tuloy'),
   save: t('Save', 'I-save'),
   // Money to family.
   famAmount: t('About how much a month?', 'Mga magkano kada buwan?'),
   // SELLERS AND FAMILY MONEY: where the money comes in, and the one "we look at" line on its history.
   landsSell: t('Where does the **money come in**?', 'Saan **pumapasok** ang pera?'),
   landsFamily: t('Where does it **arrive**?', 'Saan ito **dumarating**?'),
   historyIn: (account: string) => t(`Show your last 30 days in ${account}`, `Ipakita ang huling 30 araw mo sa ${account}`),
   lookCustomers: t('We look for money coming in from customers.', 'Hinahanap namin ang perang pumapasok mula sa mga customer.'),
   lookFrom: (name: string) => t(`We look for the money from ${name}.`, `Hinahanap namin ang pera mula kay ${name}.`),
   famnameLabel: t('Their first name', 'First name nila'),
   famnameBad: t('Type their real name. “Mama” or “family” won’t work.', 'I-type ang totoong pangalan. Hindi puwede ang “mama” o “pamilya”.'),
   famNo: t('No', 'Hindi'),
   famYes: t('Yes', 'Oo')
};
/** PAYROLL PATH: the account their pay lands in, by name (null for cash or no answer yet). Pure. */
export const payrollAccount = (a: IntakeAnswers, reads: IntakeReads | undefined): string | null => {
   const route = reads && onPayroll(a, reads) ? bandRouteOf(a) : null;
   return route ? accountName(route) : null;
};

export const UI = {
   startTitle: t('A few questions so your loan fits you', 'Ilang tanong para tama ang loan mo'),
   startSub: t('A few minutes. Have proof of your income ready.', 'Ilang minuto lang. Ihanda ang income proof mo.'),
   startKick: t('Quick questions', 'Mabilis na tanong'),
   start: t('Start', 'Simulan'),
   next: t('Next', 'Susunod'),
   back: t('Back', 'Bumalik'),
   change: t('Change', 'Palitan'),
   checking: t('Checking…', 'Tinitingnan…'),
   uploading: t('Sending…', 'Ipinapadala…'),
   gotIt: t('Got it', 'Natanggap'),
   // One more file did not go through: the ones sent before are kept.
   stillHere: t('What you sent before is still here', 'Nandito pa ang naipadala mo kanina'),
   addAnother: t('Send a different one', 'Magpadala ng iba'),
   // A payslip card (server intakeRead.ts payslipCard: the AI reads each payslip's dates): which half came, which half is next.
   gotPayslip: (got: string[]) => t(`Got your payslip: ${got.join(' + ')}`, `Natanggap ang payslip mo: ${got.join(' + ')}`),
   gotMonth: (got: string[]) => t(`Got a whole month: ${got.join(' + ')}`, `Natanggap ang buong buwan: ${got.join(' + ')}`),
   needHalf: (need: string) =>
      need
         ? t(`That’s half a month. Now send the other half: ${need}`, `Kalahating buwan lang iyan. Paki-send ang kabila: ${need}`)
         : t('That’s half a month. Now send the payslip for the other half.', 'Kalahating buwan lang iyan. Paki-send ang payslip ng kabilang kalahati.'),
   addOtherPayslip: (need: string) => (need ? t(`Add ${need} payslip`, `Ilagay ang payslip ng ${need}`) : t('Add the other payslip', 'Ilagay ang isa pang payslip')),
   noOtherPayslip: t('I don’t have it', 'Wala ako nito'),
   numbersOnly: t('Numbers only', 'Numero lang'),
   tooBig: t('Too big', 'Masyadong malaki'),
   uploadFailed: t('Couldn’t send. Check your connection and try again.', 'Hindi naipadala. Tingnan ang internet mo at subukan ulit.'),
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   saveFailed: t('That didn’t save. Try again.', 'Hindi na-save. Subukan ulit.'),
   saving: t('Saving…', 'Sine-save…'),
   badFile: t('Please send a photo (JPG or PNG) or a PDF.', 'Magpadala ng photo (JPG o PNG) o PDF.'),
   bigFile: t('That file is too big. Send a screenshot instead.', 'Masyadong malaki ang file. Screenshot na lang.'),
   daysAWeek: t('Days a week', 'Ilang araw kada linggo'),
   fromWhat: t('From what?', 'Galing saan?'),
   aboutMonth: t('About how much a month?', 'Mga magkano kada buwan?'),
   rentMonth: t('Rent each month', 'Renta kada buwan'), // FIL: native check
   rentPart: t('Your part each month', 'Hati mo kada buwan'),
   billsMonth: t('Bills each month', 'Bills kada buwan'),
   noBills: t('No bills', 'Walang bills'),
   who: t('Who?', 'Sino?'),
   lateHowMuch: t('About how much is late?', 'Mga magkano ang late?'),
   whoOwe: t('Who do you owe?', 'Kanino ka may utang?'),
   payMonth: t('About how much do you pay each month?', 'Mga magkano ang binabayaran mo kada buwan?'),
   anyLate: t('Is any payment late?', 'May bayad bang late?'),
   appTotal: t('How much do you still owe them in total?', 'Magkano pa ang kabuuang utang mo sa kanila?'),
   appWhy: t('Why not borrow from them again?', 'Bakit hindi ka na ulit humiram sa kanila?'),
   // FULL LIST (switch signup_full_list): hours a day, why not that app now, the GScore.
   hoursADay: t('Hours a day', 'Ilang oras kada araw'), // FIL: native check
   appNowWhy: t('Why not borrow there now?', 'Bakit hindi doon umutang ngayon?'), // FIL: native check
   gscore: t('Your GScore in GCash', 'GScore mo sa GCash'), // FIL: native check
   gscoreRange: t('From 0 to 1,000', 'Mula 0 hanggang 1,000'), // FIL: native check
   dontKnow: t('I don’t know', 'Hindi ko alam'), // FIL: native check
   // Spec 3.8
   salesMonth: t('Sales each month', 'Benta kada buwan'),
   keptTitle: t('After costs, about how much is left for you?', 'Pagkatapos ng gastos, mga magkano ang natitira sa iyo?'),
   keptSub: t('Sales are not the same as what you keep.', 'Iba ang benta sa natitira sa iyo.'),
   keptMonth: t('About how much do you keep each month?', 'Mga magkano ang natitira sa iyo kada buwan?'),
   addOther: t('Add the other account', 'Idagdag ang ibang account'),
   appTitleRich: t('Other lending apps', 'Ibang lending apps'),
   appWhyRich: t('Why add Moodeng?', 'Bakit gusto mo rin ang Moodeng?'),
   forWho: t('For who?', 'Para kanino?'),
   whatFor: t('What for?', 'Para saan?'),
   // End screens
   resultTitle: t('You’re set', 'Ayos ka na'),
   resultSub: t('Here is where you start.', 'Dito ka magsisimula.'),
   firstLoan: t('Your first loan', 'Unang loan mo'),
   continue: t('Continue', 'Tuloy'),
   heldTitle: t('Thanks. A person on our team will look at this.', 'Salamat. Titingnan ito ng isang tao sa team namin.'),
   heldSub: t('We’ll message you within a day.', 'Magme-message kami sa loob ng isang araw.'),
   ok: t('OK', 'OK'),
   notYetTitle: t('Not yet', 'Hindi pa ngayon'),
   // Spec 6g: no "earn with us", money or invite code on "Not yet" (only verified / repaying people are paid).
   notYetComeBack: t('Come back when you have your own income.', 'Bumalik ka kapag may sarili ka nang kita.'),
   remindLater: t('Remind me later', 'I-remind mo ako mamaya'),
   freeLessons: t('Free money lessons', 'Libreng aral tungkol sa pera'),
   close: t('Close', 'Isara')
};

/**
 * A card's title: the proof card follows their money; the lending-app card has a ₱20k+ version (spec 3.7).
 * EVIDENCE: `exact` = the proof card's exact action (what to send, for which month), when the evidence rule is on.
 */
export const cardTitle = (
   card: CardId,
   answers: IntakeAnswers,
   lang: Lang,
   reads: IntakeReads = {},
   exact: { kind: 'gcash' | 'maya' | 'bank' | 'payslip'; month: number } | null = null
) => {
   if (card === 'proof' && exact && evidenceOn(reads)) return EVIDENCE.sendTitle(EVIDENCE.what[exact.kind], monthText(exact.month))[lang];
   if (card === 'jobstart' && answers.work === 'sell') return EVIDENCE.runIt[lang];
   // EVIDENCE business branch: the table's words for their kind of business.
   if (card === 'biz0' || card === 'biz1' || card === 'biz2' || card === 'biz3') {
      const photo = bizPhotoFor(card, answers.biztype);
      if (photo) return photo.title[lang];
   }
   if (card === 'bizq0' || card === 'bizq1') {
      const ask = bizAskFor(card, answers.biztype);
      const figure = bizFigureOf(card, answers, reads);
      if (ask?.figure && figure != null) return ask.figure.title[lang].replace('{orders}', pesoText(figure));
      if (ask) return ask.title[lang];
   }
   // A CLIENT ABROAD: no payslip; their contract, an invoice or the platform's earnings screen.
   if (card === 'proof' && reads && onPayroll(answers, reads) && isAbroad(answers)) return PAYROLL.abroadProof[lang];
   if (card === 'proof') {
      const which = answers.work === 'job' || answers.work === 'family' ? answers.work : 'sell';
      return PROOF_COPY[which].title[lang];
   }
   if (card === 'appdebt' && richAppCard(answers)) return UI.appTitleRich[lang];
   // PAYROLL PATH: the history of the account their pay lands in (cash: today's card); "Your pay" not seen.
   if (card === 'gcash' && (answers.payroute || answers.abroad)) {
      const account = payrollAccount(answers, reads);
      if (account) return PAYROLL.historyTitle(account)[lang];
   }
   // SELLERS AND FAMILY MONEY: where the money comes in, and that account's history.
   if (card === 'lands' && onMoneyIn(answers, reads)) return (answers.work === 'sell' ? PAYROLL.landsSell : PAYROLL.landsFamily)[lang];
   if (card === 'gcash' && onMoneyIn(answers, reads) && answers.lands && answers.lands !== 'cash') {
      const account = answers.lands === 'gcash' ? 'GCash' : answers.lands === 'maya' ? 'Maya' : lang === 'fil' ? 'bangko mo' : 'your bank';
      return PAYROLL.historyIn(account)[lang];
   }
   if (card === 'paymatch' && onPayroll(answers, reads)) {
      const view = payMatchView(answers, reads);
      if (view === 'not_seen') return PAYROLL.notSeen[lang];
      if (view === 'neutral') return PAYROLL.gotIt[lang];
      if (view === 'ask_period') {
         return PAYROLL.showDay(monthDay(askPeriodDay(answers, reads), lang))[lang];
      }
   }
   // Spec 3.8: sellers give sales first; the band card asks what they keep.
   if (card === 'band' && answers.work === 'sell') return UI.keptTitle[lang];
   if ((card === 'mismatch' || card === 'mismatch2') && answers.band) {
      const shown = card === 'mismatch' ? proofOnlyPhp(answers, reads) : ((proofRead(answers, reads)?.monthly_php as number) ?? null);
      const said = BANDS[answers.band].label[lang];
      const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
      if (shown == null)
         return lang === 'fil'
            ? `Wala kaming makitang halaga sa proof mo. ${said} ang sinabi mo. Tulungan mo kaming maintindihan.`
            : `We couldn’t find an amount on your proof. You told us ${said}. Help us understand.`;
      return lang === 'fil'
         ? `Mga ${peso(shown)} ang nasa proof mo. ${said} ang sinabi mo. Tulungan mo kaming maintindihan.`
         : `Your proof shows about ${peso(shown)}. You told us ${said}. Help us understand.`;
   }
   return CARD_COPY[card].title[lang];
};
export const cardSub = (card: CardId, lang: Lang, answers?: IntakeAnswers, reads?: IntakeReads) => {
   // PAYROLL PATH: one line on the payslip and on the history saying what we look at (cash: today's history card).
   if (answers && reads && onPayroll(answers, reads)) {
      if (card === 'proof') return (isAbroad(answers) ? PAYROLL.abroadProofLook : PAYROLL.proofLook)[lang];
      if (card === 'gcash' && payrollAccount(answers, reads)) return PAYROLL.historyLook[lang];
      if (card === 'paymatch') return payMatchView(answers, reads) === 'found' ? PAYROLL.foundThanks[lang] : undefined;
   }
   if (answers && reads && onMoneyIn(answers, reads) && card === 'gcash' && answers.lands && answers.lands !== 'cash') {
      if (answers.work === 'sell') return PAYROLL.lookCustomers[lang];
      if (answers.work === 'family' && famnameOk(answers.famname)) return PAYROLL.lookFrom(answers.famname.trim())[lang];
   }
   return card === 'band' && answers?.work === 'sell' ? UI.keptSub[lang] : CARD_COPY[card].sub?.[lang];
};
