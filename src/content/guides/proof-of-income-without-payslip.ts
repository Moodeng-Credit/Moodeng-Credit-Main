import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'proof-of-income-without-payslip',
   kind: 'guide',
   title: 'Proof of income without a payslip: what freelancers and VAs can show',
   seoTitle: 'Proof of Income for Freelancers, No Payslip | Moodeng Credit',
   metaDescription:
      'No payslip? See which papers show your income, how many months two banks ask for, and copy a one-page income summary and a client letter.',
   dek: 'You can put a clear set of papers together this week. Here is what each one shows, what it leaves out, and two templates to copy.',
   category: 'Your credit record',
   audience: 'Borrowers',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'proof of income for freelancers Philippines',
      'proof of income without payslip',
      'virtual assistant proof of income',
      'freelancer loan requirements Philippines',
      'PayPal statement as proof of income',
      'paano kumuha ng proof of income freelancer'
   ],
   quickAnswer: [
      'Start with the **statement of the account your pay lands in**. It shows money really arriving, in your name.',
      'Add one paper that says **who paid you and for what**: a platform earnings report, invoices, or a signed client letter.',
      'Cover at least **3 full months**. As of December 2026, BPI asks self-employed applicants for 2 months of bank statements in a row, and RCBC for 3.',
      'Banks can also ask for business registration or a tax return, so ask for the list before you apply.'
   ],
   sections: [
      {
         heading: 'What is a lender trying to find out?',
         blocks: [
            {
               type: 'p',
               text: 'Three things: is the money real, does it come regularly, and is it yours? A payslip answers all three on one page. Without one, you need two or three papers that agree with each other.'
            },
            {
               type: 'p',
               text: 'If your client letter says $600 a month, your Wise statement should show about $600 a month, and your bank history should show the pesos landing soon after.'
            }
         ]
      },
      {
         heading: 'Which papers work, and what does each one leave out?',
         blocks: [
            {
               type: 'p',
               text: 'Read the last column, then pick a second paper that fills the gap.'
            },
            {
               type: 'table',
               caption: 'Papers you can use when you have no payslip',
               head: ['Paper', 'What it shows', 'What it leaves out'],
               rows: [
                  ['Bank, GCash or Maya history', 'Money landing in your name', 'Who paid you, and why'],
                  [
                     'PayPal or Wise statement',
                     'The client, the dollars, the dates',
                     'The pesos you ended up with, or if the money is still [on hold in PayPal](/learn/paypal-payment-on-hold-philippines)'
                  ],
                  ['Platform earnings report', 'What you were paid on that platform', 'Clients outside the platform'],
                  ['Income tax return', 'A full year, filed with the BIR', 'What you earn this month'],
                  ['Contract, client letter or invoice', 'Your work and the agreed rate', 'Whether they really paid'],
                  ['Barangay certificate or permit', 'Where you live or do business', 'How much you earn']
               ]
            },
            {
               type: 'p',
               text: 'Employed, but no payslips? Ask HR for a certificate of employment that shows your monthly pay. A 2020 labor department advisory gives employers three days to issue one, as reported by the law firm Platon Martinez. The rule covers your dates and type of work, not your pay.'
            }
         ]
      },
      {
         heading: 'What do banks ask self-employed people for?',
         blocks: [
            {
               type: 'p',
               text: 'It depends on the bank. Two examples from their own pages:'
            },
            {
               type: 'table',
               caption: 'Self-employed applicants, as of December 2026',
               head: ['Bank', 'One of these income papers', 'Also asked for'],
               rows: [
                  [
                     'BPI',
                     'Audited financial statement, income tax return, or bank statements for the last 2 months in a row',
                     'DTI or SEC business registration'
                  ],
                  [
                     'RCBC',
                     'Income tax return, or bank statements for the latest 3 months, among others',
                     'DTI registration or mayor’s permit for a sole proprietor, at least 2 years of profitable business, and a card or credit history'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'So statements alone may not be enough at a bank. If you have never had a card or a loan, read [what an empty credit record means](/learn/no-credit-score-no-match-cibi) too. Send this message before you fill in any form.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Message to copy',
               text: 'Hello. I am a freelancer paid by clients abroad and I have no payslip. Which income papers do you accept? How many months do you need? Must I have DTI or BIR registration?'
            }
         ]
      },
      {
         heading: 'How do you download clean statements?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Start with the account your pay lands in',
                     text: 'Get the full statement as a PDF. If there is none, get the whole transaction history with your name and every date. A screenshot of your balance shows only one moment.'
                  },
                  {
                     title: 'Wise',
                     text: 'Tap your initials, open **Statements and reports**, then choose the currency and the dates. Tick **Stamp and sign this document** if you want an official stamp. Wise may ask you to verify your address first. One statement can cover up to 365 days.'
                  },
                  {
                     title: 'PayPal',
                     text: 'On the website, request a monthly statement, or an activity report as a PDF. One report covers up to 12 months.'
                  },
                  {
                     title: 'Your freelance platform',
                     text: 'Look for an earnings, billing or transaction report in your account. The names of these reports can change.'
                  },
                  {
                     title: 'Leave the files alone',
                     text: 'Do not crop pages, cover lines or retype amounts. Explain an odd line in your summary.'
                  }
               ]
            },
            {
               type: 'image',
               src: '/papers-guide/history-list.webp',
               alt: 'Two screens of a made-up account history. Pay of 9,300 pesos lands on 30 November and again on 15 December, between small expenses.',
               caption: 'A made-up history. The dates show, and the regular pay is easy to find.'
            }
         ]
      },
      {
         heading: 'How do you make a one-page income summary?',
         blocks: [
            {
               type: 'p',
               text: 'Write one line per month and say where the proof is. At the top, put your name as on your ID, your work, your clients, and the month you started.'
            },
            {
               type: 'table',
               caption: 'Example with made-up numbers: a VA paid through Wise',
               head: ['Month', 'Client paid', 'Landed in bank', 'Proof'],
               rows: [
                  ['September', '$600', '₱33,900', 'Wise page 1, bank page 1'],
                  ['October', '$600', '₱33,700', 'Wise page 1, bank page 2'],
                  ['November', '$480', '₱27,000', 'Wise page 2, bank page 3']
               ]
            },
            {
               type: 'p',
               text: 'The total is ₱94,600, so the average is about ₱31,500 a month. The lowest month is ₱27,000. Write both. When you decide how much to borrow, use the lowest month, because a due date can fall in a slow one. See [budgeting with irregular income](/learn/irregular-income-budget-freelancer).'
            }
         ]
      },
      {
         heading: 'What should a client letter say?',
         blocks: [
            {
               type: 'p',
               text: 'Five facts: who you are, what you do, since when, how much and how often they pay, and who can confirm it. Ask for a signed PDF sent from the client’s work email.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Client letter to copy',
               text: 'To whom it may concern: [Your full name] has worked with us as a [role] since [month and year], as an independent contractor. We pay about [amount and currency] every [week or month] through [Wise, PayPal or bank transfer]. You may confirm this with me at [work email]. [Name, position, company, date, signature]'
            },
            {
               type: 'p',
               text: 'If the client says no, use your contract and invoices, with the statement that shows each invoice paid.'
            }
         ]
      },
      {
         heading: 'What if you are paid in USDC or in cash?',
         blocks: [
            {
               type: 'p',
               text: '**USDC:** show the whole path. Save the client’s payment into your wallet, the sale into pesos, and the pesos landing in your bank or e-wallet. See [getting paid in USDC](/blogs/get-paid-in-usdc-freelancer-philippines).'
            },
            {
               type: 'p',
               text: '**Cash:** deposit it into one account before you spend it, because cash is hard for a stranger to confirm. Start in January, and you have three months to show by the end of March.'
            }
         ]
      },
      {
         heading: 'How does registering with the BIR help you next year?',
         blocks: [
            {
               type: 'p',
               text: 'It lets you file an income tax return, which both banks above accept. The basics, as of December 2026:'
            },
            {
               type: 'ul',
               items: [
                  '**Who:** the BIR’s checklist for self-employed people names freelancers, online sellers and content creators.',
                  '**Where:** online at orus.bir.gov.ph, or at your Revenue District Office with BIR Form 1901.',
                  '**Bring:** a government ID that shows your name, address and birthdate. No address on it? Add a proof of residence in your name.',
                  '**Pay:** ₱30 for the documentary stamp, plus the cost of invoices.',
                  '**After that:** issue invoices and file on time, even in a slow quarter. Quarterly income tax returns are due by 15 May, 15 August and 15 November, and the yearly one by 15 April. Filing late adds penalties. Ask your district office what else applies to you.'
               ]
            },
            {
               type: 'p',
               text: 'The BIR expects you to register on or before the day you start. If you have been earning for a while, ask your district office or a bookkeeper what you need to settle.'
            }
         ]
      },
      {
         heading: 'What should you never send?',
         blocks: [
            {
               type: 'callout',
               tone: 'warning',
               title: 'No edited or borrowed papers',
               text: 'Never send a changed screenshot, a friend’s payslip or a “payslip maker” file. Faking a paper, or using a fake one, to cause someone damage is a crime under Article 172 of the Revised Penal Code. It can mean jail and a fine.'
            },
            {
               type: 'ul',
               items: [
                  'Never send a one-time code, PIN or password. A lender can read a statement without logging in as you.',
                  '[Check the lender with the SEC](/learn/check-lending-app-sec-registered) before you send anything. Never send papers to a lender who wants a fee before the loan is released. Here is [how that scam works](/learn/loan-processing-fee-scam).'
               ]
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is a GCash screenshot enough as proof of income?',
         answer:
            'One screenshot usually is not. A lender wants to see pay arriving more than once, with dates and your name, so send the full history for several months.'
      },
      {
         question: 'How many months of statements should I prepare?',
         answer: 'Ask the lender. The two banks above ask for 2 and 3 months. Keep 6 months saved, in case someone asks for more.'
      },
      {
         question: 'Can I get a loan without an income tax return?',
         answer:
            'Sometimes. BPI and RCBC both list bank statements as another choice for self-employed people, but each has other conditions as well.'
      },
      {
         question: 'My income goes up and down. Should I send only my best months?',
         answer: 'No. Send months in a row. A gap makes people wonder what is missing.'
      }
   ],
   sources: [
      {
         label: 'BPI, personal loan questions for new applicants (income papers for self-employed people), read December 2026',
         href: 'https://www.bpi.com.ph/personal/loans/personal-loan/new-applicants-faqs'
      },
      { label: 'RCBC, personal loans (requirements), read December 2026', href: 'https://www.rcbc.com/personal-loans' },
      { label: 'Wise Help, how to download a statement', href: 'https://wise.com/help/articles/2736049/how-do-i-download-a-statement' },
      {
         label: 'PayPal Help, how to view and download statements and reports',
         href: 'https://www.paypal.com/us/cshelp/article/help145'
      },
      {
         label: 'Bureau of Internal Revenue, Checklist of Documentary Requirements (self-employed individuals, revised July 2025)',
         href: 'https://bir-cdn.bir.gov.ph/BIR/pdf/CDR%20-%202025c.pdf'
      },
      {
         label: 'Bureau of Internal Revenue, Revenue Memorandum Circular No. 23-2024 (Form 1701A, 15 April deadline)',
         href: 'https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2023-2024.pdf'
      },
      {
         label: 'Bureau of Internal Revenue, guidelines for Form 1701Q, January 2018 version (quarterly due dates and penalties)',
         href: 'https://bir-cdn.bir.gov.ph/local/pdf/1701Q%20Guide%20Jan%202018_copy.pdf'
      },
      {
         label: 'Bureau of Internal Revenue, Citizen’s Charter 2026 (when self-employed people must register)',
         href: 'https://bir-cdn.bir.gov.ph/BIR/pdf/BIR%20Citizen%27s%20Charter%20(2026%20Edition)%20final.pdf'
      },
      {
         label: 'Platon Martinez, summary of DOLE Labor Advisory No. 06, series of 2020 (certificate of employment)',
         href: 'https://platonmartinez.com/articles/dole-labor-advisory-no-06-series-of-2020-guidelines-on-the-payment-of-final-pay-and-issuance-of-certificate-of-employment'
      },
      {
         label: 'Republic Act No. 10951, section 26 (Article 172 of the Revised Penal Code, falsified documents)',
         href: 'https://lawphil.net/statutes/repacts/ra2017/ra_10951_2017.html'
      }
   ],
   related: [
      '/learn/no-credit-score-no-match-cibi',
      '/learn/why-was-my-loan-denied',
      '/learn/irregular-income-budget-freelancer',
      '/learn/what-to-check-before-you-take-a-loan',
      '/blogs/how-to-build-credit-with-no-credit-history'
   ]
});
