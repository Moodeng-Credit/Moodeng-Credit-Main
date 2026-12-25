import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'check-lending-app-sec-registered',
   kind: 'guide',
   title: 'How to check if a lending app is SEC registered',
   seoTitle: 'How to Check if a Lending App Is SEC Registered | Moodeng Credit',
   metaDescription:
      'Legit ba ang lending app? Check it with the SEC in three steps: the company name, its Certificate of Authority, and the list of recorded online platforms.',
   dek: 'The app has one name and the company has another. Match them on three SEC records and you will know what you are dealing with.',
   category: 'Staying safe',
   audience: 'Borrowers',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'how to check if lending app is SEC registered',
      'paano malalaman kung legit ang online lending app',
      'legit ba ang online loan app',
      'SEC list of online lending platforms',
      'certificate of authority lending company',
      'SEC Check App'
   ],
   quickAnswer: [
      '**Find the company name first.** The app name is only a brand. The SEC keeps its records under the corporate name.',
      "**Look for three things:** the company is registered, it holds a **Certificate of Authority** to lend, and this exact app or website is on the SEC's **List of Recorded Online Lending Platforms**.",
      '**Then check for bad news:** SEC advisories, and the list of revoked and suspended companies.',
      'If one of the three is missing, hold off on sending your ID and [ask the SEC directly](https://imessage.sec.gov.ph/). Banks, pawnshops and cooperatives are checked at other offices.'
   ],
   sections: [
      {
         heading: 'What do the three SEC records mean?',
         blocks: [
            {
               type: 'p',
               text: 'They answer three different questions, and one yes is not enough. In June 2026 the SEC in Iloilo warned that a fraudulent company may well have an SEC registration and still have no authority to lend, as reported by the Daily Guardian.'
            },
            {
               type: 'table',
               head: ['Record', 'The question it answers', 'Enough alone?'],
               rows: [
                  ['SEC registration', 'Does this corporation exist?', 'No'],
                  ['Certificate of Authority (CA)', 'May this company lend to the public?', 'No, match the app too'],
                  ['Recorded online lending platform', 'Is this app or site really run by that company?', 'Best proof, with the other two']
               ]
            },
            {
               type: 'p',
               text: "The second record comes from the law. Under Republic Act 9474, a lending company must be a corporation, and it needs an SEC authority before it does business. A DTI business name or a mayor's permit does not replace that. Some apps belong to a financing company instead. It needs a Certificate of Authority too."
            }
         ]
      },
      {
         heading: 'Where do you find the real company name?',
         blocks: [
            {
               type: 'p',
               text: 'Look inside the app or website before you look at the SEC. As reported by the law firm ACCRALAW, SEC rules tell lending companies to show their corporate name, SEC registration number and CA number on their ads and online platforms.'
            },
            {
               type: 'ul',
               items: [
                  'The bottom of the website, and the "About us" page.',
                  'The description on Google Play. Google asks loan apps for the Philippines to give the corporate name and both numbers there.',
                  'The privacy policy and the terms. The first paragraph usually says "operated by".',
                  'The loan agreement or disclosure statement. **This is the name that counts**, because it is who you will owe.'
               ]
            },
            {
               type: 'p',
               text: 'Write the name down exactly, including "Inc." or "Corp." If these places show different companies, stop and ask why.'
            }
         ]
      },
      {
         heading: 'How do you check it, step by step?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Search the company',
                     text: "Use the SEC's [Check with SEC page](https://checkwithsec.sec.gov.ph) or its SEC Check App, which searches by company name or registration number. The app is on the [Apple App Store](https://apps.apple.com/app/sec-check-app/id1610522299) and on Google Play."
                  },
                  {
                     title: 'Look for the authority to lend',
                     text: "Copy the CA number from the app or website. If the company's SEC record does not show the same number, ask the SEC to confirm it with the message below. A new company now gets one certificate that also covers its online platforms, as reported by the law firm ACCRALAW."
                  },
                  {
                     title: 'Find the exact app on the platform list',
                     text: "Open the SEC's [List of Recorded Online Lending Platforms](https://www.sec.gov.ph/lending-companies-and-financing-companies-2/list-of-recorded-online-lending-platforms/). This is the address GMA News gave in March 2026. If it has moved, look for the list by name on sec.gov.ph. Look for both the app name and the company name. If you cannot find both, or cannot tell that they belong together, ask the SEC."
                  },
                  {
                     title: 'Check for bad news',
                     text: 'Still on sec.gov.ph, look for advisories about the app or company, and for the list of revoked and suspended lending companies. A company can pass the first steps and still have lost its authority.'
                  },
                  {
                     title: 'Save what you saw',
                     text: 'Take a dated screenshot, in case you need to complain later.'
                  }
               ]
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Type the address yourself',
               text: 'Do not use an "SEC verification" link that the lender or an agent sends you. The check only works if you start from the SEC side.'
            }
         ]
      },
      {
         heading: 'What does a real check look like?',
         blocks: [
            {
               type: 'p',
               text: 'Here is an example with made-up names. You see an app called Halimbawa Cash. Its terms say it is operated by Halimbawa Lending Corp.'
            },
            {
               type: 'ol',
               items: [
                  'You search "Halimbawa Lending Corp." The company is there. Good, it exists.',
                  'The SEC confirms its CA number, and the app shows the same number. Good, it may lend.',
                  'On the platform list, the company has two apps, and neither one is Halimbawa Cash.'
               ]
            },
            {
               type: 'p',
               text: "Do not borrow yet. Maybe the app is new and not recorded. Maybe someone copied a real company's name and numbers. Ask the SEC, and ask the real company through a number you found yourself."
            },
            {
               type: 'p',
               text: 'The copying is real. In June 2026 the SEC warned about pages and apps that use the names and registration details of real lenders, as reported by The Manila Times. One platform even displayed SEC and BSP logos to look approved.'
            }
         ]
      },
      {
         heading: 'What should you do with your result?',
         blocks: [
            {
               type: 'table',
               head: ['What you found', 'What it means', 'Do this'],
               rows: [
                  ['Company, CA and app all match', 'The basic check is passed', 'Now compare the cost and the terms'],
                  ['Company and CA match, app is missing', 'Not recorded yet, or a copycat', 'Ask the SEC before you apply'],
                  ['Company is there, no CA', 'No proof that it may lend', 'Hold off and ask the SEC'],
                  ['Nothing matches', 'Wrong name, or no record', 'Recheck the spelling, then ask the SEC'],
                  ['Advisory, revoked or suspended', 'The SEC has acted', 'Do not apply']
               ]
            },
            {
               type: 'p',
               text: 'The platform list is changing. The SEC lifted its stop on new platforms on 1 August 2026. Existing companies got 180 days to disclose the platforms they keep, and one that is not disclosed in time counts as delisted, as reported by ACCRALAW. Check again on the day you apply, and do not trust an old screenshot of the list.'
            }
         ]
      },
      {
         heading: 'How do you ask the SEC directly?',
         blocks: [
            {
               type: 'p',
               text: 'Send a ticket through the [SEC iMessage portal](https://imessage.sec.gov.ph/), call 14732, or go to an SEC office. Keep the message short. You can copy this one.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Message you can copy',
               text: 'Good day. I would like to check an online lending platform before I apply. App or website name: ____. Link: ____. Company name shown: ____. SEC registration number shown: ____. Certificate of Authority number shown: ____. Does this company hold a valid Certificate of Authority, and is this platform recorded under it? Thank you.'
            }
         ]
      },
      {
         heading: 'Which lenders are checked somewhere else?',
         blocks: [
            {
               type: 'p',
               text: 'The lending company law does not cover banks, pawnshops, cooperatives and insurance companies. If your lender is one of these, a missing SEC lending record is normal. Go to the office that supervises it.'
            },
            {
               type: 'ul',
               items: [
                  '**Banks, pawnshops and e-wallets:** search the [BSP Verifier](https://www.bsp.gov.ph/SitePages/FinancialStability/BSPVerifier.aspx) of the Bangko Sentral ng Pilipinas. A loan inside an e-wallet app can come from a separate lending or financing company. Find the name of the lender in the loan terms, and check that company at the SEC.',
                  '**Cooperatives:** ask the Cooperative Development Authority (CDA), which registers and supervises them.',
                  '**Insurance companies:** ask the Insurance Commission.'
               ]
            },
            {
               type: 'p',
               text: 'The BSP says a name missing from its Verifier does not confirm a scam, because the company may be new, renamed or under another office. Ask the other office before you decide.'
            }
         ]
      },
      {
         heading: 'What does a passed check not tell you?',
         blocks: [
            {
               type: 'p',
               text: 'It does not tell you that the loan is cheap, that the collectors are polite, or that you can afford it. Do these three next.'
            },
            {
               type: 'ul',
               items: [
                  'Compare the price with [the cap on small loans](/learn/interest-cap-small-loans-philippines).',
                  'Look for [the warning signs of an illegal OLA](/learn/signs-of-illegal-ola), such as asking for your contacts.',
                  'Read [what to check before you take a loan](/learn/what-to-check-before-you-take-a-loan), including the total you must pay back.'
               ]
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is a DTI registration enough for a lending app?',
         answer:
            'No. A lending company must be a corporation with an SEC authority to lend. A DTI registration only gives someone the use of a business name.'
      },
      {
         question: 'Is an app on Google Play or the App Store already checked by the SEC?',
         answer:
            'No. The stores have their own rules, and unauthorized lending apps have been found in both. Use the SEC records, whatever store the app is in.'
      },
      {
         question: 'The SEC website or app is not loading. What now?',
         answer: 'Wait, or use iMessage or the hotline. Do not let an agent hurry you because "the SEC site is down".'
      },
      {
         question: 'The agent sent me a photo of the certificate. Is that proof?',
         answer:
            'No. A photo can be edited or taken from a real company. Search the company name yourself, and ask the SEC to confirm the number in the photo.'
      },
      {
         question: 'What if I already sent my ID before checking?',
         answer:
            'Stop sending more and save the chat. If you also gave a code or a PIN, follow the first-hour steps in our lesson on [OTP, SIM and phishing scams](/learn/otp-sim-phishing-scams).'
      }
   ],
   sources: [
      {
         label: 'Republic Act 9474, Lending Company Regulation Act of 2007',
         href: 'https://lawphil.net/statutes/repacts/ra2007/ra_9474_2007.html'
      },
      {
         label: 'GMA News, SEC list of recorded lending platforms and where to report, March 2026',
         href: 'https://www.gmanetwork.com/news/money/personalfinance/979797/sec-list-lending-platforms/story/'
      },
      {
         label: 'Daily Guardian, SEC warns public to verify online lending apps, June 2026',
         href: 'https://www.dailyguardian.com.ph/blog/sec-warns-public-to-verify-online-lending-apps'
      },
      { label: 'SEC Check App by the Philippine SEC, Apple App Store', href: 'https://apps.apple.com/app/sec-check-app/id1610522299' },
      {
         label: 'GMA News, SEC lifts moratorium on new online lending platforms',
         href: 'https://www.gmanetwork.com/news/money/companies/994049/sec-lifts-moratorium-on-new-online-lending-platforms/story/'
      },
      {
         label: 'ACCRALAW, on the 2026 SEC rules for online lending platforms, August 2026',
         href: 'https://accralaw.com/2026/08/19/a-controlled-reopening-of-the-online-lending-industry/'
      },
      {
         label: 'DivinaLaw, digest of SEC Memorandum Circular 20, series of 2026',
         href: 'https://www.divinalaw.com/wp-content/uploads/2026/09/SEC-01-SEC-Memorandum-Circular-No.-20-Series-of-2026.pdf'
      },
      {
         label: 'SyCip law firm, on the 2026 SEC framework for online lending platforms',
         href: 'https://www.legal500.com/intelligence/philippines/finance-and-banking/sec-lifts-five-year-moratorium-on-online-lending-platforms-and-issues-new-regulatory-framework'
      },
      {
         label: 'ACCRALAW, disclosure rules for lending and financing companies',
         href: 'https://accralaw.com/2019/10/30/disclosure-and-reportorial-requirements-for-lending-and-financing-companies/'
      },
      {
         label: 'The Manila Times, regulator warns vs fake online lending platforms, June 2026',
         href: 'https://www.manilatimes.net/2026/06/13/business/corporate-news/regulator-warns-vs-fake-online-lending-platforms/2364613'
      },
      {
         label: 'The Manila Times (copy on Newswav), SEC warns vs illegal lending operations, April 2026',
         href: 'https://newswav.com/article/sec-warns-vs-illegal-lending-operations-A2604_vFqnHP'
      },
      {
         label: 'Google Play policy on personal loan apps',
         href: 'https://support.google.com/googleplay/android-developer/answer/9876821?hl=en'
      },
      { label: 'Bangko Sentral ng Pilipinas, BSP Verifier', href: 'https://www.bsp.gov.ph/SitePages/FinancialStability/BSPVerifier.aspx' },
      {
         label: 'Republic Act 11364, Cooperative Development Authority Charter',
         href: 'https://lawphil.net/statutes/repacts/ra2019/ra_11364_2019.html'
      }
   ],
   related: [
      '/learn/signs-of-illegal-ola',
      '/learn/loan-processing-fee-scam',
      '/learn/interest-cap-small-loans-philippines',
      '/learn/what-to-check-before-you-take-a-loan',
      '/learn/ola-harassment-what-to-do-where-to-report'
   ]
});
