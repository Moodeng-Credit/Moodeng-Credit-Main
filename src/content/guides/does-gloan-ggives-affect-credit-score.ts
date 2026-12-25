import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'does-gloan-ggives-affect-credit-score',
   kind: 'lesson',
   title: 'Does GLoan or GGives affect your credit score?',
   seoTitle: 'Does GLoan or GGives Affect Your Credit Score? | Moodeng Credit',
   metaDescription:
      'Yes, it can. The lender behind GLoan and GGives says it must send credit data to the CIC. See how that differs from GScore, and how to check your file.',
   dek: 'GScore is a number inside GCash. Your loan record can go further. Here is what each lender’s own terms say, and how to check what was reported about you.',
   category: 'Your credit record',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'does gloan affect credit score',
      'does ggives affect credit score',
      'gloan cic report',
      'gscore vs credit score',
      'spaylater credit score philippines'
   ],
   quickAnswer: [
      '**Yes, it can.** Fuse Financing, the lender behind GLoan, GGives and Borrow Load, says the law makes it send your basic credit data to the Credit Information Corporation (CIC).',
      'One missed due date already counts as a default in the GLoan and GGives terms, and Fuse may report it. The law makes lenders report good payment too.',
      '**GScore is a different thing.** It is a score inside GCash, not the credit score that a bureau computes.',
      'The only way to know what was reported about you is to read your own credit report.'
   ],
   sections: [
      {
         heading: 'Is GLoan reported to the CIC?',
         blocks: [
            {
               type: 'p',
               text: 'Fuse says so itself. Its privacy notice, effective 15 June 2026, says Republic Act 9510 obliges it to give the CIC basic credit data about borrowers. It adds that it may share personal data with partner credit bureaus and credit investigation agencies.'
            },
            {
               type: 'p',
               text: 'The terms for GLoan, GGives and Borrow Load say the same thing in another way. When you submit an application, you are given notice that your credit data can be disclosed, as far as Fuse needs it for its work or the law requires it. It is easy to tap Agree without seeing it.'
            },
            {
               type: 'p',
               text: 'So a loan of ₱2,000 in an app is still a loan. Banks, financing companies and other lenders that check your CIC data may be able to see it.'
            }
         ]
      },
      {
         heading: 'Is GScore the same as your credit score?',
         blocks: [
            {
               type: 'p',
               text: 'No. GCash’s help page separates the two. GScore uses only what you do in GCash. A credit score uses the loan data that lenders reported, and a credit bureau works it out.'
            },
            {
               type: 'table',
               caption: 'Two different numbers',
               head: ['Question', 'GScore', 'Credit score'],
               rows: [
                  ['Who makes it', 'GCash', 'A credit bureau, such as CIBI or TransUnion'],
                  ['Based on', 'What you do in GCash', 'Loans and cards reported by lenders'],
                  ['Where you see it', 'GCash app, Profile, then GScore', 'In a report you request'],
                  ['Used for', 'GCash loan products', 'Any lender that buys the report']
               ]
            },
            {
               type: 'p',
               text: 'Fuse’s own notice lists partner trust scores such as GScore separately from credit scores. A high GScore will not correct a late loan in the CIC. We found no statement on whether the GScore number itself is ever passed to the CIC. For the bureau side, read [credit scores in the Philippines, explained](/learn/credit-score-philippines-explained).'
            }
         ]
      },
      {
         heading: 'What do GCredit, Maya, SPayLater and LazPayLater say?',
         blocks: [
            {
               type: 'p',
               text: 'It depends on who the lender is, and the app’s name is often not the lender’s name. We read each company’s own page in December 2026.'
            },
            {
               type: 'table',
               caption: 'What each page says about credit data',
               head: ['Product', 'Who lends', 'What the page says'],
               rows: [
                  ['GLoan, GGives, Borrow Load', 'Fuse Financing', 'Must submit basic credit data to the CIC'],
                  ['GCredit', 'CIMB Bank, in the GCredit terms', 'May share how you manage your account with credit reporting agencies'],
                  [
                     'Maya',
                     'See your loan contract',
                     'The Maya privacy policy lists giving information to the CIC under RA 9510 as one use of your data'
                  ],
                  ['SPayLater', 'See your loan contract', 'The help page lists late fees and account limits. It does not mention the CIC'],
                  ['LazPayLater', 'Partner lenders named in the terms', 'The lenders will report your credit information every month']
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Silence is not a promise',
               text: 'If a page does not mention the CIC, that does not mean your loan is not reported. GCash’s own help page says all lenders must submit borrowers’ data to the CIC. The head of the CIC told BusinessWorld in January 2026 that companies such as Shopee, BillEase and Lazada already use CIC data to check borrowers.'
            }
         ]
      },
      {
         heading: 'Can one late GLoan payment hurt your record?',
         blocks: [
            {
               type: 'p',
               text: 'Yes, it can. In the GLoan and GGives terms, not paying an amount on its due date is already a default. Fuse may then report it to bodies such as the CIC and TransUnion, and the terms speak of putting your name on “negative listings”. The full balance also becomes due at once.'
            },
            {
               type: 'p',
               text: 'The terms say Fuse **may** report, so we cannot tell you that every payment one day late ends up on file. No page we found gives a number of safe days.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Paying by bank or over the counter?',
               text: 'The terms say these payments can take up to three business days to show. Send the money at least three business days early, or pay inside the GCash app.'
            },
            {
               type: 'p',
               text: 'The cost shows up first. This is for GLoan only, because GGives has its own late charges. GCash’s fee page, updated 10 September 2026, sets the GLoan late fee at 1% of the loan amount for each missed due date, plus 0.15% of the outstanding balance for each day late.'
            },
            {
               type: 'table',
               caption: 'Example: a ₱5,000 GLoan with ₱4,000 left, paid 10 days late',
               head: ['Charge', 'Math', 'Amount'],
               rows: [
                  ['Missed due date', '1% of ₱5,000', '₱50'],
                  ['Daily charge', '0.15% of ₱4,000, times 10 days', '₱60'],
                  ['Total late cost, on top of what you owe', '₱50 plus ₱60', '**₱110**']
               ]
            },
            {
               type: 'p',
               text: 'Fuse may also take what you owe from your GCash balance without another notice. The GGives terms say this repeats every day until the amount due is paid. So from the due date on, rent money in the wallet can be taken.'
            }
         ]
      },
      {
         heading: 'Can paying GLoan on time build your credit?',
         blocks: [
            {
               type: 'p',
               text: 'It can help, because RA 9510 makes lenders submit positive information as well as negative. Nobody can tell you how many points it is worth, and one small loan will not turn into a bank approval by itself.'
            },
            {
               type: 'p',
               text: 'Do not borrow only for the record. As of the same fee page, GLoan has a processing fee of 3% to 5%. On ₱5,000 that is ₱150 to ₱250 before any interest. If you need the loan anyway, pay it on time and let the record be a bonus. If you are starting from zero, read [how to build credit with no history](/blogs/how-to-build-credit-with-no-credit-history) first.'
            }
         ]
      },
      {
         heading: 'How do you check what was reported about you?',
         blocks: [
            { type: 'p', text: 'Order your own report and look for the lender’s legal name, not only the app’s name.' },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Get the report',
                     text: 'Follow [how to get your CIC credit report](/learn/how-to-get-cic-credit-report).'
                  },
                  {
                     title: 'Search for the lender',
                     text: 'For GLoan and GGives, look for Fuse Financing. For GCredit, look for CIMB Bank.'
                  },
                  {
                     title: 'Compare with your app',
                     text: 'Check the loan amount, the start date and whether a paid loan is shown as closed. Take screenshots of the loan history in GCash.'
                  },
                  {
                     title: 'Report a mismatch',
                     text: 'Open a ticket in the GCash Help Center first. If it stays wrong, follow the dispute steps in [how to fix a bad credit record](/learn/fix-bad-credit-record-philippines). Your report must be no more than 30 days old when you file.'
                  }
               ]
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Not there yet?',
               text: 'A new loan may take time to appear. The CIC says lenders must send regular updates within 30 days, so a loan that is missing today can still be there next month.'
            }
         ]
      },
      {
         heading: 'What if you cannot pay your GLoan this month?',
         blocks: [
            {
               type: 'p',
               text: 'Act before the due date. Contact GCash through the Help Center in the app, ask what options you have, and save the ticket number. Pay what you can. Under the GLoan terms, money goes to processing fees and penalties first, then interest, then the loan itself, so a small payment made late may hardly reduce the loan.'
            },
            {
               type: 'p',
               text: 'Do not take a second app loan to cover the first. Our guide on [what to do when you cannot pay an online loan](/learn/cant-pay-online-loan-what-to-do) has a plan you can follow step by step.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Does checking my GScore lower my credit score?',
         answer: 'We found nothing that says so. GScore is based only on your GCash activity, and it is separate from a bureau’s score.'
      },
      {
         question: 'Will a bank see my GLoan when I apply for a card?',
         answer:
            'It may, if the loan is in your CIC data and the bank checks it. List the loan honestly on your form so the two match.'
      },
      {
         question: 'Does deleting GCash remove my loan record?',
         answer: 'No. The debt is with the lender, and data that was already sent to the CIC does not depend on the app on your phone.'
      },
      {
         question: 'Can I ask Fuse what data it holds about me?',
         answer:
            'Yes. The Data Privacy Act gives you the right to access your data. The Fuse privacy notice lists its data protection contact details, so use the ones on that page.'
      },
      {
         question: 'Does GGives count even if I never missed a payment?',
         answer:
            'It can. The law covers good payment history as well as bad, so an instalment plan paid on time can also be in your file.'
      }
   ],
   sources: [
      { label: 'Fuse Financing privacy notice, effective 15 June 2026', href: 'https://gcash.com/privacy-notice/ffi' },
      { label: 'GLoan terms and conditions', href: 'https://gcash.com/terms-and-conditions/gloan' },
      { label: 'GGives terms and conditions', href: 'https://gcash.com/terms-and-conditions/ggives' },
      { label: 'Borrow Load terms and conditions', href: 'https://gcash.com/terms-and-conditions/borrow-load' },
      { label: 'GCredit terms and conditions (CIMB Bank)', href: 'https://gcash.com/terms-and-conditions/gcredit' },
      { label: 'GCash fees page, updated 10 September 2026', href: 'https://gcash.com/terms-and-conditions/fees' },
      { label: 'GCash: GLoan product page', href: 'https://gcash.com/services/gloan' },
      { label: 'GCash Help Center: what is GScore', href: 'https://help.gcash.com/hc/en-us/articles/360017566894-What-is-GScore' },
      {
         label: 'GCash Help Center: Credit Health Check, on credit score and GScore (December 2026)',
         href: 'https://help.gcash.com/hc/en-us/articles/65235204675737-What-is-Credit-Health-Check-in-GLife'
      },
      {
         label: 'CIC Helpdesk: about your credit report, on how often it is updated',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316017-about-your-cic-credit-report'
      },
      {
         label: 'ABS-CBN, 19 December 2024: GCash on how its scoring works',
         href: 'https://www.abs-cbn.com/news/business/2024/12/19/gcash-says-using-ai-for-credit-scores-p155-billion-in-loans-given-since-2021-1251'
      },
      { label: 'Maya privacy policy, updated 12 November 2025', href: 'https://www.maya.ph/privacy' },
      {
         label: 'Shopee Help Center: SPayLater questions',
         href: 'https://help.shopee.ph/4/article/81112-Other-FAQs-related-to-SPayLater-(ENG)'
      },
      {
         label: 'LazPayLater terms and conditions',
         href: 'https://pages.lazada.com.ph/wow/i/ph/basic-poplayer/lazpaylater-tc?hybrid=1'
      },
      {
         label: 'BusinessWorld, 30 January 2026: CIC credit reports rise to 27M in 2025',
         href: 'https://bworldonline.com/banking-finance/2026/01/30/727421/cic-credit-reports-rise-to-27m-in-2025-on-strong-demand-from-online-lenders/'
      },
      {
         label: 'Republic Act 9510, Credit Information System Act (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2008/ra_9510_2008.html'
      },
      {
         label: 'Republic Act 10173, Data Privacy Act, Section 16 (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html'
      }
   ],
   related: [
      '/learn/credit-score-philippines-explained',
      '/learn/how-to-get-cic-credit-report',
      '/learn/how-to-read-your-credit-report',
      '/learn/cant-pay-online-loan-what-to-do',
      '/learn/real-cost-of-a-loan'
   ]
});
