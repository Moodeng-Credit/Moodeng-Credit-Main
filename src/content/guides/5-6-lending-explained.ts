import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: '5-6-lending-explained',
   kind: 'lesson',
   title: '5-6 lending explained: how it works and what it really costs',
   seoTitle: '5-6 Lending: How It Works, Real Cost | Moodeng Credit',
   metaDescription:
      'What 5-6 means, why the 20% can really cost you 20% to 40% a month, what the law says, other options to try, and how to finish one for good.',
   dek: 'Borrow five, pay back six. The rule is easy to remember, and that is why the true price is easy to miss.',
   category: 'Borrowing',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 8,
   keywords: [
      '5-6 lending',
      '5-6 interest rate',
      'is 5-6 legal in the Philippines',
      'paano ang 5-6',
      '5-6 pautang tubo',
      'alternatives to 5-6 for sari-sari store'
   ],
   quickAnswer: [
      '5-6 means you pay back **₱6 for every ₱5** you borrow. That is 20% for the loan, usually collected a little every day.',
      'Because you give the money back daily, the real price is higher: about **20% a month** over 60 days, and about **40% a month** over 30 days.',
      'By law, a lending company needs authority from the SEC. Interest also has to be agreed **in writing** to be owed.',
      'The costliest moment is the **renewal**. Finish the old loan before you take new money.'
   ],
   sections: [
      {
         heading: 'What does 5-6 mean?',
         blocks: [
            {
               type: 'p',
               text: 'It is a street loan with one rule: borrow 5, return 6. If you borrow ₱5,000, you pay back ₱6,000. The extra is called **tubo**.'
            },
            {
               type: 'p',
               text: 'The lender normally comes to you, at your stall or your gate, and collects a small amount every day or every week. There is usually no form, no payslip and no collateral. A small study of street vendors in Tacloban found daily collection over about 45 to 60 days. An older one from a Laguna market gives ₱150 a day for 80 days on ₱10,000.'
            },
            { type: 'p', text: 'So the 20% stays, but the number of days changes. The days decide how expensive it is.' }
         ]
      },
      {
         heading: 'How much does a 5-6 loan really cost?',
         blocks: [
            {
               type: 'p',
               text: 'More than 20% a month in many cases, because you do not keep the ₱5,000 for the whole time. You start giving it back on day one. Halfway through, half of it is already gone. **On average you hold only about ₱2,500.**'
            },
            {
               type: 'p',
               text: 'Now do the sum on the money you really hold: ₱1,000 of tubo ÷ ₱2,500 = 40% for the loan. Then spread the 40% over the days.'
            },
            {
               type: 'table',
               caption: '₱5,000 borrowed, ₱6,000 paid back in equal daily payments',
               head: ['Days', 'You pay each day', 'Real cost for 30 days'],
               rows: [
                  ['30', '₱200', 'About 40% (40 ÷ 30 × 30)'],
                  ['40', '₱150', 'About 30% (40 ÷ 40 × 30)'],
                  ['60', '₱100', 'About 20% (40 ÷ 60 × 30)']
               ]
            },
            {
               type: 'p',
               text: 'The tubo is the same ₱1,000 in every row. Paying faster does not make it cheaper. Even the slowest one works out to well over 200% a year.'
            },
            {
               type: 'p',
               text: 'For any other loan, start with two numbers: the money that really reaches you and the total you pay back. Here is [how to work out the real cost](/learn/real-cost-of-a-loan). For a list of places to borrow, see [where to borrow ₱5,000](/blogs/where-to-borrow-5000-options-compared).'
            }
         ]
      },
      {
         heading: 'Why does renewing a 5-6 cost so much?',
         blocks: [
            {
               type: 'p',
               text: 'Some lenders offer a new loan before the old one is finished, and subtract the old balance from the new money. Here is day 30 of the 60-day loan above.'
            },
            {
               type: 'table',
               caption: 'Day 30: you have paid ₱3,000 and still owe ₱3,000',
               head: ['Line', 'Finish the loan', 'Renew with a new ₱5,000'],
               rows: [
                  ['Cash you get today', '₱0', '₱2,000 (₱5,000 minus the old ₱3,000)'],
                  ['You still have to pay', '₱3,000', '₱6,000'],
                  ['Days left', '30', '60'],
                  ['**Extra you pay**', '₱0', '**₱3,000 for ₱2,000 in cash**']
               ]
            },
            {
               type: 'p',
               text: 'You pay ₱1,000 of new tubo on only ₱2,000 of new cash. That is 50%, not 20%. If you renew like this every 30 days, you pay ₱3,000 and get back ₱2,000 each time. The daily payment never ends, and ₱1,000 a month goes to tubo.'
            }
         ]
      },
      {
         heading: 'Why do people still choose 5-6?',
         blocks: [
            {
               type: 'p',
               text: 'Because it solves a real problem. The money comes the same day, nobody asks for papers, and ₱100 a day is easier to find than ₱3,000 on one date. In the Tacloban study, having no documents and no collateral was among the top reasons.'
            },
            {
               type: 'p',
               text: 'But 78% of the 100 vendors in that study had missed payments at some time, mostly because of slow sales.'
            }
         ]
      },
      {
         heading: 'Is 5-6 legal in the Philippines?',
         blocks: [
            {
               type: 'p',
               text: 'Running a lending business without authority is not. The Lending Company Regulation Act (Republic Act No. 9474) says a lending company must be a corporation and may not do business without authority from the SEC. The penalty is a fine of ₱10,000 to ₱50,000, six months to ten years in prison, or both. It is aimed at the one running the business, not at the person who borrows.'
            },
            {
               type: 'p',
               text: 'Two more rules matter to a borrower:'
            },
            {
               type: 'ul',
               items: [
                  '**Interest must be in writing.** Article 1956 of the Civil Code says no interest is due unless it was clearly agreed in writing.',
                  '**Courts can strike down interest that is too high.** There is no fixed number. The Supreme Court decides case by case, and in Manila Credit Corporation v. Viroomal (G.R. No. 258526) it repeated that rates of 3% a month and higher had been found excessive in earlier cases.'
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'This does not erase the debt',
               text: 'In that same case, the Court removed the excessive interest but kept the duty to pay back the amount borrowed, with a lower interest. Ask a lawyer or a free legal aid office before you stop paying.'
            }
         ]
      },
      {
         heading: 'What can you use instead of 5-6?',
         blocks: [
            {
               type: 'p',
               text: 'These are slower on the first try, so set one up **before** the next short week. Prices are as of December 2026, so check the page again when you apply. LoanLite opened in September 2026 through a partner bank’s app, as reported by GMA News.'
            },
            {
               type: 'table',
               caption: 'Options to set up early',
               head: ['Option', 'Who it is for', 'Published price'],
               rows: [
                  [
                     'P3 loan from SB Corp partner lenders',
                     'Micro businesses, such as a market stall. ₱5,000 to ₱300,000.',
                     'Up to 2.5% a month'
                  ],
                  [
                     'SB Corp Micro Tindahan loan',
                     'Sari-sari stores with a partner supplier for at least a year. Up to ₱300,000.',
                     '10% a year on the diminishing balance, plus documentary stamp tax'
                  ],
                  [
                     'SSS micro-loan (LoanLite)',
                     'SSS members with at least 12 posted contributions. ₱1,000 to ₱20,000, and the amount is smaller with fewer contributions.',
                     '8% a year, **plus a bank fee of up to ₱200** and a small add-on, all taken out first. See our [LoanLite guide](/blogs/sss-loanlite-microloan-guide)'
                  ],
                  [
                     'Cooperative loan',
                     'Members only. Ask how much you must save first.',
                     'Different in each one. Ask for the total in pesos.'
                  ],
                  [
                     'Paluwagan',
                     'A group that trusts each other. It is saving in turns, so join before you need it.',
                     'No lender to pay, but you can lose money if a member stops paying. See [the risks](/learn/paluwagan-guide)'
                  ]
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'A low rate with a fixed fee is bad for a tiny loan',
               text: 'On a LoanLite of ₱1,000, a ₱200 bank fee is 20% by itself, the same as 5-6. On ₱5,000 for 30 days, interest and fees come to at most about ₱246. So use it for one planned loan, not many small ones.'
            }
         ]
      },
      {
         heading: 'How do you get out of a 5-6 loan?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Write your own record',
                     text: 'Date, amount paid, and what is left. Do not depend on the lender’s notebook. Take a photo of it after each payment.'
                  },
                  {
                     title: 'Say no to the renewal',
                     text: 'Tell the collector now, not on the last day: “Tatapusin ko muna po ito.” (I will finish this first.)'
                  },
                  {
                     title: 'Ask what a full payment today costs',
                     text: 'If the tubo is lower when you pay early, use any extra money for that. If it stays the same, keep paying daily and save the extra as your own puhunan.'
                  },
                  {
                     title: 'Finish one before the others',
                     text: 'With two or three lenders, choose the order with [this guide on which debt to pay first](/learn/which-debt-to-pay-first).'
                  },
                  {
                     title: 'Keep paying yourself',
                     text: 'When the last day is over, put the same ₱100 a day in a jar or an e-wallet. After 50 days you have ₱5,000, and it has no tubo.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'If you cannot pay one day, say it before the collector arrives and give the day you can. If anyone threatens you or takes your goods by force, keep messages and photos and go to your barangay or the police. A debt gives nobody the right to do that. For lenders who use an app, follow [the steps for reporting harassment](/learn/ola-harassment-what-to-do-where-to-report). This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Is 5-6 the same as an online lending app?',
         answer:
            'No. A 5-6 lender works face to face, usually with cash and daily collection. Behind a legal lending app there is a registered company with authority to lend. An app loan can still be as expensive as 5-6, so compute both the same way.'
      },
      {
         question: 'Do I have to pay the tubo if nothing was written down?',
         answer:
            'The Civil Code says interest is not due unless it was agreed in writing. You still owe the money you borrowed. How this applies to you depends on the facts, so ask a lawyer or a free legal aid office before you refuse to pay.'
      },
      {
         question: 'What if I sell daily and 5-6 is the only thing that fits?',
         answer:
            'Then borrow only for stock that sells within days, choose the longest term offered, and never renew early. Check that one day’s profit, not one day’s sales, is bigger than the daily payment.'
      },
      {
         question: 'Who do I tell about a lender with no authority?',
         answer:
            'The Securities and Exchange Commission (SEC) handles lending companies and gives them their authority. Keep the name the lender uses, the area, and photos of any paper or notebook. If there are threats, go to the police first.'
      }
   ],
   sources: [
      {
         label: 'University of California, Irvine (IMTFI), 2017: final report on 5-6 loans to 100 street vendors in Tacloban City',
         href: 'https://escholarship.org/uc/item/1149s7zx'
      },
      {
         label: 'IMTFI blog, April 2017: how 5-6 loans are agreed and collected in Tacloban City',
         href: 'https://blog.imtfi.uci.edu/2017/04/part-two-up-close-with-informal-money.html'
      },
      {
         label: 'Kyoto Review of Southeast Asia: article on 5-6 lenders and small businesses in a Laguna market',
         href: 'https://kyotoreview.org/?p=5250'
      },
      {
         label: 'Republic Act No. 9474, Lending Company Regulation Act, sections 4 and 12 (Lawphil)',
         href: 'https://lawphil.net/statutes/repacts/ra2007/ra_9474_2007.html'
      },
      {
         label: 'Civil Code of the Philippines, Article 1956 (Lawphil)',
         href: 'https://lawphil.net/statutes/repacts/ra1949/ra_386_1949.html'
      },
      {
         label: 'Supreme Court, Manila Credit Corporation v. Viroomal, G.R. No. 258526 (Lawphil)',
         href: 'https://lawphil.net/judjuris/juri2023/jan2023/pdf/gr_258526_2023.pdf'
      },
      { label: 'SB Corp: Pondo sa Pagbabago at Pag-asenso (P3)', href: 'https://sbcorp.gov.ph/pondo-sa-pagbabago-at-pag-asenso-p3/' },
      { label: 'SB Corp: RISE UP Tindahan', href: 'https://sbcorp.gov.ph/rise-up-tindahan/' },
      {
         label: 'SSS Circular No. 2026-005: LoanLite amounts, interest and fees (PDF)',
         href: 'https://www.sss.gov.ph/wp-content/uploads/2026/08/CI2026-005-External.pdf'
      },
      {
         label: 'GMA News, 8 September 2026: LoanLite opens through UnionDigital Bank',
         href: 'https://www.gmanetwork.com/news/money/companies/1001633/sss-loanlite-now-available-via-uniondigital-bank/story/'
      }
   ],
   related: [
      '/learn/which-debt-to-pay-first',
      '/learn/paluwagan-guide',
      '/blogs/sss-loanlite-microloan-guide',
      '/learn/what-to-check-before-you-take-a-loan',
      '/learn/real-cost-of-a-loan',
      '/blogs/where-to-borrow-5000-options-compared'
   ]
});
