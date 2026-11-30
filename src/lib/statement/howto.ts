// Statement step: how to get a 30-day history from each app (statement-cards/howto-table.json, researched
// 2026-11-30 from official help pages, mostly seen as search excerpts). This is DATA, not code: the team edits
// steps here without touching a component. Every route stays verified: false until someone checks it on a
// real phone and sets verified_on; unverified routes show a reviewer-only marker in test mode.
// scripts/check-statement-howto.ts checks the table (≤ 5 steps, ≤ 10 words, both languages, https videos,
// no banned words). Changes from the design file: the GCash PDF route carries password_rule (HANDOFF section
// 6 type; the JSON lacked it) and its 5th Filipino step drops "na" to fit 10 words.
export type HowToPic = 'open' | 'menu' | 'range' | 'shot' | 'file' | 'mail';
export type HowToText = { en: string; fil: string };
export type HowToStep = HowToText & { pic: HowToPic };
export type HowToRoute = {
   id: 'pdf' | 'file' | 'shots';
   output: 'screenshots' | 'pdf' | 'emailed_file';
   steps: HowToStep[];
   try_first?: boolean;
   verified: boolean;
   note: HowToText | null;
   password_note: HowToText | null;
   password_rule?: 'gcash_surname_last4' | null;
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
      routes: [
         {
            id: 'pdf',
            output: 'emailed_file',
            try_first: false,
            verified: true,
            steps: [
               {
                  pic: 'menu',
                  en: 'Open GCash. Tap Transactions or Activity',
                  fil: 'Buksan ang GCash. I-tap ang Transactions o Activity'
               },
               {
                  pic: 'menu',
                  en: 'Scroll down. Tap “Request transaction history”',
                  fil: 'Mag-scroll pababa. I-tap ang “Request transaction history”'
               },
               {
                  pic: 'range',
                  en: 'Check your email. Pick the dates: 30 days',
                  fil: 'I-check ang email mo. Piliin ang petsa: 30 araw'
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
            note: {
               en: 'The email comes in about 5 minutes. Look in Spam too.',
               fil: 'Mga 5 minuto bago dumating ang email. Tingnan din sa Spam.'
            },
            password_note: {
               en: 'The PDF password is your surname in small letters + the last 4 digits of your mobile number. Example: delacruz1234',
               fil: 'Ang password ng PDF: apelyido mo sa maliliit na letra + huling 4 na numero ng mobile mo. Halimbawa: delacruz1234'
            },
            password_rule: 'gcash_surname_last4'
         },
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            steps: [
               {
                  pic: 'menu',
                  en: 'Open GCash. Tap Transactions or Activity',
                  fil: 'Buksan ang GCash. I-tap ang Transactions o Activity'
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
   maya: {
      name: 'Maya',
      mark: 'M',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: 'unverified AI search summary',
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'pdf',
            output: 'emailed_file',
            try_first: true,
            verified: false,
            steps: [
               {
                  pic: 'menu',
                  en: 'Open Maya. Find your Transactions',
                  fil: 'Buksan ang Maya. Hanapin ang Transactions'
               },
               {
                  pic: 'mail',
                  en: 'Tap the download or mail icon',
                  fil: 'I-tap ang download o mail icon'
               },
               {
                  pic: 'file',
                  en: 'Open the email. Use the PDF',
                  fil: 'Buksan ang email. Gamitin ang PDF'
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
            verified: false,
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
   bpi: {
      name: 'BPI',
      mark: 'B',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: '2026-11-30',
      hint_source: null,
      help_url:
         'https://help.bpi.com.ph/s/article/Can-I-view-my-previous-transactions-or-generate-historical-statements-in-the-new-BPI-app',
      video: null,
      own_video: false,
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: false,
            verified: false,
            steps: [
               {
                  pic: 'open',
                  en: 'Open the BPI app and log in',
                  fil: 'Buksan ang BPI app at mag-log in'
               },
               {
                  pic: 'menu',
                  en: 'Tap your account to see recent transactions',
                  fil: 'I-tap ang account mo para makita ang transactions'
               },
               {
                  pic: 'menu',
                  en: 'For a file, tap “My Statements”',
                  fil: 'Para sa file, i-tap ang “My Statements”'
               },
               {
                  pic: 'file',
                  en: 'Pick the last 30 days. Tap Download',
                  fil: 'Piliin ang huling 30 araw. I-tap ang Download'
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
      researched_on: null,
      hint_source: 'unverified AI search summary',
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: true,
            verified: false,
            steps: [
               {
                  pic: 'open',
                  en: 'Open BDO Online. Tap Accounts',
                  fil: 'Buksan ang BDO Online. I-tap ang Accounts'
               },
               {
                  pic: 'menu',
                  en: 'Tap your savings account',
                  fil: 'I-tap ang savings account mo'
               },
               {
                  pic: 'file',
                  en: 'Tap More, then Statements or View eSOA',
                  fil: 'I-tap ang More, tapos Statements o View eSOA'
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
            verified: false,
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
   unionbank: {
      name: 'UnionBank',
      mark: 'U',
      in_first_list: true,
      generic: false,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: 'unverified AI search summary',
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: true,
            verified: false,
            steps: [
               {
                  pic: 'open',
                  en: 'Open UnionBank Online. Tap Accounts',
                  fil: 'Buksan ang UnionBank Online. I-tap ang Accounts'
               },
               {
                  pic: 'menu',
                  en: 'Tap your account',
                  fil: 'I-tap ang account mo'
               },
               {
                  pic: 'menu',
                  en: 'Tap Statements or Request Statement',
                  fil: 'I-tap ang Statements o Request Statement'
               },
               {
                  pic: 'file',
                  en: 'Save the PDF',
                  fil: 'I-save ang PDF'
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
            verified: false,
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
   landbank: {
      name: 'Landbank',
      mark: 'L',
      in_first_list: true,
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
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
      researched_on: '2026-11-30',
      hint_source: null,
      help_url: 'https://www.gotyme.com.ph/faqs/',
      video: null,
      own_video: false,
      routes: [
         {
            id: 'pdf',
            output: 'emailed_file',
            try_first: false,
            verified: false,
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
                  en: 'Check your email address. Fill in the details',
                  fil: 'I-check ang email address mo. Punan ang detalye'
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
            note: null,
            password_note: {
               en: 'The password is explained in the email from GoTyme.',
               fil: 'Nasa email ng GoTyme kung ano ang password.'
            },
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
         'https://www.cimbbank.com.ph/en/help-and-support/faqs/savings-account/gsave-account/can-i-download-a-bank-statement-for-my-account.html',
      video: null,
      own_video: false,
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: false,
            verified: false,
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
                  en: 'Pick the month. Tap Generate',
                  fil: 'Piliin ang buwan. I-tap ang Generate'
               },
               {
                  pic: 'file',
                  en: 'Tap the download icon',
                  fil: 'I-tap ang download icon'
               }
            ],
            note: {
               en: 'Statements are by month. This month and last month is fine.',
               fil: 'Kada buwan ang statement. Okay na ang buwang ito at nakaraang buwan.'
            },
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
      routes: [
         {
            id: 'pdf',
            output: 'pdf',
            try_first: false,
            verified: false,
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
               en: 'Statements are by month. This month and last month is fine.',
               fil: 'Kada buwan ang statement. Okay na ang buwang ito at nakaraang buwan.'
            },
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
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
            steps: [
               {
                  pic: 'open',
                  en: 'Open Tonik. Open your Savings or Stash',
                  fil: 'Buksan ang Tonik. Buksan ang Savings o Stash mo'
               },
               {
                  pic: 'menu',
                  en: 'See your transactions for the last 3 months',
                  fil: 'Tingnan ang transactions ng huling 3 buwan'
               },
               {
                  pic: 'shot',
                  en: 'Screenshot the last 30 days',
                  fil: 'I-screenshot ang huling 30 araw'
               }
            ],
            note: null,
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
      help_url: 'https://support.coins.ph/hc/en-us/articles/41512620404505',
      video: null,
      own_video: false,
      routes: [
         {
            id: 'file',
            output: 'pdf',
            try_first: false,
            verified: false,
            steps: [
               {
                  pic: 'open',
                  en: 'Open the Coins website, not the app',
                  fil: 'Buksan ang Coins website, hindi ang app'
               },
               {
                  pic: 'menu',
                  en: 'Click Assets. Click Spot',
                  fil: 'I-click ang Assets. I-click ang Spot'
               },
               {
                  pic: 'file',
                  en: 'Click Download History, top right',
                  fil: 'I-click ang Download History, sa taas-kanan'
               },
               {
                  pic: 'range',
                  en: 'Pick PHP and the dates',
                  fil: 'Piliin ang PHP at ang mga petsa'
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
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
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
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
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
   seabank: {
      name: 'SeaBank',
      mark: 'S',
      in_first_list: false,
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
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
   grabpay: {
      name: 'GrabPay',
      mark: 'G',
      in_first_list: false,
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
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
      generic: true,
      verified: false,
      verified_on: null,
      researched_on: null,
      hint_source: null,
      help_url: null,
      video: null,
      own_video: false,
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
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
      routes: [
         {
            id: 'shots',
            output: 'screenshots',
            try_first: false,
            verified: false,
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
