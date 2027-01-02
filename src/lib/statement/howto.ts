// Statement step: how to get a 30-day history from each app. This is DATA, not code: the team edits steps here
// without touching a component. First table 2026-11-30 (statement-cards/howto-table.json); re-researched
// 2026-11-30/12-01 from public sources only (scratchpad howto-research-2.md): official help pages, store listings
// and terms read in full, YouTube channels checked by oEmbed. Nobody tried these apps on a phone except the
// GCash emailed PDF (the owner).
// - route.confidence: 'phone' = checked on a real phone; 'official' = the provider's own current page or store
//   listing says so (read in full, not a search snippet); 'two_sources' = two independent recent sources;
//   'weak' = snippets, old or third-party pages; 'not_found' = generic screenshot card, no app-specific path.
// - route.verified is true only for phone / official / two_sources. It does not mean "checked on a phone": the
//   reviewer marker in test mode keys on confidence !== 'phone'.
// - provider.sources: where each route came from (URL + content date when the page shows one). Never shown to
//   borrowers.
// - video: only a video on the provider's OWN YouTube channel (linked from its site); opens in a new tab.
// - 2026-12-30: MariBank, Metrobank, GoTyme's file, BPI, BDO, UnionBank and Security Bank read again on their own pages (the
//   date is in each source). Landbank and Maya still have no page of their own that says where to tap.
// - Filipino text marked "FIL: native check" was written 2026-12-01 and still needs a native speaker's read.
// scripts/check-statement-howto.ts checks the table (≤ 5 steps, ≤ 10 words, both languages, https links, no banned
// words, verified only with a matching confidence and a source).
export type HowToPic = 'open' | 'menu' | 'range' | 'shot' | 'file' | 'mail';
export type HowToText = { en: string; fil: string };
export type HowToStep = HowToText & { pic: HowToPic };
export type HowToConfidence = 'phone' | 'official' | 'two_sources' | 'weak' | 'not_found';
export type HowToSource = {
   url: string;
   /** The page's own content date (edited / updated / version date), null when the page shows none. */
   date: string | null;
   kind: 'official' | 'store' | 'video' | 'third_party';
   about: string;
};
export type HowToRoute = {
   id: 'pdf' | 'file' | 'shots';
   output: 'screenshots' | 'pdf' | 'emailed_file';
   steps: HowToStep[];
   try_first?: boolean;
   verified: boolean;
   confidence: HowToConfidence;
   note: HowToText | null;
   password_note: HowToText | null;
   password_rule?: 'gcash_surname_last4' | null;
   /** The file is one whole calendar month, made after the month ends: it can't show "15 Dec to today". */
   by_month?: true;
};
export type HowToProvider = {
   name: string | null;
   mark: string;
   in_first_list: boolean;
   generic: boolean;
   verified: boolean;
   verified_on: string | null;
   researched_on: string | null;
   hint_source: string | null;
   help_url: string | null;
   video: { url: string; title: string } | null;
   own_video: boolean;
   sources: HowToSource[];
   routes: HowToRoute[];
};

