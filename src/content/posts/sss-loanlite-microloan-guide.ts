import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'sss-loanlite-microloan-guide',
   kind: 'post',
   title: 'SSS LoanLite: who qualifies, what it really costs and how to apply',
   seoTitle: 'SSS LoanLite: Who Qualifies, Cost, Steps | Moodeng Credit',
   metaDescription:
      'SSS LoanLite needs 12 posted contributions, not 36. See how much you can borrow, the real cost in pesos, how to apply and what happens if you pay late.',
   dek: 'Taken from the SSS circular itself: the contribution table, the cost in pesos with the ₱200 fee counted, and the steps in both partner apps.',
   category: 'Borrowing safely',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 9,
   keywords: [
      'SSS LoanLite how to apply',
      'SSS microloan requirements',
      'SSS LoanLite interest',
      'SSS LoanLite UnionDigital',
      'SSS loan 12 contributions',
      'paano mag-apply ng SSS LoanLite'
   ],
   quickAnswer: [
      'You can apply with **12 posted SSS contributions**. The full amount needs 36, with 6 of them in the last 12 months.',
      'You can borrow **₱1,000 to ₱20,000** for 15 to 90 days. Interest is 8% a year, but on a small loan the fee of up to ₱200 is the bigger part of the cost.',
      'On ₱5,000 for 30 days the cost is up to about **₱246**. It is taken out first, so about ₱4,754 reaches you and you pay back ₱5,000.',
      'You apply inside a partner bank’s app, not at an SSS branch. As of December 2026 that means UnionDigital Bank or RCBC DiskarTech.'
   ],
   sections: [
      {
         heading: 'Do you need 12 or 36 contributions?',
         blocks: [
            {
               type: 'p',
               text: 'Twelve opens the door. At least one news story in September said 36, so the confusion is understandable. SSS Circular 2026-005, signed on 4 August 2026, asks for at least 12 posted monthly contributions. Having 36 only raises how much you can get.'
            },
            {
               type: 'p',
               text: 'The rest of the list, as of December 2026:'
            },
            {
               type: 'ul',
               items: [
                  'You are at least 18, and still under 65 on the last day of the loan.',
                  'You are employed, self-employed, a voluntary member or an OFW.',
                  'You have no past due SSS short-term loan and no active restructured loan.',
                  'You have no other LoanLite still running. One at a time.',
                  'You have not filed or received a final benefit, such as retirement.',
                  'You have an account with a partner bank, signed up for its app.'
               ]
            },
            {
               type: 'p',
               text: 'Your employer does not have to certify the loan. But the word **posted** matters. If your payslip shows an SSS deduction and My.SSS does not show the payment, it does not count yet. Look there first, and ask HR about any missing month.'
            }
         ]
      },
      {
         heading: 'How much can you borrow?',
         blocks: [
            {
               type: 'p',
               text: 'It is a percentage of your average monthly salary credit (MSC) for the last 12 months. The MSC is the pay bracket SSS uses for your contributions, and you can see it in My.SSS.'
            },
            {
               type: 'table',
               caption: 'Share of your average MSC, if you have no other SSS loan',
               head: ['Posted contributions', 'Fewer than 6 in the last 12 months', '6 or more in the last 12 months'],
               rows: [
                  ['12 to 23', '11%, or ₱1,000 if higher', '33%, or ₱1,000 if higher'],
                  ['24 to 35', '33%, or ₱2,000 if higher', '67%, or ₱2,000 if higher'],
                  ['36 or more', '75%, or ₱3,000 if higher', '100%, or ₱3,000 if higher']
               ]
            },
            {
               type: 'p',
               text: 'The circular rounds the result up to the next ₱1,000, and ₱20,000 is the most anyone can get. So with an MSC of ₱15,000 and recent contributions, 12 months gives 33% or ₱4,950, which becomes **₱5,000**. With 36 months, the same person can get ₱15,000. Someone who pays the lowest contribution, on an MSC of ₱5,000, would be offered ₱2,000 at 12 months.'
            },
            {
               type: 'p',
               text: 'Already paying an SSS salary or calamity loan, on time? You may still get LoanLite, but SSS also looks at 70% of your total contributions minus what you still owe, and gives you the lower number. Treat every sum here as an estimate. The figure in the app is the real one.'
            }
         ]
      },
      {
         heading: 'What does SSS LoanLite really cost?',
         blocks: [
            {
               type: 'p',
               text: 'Three things are taken out before the money reaches you: interest of 0.67% a month, a bank fee of up to ₱200 for each loan, and an add-on of up to 3% a year. We used the maximum for both fees, which is also what UnionDigital lists on its page. We counted the add-on by the day, so read your disclosure statement for the exact figure.'
            },
            {
               type: 'table',
               caption: 'Interest and maximum fees, estimated, as of December 2026',
               head: ['You borrow', '15 days', '30 days', '90 days'],
               rows: [
                  ['₱1,000', '₱205', '₱209', '₱228'],
                  ['₱5,000', '₱223', '₱246', '₱338'],
                  ['₱10,000', '₱246', '₱292', '₱476'],
                  ['₱20,000', '₱292', '₱384', '₱752']
               ]
            },
            {
               type: 'p',
               text: 'Here is the ₱5,000 for 30 days, line by line: ₱33.50 interest, ₱200 fee and about ₱12.50 add-on. You receive about ₱4,754 and pay back ₱5,000.'
            },
            {
               type: 'p',
               text: 'Read the first row again. On ₱1,000 for 15 days, the cost can be a fifth of the loan, because the ₱200 does not get smaller. On ₱5,000 for a month it is about 5%. On ₱20,000 it is about 2%. So LoanLite suits one planned loan better than a small one every payday.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Need exactly ₱5,000 in hand?',
               text: 'Borrow enough to cover the deduction, or bring the bill down by ₱250. And do not count on saving money by paying early. You may pay early, but the interest and fee are not returned.'
            }
         ]
      },
      {
         heading: 'Which partner bank can you use?',
         blocks: [
            {
               type: 'p',
               text: 'Two are open on the SSS page as of December 2026. The loan is the same SSS program, but the terms on offer and the account you need are different. Others are marked as coming soon.'
            },
            {
               type: 'table',
               caption: 'From the banks’ own pages and the SSS steps',
               head: ['What to compare', 'UnionDigital Bank', 'RCBC DiskarTech'],
               rows: [
                  ['Loan term', '15 to 90 days', '60 or 90 days'],
                  [
                     'Account you need',
                     'UD Save account in its app, opened with one valid government ID',
                     'Regular Savings account, upgraded from Basic'
                  ],
                  [
                     'Link to SSS',
                     'Your SSS number',
                     'An SSS Transaction Reference Number. You get it by applying for the MySSS Card in My.SSS and choosing DiskarTech as your bank'
                  ],
                  [
                     'Accept the offer',
                     'By 10:30 PM the same day, to be safe. Its page mentions both 10:30 and 11:30 PM',
                     'By 11:59 PM the same day, or apply again'
                  ],
                  [
                     'How you pay',
                     'Automatic deduction, or a transfer to your loan account number',
                     'Automatic deduction on the 15th and at the end of the month, following your schedule. No payment at RCBC branches'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'Look at the first payment date, not only the length of the loan. DiskarTech says collection can start at the next 15th or month end. So a 60-day loan there can take money from your very next sweldo. The schedule is in the app before you confirm.'
            }
         ]
      },
      {
         heading: 'How do you apply, step by step?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Check My.SSS',
                     text: 'Count your posted contributions, and see if any old loan is past due. Your name and birthday must match your bank account. If SSS has them wrong, ask an SSS branch to correct them first.'
                  },
                  {
                     title: 'Open the bank account',
                     text: 'Download the app from the link on the SSS LoanLite page, then finish the ID check. Do this on a calm day, before you need the loan.'
                  },
                  { title: 'Find SSS LoanLite in the app', text: 'It may also be called SSS Micro Loan. Enter your SSS number.' },
                  {
                     title: 'Look at the offer',
                     text: 'The app shows the most you can borrow and the terms. Choose the amount you need, not the highest one.'
                  },
                  {
                     title: 'Read the disclosure before you accept',
                     text: 'Find three numbers: what you will receive, what you will pay back, and each due date. Then look for the word “refinance”, which we explain below. DiskarTech says a loan cannot be cancelled once you accept and the money is released. Take a screenshot.'
                  },
                  {
                     title: 'Wait for SSS and the bank',
                     text: 'UnionDigital says approval can take a few minutes, depending on SSS. The money goes to your account in that same app, and you can transfer it from there.'
                  }
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Nobody needs money from you first',
               text: 'The fees come out of the loan. Someone on Facebook who asks for a “processing fee”, your My.SSS password or an OTP to “assist” your LoanLite is not part of this program. Here is [how the fee scam works](/learn/loan-processing-fee-scam). The SSS hotline is 1455.'
            }
         ]
      },
      {
         heading: 'What happens if you cannot pay on the due date?',
         blocks: [
            {
               type: 'p',
               text: 'The bank takes the payment from your account. If the balance is short, it takes what is there and keeps taking from every deposit until the loan is paid. It can also take from other accounts in that bank that you listed when you applied. So do not leave your food or rent money there near the due date without a plan.'
            },
            {
               type: 'p',
               text: 'After the due date, interest becomes 10% a year and a penalty of 1% a month is added. On ₱5,000, that is about ₱92 for each month. The penalty is charged for a full month, even if you are only a few days late. That is lighter than the late penalty the SEC lets lending apps charge, which is up to 5% a month. But three other things happen too:'
            },
            {
               type: 'ul',
               items: [
                  'Your other SSS loan privileges stop until it is settled.',
                  'If it is still unpaid 60 days after the loan ends, the bank may turn it into a new loan of its own, with its own rate and fees. You agree to this when you apply, not later, so check for it before you accept. If the bank does not refinance, SSS records the debt as a salary loan that is due at once.',
                  'The loan is reported to the Credit Information Corporation, so a late payment can be seen by other lenders. You can [ask for your own CIC report](/learn/how-to-get-cic-credit-report).'
               ]
            },
            {
               type: 'p',
               text: 'If you already see that you cannot pay, call the bank before the date. Then use [this order for paying debts](/learn/which-debt-to-pay-first) if there is more than one.'
            }
         ]
      },
      {
         heading: 'Is LoanLite the right loan for you?',
         blocks: [
            {
               type: 'p',
               text: 'Compare it with the two things people usually weigh it against, on the same ₱5,000.'
            },
            {
               type: 'table',
               caption: '₱5,000 borrowed three ways',
               head: ['Loan', 'You need', 'Cost', 'You pay back'],
               rows: [
                  [
                     'LoanLite, 30 days',
                     '12 contributions. The offer depends on your MSC',
                     'Up to about ₱246',
                     '₱5,000, on the date or dates in your schedule'
                  ],
                  [
                     'SSS Salary Loan',
                     '36 contributions, 6 in the last 12 months',
                     'About ₱510 to ₱545 in interest and fees, over two years',
                     'About ₱226 a month for 24 months'
                  ],
                  ['Loan from a lending app', 'Depends on the app', 'By SEC rule, up to about ₱600 for 30 days', 'Depends on the app']
               ]
            },
            {
               type: 'p',
               text: 'If one payday can cover ₱5,000, LoanLite is simple. If it cannot, the salary loan is kinder: small payments and a low rate, for members with 36 contributions. It costs more in all because you keep the money for two years. The plan to avoid is taking LoanLite and then borrowing somewhere else to repay it.'
            },
            {
               type: 'p',
               text: 'Looking at another lender too? Ask for the same two numbers, what you receive and what you pay back, and find [these seven lines](/learn/what-to-check-before-you-take-a-loan) before you accept. For cash advances, sangla and other choices, see [where to borrow ₱5,000](/blogs/where-to-borrow-5000-options-compared). This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Paano mag-apply ng SSS LoanLite kung freelancer ako?',
         answer:
            'Pareho lang ang steps. Self-employed and voluntary members are allowed, as long as 12 contributions are posted. You do not need an employer to certify you. If you have not started paying yet, see [SSS, PhilHealth and Pag-IBIG for freelancers](/blogs/sss-philhealth-pagibig-for-freelancers).'
      },
      {
         question: 'Will my employer know about my LoanLite?',
         answer:
            'You do not need your employer to approve it, and DiskarTech says it does not notify employers directly. The payment comes from your bank account and not from your payslip.'
      },
      {
         question: 'Can I get LoanLite if I have an SSS salary loan?',
         answer:
            'Yes, if the salary loan is not past due. The amount may be smaller, because SSS also counts what you still owe. If you missed payments, settle those first.'
      },
      {
         question: 'I was rejected but I have 12 contributions. Why?',
         answer:
            'Check three things in My.SSS: whether all 12 are really posted, whether an old loan is past due, and whether your name and birthday match your bank account exactly. Then call SSS at 1455 with the message from the app.'
      },
      {
         question: 'Can I borrow again right after I pay?',
         answer:
            'Yes, a new LoanLite is allowed once the old one is fully paid. Each new loan has its own fee of up to ₱200, so three small loans can cost ₱600 in fees before interest.'
      }
   ],
   sources: [
      {
         label: 'SSS Circular No. 2026-005: rules of the micro-loan program (PDF)',
         href: 'https://www.sss.gov.ph/wp-content/uploads/2026/08/CI2026-005-External.pdf'
      },
      { label: 'SSS: LoanLite page with partner banks and steps', href: 'https://www.sss.gov.ph/sss-loanlite/' },
      {
         label: 'UnionDigital Bank: SSS LoanLite questions, fees and how to apply',
         href: 'https://uniondigitalbank.io/en/faqs/ud-sss-loanlite-how-to-apply'
      },
      { label: 'RCBC DiskarTech: SSS LoanLite page', href: 'https://diskartech.ph/sss-loanlite-powered-by-rcbc-diskartech/' },
      { label: 'SSS: Salary Loan, requirements, rate and fee', href: 'https://www.sss.gov.ph/salary-loan' },
      {
         label: 'GMA News, 8 September 2026: the story that said 36 contributions',
         href: 'https://www.gmanetwork.com/news/money/companies/1001633/sss-loanlite-now-available-via-uniondigital-bank/story/'
      },
      {
         label: 'GMA News, 2 October 2026: 12 contributions to qualify, 36 for higher amounts',
         href: 'https://www.gmanetwork.com/news/money/economy/1004552/sss-loanlite-offers-p1k-to-p20k-loans-for-qualified-members-immediate-needs/story/'
      },
      {
         label: 'GMA News: SEC limits on loans of up to ₱10,000 from 1 April 2026',
         href: 'https://www.gmanetwork.com/news/money/economy/969232/sec-lowers-interest-rate-caps-for-loans-up-to-p10-000/story/'
      }
   ],
   related: [
      '/blogs/sss-philhealth-pagibig-for-freelancers',
      '/learn/5-6-lending-explained',
      '/learn/what-to-check-before-you-take-a-loan',
      '/learn/loan-processing-fee-scam',
      '/blogs/where-to-borrow-5000-options-compared'
   ]
});
