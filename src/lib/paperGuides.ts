// The guides for the papers that are not a money history: payslips, earnings, bills, GScore, and where a locked PDF's password
// is. DATA, like @/lib/statement/howto (the money histories): steps, how sure we are, and where they come from.
// - menus: only on a guide that names a button or a menu. 'official' = the company's own page says so, read in full on the day in
//   `about`; anything weaker shows without its `lines`, with "Still stuck? …" under it.
// - fixes: which mistakes a step answers; the guide opens there (@/lib/papersHowTo).
// - known: the step's words once we know the days or the month; {what} is filled in. Without it: en / fil.
// - loose: ways to choose from, not steps in a row (no numbers).
// Every Filipino line here is new. FIL: native check
// scripts/check-statement-howto.ts checks this table too.
import type { HowToConfidence, HowToPic, HowToSource, HowToText } from '@/lib/statement/howto';

/** The step pictures (six on a phone, one of a paper on a table) and the small ones for a kind of paper: /papers-guides/<name>.webp */
export type GuidePicName = HowToPic | 'photo' | 'press_android' | 'press_iphone' | GuideKind;
export type GuideKind = 'history' | 'payslip' | 'earnings' | 'bill' | 'gscore';
/** dates = the right days · newest · list = the right page or paper · end = the whole long list · whole = nothing cut off · file · clear = a screenshot, not a photo of a screen */
export type GuideFix = 'dates' | 'newest' | 'list' | 'end' | 'whole' | 'file' | 'clear' | 'still' | 'light' | 'close' | 'password';

export type OtherStep = HowToText & {
   pic: GuidePicName;
   fixes?: readonly GuideFix[];
   /** It asks for a screenshot in an app we do not know: the card shows which two buttons to press, for the phone they are on. */
   press?: true;
   known?: HowToText;
   /** One short line per app or company. */
   lines?: readonly HowToText[];
};
export type OtherGuide = {
   kind: GuideKind;
   name: HowToText;
   loose?: true;
   steps: readonly OtherStep[];
   note?: HowToText;
   menus?: HowToConfidence;
   sources: readonly HowToSource[];
};

const PAPER_PHOTO: readonly OtherStep[] = [
   {
      pic: 'photo',
      en: 'Lay it flat. Get all four corners in',
      fil: 'Ilapag nang patag. Kita dapat ang apat na sulok',
      fixes: ['whole', 'list', 'newest', 'clear', 'file']
   },
   { pic: 'photo', en: 'Go near a window. Turn the flash off', fil: 'Lumapit sa bintana. Patayin ang flash', fixes: ['light'] },
   { pic: 'photo', en: 'Hold the phone still', fil: 'Huwag igalaw ang phone', fixes: ['still'] },
   { pic: 'photo', en: 'One page a photo, close enough to read', fil: 'Isang page bawat photo, malapit para mabasa', fixes: ['close'] }
];

