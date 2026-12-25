import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'how-to-read-your-credit-report',
   kind: 'lesson',
   title: 'How to read your credit report: every part in plain words',
   seoTitle: 'How to Read a CIC Credit Report, Line by Line | Moodeng Credit',
   metaDescription:
      'What each part of a CIC credit report means, how late days are counted, a made-up loan entry explained line by line, and a ten-minute error check.',
   dek: 'The report has five parts, and only two of them need slow reading. Keep yours open while you go through this.',
   category: 'Your credit record',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'how to read CIC credit report',
      'CIC credit report sample explained',
      'what is in my credit report Philippines',
      'past due meaning credit report',
      'ano ang ibig sabihin ng credit report'
   ],
   quickAnswer: [
      'A CIC credit report has **five parts**: personal data, identification, negative events, active accounts, and the details of each contract.',
      'Go first to anything marked **past due**, then to loans you do not recognize, then to paid loans that still show a balance.',
      'Lenders have up to 30 days to send updates, so a payment from last week may not be there yet.',
      'Write down the 14-digit **Transaction Reference Number** and the report date. You need both if you dispute a line.'
   ],
   sections: [
      {
         heading: 'What are the parts of the report?',
         blocks: [
            {
               type: 'p',
               text: 'The Credit Information Corporation (CIC) shows its report in five parts. A bureau such as CIBI may use a different layout or add its score, but the information underneath is the same kind.'
            },
            {
               type: 'table',
               caption: 'The five parts, as the CIC showed them in August 2026',
               head: ['Part', 'What is in it', 'How to read it'],
               rows: [
                  ['Personal data', 'Name, birthday, address, employer', 'Check the spelling'],
                  ['Identification', 'TIN, SSS or GSIS number', 'Check every digit'],
                  ['Negative events', 'Late or unpaid debts, court cases about debt', 'Read slowly'],
                  ['Active accounts', 'Loans and cards that are open now', 'Count them'],
                  ['Contract details', 'The full story of each loan or card', 'Read slowly']
               ]
            },
            {
               type: 'p',
               text: 'The CIC also keeps a sample report. It is linked from its [help desk page](https://creditinfoph.freshdesk.com/support/solutions/articles/33000316017-about-your-cic-credit-report). If you do not have your own report yet, see [how to get it](/learn/how-to-get-cic-credit-report).'
            }
         ]
      },
      {
         heading: 'Why check your name and ID numbers first?',
         blocks: [
            {
               type: 'p',
               text: 'Because lenders send your data one by one, and the system has to decide that all of it belongs to one person. A wrong birthday or an SSS number with two digits swapped can split you into two people, or hang a stranger’s loan on you.'
            },
            {
               type: 'p',
               text: 'An old address or a former employer is less serious. It usually means a lender has not heard from you since you moved. Tell that lender, and note which one it was.'
            }
         ]
      },
      {
         heading: 'How do you read one loan entry?',
         blocks: [
            {
               type: 'p',
               text: 'Read it as a short story: who lent, how much, what is left, and whether you are on time. Here is a made-up entry. The loan is ₱12,000, paid ₱2,000 a month from 10 February. The borrower paid four times, then missed 10 June. The report is dated 10 July.'
            },
            {
               type: 'table',
               caption: 'One loan entry with made-up details',
               head: ['Line', 'Example', 'In plain words'],
               rows: [
                  ['Lender and type', 'A financing company, installment loan', 'Who reported this, and what it is'],
                  ['Date opened', '10 January 2026', 'When you signed'],
                  ['Initial amount', '₱12,000', 'What you borrowed at the start'],
                  ['Outstanding balance', '₱4,000', 'Two payments of ₱2,000 are left'],
                  ['Status', 'Active', 'The loan is still open'],
                  ['Amount past due', '₱2,000', 'The missed June payment'],
                  ['Days past due', '30 to 59 days', 'June is exactly 30 days late'],
                  ['Last account activity', '10 May 2026', 'The last time you paid']
               ]
            },
            {
               type: 'p',
               text: 'Notice the difference between **balance** and **past due**. A balance is normal: it is what you have not reached yet. Past due is money that should already have been paid. The balance falls every month you pay. The past due amount should always be zero.'
            }
         ]
      },
      {
         heading: 'How are late days counted?',
         blocks: [
            {
               type: 'p',
               text: 'In bands. The rules of the credit information law ask lenders to report the past due amount by how many days it is late. One day can move you into the next band.'
            },
            {
               type: 'table',
               caption: 'The bands, for a payment due on 10 June that stays unpaid',
               head: ['Band', 'You are in it'],
               rows: [
                  ['1 to 29 days', '11 June to 9 July'],
                  ['30 to 59 days', '10 July to 8 August'],
                  ['60 to 89 days', '9 August to 7 September'],
                  ['90 to 119 days', '8 September to 7 October'],
                  ['120 to 149 days', '8 October to 6 November'],
                  ['150 to 179 days', '7 November to 6 December'],
                  ['Over 180 days', 'After 7 December']
               ]
            },
            {
               type: 'p',
               text: 'Your own report may show a code or a number in place of these words. Look for the legend, often on the first or last page. If a code has no legend, ask the bureau or lender that gave you the report.'
            }
         ]
      },
      {
         heading: 'What do the harder words mean?',
         blocks: [
            {
               type: 'ul',
               items: [
                  '**Closed:** the contract has ended. A fully paid loan can stay listed as closed, and that helps you, because it shows you finished one.',
                  '**Restructured:** you and the lender agreed on new terms, for example smaller payments over a longer time.',
                  '**Written off:** the lender stopped counting the debt as money it expects to get back. Do not read it as “forgiven”. Ask the lender in writing what you still owe.',
                  '**Under litigation:** there is a court case about the debt.',
                  '**Cancelled card:** the rules list this with negative information. If you were the one who closed the card, keep the bank’s confirmation.'
               ]
            }
         ]
      },
      {
         heading: 'How do you check it for errors in ten minutes?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Make your own list first',
                     text: 'Write every loan, card and installment plan you remember, with the lender and the year. Do it before you look, so the report does not lead you.'
                  },
                  { title: 'Match line by line', text: 'Tick each contract that is on both lists. Circle what is left on either side.' },
                  {
                     title: 'Look for strangers',
                     text: 'Search the name of a lender you do not know. The company on the report can be different from the app or store name you remember.'
                  },
                  { title: 'Compare the money', text: 'Check the balance and past due amount against your latest receipt.' },
                  {
                     title: 'Note the TRN and the date',
                     text: 'The CIC takes a dispute only if the report is no more than 30 days old. After that you need a new report, and you may have to pay for it.'
                  }
               ]
            }
         ]
      },
      {
         heading: 'Is it wrong, just late, or true?',
         blocks: [
            {
               type: 'p',
               text: 'This is the question that decides what you do next. A dispute fixes wrong data. It does not remove a true late payment. If you were late and have now paid, the law says that negative information must be updated within 15 days.'
            },
            {
               type: 'table',
               head: ['You see', 'Most likely', 'What to do'],
               rows: [
                  [
                     'A loan you paid last week still shows a balance',
                     'The update has not arrived',
                     'Wait until 30 days have passed, then check a new report'
                  ],
                  [
                     'A loan you paid months ago still shows a balance',
                     'The lender did not update it',
                     'Send the receipt to the lender and dispute, before your report is 30 days old'
                  ],
                  [
                     'A loan you never took',
                     'A mix-up, or someone used your name',
                     'Write to the lender the same day, ask for the loan papers and make a police report. Then ask the CIC if you should also file a dispute'
                  ],
                  ['A late payment you remember', 'It is true', 'Pay what is due. It can stay up to three years after you settle'],
                  ['A loan is missing', 'The lender may not report, or used other details', 'Ask the lender what it sent']
               ]
            },
            {
               type: 'p',
               text: 'For the dispute steps and a letter to the lender, see [how to fix a bad credit record](/learn/fix-bad-credit-record-philippines). If nothing is wrong and you were still refused, read [why loans get denied](/learn/why-was-my-loan-denied).'
            }
         ]
      },
      {
         heading: 'Where is the score, and does it matter more?',
         blocks: [
            {
               type: 'p',
               text: 'The report is the list of facts. The score is one number that a private bureau works out from those facts, so you may not see one on a report from the CIC itself. If the number surprises you, the reason is in the contract details. Our lesson on [credit scores in the Philippines](/learn/credit-score-philippines-explained) covers the number.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Why is a loan I already paid still on my report?',
         answer:
            'A paid loan can stay on the report as a closed contract, which is normal. Check that the balance and past due amount are zero. If they are not and 30 days have passed, write to the lender.'
      },
      {
         question: 'How long does a late payment stay?',
         answer:
            'Negative information can stay for not more than three years, counted from the day you pay or settle the debt. While the debt is unpaid, that clock has not started.'
      },
      {
         question: 'Who can see my credit report?',
         answer:
            'You, and accredited lenders or bureaus that have your written consent and a proper reason, such as checking your loan application. Loan forms often include this consent, so read before you sign.'
      },
      {
         question: 'Is my savings account on the report?',
         answer: 'Your deposits are not. The law keeps them out unless you sign a written waiver. The report is about what you borrow.'
      },
      {
         question: 'Does Moodeng Credit report to a credit bureau?',
         answer: 'No. Moodeng Credit keeps its own record of how you repay, and you choose who gets the link.'
      }
   ],
   sources: [
      {
         label: 'Credit Information Corporation, presentation by its president, 13 August 2026 (the five parts of a credit report)',
         href: 'https://microfinancecouncil.org/wp-content/uploads/2026/08/Breakout_CIC_Atty.-Ben-Baltazar.pdf'
      },
      {
         label: 'CIC Helpdesk, About your CIC Credit Report (contents, who can see it, three-year rule), modified 1 September 2026',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316017-about-your-cic-credit-report'
      },
      {
         label: 'Rules of Republic Act No. 9510, Rule 4 (data in each contract, past due bands, negative information), copy on Legaldex',
         href: 'https://legaldex.com/laws/implementing-rules-and-regulations-of-ra-no-9510'
      },
      {
         label: 'Republic Act No. 9510, Credit Information System Act (bank deposits, 15-day update, three-year limit)',
         href: 'https://lawphil.net/statutes/repacts/ra2008/ra_9510_2008.html'
      },
      {
         label: 'CIC Helpdesk, How to file a Dispute (30-day rule, Transaction Reference Number), modified 25 August 2026',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316021-how-to-file-a-dispute'
      },
      {
         label: 'Lista help page, CIBI questions (14-digit Transaction Reference Number, paying again after 30 days), read 25 December 2026',
         href: 'https://lista.com.ph/faq?appDefId=14c92d28-031e-7910-c9a8-a670011e062d&categoryId=d9286d3c-3655-49b5-8edb-ae8683fb2834'
      },
      {
         label: 'CIC Helpdesk, Submission of Data to the CIC (difference between a registry and a bureau), modified 1 September 2026',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316019-submission-of-data-to-the-cic'
      }
   ],
   related: [
      '/learn/how-to-get-cic-credit-report',
      '/learn/fix-bad-credit-record-philippines',
      '/learn/credit-score-philippines-explained',
      '/learn/no-credit-score-no-match-cibi',
      '/learn/why-was-my-loan-denied'
   ],
   image: '/hippos/docstory/frame-a.webp',
   imageAlt: 'Moodeng the hippo holds a sheet of paper and looks at it through a magnifying glass.'
});