export const HOWTO = {
   gcash: {
      name: 'GCash',
      mark: 'G',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://help.gcash.com/hc/en-us/articles/360034155433',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://help.gcash.com/hc/en-us/articles/360034155433',
            date: '2026-09-02',
            kind: 'official',
            about: '"How to request transaction history": Transactions > Load More (90 days, 15 at a time); Request transaction history > up to 4 years > Submit Request > emailed PDF; password lowercase surname + last 4 of mobile. No delivery time any more.'
         },
         {
            url: 'https://help.gcash.com/hc/en-us/articles/49104585828761',
            date: '2026-09-28',
            kind: 'official',
            about: 'GCash tells users to "check and screenshot your GCash Transaction History" (screenshots not blocked).'
         },
         {
            url: 'https://apps.apple.com/ph/app/gcash/id520020791',
            date: '2026-11-22',
            kind: 'store',
            about: 'v6.05.0 "fresh new look" (icons, fonts) after the article edit; labels not re-checked since.'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'emailed_file',
            try_first: false,
            verified: true,
            confidence: 'phone',
            steps: [
               {
                  pic: 'menu',
                  en: 'Open GCash. Tap Transactions or Activity, not Inbox',
                  fil: 'Buksan ang GCash. I-tap ang Transactions o Activity, hindi ang Inbox'
               },
               {
                  pic: 'menu',
                  en: 'Scroll down. Tap “Request transaction history”',
                  fil: 'Mag-scroll pababa. I-tap ang “Request transaction history”'
               },
               {
                  pic: 'range',
                  en: 'Check your email address. Pick the dates: 30 days',
                  fil: 'I-check ang email address mo. Piliin ang petsa: 30 araw'
               },
               {
                  pic: 'mail',
                  en: 'Tap Submit Request',
                  fil: 'I-tap ang Submit Request'
               },
               {
                  pic: 'file',
                  en: 'Open the email “Your GCash Transaction History”. Use the PDF',
                  fil: 'Buksan ang email “Your GCash Transaction History”. Gamitin ang PDF'
               }
            ],
            // FIL: native check (note reworded 2026-12-01: GCash no longer promises 5 minutes)
            note: {
               en: 'The email can take a few minutes. Look in Spam too.',
               fil: 'Baka ilang minuto bago dumating ang email. Tingnan din sa Spam.'
            },
            password_note: {
               en: 'The PDF password is your surname in small letters + the last 4 digits of your mobile number. Example: delacruz1234',
               fil: 'Ang password ng PDF: apelyido mo sa maliliit na letra + huling 4 na numero ng mobile number mo. Halimbawa: delacruz1234'
            },
            password_rule: 'gcash_surname_last4'
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'menu',
                  en: 'Open GCash. Tap Transactions, not Inbox',
                  fil: 'Buksan ang GCash. I-tap ang Transactions, hindi ang Inbox'
               },
               {
                  pic: 'range',
                  en: 'Tap Load More until you see 30 days',
                  fil: 'I-tap ang Load More hanggang makita ang 30 araw'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: {
               en: 'GCash shows the last 90 days, 15 at a time.',
               fil: 'Makikita ang huling 90 araw, 15 bawat load.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   maya: {
      name: 'Maya',
      mark: 'M',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://support.maya.ph/s/article/How-do-I-get-my-monthly-statement-of-account-for-my-Maya-Wallet',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://support.maya.ph/s/article/How-do-I-get-my-monthly-statement-of-account-for-my-Maya-Wallet',
            date: '2025-12-03',
            kind: 'official',
            about: 'Monthly statement emailed on the 1st to a verified email (Profile > Settings > Email address). No on-demand download or date range. Page is not in Maya’s sitemap and was read once with a crawler user-agent; not re-read.'
         },
         {
            url: 'https://support.maya.ph/s/article/How-can-I-view-my-Google-Pay-transactions',
            date: '2026-07-13',
            kind: 'official',
            about: 'A wallet "transaction history" exists in the app; no page gives the tap path or how far back it goes.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'weak',
            steps: [
               {
                  pic: 'open',
                  en: 'Open Maya',
                  fil: 'Buksan ang Maya'
               },
               {
                  pic: 'menu',
                  en: 'Tap History or Transactions',
                  fil: 'I-tap ang History o Transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            // FIL: native check
            note: {
               en: 'Maya also emails last month’s statement on the 1st.',
               fil: 'Tuwing ika-1 ng buwan, nag-e-email din ang Maya ng statement ng nakaraang buwan.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   bpi: {
      name: 'BPI',
      mark: 'B',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-12-30',
      hint_source: null,
      help_url: 'https://www.bpi.com.ph/about-bpi/sustainability/sustainable-with-you/products-and-services/e-statement',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://www.bpi.com.ph/about-bpi/sustainability/sustainable-with-you/products-and-services/e-statement',
            date: null,
            kind: 'official',
            about: 'Read in full 2026-12-30: BPI app "Other Services" > "My Statements" > pick a deposit account > date range > "Download". The page shows no date.'
         },
         {
            url: 'https://apps.apple.com/app/id6443950982',
            date: null,
            kind: 'store',
            about: 'Listing: "Download Statements of Account"; v16.0 (about Jan 2026, year inferred from the version list) adds a credit-line e-SOA "under \'My Statements\'".'
         },
         {
            url: 'https://www.bpi.com.ph/personal/cards/credit-cards/credit-card-e-statements',
            date: null,
            kind: 'official',
            about: 'Credit cards only: tap the account > "My statements" > statement date > Download (the second entry point in the note).'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: true,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open the BPI app and log in',
                  fil: 'Buksan ang BPI app at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap Other Services, then My Statements',
                  fil: 'I-tap ang Other Services, tapos My Statements'
               },
               {
                  pic: 'menu',
                  en: 'Pick your account',
                  fil: 'Piliin ang account mo'
               },
               {
                  pic: 'range',
                  en: 'Pick the dates: last 30 days',
                  fil: 'Piliin ang petsa: huling 30 araw'
               },
               {
                  pic: 'file',
                  en: 'Tap Download',
                  fil: 'I-tap ang Download'
               }
            ],
            note: {
               en: 'Can’t find it? Tap your account, then My Statements.',
               fil: 'Hindi makita? I-tap ang account mo, tapos My Statements.'
            },
            password_note: null,
            password_rule: null
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'weak',
            steps: [
               {
                  pic: 'open',
                  en: 'Open the BPI app and log in',
                  fil: 'Buksan ang BPI app at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your account to see recent transactions',
                  fil: 'I-tap ang account mo para makita ang recent transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   bdo: {
      name: 'BDO',
      mark: 'B',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-12-30',
      hint_source: null,
      help_url: 'https://www.bdo.com.ph/personal/digital/bdo-online',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://www.bdo.com.ph/personal/digital/bdo-online',
            date: null,
            kind: 'official',
            about: 'Read in full 2026-12-30: "tap/click Accounts to see all your accounts", then the account; "View transaction details (Checking and Savings Accounts…)"; "View and download Statements (Checking Accounts and Credit Cards)" only.'
         },
         {
            url: 'https://apps.apple.com/ph/app/bdo-online/id1551584630',
            date: null,
            kind: 'store',
            about: 'Release note (v1.13.0 or 1.14.0, 2024; the two reads disagree): "eSOAs for Credit cards and Checking Accounts are now viewable". No savings statement in any later note.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open BDO Online and log in',
                  fil: 'Buksan ang BDO Online at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap Accounts. Tap your savings account',
                  fil: 'I-tap ang Accounts. I-tap ang savings account mo'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: {
               en: 'BDO savings has no statement file in the app. Use screenshots.',
               fil: 'Walang statement file ang BDO savings sa app. Mag-screenshot na lang.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   unionbank: {
      name: 'UnionBank',
      mark: 'U',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-12-30',
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://www.unionbankph.com/unionbankonline/terms-and-conditions',
            date: null,
            kind: 'official',
            about: 'Read 2026-12-30: "You may view your recent transactions and download them in Excel or PDF formats"; scroll through the past 3 months; a download goes back a year, "choose the period that you want through the filter function". It names no buttons, so the steps name none.'
         },
         {
            url: 'https://www.unionbankph.com/accounts/faq',
            date: null,
            kind: 'official',
            about: 'Search snippet only (403): a Statement of Account copy is by branch, phone or email; use UnionBank Online to view transactions.'
         },
         {
            url: 'https://apps.apple.com/ph/app/unionbank-online/id1242291412',
            date: '2026-07-04',
            kind: 'store',
            about: 'Only credit card and Personal Loan statements are in the app; no savings statement in the 2025–2026 notes.'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open UnionBank Online and log in',
                  fil: 'Buksan ang UnionBank Online at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your account to see transactions',
                  fil: 'I-tap ang account mo para makita ang transactions'
               },
               {
                  pic: 'range',
                  en: 'Use the filter. Pick the dates: last 30 days',
                  fil: 'Gamitin ang filter. Piliin ang petsa: huling 30 araw'
               },
               {
                  pic: 'file',
                  en: 'Download it as a PDF',
                  fil: 'I-download ito bilang PDF'
               }
            ],
            note: {
               en: 'If your app looks different, use Screenshots.',
               fil: 'Kung iba ang itsura ng app mo, gamitin ang Screenshots.'
            },
            password_note: null,
            password_rule: null
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open UnionBank Online and log in',
                  fil: 'Buksan ang UnionBank Online at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your account to see transactions',
                  fil: 'I-tap ang account mo para makita ang transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   landbank: {
      name: 'Landbank',
      mark: 'L',
      in_first_list: true,
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://apps.apple.com/us/app/landbank-mobile-banking/id950232162',
            date: '2026-11-26',
            kind: 'store',
            about: '"View balances, monitor transactions, and check statements for your accounts". No menu labels, file type or days published.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'not_found',
            steps: [
               {
                  pic: 'open',
                  en: 'Open your app',
                  fil: 'Buksan ang app mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap History or Transactions',
                  fil: 'I-tap ang History o Transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   gotyme: {
      name: 'GoTyme',
      mark: 'G',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-12-30',
      hint_source: null,
      help_url: 'https://www.gotyme.com.ph/help/send-transfer/transaction-limits-and-confirmation',
      video: { url: 'https://www.youtube.com/watch?v=EOlNdz_-aX8', title: 'Generate bank documents in-app #GoTymeBank' },
      own_video: false,
      sources: [
         {
            url: 'https://web.archive.org/web/20250622105418/https://www2.gotyme.com.ph/faqs/',
            date: '2025-06-22',
            kind: 'official',
            about: "Archived FAQ: Profile or All Recent Transactions > Bank statement > email > password-protected PDF within an hour, 3 a day. The bank's own video shows the same taps."
         },
         {
            url: 'https://www.gotyme.com.ph/help/send-transfer/transaction-limits-and-confirmation',
            date: null,
            kind: 'official',
            about: 'Current help: "From the Home screen, scroll down to Transaction History". Days shown not stated.'
         },
         {
            url: 'https://www.youtube.com/watch?v=EOlNdz_-aX8',
            date: '2024-09-13',
            kind: 'video',
            about: 'GoTyme Bank PH channel (@gotymebank = UCHW0F8VKQ9hSFZxxWNsjfLw, linked from gotyme.com.ph). 31 s, watched 2026-12-30: Profile > "Bank statement" > email address > the details > Continue.'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'emailed_file',
            try_first: false,
            verified: true,
            confidence: 'official',
            steps: [
               {
                  pic: 'open',
                  en: 'Open GoTyme. Tap Profile',
                  fil: 'Buksan ang GoTyme. I-tap ang Profile'
               },
               {
                  pic: 'menu',
                  en: 'Tap Bank statement',
                  fil: 'I-tap ang Bank statement'
               },
               {
                  pic: 'range',
                  en: 'Check your email. Fill in the details for 30 days',
                  fil: 'I-check ang email. Ilagay ang details para sa 30 araw'
               },
               {
                  pic: 'mail',
                  en: 'Open the email within an hour',
                  fil: 'Buksan ang email sa loob ng isang oras'
               },
               {
                  pic: 'file',
                  en: 'Use the password in the email',
                  fil: 'Gamitin ang password na nasa email'
               }
            ],
            // FIL: native check
            note: {
               en: 'Up to 3 a day. If your app looks different, use Screenshots.',
               fil: 'Hanggang 3 kada araw. Kung iba ang itsura ng app mo, gamitin ang Screenshots.'
            },
            password_note: {
               en: 'The password is explained in the email from GoTyme.',
               fil: 'Nasa email ng GoTyme kung ano ang password.'
            },
            password_rule: null
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open GoTyme',
                  fil: 'Buksan ang GoTyme'
               },
               {
                  pic: 'menu',
                  en: 'On Home, scroll down to Transaction History',
                  fil: 'Sa Home, mag-scroll pababa sa Transaction History'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   cimb: {
      name: 'CIMB',
      mark: 'C',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url:
         'https://www.cimbbank.com.ph/en/help-and-support/faqs/savings-account/dragonfisave/can-i-download-a-bank-statement-for-my-account.html',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://www.cimbbank.com.ph/en/help-and-support/faqs/savings-account/dragonfisave/can-i-download-a-bank-statement-for-my-account.html',
            date: '2025-12-11',
            kind: 'official',
            about: "'Accounts' > 'View Details' > 'Statement' > 'Request for an eStatement' > 'Continue' + month > 'Generate' > download icon. Date is the sitemap lastmod (after the Sept 2025 app redesign); same steps as the 2022 GSave copy."
         },
         {
            url: 'https://www.cimbbank.com.ph/en/help-and-support/faqs/savings-account/gsave-account/can-i-generate-bank-statements-for-periods-more-than-12-months-ago.html',
            date: '2023-09-21',
            kind: 'official',
            about: 'Statements for the past 12 months only.'
         },
         {
            url: 'https://www.cimbbank.com.ph/en/help-and-support/faqs/savings-account/own-my-goals-omg/where-can-i-see-my-transaction-history.html',
            date: '2025-02-03',
            kind: 'official',
            about: '"complete account transaction history via the CIMB Bank PH app homepage". Sitemap lastmod 2025-02-03, before the Sept 2025 redesign; days not stated.'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check (step 4 and the note)
            steps: [
               {
                  pic: 'open',
                  en: 'Open CIMB Bank PH. Tap Accounts',
                  fil: 'Buksan ang CIMB Bank PH. I-tap ang Accounts'
               },
               {
                  pic: 'menu',
                  en: 'Tap View Details on your account',
                  fil: 'I-tap ang View Details sa account mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap Statement, then Request for an eStatement',
                  fil: 'I-tap ang Statement, tapos Request for an eStatement'
               },
               {
                  pic: 'range',
                  en: 'Tap Continue. Pick the month. Tap Generate',
                  fil: 'I-tap ang Continue. Piliin ang buwan. I-tap ang Generate'
               },
               {
                  pic: 'file',
                  en: 'Tap the download icon',
                  fil: 'I-tap ang download icon'
               }
            ],
            note: {
               en: 'Statements are by month. Last month’s full one is enough.',
               fil: 'Kada buwan ang statement. Sapat na ang buong nakaraang buwan.'
            },
            password_note: null,
            password_rule: null,
            by_month: true
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'weak',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open CIMB Bank PH',
                  fil: 'Buksan ang CIMB Bank PH'
               },
               {
                  pic: 'menu',
                  en: 'See your transactions on the home screen',
                  fil: 'Tingnan ang transactions mo sa home screen'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   shopeepay: {
      name: 'ShopeePay',
      mark: 'S',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://help.shopee.ph/portal/4/article/144913',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://help.shopee.ph/portal/4/article/144913',
            date: null,
            kind: 'official',
            about: 'Statement of Account: ShopeePay page > History tab > download icon > account period > "Open in other apps". PDF per calendar month, after the month ends, 12 months back. Not emailed; no password mentioned.'
         },
         {
            url: 'https://help.shopee.ph/portal/4/article/81259',
            date: null,
            kind: 'official',
            about: 'History tab shows 12 months; filter "All Date" > date range.'
         },
         {
            url: 'https://help.shopee.ph/portal/4/article/147116',
            date: null,
            kind: 'official',
            about: 'Asks for a "Screenshot of your reported transaction from the ShopeePay application" (screenshots not blocked).'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check (the note)
            steps: [
               {
                  pic: 'open',
                  en: 'Open Shopee. Tap ShopeePay',
                  fil: 'Buksan ang Shopee. I-tap ang ShopeePay'
               },
               {
                  pic: 'menu',
                  en: 'Tap the History tab',
                  fil: 'I-tap ang History tab'
               },
               {
                  pic: 'file',
                  en: 'Tap the download icon',
                  fil: 'I-tap ang download icon'
               },
               {
                  pic: 'range',
                  en: 'Pick the month',
                  fil: 'Piliin ang buwan'
               },
               {
                  pic: 'file',
                  en: 'Tap “Open in other apps” to save the PDF',
                  fil: 'I-tap ang “Open in other apps” para i-save ang PDF'
               }
            ],
            note: {
               en: 'Statements are by month. Last month’s full one is enough.',
               fil: 'Kada buwan ang statement. Sapat na ang buong nakaraang buwan.'
            },
            password_note: null,
            password_rule: null,
            by_month: true
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open Shopee. Tap ShopeePay',
                  fil: 'Buksan ang Shopee. I-tap ang ShopeePay'
               },
               {
                  pic: 'menu',
                  en: 'Tap the History tab',
                  fil: 'I-tap ang History tab'
               },
               {
                  pic: 'range',
                  en: 'Tap All Date. Pick the last 30 days',
                  fil: 'I-tap ang All Date. Piliin ang huling 30 araw'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page',
                  fil: 'I-screenshot ang bawat page'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   tonik: {
      name: 'Tonik',
      mark: 'T',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://tonikbank.com/faq/accounts',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://tonikbank.com/faq/accounts',
            date: null,
            kind: 'official',
            about: 'History for Savings and Stashes "as far as the last 3 months". Monthly SOA emailed, password-protected (rule not published), first week of the next month. No on-demand statement.'
         },
         {
            url: 'https://tonikbank.com/faq/cash-outwithdrawals',
            date: null,
            kind: 'official',
            about: '"tapping the History button on the dashboard".'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open Tonik',
                  fil: 'Buksan ang Tonik'
               },
               {
                  pic: 'menu',
                  en: 'Tap History on the dashboard',
                  fil: 'I-tap ang History sa dashboard'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot the last 30 days',
                  fil: 'I-screenshot ang huling 30 araw'
               }
            ],
            note: {
               en: 'The app shows the last 3 months.',
               fil: 'Makikita sa app ang huling 3 buwan.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   coins: {
      name: 'Coins.ph',
      mark: 'C',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://support.coins.ph/hc/en-us/articles/37663150621849',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://support.coins.ph/hc/en-us/articles/37663150621849',
            date: '2026-08-09',
            kind: 'official',
            about: 'App: Portfolio tab (bottom bar) > PHP for recent transactions (days not stated). Download History is web only (Assets > Spot) and gives a CSV, which the upload step does not take, so it is not offered.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open the Coins.ph app',
                  fil: 'Buksan ang Coins.ph app'
               },
               {
                  pic: 'menu',
                  en: 'Tap Portfolio at the bottom',
                  fil: 'I-tap ang Portfolio sa baba'
               },
               {
                  pic: 'menu',
                  en: 'Tap PHP to see your transactions',
                  fil: 'I-tap ang PHP para makita ang transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   metrobank: {
      name: 'Metrobank',
      mark: 'M',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-12-30',
      hint_source: null,
      help_url: 'https://www.metrobank.com.ph/help/accounts-and-banking-services/statements-of-account',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://apps.apple.com/ph/app/metrobank-app/id1536081176',
            date: '2026-10-28',
            kind: 'store',
            about: 'Listing: "Download the eSOA of your deposit accounts." No path.'
         },
         {
            url: 'https://x.com/Metrobank/status/1853965561195368598',
            date: '2024-11-05',
            kind: 'official',
            about: 'Metrobank\'s own post, its whole text read 2026-12-30: log in > choose the deposit account > "Download Statement" > choose the download format. It says nothing about dates.'
         },
         {
            url: 'https://www.metrobank.com.ph/help/accounts-and-banking-services/statements-of-account',
            date: null,
            kind: 'official',
            about: 'Read in full 2026-12-30: statements.metrobank.com.ph gives the statement as a PDF, by day or by month. Password: last 4 digits of the account number + date of birth DDMmmYYYY ("123401Jun2001").'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: true,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open the Metrobank App and log in',
                  fil: 'Buksan ang Metrobank App at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your savings account',
                  fil: 'I-tap ang savings account mo'
               },
               {
                  pic: 'file',
                  en: 'Tap Download Statement',
                  fil: 'I-tap ang Download Statement'
               },
               {
                  pic: 'file',
                  en: 'Choose PDF if asked',
                  fil: 'Piliin ang PDF kung tatanungin'
               }
            ],
            note: {
               en: 'If your app looks different, use Screenshots.',
               fil: 'Kung iba ang itsura ng app mo, gamitin ang Screenshots.'
            },
            password_note: {
               en: 'The PDF password is the last 4 digits of your account number + your birthday. Example: 123401Jun2001',
               // FIL: native check
               fil: 'Ang password ng PDF: huling 4 na numero ng account number mo + birthday mo. Halimbawa: 123401Jun2001'
            },
            password_rule: null
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'not_found',
            steps: [
               {
                  pic: 'open',
                  en: 'Open your app',
                  fil: 'Buksan ang app mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap History or Transactions',
                  fil: 'I-tap ang History o Transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   securitybank: {
      name: 'Security Bank',
      mark: 'S',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-12-30',
      hint_source: null,
      help_url: 'https://help.securitybank.com/terms-and-conditions/terms-and-conditions-as-of-october-04-2026',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://help.securitybank.com/terms-and-conditions/terms-and-conditions-as-of-october-04-2026',
            date: '2026-09-10',
            kind: 'official',
            about: 'App terms: "Account Summary and Account Details (listing of all transactions up to the past 90days)"; deposit eSOA viewable in the app, uploaded the banking day after cut-off (monthly; no path, file type or password). Read again 2026-12-30.'
         },
         {
            url: 'https://help.securitybank.com/salary-credit-notifications-/how-do-i-check-how-much-was-credited-',
            date: '2025-07-14',
            kind: 'official',
            about: '"Just open the app and check your transaction history to see the credited amount."'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open the Security Bank app and log in',
                  fil: 'Buksan ang Security Bank app at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your account to see its transactions',
                  fil: 'I-tap ang account mo para makita ang transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: {
               en: 'The app shows the last 90 days.',
               fil: 'Makikita sa app ang huling 90 araw.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   seabank: {
      name: 'MariBank (SeaBank)',
      mark: 'M',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-12-30',
      hint_source: null,
      help_url: 'https://www.maribank.ph/help-center/article/10053-how-can-i-retrieve-my-e-statements',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://www.maribank.ph/help-center/article/10053-how-can-i-retrieve-my-e-statements',
            date: null,
            kind: 'official',
            about: 'Read in full 2026-12-30: "e-Statement icon at the top-right corner of the Transaction History page", or e-Statement on the Me page > the month > Share icon, top right. Made at the end of each month, sent by the 3rd.'
         },
         {
            url: 'https://www.maribank.ph/help-center/article/10046-how-do-i-see-my-transaction-history',
            date: null,
            kind: 'official',
            about: 'Read in full 2026-12-30: homepage > "Scroll down and tap Transaction History". How far back is not stated.'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open MariBank. Scroll down. Tap Transaction History',
                  fil: 'Buksan ang MariBank. Mag-scroll pababa. I-tap ang Transaction History'
               },
               {
                  pic: 'menu',
                  en: 'Tap the e-Statement icon at the top right',
                  fil: 'I-tap ang e-Statement icon sa kanan sa itaas'
               },
               {
                  pic: 'range',
                  en: 'Pick the month',
                  fil: 'Piliin ang buwan'
               },
               {
                  pic: 'file',
                  en: 'Tap the Share icon. Save the file',
                  fil: 'I-tap ang Share icon. I-save ang file'
               }
            ],
            note: {
               en: 'Statements are by month. Last month’s full one is enough.',
               fil: 'Kada buwan ang statement. Sapat na ang buong nakaraang buwan.'
            },
            password_note: null,
            password_rule: null,
            by_month: true
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open MariBank',
                  fil: 'Buksan ang MariBank'
               },
               {
                  pic: 'menu',
                  en: 'On Home, scroll down. Tap Transaction History',
                  fil: 'Sa Home, mag-scroll pababa. I-tap ang Transaction History'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   grabpay: {
      name: 'GrabPay',
      mark: 'G',
      in_first_list: false,
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://www.grab.com/ph/terms-policies/payment-rewards/',
            date: '2026-08-04',
            kind: 'official',
            about: 'Terms only: a full statement "may be downloaded from https://www.grab.com.ph/". No page gives an app path or how far back history goes.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'not_found',
            steps: [
               {
                  pic: 'open',
                  en: 'Open your app',
                  fil: 'Buksan ang app mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap History or Transactions',
                  fil: 'I-tap ang History o Transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   palawanpay: {
      name: 'Palawan Pay',
      mark: 'P',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://help.palawanpay.com/hc/en-us/articles/4405496970511',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://help.palawanpay.com/hc/en-us/articles/4405496970511',
            date: '2026-09-23',
            kind: 'official',
            about: 'Tagalog article: log in > "Transactions" on the Home page > \'Recent Transactions\' for the past 60 days; older = Customer Care. No statement file found.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: true,
            confidence: 'official',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open PalawanPay and log in',
                  fil: 'Buksan ang PalawanPay at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'On Home, tap Transactions',
                  fil: 'Sa Home, i-tap ang Transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: {
               en: 'It shows the last 60 days.',
               fil: 'Makikita ang huling 60 araw.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   pnb: {
      name: 'PNB',
      mark: 'P',
      in_first_list: false,
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://apps.apple.com/us/app/pnb-digital/id1527029568',
            date: '2026-10-05',
            kind: 'store',
            about: 'PNB Digital: deposit accounts get "account balances and transaction history"; e-statements only under the credit card heading. No labels or days.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'not_found',
            steps: [
               {
                  pic: 'open',
                  en: 'Open your app',
                  fil: 'Buksan ang app mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap History or Transactions',
                  fil: 'I-tap ang History o Transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   },
   rcbc: {
      name: 'RCBC',
      mark: 'R',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://rcbc.com/rcbc-pulz-faqs',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://rcbc.com/rcbc-pulz-faqs',
            date: null,
            kind: 'official',
            about: 'RCBC Pulz: "All your transactions from the past 3 months can be viewed"; "Statement of Account (only for Checking Accounts)". App refreshed in 2026 (v26.x); FAQ may predate it.'
         }
      ],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'weak',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open RCBC Pulz and log in',
                  fil: 'Buksan ang RCBC Pulz at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your savings account',
                  fil: 'I-tap ang savings account mo'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: {
               en: 'Pulz shows the last 3 months.',
               fil: 'Makikita sa Pulz ang huling 3 buwan.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   chinabank: {
      name: 'China Bank',
      mark: 'C',
      in_first_list: false,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://www.chinabank.ph/mycbc-faqs',
      video: null,
      own_video: false,
      sources: [
         {
            url: 'https://www.chinabank.ph/mycbc-faqs',
            date: null,
            kind: 'official',
            about: 'My CBC: select the account > "My Statements" > statement date > password ("CASA: DDMmmYYY (e.g. 25Dec1990)"); Savings and Current; latest 12 months; history 90 days (stated for My CBC Online). Page mentions June 2026, so current. Download/share of the eSOA not stated.'
         },
         {
            url: 'https://apps.apple.com/ph/app/my-cbc-app/id6465135914',
            date: '2025-08-13',
            kind: 'store',
            about: 'App has "digitally available statements of account"; v1.5.6 "Screenshots enabled" (iOS listing; Android not confirmed).'
         }
      ],
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: true,
            verified: false,
            confidence: 'weak',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open the My CBC app and log in',
                  fil: 'Buksan ang My CBC app at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Pick your savings account',
                  fil: 'Piliin ang savings account mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap My Statements',
                  fil: 'I-tap ang My Statements'
               },
               {
                  pic: 'range',
                  en: 'Pick last month’s statement',
                  fil: 'Piliin ang statement ng nakaraang buwan'
               },
               {
                  pic: 'file',
                  en: 'Enter the password to open it',
                  fil: 'Ilagay ang password para mabuksan ito'
               }
            ],
            note: {
               en: 'Statements are by month. Screenshot it if it won’t save. Add this month’s screenshots too.',
               fil: 'Kada buwan ang statement. I-screenshot kung ayaw ma-save. Idagdag din ang screenshots para sa buwang ito.'
            },
            password_note: {
               en: 'The password is your birthday: day, first 3 letters of the month, year. Example: 25Dec1990',
               fil: 'Ang password ay birthday mo: araw, unang 3 letra ng buwan, at taon. Halimbawa: 25Dec1990'
            },
            password_rule: null,
            by_month: true
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'weak',
            // FIL: native check
            steps: [
               {
                  pic: 'open',
                  en: 'Open the My CBC app and log in',
                  fil: 'Buksan ang My CBC app at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your savings account to see transactions',
                  fil: 'I-tap ang savings account mo para makita ang transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: {
               en: 'Screenshot blocked? Update the app.',
               fil: 'Ayaw mag-screenshot? I-update ang app.'
            },
            password_note: null,
            password_rule: null
         }
      ]
   },
   other: {
      name: null,
      mark: '+',
      in_first_list: true,
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      sources: [],
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            confidence: 'not_found',
            steps: [
               {
                  pic: 'open',
                  en: 'Open your app',
                  fil: 'Buksan ang app mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap History or Transactions',
                  fil: 'I-tap ang History o Transactions'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot every page for the last 30 days',
                  fil: 'I-screenshot ang bawat page ng huling 30 araw'
               }
            ],
            note: null,
            password_note: null,
            password_rule: null
         }
      ]
   }
} satisfies Record<string, HowToProvider>;

export type ProviderId = keyof typeof HOWTO;
export const PROVIDER_IDS = Object.keys(HOWTO) as ProviderId[];
export const isProviderId = (v: unknown): v is ProviderId => typeof v === 'string' && v in HOWTO;
/** The first list on "Which one do you use?" (Other opens the rest). */
export const FIRST_LIST = PROVIDER_IDS.filter((id) => HOWTO[id].in_first_list);
export const MORE_LIST = PROVIDER_IDS.filter((id) => !HOWTO[id].in_first_list);
export const providerOf = (id: string | null | undefined): HowToProvider => (isProviderId(id) ? HOWTO[id] : HOWTO.other);
/** The route that gives a file (PDF or emailed file), when the app has one. */
export const fileRouteOf = (id: string | null | undefined): HowToRoute | null =>
   providerOf(id).routes.find((r) => r.output !== 'screenshots') ?? null;
/** Where her own recording would be (shown only when that file is really there). */
export const ownVideoUrl = (id: string) => `/statement-howto/${id}.mp4`;
