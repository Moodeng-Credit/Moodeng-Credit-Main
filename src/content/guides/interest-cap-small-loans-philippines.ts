import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'interest-cap-small-loans-philippines',
   kind: 'lesson',
   title: 'Interest cap on small loans in the Philippines: the 4 limits in pesos',
   seoTitle: 'Online Loan Interest Cap in the Philippines | Moodeng Credit',
   metaDescription:
      'How much interest can an online lender charge? See the SEC limits on small loans, what changed in April 2026, and how to check your own loan in pesos.',
   dek: 'Which loans are covered, what changed on 1 April 2026, and a five-minute check you can do with your own loan.',
   category: 'Borrowing',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 8,
   keywords: [
      'interest cap online loans Philippines',
      'SEC maximum interest rate lending company',
      '12% effective interest rate cap 2026',
      'legal interest rate online lending',
      'penalty cap 5% per month'
   ],
   quickAnswer: [
      '**Interest alone:** at most 6% a month, about 0.2% a day, as of December 2026.',
      '**Interest plus fees:** at most 12% a month for loans made, renewed or restructured from 1 April 2026, as reported by GMA News and eLegal Philippines. It was 15% before.',
      '**Late penalty:** at most 5% a month on the amount due. **Everything together:** never more than the amount you borrowed.',
      'These limits cover unsecured loans of up to ₱10,000, for up to 4 months, from lending and financing companies and their apps. Other loans follow other rules.'
   ],
   sections: [
      {
         heading: 'Which loans does the cap cover?',
         blocks: [
            {
               type: 'p',
               text: 'The cap is for small, short loans from companies under the Securities and Exchange Commission (SEC). Your loan is covered when **all** of these are true:'
            },
            {
               type: 'ul',
               items: [
                  'The lender is a lending company or a financing company, or an app one of them runs.',
                  'The loan is ₱10,000 or less.',
                  'You have up to 4 months to pay it.',
                  'It is unsecured, meaning the lender required no collateral and no guarantor.',
                  'It is a general-purpose loan, the usual kind for bills and daily needs.'
               ]
            },
            {
               type: 'p',
               text: 'It does not matter if you applied on a phone or at a branch. Not sure what kind of company you are dealing with? [Look up the lender with the SEC](/learn/check-lending-app-sec-registered).'
            }
         ]
      },
      {
         heading: 'What are the four limits, and what changed in April 2026?',
         blocks: [
            {
               type: 'p',
               text: 'One number went down: the limit on interest and fees combined. The date you took, renewed or restructured the loan decides which column applies.'
            },
            {
               type: 'table',
               caption: 'SEC limits for covered loans, as of December 2026',
               head: ['Limit', '3 March 2022 to 31 March 2026', 'From 1 April 2026'],
               rows: [
                  ['Interest alone (nominal rate)', '6% a month', '6% a month'],
                  ['Interest plus fees (effective rate)', '15% a month', '12% a month'],
                  ['Late penalty', '5% a month on the amount due', '5% a month on the amount due'],
                  ['All interest, fees and penalties', '100% of the amount borrowed', '100% of the amount borrowed']
               ]
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Where these numbers come from',
               text: 'The first column is from the 2022 circular itself. The 2026 column is as reported by GMA News and eLegal Philippines. Before you use it in a complaint, check the official text of [SEC Memorandum Circular No. 14, series of 2025](https://www.sec.gov.ph/mc-2025/sec-mc-no-14-series-of-2025/). The SEC reviews these limits from time to time.'
            }
         ]
      },
      {
         heading: 'What is the difference between nominal and effective interest?',
         blocks: [
            {
               type: 'p',
               text: 'The **nominal rate** is the interest written in your contract, before fees. The **effective rate** adds the fees, and compares the cost with the money that really reached you. That second part matters most.'
            },
            {
               type: 'p',
               text: 'The 2022 circular counts processing, service, notarial, handling, verification and similar charges as fees. Late penalties are left out of this rate because they have their own limit.'
            },
            {
               type: 'p',
               text: 'An app can say "only 6% interest" and still be expensive once a big fee is taken out first. For the longer explanation, read [the real cost of a loan](/learn/real-cost-of-a-loan).'
            }
         ]
      },
      {
         heading: 'How much is the maximum in pesos?',
         blocks: [
            {
               type: 'p',
               text: 'Here are rough maximums for loans taken from 1 April 2026 and paid once, on the due date. Interest uses 0.2% a day. Interest plus fees uses 0.4% a day.'
            },
            {
               type: 'table',
               caption: 'Examples only, when the fees are paid at the end',
               head: ['You receive', 'Days', 'Interest up to', 'Interest plus fees up to'],
               rows: [
                  ['₱3,000', '14', 'About ₱84', 'About ₱168'],
                  ['₱5,000', '30', 'About ₱300', 'About ₱600'],
                  ['₱10,000', '30', 'About ₱600', 'About ₱1,200']
               ]
            },
            {
               type: 'p',
               text: '**If the fee is taken out first, the room is smaller.** Say you borrow ₱5,000 for one month with ₱300 interest, and the fee is cut from the release. The most that fee can be is about ₱267. You would receive ₱4,733 and pay back ₱5,300. The cost is ₱567, which is about 12% of the money you received.'
            },
            {
               type: 'p',
               text: '**If you are late,** the penalty is based on what is due. Miss a ₱5,600 payment for one month and the penalty can be up to ₱280.'
            },
            {
               type: 'p',
               text: "**There is a ceiling on everything.** Borrow ₱5,000, and all interest, fees and penalties together stop at ₱5,000, however long the loan stays unpaid. So the lender's bill should not pass ₱10,000 in total."
            }
         ]
      },
      {
         heading: 'How do you check your own loan?',
         blocks: [
            {
               type: 'p',
               text: 'You need three facts: the money that reached you, the total you must pay back, and the number of days between them.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Find the cost',
                     text: 'Total to pay back, minus the money you received. Leave out late penalties, because they have their own limit.'
                  },
                  { title: 'Divide by what you received', text: 'Multiply by 100 to get a percent.' },
                  { title: 'Divide by the number of days', text: 'You now have the cost per day.' },
                  {
                     title: 'Compare',
                     text: 'For a covered loan from 1 April 2026, a result well above **0.4% a day** is a reason to ask questions.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'Try it on a made-up bad offer. The app says "₱3,000 loan", but ₱2,100 arrives and ₱3,000 is due in 7 days. The cost is ₱900. That is about 43% of the money received, or roughly **6% a day**. At 0.4% a day, the cost for 7 days would be about ₱59.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'This is a rough check, not a ruling',
               text: 'It works for loans paid once. If you pay in instalments, your balance falls each time, so ask the lender for the effective rate. The Truth in Lending Act says a lender must give you a clear written statement of the finance charge before you complete the loan.'
            }
         ]
      },
      {
         heading: 'What tricks are lenders not allowed to use?',
         blocks: [
            {
               type: 'p',
               text: 'Changing the label does not change the limit. As reported by eLegal Philippines, the newer circular treats moves like these as violations when they are used to get around the cap:'
            },
            {
               type: 'ul',
               items: [
                  '**Splitting** one loan into several small ones.',
                  '**Renaming a fee** so it does not look like part of the cost.',
                  '**Restructuring or repackaging** the loan to get around the limits. An honest payment plan that you ask for is not a trick.',
                  '**Changing the length** of the loan.',
                  '**Fake collateral or a fake guarantee**, so the loan no longer looks unsecured.'
               ]
            }
         ]
      },
      {
         heading: 'What if your loan is above the cap?',
         blocks: [
            {
               type: 'p',
               text: 'Write to the company first. Ask for a breakdown and a new computation, and name the limit you think was passed. Keep an eye on the due date while you wait, because the amount you borrowed is still owed. By law, while the company investigates a disputed amount, it must pause interest and fees or give you similar relief.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'A message you can copy',
               text: 'Good day. My loan, reference no. ____, was released on ____. I received ₱____ and I am asked to pay ₱____ on ____. Please send the interest, each fee, the penalty and the effective rate per month, and explain how these follow the SEC limits. Thank you.'
            },
            {
               type: 'p',
               text: 'If the answer does not make sense, you can complain to the SEC. Our [guide to reporting an online lender](/learn/ola-harassment-what-to-do-where-to-report) shows where to go and what proof to bring. If the real problem is that you are short this month, start with [what to do when you cannot pay](/learn/cant-pay-online-loan-what-to-do).'
            }
         ]
      },
      {
         heading: 'What does the cap not cover?',
         blocks: [
            { type: 'p', text: 'A loan outside the cap can still be unfair. It just needs a different rule.' },
            {
               type: 'ul',
               items: [
                  '**Loans above ₱10,000 or longer than 4 months.** Read the contract closely, because these four limits do not apply.',
                  '**Banks, pawnshops, cooperatives and insurance companies.** They are not lending companies under this circular and answer to other rules.',
                  '**5-6 and informal lenders.** They do not work inside this system at all. See [how 5-6 really adds up](/learn/5-6-lending-explained).'
               ]
            },
            {
               type: 'p',
               text: 'Two general rules still help. The Civil Code says interest is due only if it was agreed in writing. And the Supreme Court has said that lenders are not free to charge extreme rates even though the old usury ceilings were lifted, so courts can strike them down.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is the 6% limit for the whole loan or for each month?',
         answer:
            'For each month. A two-month covered loan can carry up to 6% interest for each month, as long as the other limits are also followed.'
      },
      {
         question: 'I took my loan before April 2026. Which limit applies?',
         answer:
            'The older 15% a month limit on interest plus fees, if the loan was made from 3 March 2022. If it was renewed or restructured from 1 April 2026, the 12% limit applies to it, as reported.'
      },
      {
         question: 'Is there still a usury law in the Philippines?',
         answer:
            'The law is on the books, but its interest ceilings have been lifted since the 1980s. The SEC cap is a separate rule for small loans from lending and financing companies.'
      },
      {
         question: 'Can a 7-day loan follow the cap?',
         answer: 'Yes, if the cost is small enough. For one week, interest plus fees would be roughly 2.8% of the money you received.'
      },
      {
         question: 'Does the penalty keep growing forever?',
         answer: 'Not on a covered loan. Penalties, interest and fees together stop at 100% of the amount you borrowed.'
      }
   ],
   sources: [
      {
         label: 'SEC Memorandum Circular No. 3, series of 2022 (copy in the ADB law library)',
         href: 'https://lpr.adb.org/sites/default/files/2024-04/philippines-2022-mc-no-03.pdf'
      },
      {
         label: 'BSP Circular No. 1133, series of 2021: the ceilings behind the SEC rule',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2021/1133.pdf'
      },
      {
         label: 'GMA News: SEC lowers interest rate caps for loans up to ₱10,000 (December 2025)',
         href: 'https://www.gmanetwork.com/news/money/economy/969232/sec-lowers-interest-rate-caps-for-loans-up-to-p10-000/story/'
      },
      {
         label: 'eLegal Philippines: SEC recalibrates ceilings on interest and other fees (August 2026)',
         href: 'https://elegal.ph/sec-recalibrates-ceilings-of-interest-rates-and-other-fees-charged-by-financing-and-lending-companies/'
      },
      { label: 'Republic Act No. 3765, Truth in Lending Act', href: 'https://lawphil.net/statutes/repacts/ra1963/ra_3765_1963.html' },
      {
         label: 'Republic Act No. 11765, Financial Products and Services Consumer Protection Act (disputed amounts)',
         href: 'https://lawphil.net/statutes/repacts/ra2022/ra_11765_2022.html'
      },
      {
         label: 'Republic Act No. 386, Civil Code of the Philippines (Article 1956 on interest in writing)',
         href: 'https://lawphil.net/statutes/repacts/ra1949/ra_386_1949.html'
      },
      {
         label: 'Supreme Court, G.R. No. 192986 (2013), on interest ceilings and extreme rates',
         href: 'https://lawphil.net/judjuris/juri2013/jan2013/gr_192986_2013.html'
      }
   ],
   related: [
      '/learn/real-cost-of-a-loan',
      '/learn/what-to-check-before-you-take-a-loan',
      '/learn/5-6-lending-explained',
      '/learn/cant-pay-online-loan-what-to-do',
      '/learn/ola-harassment-what-to-do-where-to-report',
      '/learn/check-lending-app-sec-registered'
   ],
   image: '/landing/assets/about/masked-tag.png',
   imageAlt: 'A purple price tag wearing a black mask, a picture of hidden loan charges'
});
