import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'which-debt-to-pay-first',
   kind: 'lesson',
   title: 'Maraming utang? Which debt to pay first, and how to stop tapal',
   seoTitle: 'Which Debt to Pay First and How to Stop Tapal | Moodeng Credit',
   metaDescription:
      'How to choose which debt to pay first when you owe several lenders: a list to fill in, two orders with peso totals, and a way out of the tapal cycle.',
   dek: 'Start with one list, one order, and no new loans while you follow it.',
   category: 'Money basics',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 8,
   keywords: [
      'which debt to pay first',
      'paano makaahon sa utang',
      'alin ang unahin bayaran na utang',
      'tapal system utang',
      'baon sa utang sa online lending',
      'snowball vs avalanche Philippines'
   ],
   quickAnswer: [
      'Protect food, rent, electricity and your fare to work first. Then pay at least the amount due on **every** loan if you can.',
      'Send every extra peso to the debt with the **highest cost per ₱1,000 per month**. This saves the most money.',
      'If you need a quick win to keep going, clear the **smallest** debt first. It costs more, ₱694 more in our example, but one debt is gone sooner.',
      'Stop **tapal**, which is borrowing from one lender to pay another. The debt grows even when you never spend a new peso.'
   ],
   sections: [
      {
         heading: 'What should be on your list of debts?',
         blocks: [
            {
               type: 'p',
               text: 'Everything, including your sister and the store down the street. Your biggest debt and your most expensive debt can be two different ones. Here is an example with made-up numbers.'
            },
            {
               type: 'table',
               caption: 'Example list, ₱18,000 in all',
               head: ['Who', 'You owe', 'Cost this month', 'Cost per ₱1,000'],
               rows: [
                  ['Online credit line', '₱3,000', '₱300', '**₱100**'],
                  ['E-wallet credit', '₱5,000', '₱250', '₱50'],
                  ['Credit card', '₱8,000', '₱240', '₱30'],
                  ['Sister', '₱2,000', '₱0', '₱0']
               ]
            },
            {
               type: 'p',
               text: 'To get the last column, divide the cost for the month by the thousands you owe. ₱300 ÷ 3 = ₱100. The credit card is the biggest debt here, but the small credit line costs more than three times as much for each peso.'
            },
            {
               type: 'p',
               text: 'Beside each name, also write the due date and what happens if you are late. If you cannot tell what a loan costs for a month, [work out its real cost](/learn/real-cost-of-a-loan) first.'
            }
         ]
      },
      {
         heading: 'What do you pay before any extra payment?',
         blocks: [
            { type: 'p', text: 'Go down this list each payday and stop when the money runs out.' },
            {
               type: 'ol',
               items: [
                  '**What keeps you working and housed:** food, fare, rent, electricity, and the internet if you work from home.',
                  '**Debts where you can lose something:** a pawned item near its last day, or a motorcycle you still pay for and use for work.',
                  '**The amount due on every other loan.** Missing one can add charges and can stay on your record.',
                  '**The extra**, all of it, to one debt. The next section helps you choose which.'
               ]
            },
            {
               type: 'p',
               text: 'Do not skip a cheap loan just because it is cheap. Take the SSS salary loan, as of December 2026. The interest is low, but a late payment has a 1% penalty per month, and if you stop paying, SSS can take the balance from your future benefits. The GCash fees page lists a late charge on GLoan of 1% of the loan amount for every missed due date, plus 0.15% of the balance for every day late.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Know which account they can take it from',
               text: 'Some lenders can collect an overdue payment by themselves. GLoan’s terms allow it from the money in your GCash wallet without another notice. If you are behind, do not leave your rent or fare money in an account that a lender can debit.'
            }
         ]
      },
      {
         heading: 'Highest cost first or smallest debt first?',
         blocks: [
            {
               type: 'p',
               text: 'Both work. Highest cost first (“avalanche”) saves more money. Smallest first (“snowball”) gives you a finished debt sooner, which helps some people keep going.'
            },
            {
               type: 'table',
               caption: 'The same ₱18,000 list, paying ₱3,000 every month',
               head: ['Result', 'Highest cost first', 'Smallest first'],
               rows: [
                  ['Order', 'Credit line, e-wallet, card, sister', 'Sister, credit line, e-wallet, card'],
                  ['First debt finished', 'Month 2', 'Month 1'],
                  ['All finished', 'Month 7', 'Month 8, with a last ₱27'],
                  ['**Interest paid in all**', '**₱2,333**', '**₱3,027**']
               ]
            },
            {
               type: 'p',
               text: 'The first order keeps ₱694 in your pocket. In this sum you pay the month’s interest on every debt, and all the rest of the ₱3,000 goes to one debt. Interest is counted on what you still owe, and nothing is late.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Loans with one fixed due date are different',
               text: 'Many small app loans want the whole amount on one day. You cannot pay only the interest and wait. If you have one of these, pay in the order of the **due dates** first, then use the order above for the rest.'
            }
         ]
      },
      {
         heading: 'What is tapal, and why does the debt keep growing?',
         blocks: [
            {
               type: 'p',
               text: 'Tapal means “to patch”. You take loan B to pay loan A, then loan C to pay loan B. It feels like paying, but each new loan adds its own interest and fee on top of the old one.'
            },
            {
               type: 'p',
               text: 'Say you owe ₱5,000 today, and each new loan costs 10% for the month, fees included. You never spend a single peso of it on yourself.'
            },
            {
               type: 'table',
               caption: 'Tapal every month, starting from ₱5,000',
               head: ['After', 'You owe', 'Added since the start'],
               rows: [
                  ['1 month', '₱5,500', '₱500'],
                  ['2 months', '₱6,050', '₱1,050'],
                  ['3 months', '₱6,655', '₱1,655'],
                  ['4 months', '₱7,321', '₱2,321']
               ]
            },
            {
               type: 'p',
               text: 'You are not alone in this. In the BSP’s 2025 consumer finance survey, 34% of borrowers said they often have difficulty paying, and 8% said they take a new loan to pay an existing one.'
            },
            {
               type: 'p',
               text: 'Can one new loan ever help? Only if all four are true:'
            },
            {
               type: 'ul',
               items: [
                  'The total you pay back is lower than what you would pay on the old debts, with every fee counted.',
                  'The payment fits inside one payday.',
                  'The old loans are closed on the same day, and you have the messages that say so.',
                  'You will not open those old accounts again.'
               ]
            },
            {
               type: 'p',
               text: 'If even one is false, it is tapal.'
            }
         ]
      },
      {
         heading: 'How do you ask a lender for more time?',
         blocks: [
            {
               type: 'p',
               text: 'Write **before** the due date, and offer an amount and a day. “I can pay ₱800 on the 16th” gets a better answer than “I cannot pay”.'
            },
            {
               type: 'p',
               text: 'Copy one of the two messages in [what to do when you cannot pay an online loan](/learn/cant-pay-online-loan-what-to-do).'
            },
            {
               type: 'ul',
               items: [
                  '**Ask what the extra charge pays for.** If an extension fee does not lower what you owe, you are buying days, not paying the debt. Use it rarely.',
                  '**Ask how your payment is counted.** Many lenders take the penalty first, then the interest, then the amount you borrowed. SSS and GLoan both do. So a small late payment may not lower the loan itself.',
                  '**Two loans with the same lender?** The Civil Code lets you say which debt a payment is for, as long as that debt is already due. Write it when you pay, for example “for the loan due today”. Then read the receipt before you accept it, because it may say something else.',
                  '**Save the reply.** An agreement by phone is hard to prove.'
               ]
            }
         ]
      },
      {
         heading: 'What if you cannot pay everyone this month?',
         blocks: [
            {
               type: 'steps',
               items: [
                  { title: 'Cover food, rent and work first', text: 'You cannot pay anyone if you lose your place or your job.' },
                  {
                     title: 'Message every lender on the same day',
                     text: 'Even the ones you can only give ₱200. It is much harder to get more time after the date has passed in silence.'
                  },
                  {
                     title: 'Split what is left',
                     text: 'Pay the debts where you can lose something, then the ones due soonest, then the most expensive.'
                  },
                  {
                     title: 'Do not open a new app',
                     text: 'This is the week when a “5-minute loan” looks best and when you are least able to pay it back.'
                  },
                  { title: 'Write down the next payday plan', text: 'Who gets how much, and on what date. Send that plan to them too.' }
               ]
            },
            {
               type: 'p',
               text: 'For app loans, there is a fuller plan in [what to do when you cannot pay an online loan](/learn/cant-pay-online-loan-what-to-do). Being unable to pay is not a crime by itself, but a check that bounces can be one. [This lesson explains the difference](/learn/makukulong-ba-sa-utang). If a collector threatens you or shames you to other people, here is [how to report it](/learn/ola-harassment-what-to-do-where-to-report).'
            }
         ]
      },
      {
         heading: 'How do you stay out once a debt is finished?',
         blocks: [
            {
               type: 'p',
               text: 'When the first debt is gone, do not give that money back to your budget. If you were paying ₱1,200 to it, send the same ₱1,200 to the next one. When all of them are done, send it to yourself. Even ₱500 set aside can stop the next small loan, and [this lesson on a small emergency fund](/learn/emergency-fund-small-income) shows where to start.'
            },
            {
               type: 'p',
               text: 'This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Should I save or pay debt first?',
         answer:
            'Do a little of both, in this order: a first ₱500, then the expensive debt, then bigger savings. Without a buffer, one broken phone or one missed shift sends you back to borrowing. See [how to start a small emergency fund](/learn/emergency-fund-small-income).'
      },
      {
         question: 'Which is worse to miss, an app loan or a 5-6?',
         answer:
            'Compare the cost per ₱1,000 for one more month and the charge for being late, then pay the worse one first. Do not decide by who shouts louder. A quiet lender can still be the more expensive one.'
      },
      {
         question: 'Should family come last because there is no interest?',
         answer:
            'In pesos, yes, a debt with no interest can wait. But tell them the plan and give a date. If the money you owe them is their food or tuition money, treat it as urgent.'
      },
      {
         question: 'Should I use my 13th month pay on debt?',
         answer:
            'It is one of the best uses, because you can finish a whole debt at once. Choose the most expensive one you can close completely, then keep a small part for the first weeks of January.'
      }
   ],
   sources: [
      {
         label: 'BSP: National Strategy for Financial Education 2026-2032, with results of the 2025 Consumer Finance and Inclusion Survey',
         href: 'https://www.bsp.gov.ph/Inclusive%20Finance/NSFE/National%20Strategy%20for%20Financial%20Education%202026-2032.pdf'
      },
      {
         label: 'Consumer Financial Protection Bureau (US): two ways to reduce debt, highest interest rate and snowball',
         href: 'https://www.consumerfinance.gov/about-us/blog/how-reduce-your-debt/'
      },
      { label: 'GCash: GLoan terms, automatic deduction and order of payment', href: 'https://gcash.com/terms-and-conditions/gloan' },
      { label: 'SSS: Salary Loan, penalties and default', href: 'https://www.sss.gov.ph/salary-loan' },
      { label: 'GCash: Fees page, updated 10 September 2026', href: 'https://gcash.com/terms-and-conditions/fees' },
      {
         label: 'Civil Code of the Philippines, Articles 1252 to 1254, on how payments are applied (Lawphil)',
         href: 'https://lawphil.net/statutes/repacts/ra1949/ra_386_1949.html'
      },
      {
         label: 'Batas Pambansa Blg. 22, on checks that bounce (Lawphil)',
         href: 'https://lawphil.net/statutes/bataspam/bp1979/bp_22_1979.html'
      },
      {
         label: 'GMA News: borrowers describe the “tapal” cycle with online lending apps (in Filipino)',
         href: 'https://www.gmanetwork.com/news/balitambayan/trending/978611/mga-nagipit-na-sa-online-lending-apps-kumapit-lalong-nagipit/story/'
      }
   ],
   related: [
      '/learn/cant-pay-online-loan-what-to-do',
      '/learn/scatter-online-betting-is-not-income',
      '/learn/budget-sweldo-15th-30th',
      '/learn/emergency-fund-small-income',
      '/learn/5-6-lending-explained',
      '/learn/real-cost-of-a-loan'
   ]
});
