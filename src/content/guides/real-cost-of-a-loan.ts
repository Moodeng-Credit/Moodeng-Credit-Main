import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'real-cost-of-a-loan',
   kind: 'lesson',
   title: 'How to compute loan interest and the real cost of a loan, in pesos',
   seoTitle: 'How to Compute Loan Interest and Real Cost | Moodeng Credit',
   metaDescription:
      'Compute loan interest and fees yourself: what you receive, what you pay back, and the cost per ₱1,000 per week, with small peso examples you can copy.',
   dek: 'You need three numbers and one minute with a phone calculator. This works for a ₱3,000 loan for two weeks as well as a bigger one.',
   category: 'Borrowing',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 8,
   keywords: [
      'how to compute loan interest Philippines',
      'real cost of a loan',
      'paano mag compute ng interest sa utang',
      'monthly interest vs annual interest',
      'add-on rate vs diminishing balance',
      'effective interest rate small loan'
   ],
   quickAnswer: [
      'Ask for three numbers: the money you will **really receive**, the **total you pay back**, and the **date**.',
      'Total you pay back minus money you receive = **the cost in pesos**. A fee taken out before release counts.',
      'To compare two loans, find the cost for **each ₱1,000 you receive**, then divide it by the number of weeks.',
      'A percent alone tells you nothing. Always ask **“percent per what?”**: per year, per month, per week, or for the whole loan.'
   ],
   sections: [
      {
         heading: 'How do you compute the real cost of a loan?',
         blocks: [
            {
               type: 'p',
               text: 'Forget the percent for a moment and follow the pesos. Count what comes in, count what goes out, and compare the two.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Write what you receive',
                     text: 'Use the amount that lands in your account after every deduction. It can be smaller than the amount you sign for.'
                  },
                  {
                     title: 'Write everything you pay back',
                     text: 'Add up all payments until the last date: the amount borrowed, the interest, and any fee paid later.'
                  },
                  { title: 'Subtract', text: 'Total paid back minus money received is your cost in pesos.' },
                  {
                     title: 'Divide by the thousands you received',
                     text: 'If you received ₱2,880, divide the cost by 2.88. Now you have the cost for each ₱1,000.'
                  },
                  {
                     title: 'Divide by the weeks',
                     text: 'Take the number of days, divide by 7, and use that. Now a 14-day loan and a 30-day loan can be compared.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'This works best for a loan you pay back in one go. If you pay in parts, you hold less money every week, so the true cost is higher than this sum shows. The [5-6 article](/learn/5-6-lending-explained) works through an example with daily payments.'
            }
         ]
      },
      {
         heading: 'Why can a “1%” loan cost more than a “6%” loan?',
         blocks: [
            {
               type: 'p',
               text: 'Because of the fee and the time. Here are two made-up offers that both say ₱3,000 on the screen.'
            },
            {
               type: 'table',
               caption: 'Two example offers for ₱3,000',
               head: ['Line', 'Offer A: “1% only”', 'Offer B: “6% a month”'],
               rows: [
                  ['Amount you sign for', '₱3,000', '₱3,000'],
                  ['Fee taken out first', '₱120', 'None'],
                  ['**You receive**', '₱2,880', '₱3,000'],
                  ['Interest', '₱30', '₱180'],
                  ['**You pay back**', '₱3,030', '₱3,180'],
                  ['Days', '14', '30'],
                  ['**Cost in pesos**', '₱150', '₱180'],
                  ['Cost per ₱1,000 received', '₱52.08', '₱60.00'],
                  ['**Cost per ₱1,000 per week**', '₱26.04', '₱14.00']
               ]
            },
            {
               type: 'p',
               text: 'For A: ₱150 ÷ 2.88 = ₱52.08, then ÷ 2 weeks = ₱26.04. For B: ₱180 ÷ 3 = ₱60, then ÷ 4.29 weeks = ₱14. The “1%” offer costs almost twice as much for each week you hold the money.'
            },
            {
               type: 'p',
               text: 'Is A always the wrong choice? No. If you truly need the money for only 14 days, A takes ₱30 less from you in total. But it also puts ₱120 less in your hand, and if you have to borrow again on day 15, you pay a second fee.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'When the money that arrives is much smaller',
               text: 'Say you sign for ₱3,000 and only ₱2,700 arrives. That missing ₱300 is part of the price, whatever name it has. Small loans from lending companies have a legal ceiling on interest and fees. Compare your number with [the legal limit on small loans](/learn/interest-cap-small-loans-philippines).'
            }
         ]
      },
      {
         heading: 'What does “5% lang” really mean?',
         blocks: [
            {
               type: 'p',
               text: 'It depends on the words that come after it. Take the same loan, ₱5,000 for 60 days, and change only the “per what”.'
            },
            {
               type: 'table',
               caption: 'Interest on ₱5,000 for 60 days, paid back once at the end',
               head: ['The lender says', 'How to compute', 'Interest'],
               rows: [
                  ['5% per year', '₱250 × 60 ÷ 365', '₱41'],
                  ['5% for the whole loan', '₱250 once', '₱250'],
                  ['5% per month', '₱250 × 2 months', '₱500'],
                  ['5% per week', '₱250 × 8.57 weeks', '₱2,143'],
                  ['5% per day', '₱250 × 60 days', '₱15,000']
               ]
            },
            {
               type: 'p',
               text: 'Five percent of ₱5,000 is ₱250 every time. What changes is how many times you pay it. If a lender or agent will not finish the sentence “5% per…”, stop there.'
            }
         ]
      },
      {
         heading: 'What is the difference between flat and diminishing interest?',
         blocks: [
            {
               type: 'p',
               text: '**Flat** (also called add-on) interest is charged on the full amount you borrowed, even after you have paid part of it. **Diminishing** (or reducing) interest is charged only on what you still owe.'
            },
            {
               type: 'table',
               caption: '₱6,000 at 5% per month, paid over 3 months',
               head: ['Month', 'Flat: you pay', 'Diminishing: you pay'],
               rows: [
                  ['1', '₱2,000 + ₱300', '₱2,000 + ₱300'],
                  ['2', '₱2,000 + ₱300', '₱2,000 + ₱200'],
                  ['3', '₱2,000 + ₱300', '₱2,000 + ₱100'],
                  ['**Total interest**', '**₱900**', '**₱600**']
               ]
            },
            {
               type: 'p',
               text: 'In this example, 5% flat costs about the same as 7.3% a month on a diminishing balance. The BSP told banks to charge interest only on the outstanding balance (Circular No. 730, in effect since July 2012). Other lenders may quote differently, so ask: “Is that on the full amount, or on what I still owe?”'
            }
         ]
      },
      {
         heading: 'How do real lenders write their prices?',
         blocks: [
            {
               type: 'p',
               text: 'These are published prices, as of December 2026. Prices change, so open the page again before you decide.'
            },
            {
               type: 'table',
               caption: 'Three published price lists',
               head: ['Loan', 'How the price is written', 'What to notice'],
               rows: [
                  [
                     'SSS Salary Loan',
                     '8% **per year** on the diminishing balance, plus a 1% service fee',
                     'The fee and about one to two months of interest are taken out before you get the money. About ₱6.67 a month for each ₱1,000 you still owe. The rate can be 10% if your past penalties were condoned.'
                  ],
                  [
                     'SSS micro-loan (LoanLite)',
                     '8% **per year**, or 0.67% per month, plus a bank fee of up to ₱200 and an add-on of up to 3% a year',
                     'All of it is taken out first, and the interest and bank fee are not returned if you pay early. For 15 to 90 days. See our [LoanLite guide](/blogs/sss-loanlite-microloan-guide).'
                  ],
                  [
                     'GLoan (GCash)',
                     '1.59% to 6.99% **per month**, plus a 3% to 5% processing fee',
                     'The fee is taken out before you get the money. Your own rate shows in the app.'
                  ]
               ]
            },
            {
               type: 'p',
               text: '“8%” in the first two rows is for a year, while “6.99%” in the last row is for a month. To put a yearly rate beside a monthly one, divide the yearly rate by 12.'
            },
            {
               type: 'p',
               text: 'And look at the fee, not only the rate. On a LoanLite of ₱5,000 for 30 days, the interest is ₱33.50, the bank fee is up to ₱200 and the add-on is up to ₱12.50. That is up to ₱246, about 5% of the loan for one month. On ₱1,000, the same ₱200 fee alone is 20%.'
            }
         ]
      },
      {
         heading: 'What does our own loan cost?',
         blocks: [
            {
               type: 'p',
               text: 'Do the same sum on us. The Moodeng Credit example is: borrow $15, pay back $16.50, so the cost is $1.50, or 10% of what you borrowed. That is for the loan, not per year. Because the loan is short, the yearly rate is high, so borrow only what you need. The amount never grows by itself. More time costs extra, and only if you choose it. You see the fee first. The outside apps you use to get pesos and to repay can charge their own fees too. Read more on [our loan page](/the-loan).'
            }
         ]
      },
      {
         heading: 'A blank table to compare any two loans',
         blocks: [
            {
               type: 'p',
               text: 'Copy this into your notes app and fill it in before you accept anything. If a lender cannot fill in a line, that is your answer about that lender.'
            },
            {
               type: 'table',
               caption: 'Copy and fill in',
               head: ['Line', 'Loan 1', 'Loan 2'],
               rows: [
                  ['1. Money I receive', '₱____', '₱____'],
                  ['2. Total I pay back', '₱____', '₱____'],
                  ['3. Cost (line 2 minus line 1)', '₱____', '₱____'],
                  ['4. Days until the last payment', '____', '____'],
                  ['5. Cost per ₱1,000 (line 3 ÷ thousands in line 1)', '₱____', '₱____'],
                  ['6. Per week (line 5 ÷ days × 7)', '₱____', '₱____']
               ]
            },
            {
               type: 'p',
               text: 'Price is one part of the decision. Before you tap accept, also go through [the seven lines to check in the terms](/learn/what-to-check-before-you-take-a-loan). This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'What is an effective interest rate?',
         answer:
            'It is one rate that counts the interest and the fees together, based on the money you really received and the dates you pay. It is higher than the advertised rate when a fee is taken out first.'
      },
      {
         question: 'How do I turn a 7-day cost into a monthly one?',
         answer:
            'Divide by 7 and multiply by 30. If a loan costs ₱50 for each ₱1,000 for 7 days, that is about ₱214 for each ₱1,000 for 30 days, or around 21% a month.'
      },
      {
         question: 'Should I add late penalties to the cost?',
         answer:
            'Do the sum first as if you pay on time. Then write the late charge beside it: how much, how often, and on what amount. If one late week would double your cost, choose a later due date or a smaller loan.'
      },
      {
         question: 'Is a 0% instalment really free?',
         answer:
            'Only if there is no processing fee and the cash price is the same as the instalment price. Then it is free as long as you pay on time, so ask what one missed date costs too.'
      }
   ],
   sources: [
      {
         label: 'BSP Circular No. 730, Series of 2011: rules on computing interest and on the effective interest rate',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2011/c730.pdf'
      },
      {
         label: 'SEC Memorandum Circular No. 3, Series of 2022: what counts as nominal and effective interest (copy in the ADB law library)',
         href: 'https://lpr.adb.org/sites/default/files/2024-04/philippines-2022-mc-no-03.pdf'
      },
      { label: 'SSS: Salary Loan, rate, service fee and terms', href: 'https://www.sss.gov.ph/salary-loan' },
      {
         label: 'SSS Circular No. 2026-005: LoanLite interest, bank fee and add-on fee (PDF)',
         href: 'https://www.sss.gov.ph/wp-content/uploads/2026/08/CI2026-005-External.pdf'
      },
      { label: 'SSS: LoanLite page', href: 'https://www.sss.gov.ph/sss-loanlite/' },
      { label: 'GCash: Fees page, updated 10 September 2026', href: 'https://gcash.com/terms-and-conditions/fees' }
   ],
   related: [
      '/learn/what-to-check-before-you-take-a-loan',
      '/learn/interest-cap-small-loans-philippines',
      '/learn/5-6-lending-explained',
      '/learn/which-debt-to-pay-first',
      '/blogs/where-to-borrow-5000-options-compared'
   ]
});
