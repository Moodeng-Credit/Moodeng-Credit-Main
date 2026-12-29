import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'signs-of-illegal-ola',
   kind: 'lesson',
   title: '8 signs of an illegal online lending app, before you tap Apply',
   seoTitle: '8 Signs of an Illegal Online Lending App | Moodeng Credit',
   metaDescription:
      'Eight warning signs of an illegal OLA you can spot on your own phone, the Philippine rules behind them, and what to do if you already borrowed.',
   dek: 'You can see most of the warning signs on your own phone, before any money moves. Here is where to look, and the rules behind the signs.',
   category: 'Staying safe',
   audience: 'Borrowers',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'signs of illegal online lending app',
      'fake loan app signs',
      'OLA 7 days to pay',
      'loan app asking for contacts permission',
      'illegal OLA Philippines'
   ],
   quickAnswer: [
      '**Before you install:** you cannot find the company behind the app, or an "agent" sends you a file or a link.',
      '**On the form:** it insists on your contacts, photos or location, or asks you to pay before you receive anything.',
      '**On the offer:** it hides what you will really receive, takes a big cut for a short term, or sends money you did not accept.',
      '**At collection:** nameless collectors, threats, or messages to your contacts. No sign? Still finish with the [company check at the SEC](/learn/check-lending-app-sec-registered).'
   ],
   sections: [
      {
         heading: 'What makes a lending app illegal?',
         blocks: [
            {
               type: 'p',
               text: 'There are two ways to be on the wrong side of the law. The first is lending with no authority. Under the Lending Company Regulation Act, a lending company needs an authority to operate from the Securities and Exchange Commission (SEC).'
            },
            {
               type: 'p',
               text: 'The second is having the authority but breaking the rules on price, privacy or collection. So "legit ba?" is really two questions: may this company lend, and does it behave? The signs below help with both.'
            }
         ]
      },
      {
         heading: 'Which signs show before you install?',
         blocks: [
            { type: 'h3', text: '1. You cannot find the company behind the app' },
            {
               type: 'p',
               text: 'Look at the bottom of the website, the "About" page and the store description. SEC rules, as reported by the law firm ACCRALAW, say the ads and platforms of lending and financing companies must clearly show the **corporate name, SEC registration number and Certificate of Authority number**. An app name with no company under it is a reason to stop.'
            },
            { type: 'h3', text: '2. An "agent" sends you a file or a link' },
            {
               type: 'p',
               text: 'Be careful when a stranger in a chat sends an APK file, a short link or a group invite. A file from a chat has not passed even the basic checks of an app store. In May 2026 the SEC warned about files and links sent through messaging apps, as reported by The Manila Times.'
            },
            {
               type: 'p',
               text: 'The reverse is not proof. In March 2026, GMA News reported an SEC list of unauthorized platforms with 42 entries. Seven were on Google Play and 15 were on the Apple App Store. **Being in the store does not make an app legal.**'
            }
         ]
      },
      {
         heading: 'Which signs show while you fill in the form?',
         blocks: [
            { type: 'h3', text: '3. It wants your contacts, photos or location' },
            {
               type: 'p',
               text: 'A lender needs to know who you are. It does not need your whole phonebook. Under the privacy rules for loan apps, as reported by the law firm SyCip and The Manila Times, an app may ask only for what is necessary. Contact access is for picking a reference or guarantor yourself. Saving your list to use for collection is barred. Google Play also does not let loan apps read your contacts, photos or precise location.'
            },
            {
               type: 'ul',
               items: [
                  '**Android:** Settings, then Apps, then the app, then Permissions. Some phones name these a little differently.',
                  '**iPhone:** Settings, then Privacy & Security, then the type of information.',
                  'Camera access to take a photo of your ID is normal. Turn it off after.',
                  'Say no to contacts first. If the form will not continue without them, close it.'
               ]
            },
            { type: 'h3', text: '4. It asks you to pay before you receive anything' },
            {
               type: 'p',
               text: 'It may be called a processing, insurance or unlocking fee. The name does not matter. You are sending money to someone who promised to send money to you. We explain the whole trick, and what to do if you already paid, in [the processing fee scam](/learn/loan-processing-fee-scam).'
            }
         ]
      },
      {
         heading: 'Which signs show on the offer screen?',
         blocks: [
            { type: 'h3', text: '5. You cannot see what you will really receive' },
            {
               type: 'p',
               text: 'This may be the most useful sign. Under the SEC rules issued in July 2026, as reported by the law firm ACCRALAW, an online platform must show these things **before you confirm**: the approved amount, the **net amount you will receive**, the interest rates, the fees, the payment schedule and the exact term. No net amount on the screen means no deal. Here are [the seven lines to find before you accept](/learn/what-to-check-before-you-take-a-loan).'
            },
            { type: 'h3', text: '6. A short term with a big cut taken first' },
            {
               type: 'p',
               text: 'A short loan is allowed. The trouble is a short loan where a large part disappears before it reaches you. Here is a made-up example.'
            },
            {
               type: 'table',
               caption: 'Example: a ₱5,000 loan for 7 days',
               head: ['What to look at', 'Amount'],
               rows: [
                  ['Loan amount on the screen', '₱5,000'],
                  ['"Service fee" taken first', '₱1,500'],
                  ['What reaches your e-wallet', '₱3,500'],
                  ['What you must pay on day 7', '₱5,000'],
                  ['Cost of borrowing for one week', '₱1,500, or 30% of the loan'],
                  ['Rough limit under the SEC cap (0.40% a day for 7 days, on the ₱3,500 you received)', 'About ₱98']
               ]
            },
            {
               type: 'p',
               text: 'The cap covers unsecured loans of up to ₱10,000 and up to four months from lending and financing companies. As of December 2026 it is 12% a month for interest and fees together, as reported by GMA News. Penalties for paying late have their own cap. See [how the small-loan cap works](/learn/interest-cap-small-loans-philippines) for bigger or longer loans.'
            },
            { type: 'h3', text: '7. Money arrives that you did not accept' },
            {
               type: 'p',
               text: 'Some people only wanted to see the offer, then found money in their e-wallet and a due date in the app. The 2026 SEC rules do not allow a release without your clear confirmation, or an automatic renewal. Do not spend the money. Take screenshots, report it to the SEC, and ask there how to return it.'
            }
         ]
      },
      {
         heading: 'Which sign shows up at collection time?',
         blocks: [
            { type: 'h3', text: '8. Nameless collectors, threats and messages to your contacts' },
            {
               type: 'p',
               text: 'Read the reviews for this before you borrow. Sort them by newest, and search for words like "contacts", "threat" and "hiya". For lending and financing companies and their collectors, SEC Memorandum Circular 18 of 2019 bans threats of violence, insults, publishing the names of borrowers, and contacting people in your contact list who are not your guarantors or co-makers. Collectors must also tell you who they really are.'
            },
            {
               type: 'p',
               text: 'Is it already happening to you? Go straight to [what to do about OLA harassment](/learn/ola-harassment-what-to-do-where-to-report).'
            }
         ]
      },
      {
         heading: 'What looks like a sign but proves nothing alone?',
         blocks: [
            {
               type: 'p',
               text: 'One bad review can be unfair, and the clues below need a second look. The big signs do not. If the app hides its company name, insists on your contacts, asks for money first or hides what you will receive, stop right away. **Any one of those is enough.**'
            },
            {
               type: 'table',
               head: ['What you see', 'What it really tells you'],
               rows: [
                  ['A 7-day or 14-day term', 'Not illegal by itself. Check the price and the net amount.'],
                  ['An SEC logo or number on the page', 'Anyone can paste one. Check it on the SEC side.'],
                  ['Thousands of 5-star reviews', 'Can be bought. Read the newest 1-star reviews.'],
                  ["A famous lender's name", 'Can be copied. Go to the site you typed yourself.'],
                  ['A request for your ID and a selfie', 'Normal for a real lender. Do it only after the company check.']
               ]
            }
         ]
      },
      {
         heading: 'What if you already borrowed from one?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Save the proof first',
                     text: 'Screenshot the offer, the amount received, each payment, the messages and the app page. Do this before you delete anything.'
                  },
                  {
                     title: 'Turn off the permissions',
                     text: 'Remove contacts, photos and location. This stops new access. It cannot take back what the app already copied, so warn your close family.'
                  },
                  {
                     title: 'Do not borrow from a second app to pay the first',
                     text: 'Every new cut comes out of your next sweldo. Use the plan in [what to do when you cannot pay an online loan](/learn/cant-pay-online-loan-what-to-do).'
                  },
                  {
                     title: 'Report it to the SEC',
                     text: 'Use the [SEC iMessage portal](https://imessage.sec.gov.ph/) or the hotline 14732. Attach your screenshots.'
                  },
                  {
                     title: 'Ask before you assume the debt is gone',
                     text: 'Whether you still owe, and how much, is a question for the SEC or a lawyer. A broken rule does not settle that by itself.'
                  }
               ]
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is every 7-day loan illegal?',
         answer:
            'No. The SEC price cap covers loans of up to four months, so short loans exist inside the rules. Look at who is lending, what you will receive and what you must pay back.'
      },
      {
         question: 'Can an SEC-registered company still break the rules?',
         answer:
            'Yes. Registration lets a company exist. It does not promise fair prices or polite collectors. You can file a complaint, and the SEC can call in and penalize a registered company.'
      },
      {
         question: 'Is it safe to try the app just to see my limit?',
         answer:
            'Not before you check it. You may hand over your ID, selfie and contacts just to see a number. Check the company first, then install.'
      },
      {
         question: 'I deleted the app. Am I safe now?',
         answer:
            'Deleting stops new access, but it does not erase what was already sent, and it does not close a loan. Keep your screenshots and check that nothing is still due.'
      },
      {
         question: 'Where can I see a list of illegal lending apps?',
         answer:
            "Use only the SEC's own website or official Facebook page, where it posts its advisories. Lists shared on social media go out of date fast and can include the wrong names."
      }
   ],
   sources: [
      {
         label: 'Republic Act 9474, Lending Company Regulation Act of 2007',
         href: 'https://lawphil.net/statutes/repacts/ra2007/ra_9474_2007.html'
      },
      {
         label: 'SEC Memorandum Circular 18, series of 2019, unfair debt collection practices',
         href: 'https://lpr.adb.org/sites/default/files/2024-04/philippines-2019-mc-no-18.pdf'
      },
      {
         label: 'SEC Memorandum Circular 3, series of 2022, which small loans the cap covers',
         href: 'https://lpr.adb.org/sites/default/files/2024-04/philippines-2022-mc-no-03.pdf'
      },
      {
         label: 'GMA News, SEC lowers interest rate caps for loans up to ₱10,000',
         href: 'https://www.gmanetwork.com/news/money/economy/969232/sec-lowers-interest-rate-caps-for-loans-up-to-p10-000/story/'
      },
      {
         label: 'GMA News, SEC lifts moratorium on new online lending platforms (2026 rules)',
         href: 'https://www.gmanetwork.com/news/money/companies/994049/sec-lifts-moratorium-on-new-online-lending-platforms/story/'
      },
      {
         label: 'SyCip law firm, on the 2026 SEC framework for online lending platforms',
         href: 'https://www.legal500.com/intelligence/philippines/finance-and-banking/sec-lifts-five-year-moratorium-on-online-lending-platforms-and-issues-new-regulatory-framework'
      },
      {
         label: 'ACCRALAW, on the 2026 SEC rules for online lending platforms, August 2026',
         href: 'https://accralaw.com/2026/08/19/a-controlled-reopening-of-the-online-lending-industry/'
      },
      {
         label: 'GMA News, SEC list of recorded and unauthorized lending platforms, March 2026',
         href: 'https://www.gmanetwork.com/news/money/personalfinance/979797/sec-list-lending-platforms/story/'
      },
      {
         label: 'ACCRALAW, disclosure rules for lending and financing companies',
         href: 'https://accralaw.com/2019/10/30/disclosure-and-reportorial-requirements-for-lending-and-financing-companies/'
      },
      {
         label: 'SyCip law firm, NPC rules on personal data in loan transactions',
         href: 'https://www.legal500.com/intelligence/philippines/finance-and-banking/npc-amends-guidelines-on-processing-data-for-loan-transactions'
      },
      {
         label: 'The Manila Times, privacy commission bars lenders from collecting contact lists, October 2020',
         href: 'https://www.manilatimes.net/2020/10/20/business/companies/npc-acts-on-complaints-vs-online-lenders/782789/'
      },
      {
         label: 'Google Play policy on personal loan apps',
         href: 'https://support.google.com/googleplay/android-developer/answer/9876821?hl=en'
      },
      {
         label: 'The Manila Times (copy on Newswav), SEC warning on loan scams, files and links, May 2026',
         href: 'https://newswav.com/article/sec-warns-public-versus-loan-scams-on-telegram-A2605_KWi4ml'
      },
      {
         label: 'SunStar Davao, SEC on complaints against registered and unregistered platforms, June 2026',
         href: 'https://www.sunstar.com.ph/davao/sec-davao-urges-public-to-report-lending-app-abuse'
      },
      { label: 'Google, change app permissions on your Android phone', href: 'https://support.google.com/android/answer/9431959?hl=en' },
      {
         label: 'Apple, control access to information in apps on iPhone',
         href: 'https://support.apple.com/guide/iphone/control-access-to-information-in-apps-iph251e92810/ios'
      }
   ],
   related: [
      '/learn/check-lending-app-sec-registered',
      '/learn/loan-processing-fee-scam',
      '/learn/ola-harassment-what-to-do-where-to-report',
      '/learn/interest-cap-small-loans-philippines',
      '/learn/what-to-check-before-you-take-a-loan',
      '/loan-app-check'
   ]
});