export const OTHER_GUIDES = {
   // ── payslips ──────────────────────────────────────────────────────────────────────────────────────────────────────
   payslip_email: {
      kind: 'payslip',
      name: { en: 'Payslip by email', fil: 'Payslip sa email' },
      steps: [
         {
            pic: 'menu',
            en: 'Open your email. Search “payslip”',
            fil: 'Buksan ang email mo. I-search ang “payslip”',
            fixes: ['list']
         },
         {
            pic: 'mail',
            en: 'Open your latest one',
            fil: 'Buksan ang pinakabago',
            known: { en: 'Open the one for {what}', fil: 'Buksan ang para sa {what}' },
            fixes: ['newest', 'dates']
         },
         {
            pic: 'file',
            en: 'Save the file that came with it',
            fil: 'I-save ang file na kasama nito',
            fixes: ['file', 'whole', 'clear']
         }
      ],
      sources: []
   },
   payslip_site: {
      kind: 'payslip',
      name: { en: 'Payslip on a site or app', fil: 'Payslip sa site o app' },
      steps: [
         { pic: 'open', en: 'Log in to your company’s payroll', fil: 'Mag-log in sa payroll ng kumpanya mo' },
         { pic: 'menu', en: 'Open your payslips', fil: 'Buksan ang payslips mo', fixes: ['list'] },
         {
            pic: 'range',
            en: 'Pick your latest one',
            fil: 'Piliin ang pinakabago',
            known: { en: 'Pick the one for {what}', fil: 'Piliin ang para sa {what}' },
            fixes: ['newest', 'dates']
         },
         {
            pic: 'file',
            press: true,
            en: 'Download the PDF. No PDF? Take a screenshot',
            fil: 'I-download ang PDF. Walang PDF? Mag-screenshot',
            fixes: ['file', 'whole', 'clear']
         }
      ],
      sources: []
   },
   payslip_paper: {
      kind: 'payslip',
      name: { en: 'A paper payslip', fil: 'Payslip na papel' },
      steps: PAPER_PHOTO,
      sources: []
   },
   payslip_halves: {
      kind: 'payslip',
      name: { en: 'Both halves of the month', fil: 'Dalawang kalahati ng buwan' },
      steps: [
         {
            pic: 'range',
            en: 'Find the other payslip of the same month',
            fil: 'Hanapin ang isa pang payslip ng buwang iyon',
            known: { en: 'Find your payslip for {what}', fil: 'Hanapin ang payslip mo para sa {what}' },
            fixes: ['dates']
         },
         { pic: 'file', en: 'By email or on a site: save the file', fil: 'Sa email o site: i-save ang file' },
         { pic: 'photo', en: 'On paper: photo of the whole page', fil: 'Sa papel: photo ng buong page' }
      ],
      sources: []
   },
   payslip_none: {
      kind: 'payslip',
      name: { en: 'No payslip? One of these', fil: 'Walang payslip? Isa sa mga ito' },
      loose: true,
      steps: [
         {
            pic: 'payslip',
            en: 'A certificate (COE) that says your pay. Ask your boss or HR',
            fil: 'COE na may sahod mo. Hingin sa boss mo o sa HR'
         },
         { pic: 'file', en: 'Your work contract, if it says your pay', fil: 'Kontrata mo sa trabaho, kung nakasulat ang sahod' },
         { pic: 'mail', en: 'The email or text that says you were paid', fil: 'Ang email o text na nagsasabing sumahod ka na' }
      ],
      sources: []
   },
   // ── earnings ──────────────────────────────────────────────────────────────────────────────────────────────────────
   earn_rider: {
      kind: 'earnings',
      name: { en: 'Rider or driver app', fil: 'Rider o driver app' },
      menus: 'official',
      steps: [
         {
            pic: 'open',
            en: 'Open your rider app. Go to your earnings',
            fil: 'Buksan ang rider app mo. Pumunta sa earnings',
            lines: [{ en: 'Grab: tap Earnings', fil: 'Grab: i-tap ang Earnings' }],
            fixes: ['list']
         },
         {
            pic: 'range',
            en: 'Pick every week of the last 2–3 months',
            fil: 'Piliin ang bawat linggo ng huling 2–3 buwan',
            known: { en: 'Pick every week of {what}', fil: 'Piliin ang bawat linggo ng {what}' },
            fixes: ['dates']
         },
         {
            pic: 'file',
            press: true,
            en: 'Save the PDF, or screenshot each week',
            fil: 'I-save ang PDF, o i-screenshot ang bawat linggo',
            lines: [{ en: 'Grab: “Statement of Earnings”', fil: 'Grab: “Statement of Earnings”' }],
            fixes: ['file', 'whole', 'clear', 'end']
         }
      ],
      sources: [
         {
            url: 'https://www.grab.com/ph/better365/',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: "In-app daily & weekly Statement of Earnings … You can also download your full statement as a PDF."'
         },
         {
            url: 'https://www.grab.com/ph/blog/driver/netearningsupdate/',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: Grab Driver app homepage > Earnings tab > Job History > a booking.'
         }
      ]
   },
   earn_seller: {
      kind: 'earnings',
      name: { en: 'Online seller payouts', fil: 'Payouts ng online seller' },
      menus: 'official',
      steps: [
         {
            pic: 'menu',
            en: 'Open the payouts, not the orders',
            fil: 'Buksan ang payouts, hindi ang orders',
            lines: [
               { en: 'Shopee: My Income, Released', fil: 'Shopee: My Income, Released' },
               { en: 'TikTok Shop: Finance, Transaction, Settled', fil: 'TikTok Shop: Finance, Transaction, Settled' },
               { en: 'Lazada: your statement of account', fil: 'Lazada: statement of account mo' }
            ],
            fixes: ['list']
         },
         {
            pic: 'range',
            en: 'Pick the last 2–3 months',
            fil: 'Piliin ang huling 2–3 buwan',
            known: { en: 'Pick {what}', fil: 'Piliin ang {what}' },
            fixes: ['dates']
         },
         {
            pic: 'shot',
            press: true,
            en: 'Screenshot every page, or save the file',
            fil: 'I-screenshot ang bawat page, o i-save ang file',
            fixes: ['file', 'whole', 'clear', 'end']
         }
      ],
      sources: [
         {
            url: 'https://seller.shopee.ph/edu/article/2864',
            date: '2020-09-01',
            kind: 'official',
            about: 'Read 2026-12-30: My Income (Seller Centre and app): "orders with completed payments can be viewed under the Released tab".'
         },
         {
            url: 'https://seller-ph.tiktok.com/university/essay?knowledge_id=2814107012564737&lang=en',
            date: '2026-12-24',
            kind: 'official',
            about: 'Read 2026-12-30: "go to TikTok Shop Seller Center > Finance > Transaction > Settled".'
         },
         {
            url: 'https://community.lazada.com.ph/article/how-do-payouts-work-on-lazada-1615300-hc',
            date: null,
            kind: 'official',
            about: 'Search snippet only (the page would not open): statement of account under Finance > My Statement; other pages say Account Statements. So the step names no Lazada menu.'
         }
      ]
   },
   earn_freelance: {
      kind: 'earnings',
      name: { en: 'Freelance pay', fil: 'Kita sa freelance' },
      menus: 'official',
      steps: [
         {
            pic: 'menu',
            en: 'Open the list of payments you got',
            fil: 'Buksan ang listahan ng bayad sa iyo',
            lines: [
               { en: 'Wise: your initials, Statements and reports', fil: 'Wise: initials mo, Statements and reports' },
               { en: 'Upwork: Reports, Transaction history', fil: 'Upwork: Reports, Transaction history' },
               { en: 'Deel: the Invoices tab', fil: 'Deel: Invoices tab' },
               { en: 'PayPal on the web: History, Download', fil: 'PayPal sa web: History, Download' }
            ],
            fixes: ['list']
         },
         {
            pic: 'range',
            en: 'Pick the last 2–3 months',
            fil: 'Piliin ang huling 2–3 buwan',
            known: { en: 'Pick {what}', fil: 'Piliin ang {what}' },
            fixes: ['dates']
         },
         {
            pic: 'file',
            press: true,
            en: 'Save the PDF, or screenshot every page',
            fil: 'I-save ang PDF, o i-screenshot ang bawat page',
            fixes: ['file', 'whole', 'clear', 'end']
         }
      ],
      sources: [
         {
            url: 'https://wise.com/help/articles/2736049/how-do-i-download-a-statement',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: initials in the top corner > Statements and reports > Statements; PDF in the app.'
         },
         {
            url: 'https://support.upwork.com/hc/en-us/articles/211068188-How-to-get-invoices-and-receipts-on-Upwork',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: Reports > Transaction history. Written for clients; the freelancer page (211063928) was a search snippet only and names the same menu.'
         },
         {
            url: 'https://help.letsdeel.com/hc/en-gb/articles/9266361465361-Guide-to-Contractor-Invoices-Adjustments',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: "Contractors can download the invoice from the Invoices tab".'
         },
         {
            url: 'https://www.paypal.com/ph/cshelp/article/how-do-i-view-and-download-statements-and-reports-help145',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: on the web, History > the Download icon > Custom; PDF.'
         }
      ]
   },
   earn_own: {
      kind: 'earnings',
      name: { en: 'Your own sales record', fil: 'Sarili mong listahan ng benta' },
      steps: [
         {
            pic: 'range',
            en: 'Your notebook or list, for the last 2–3 months',
            fil: 'Notebook o listahan mo, huling 2–3 buwan',
            known: { en: 'Your notebook or list for {what}', fil: 'Notebook o listahan mo para sa {what}' },
            fixes: ['dates', 'list', 'end']
         },
         {
            pic: 'history',
            en: 'Each page shows the dates and the amounts',
            fil: 'Kita sa bawat page ang petsa at halaga'
         },
         {
            pic: 'photo',
            en: 'Photo of every page, all four corners in',
            fil: 'Photo ng bawat page, kita ang apat na sulok',
            fixes: ['whole', 'file', 'clear', 'still', 'light', 'close']
         }
      ],
      sources: []
   },
   // ── bills, GScore ─────────────────────────────────────────────────────────────────────────────────────────────────
   bill_electric: {
      kind: 'bill',
      name: { en: 'Your electric bill', fil: 'Electric bill mo' },
      loose: true,
      menus: 'official',
      steps: [
         {
            pic: 'photo',
            en: 'On paper: the newest one, all four corners in',
            fil: 'Sa papel: ang pinakabago, kita ang apat na sulok',
            fixes: ['whole', 'list', 'still', 'light', 'close', 'clear', 'newest']
         },
         {
            pic: 'file',
            press: true,
            en: 'In an app: save the PDF or take a screenshot',
            fil: 'Sa app: i-save ang PDF o mag-screenshot',
            lines: [{ en: 'Meralco: the PDF is in My Meralco, under Billings', fil: 'Meralco: nasa My Meralco ang PDF, sa Billings' }],
            fixes: ['file']
         }
      ],
      sources: [
         {
            url: 'https://www.meralco.com.ph/help/faqs/bills-and-payments',
            date: '2026-07-01',
            kind: 'official',
            about: 'Read 2026-12-30: "You can also check the PDF copy of your bill in My Meralco and the My Meralco App"; bills are in the "Billings" tab.'
         }
      ]
   },
   bill_medical: {
      kind: 'bill',
      name: { en: 'Prescription or hospital bill', fil: 'Reseta o hospital bill' },
      steps: [
         {
            pic: 'bill',
            en: 'The prescription or the bill. One is enough',
            fil: 'Ang reseta o ang bill. Sapat na ang isa',
            fixes: ['list']
         },
         {
            pic: 'photo',
            en: 'Lay it flat. Get all four corners in',
            fil: 'Ilapag nang patag. Kita dapat ang apat na sulok',
            fixes: ['whole', 'file', 'clear', 'still', 'light', 'close']
         }
      ],
      note: { en: 'More than one page? Send them all.', fil: 'Higit sa isang page? I-send lahat.' },
      sources: []
   },
   bill_other: {
      kind: 'bill',
      name: { en: 'The bill', fil: 'Ang bill' },
      steps: [
         {
            pic: 'bill',
            en: 'The bill this loan will pay, with the amount',
            fil: 'Ang bill na babayaran ng loan, kita ang halaga',
            fixes: ['list']
         },
         {
            pic: 'photo',
            en: 'On paper: all four corners in',
            fil: 'Sa papel: kita ang apat na sulok',
            fixes: ['whole', 'clear', 'still', 'light', 'close']
         },
         { pic: 'file', en: 'By email or in an app: save the file', fil: 'Sa email o app: i-save ang file', fixes: ['file'] }
      ],
      sources: []
   },
   gscore: {
      kind: 'gscore',
      name: { en: 'Your GScore', fil: 'GScore mo' },
      menus: 'official',
      steps: [
         { pic: 'open', en: 'Open GCash', fil: 'Buksan ang GCash' },
         { pic: 'gscore', en: 'Tap Profile, then GScore', fil: 'I-tap ang Profile, tapos GScore', fixes: ['list'] },
         {
            pic: 'shot',
            press: true,
            en: 'Screenshot the whole screen',
            fil: 'I-screenshot ang buong screen',
            fixes: ['whole', 'clear', 'file', 'still', 'light', 'close']
         }
      ],
      sources: [
         {
            url: 'https://help.gcash.com/hc/en-us/articles/360017566894-What-is-GScore',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: "open the GCash app and tap Profile > GScore".'
         }
      ]
   },
   // ── the password of a locked PDF ──────────────────────────────────────────────────────────────────────────────────
   pdf_gcash: {
      kind: 'history',
      name: { en: 'GCash PDF password', fil: 'Password ng GCash PDF' },
      steps: [
         {
            pic: 'open',
            en: 'Type your GCash number. We try it for you',
            fil: 'I-type ang GCash number mo. Kami ang susubok',
            fixes: ['password']
         },
         {
            pic: 'file',
            en: 'Not open? Your surname in small letters + last 4 numbers',
            fil: 'Ayaw? Apelyido sa maliliit na letra + huling 4 na numero',
            lines: [{ en: 'Like this: delacruz1234', fil: 'Ganito: delacruz1234' }]
         }
      ],
      sources: [
         {
            url: 'https://help.gcash.com/hc/en-us/articles/360034155433',
            date: '2026-09-02',
            kind: 'official',
            about: 'Password: lowercase surname + last 4 of the mobile number (the same rule as in @/lib/statement/howto).'
         }
      ]
   },
   pdf_metrobank: {
      kind: 'history',
      name: { en: 'Metrobank PDF password', fil: 'Password ng Metrobank PDF' },
      steps: [
         {
            pic: 'open',
            en: 'The last 4 digits of your account number',
            fil: 'Huling 4 na numero ng account number mo',
            fixes: ['password']
         },
         {
            pic: 'range',
            en: 'Then your birthday, no spaces',
            fil: 'Tapos ang birthday mo, walang space',
            lines: [{ en: 'Like this: 123401Jun2001', fil: 'Ganito: 123401Jun2001' }]
         }
      ],
      sources: [
         {
            url: 'https://www.metrobank.com.ph/help/accounts-and-banking-services/statements-of-account',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: last 4 digits of the account number + date of birth, "123401Jun2001".'
         }
      ]
   },
   pdf_bank: {
      kind: 'history',
      name: { en: 'Where the password is', fil: 'Nasaan ang password' },
      steps: [
         {
            pic: 'mail',
            en: 'Open the email or text the file came with',
            fil: 'Buksan ang email o text na kasama ng file',
            fixes: ['password']
         },
         { pic: 'menu', en: 'Look for the word “password”', fil: 'Hanapin ang salitang “password”' }
      ],
      note: { en: 'Not there? Send screenshots of every page instead.', fil: 'Wala? Screenshots ng bawat page na lang ang i-send.' },
      sources: []
   }
} as const satisfies Record<string, OtherGuide>;

export type OtherGuideId = keyof typeof OTHER_GUIDES;
export const OTHER_GUIDE_IDS = Object.keys(OTHER_GUIDES) as OtherGuideId[];

/** The ways to pick from when the paper does not say it. */
export const PAYSLIP_WAYS = ['payslip_email', 'payslip_site', 'payslip_paper', 'payslip_none'] as const satisfies readonly OtherGuideId[];
export const EARNING_WAYS = ['earn_rider', 'earn_seller', 'earn_freelance', 'earn_own'] as const satisfies readonly OtherGuideId[];

// ── the phone they are on ───────────────────────────────────────────────────────────────────────────────────────────
export type PhoneKind = 'android' | 'iphone' | 'unknown';
/** Which two buttons take a screenshot. An iPad says that it is a Mac, but has a touch screen. Pure. */
export function phoneKind(nav: { userAgent?: string; platform?: string; maxTouchPoints?: number } | undefined): PhoneKind {
   const ua = nav?.userAgent ?? '';
   if (/Android/i.test(ua)) return 'android';
   if (/iPhone|iPad|iPod/i.test(ua) || (nav?.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1)) return 'iphone';
   return 'unknown';
}
