import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'fix-bad-credit-record-philippines',
   kind: 'guide',
   title: 'How to fix a bad credit record in the Philippines',
   seoTitle: 'Fix a Bad Credit Record in the Philippines | Moodeng Credit',
   metaDescription:
      'What you can fix and what you cannot: how to close an old debt, how long it stays on file under RA 9510, and how to dispute an entry that is wrong.',
   dek: 'A wrong entry can be disputed. A true one can be paid and then left to age. Here are the steps for both, with a letter you can copy.',
   category: 'Your credit record',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'how to fix bad credit record philippines',
      'how long does bad credit last philippines',
      'how to clear cic record',
      'dispute cic credit report',
      'clean credit record philippines'
   ],
   quickAnswer: [
      'If the entry is **wrong**, dispute it with the Credit Information Corporation (CIC). It is your legal right, and the CIC says filing is free.',
      'If the entry is **true**, nobody can honestly erase it for you. Pay or settle the debt, and keep the proof.',
      'Under Republic Act 9510, negative information stays in the CIC database for up to **3 years after you pay or settle**. The count does not start on the day you missed the payment.',
      'After you file a dispute, watch your email. If you do not answer the lender within **five working days**, the case can be closed.'
   ],
   sections: [
      {
         heading: 'Can a bad credit record be cleaned?',
         blocks: [
            {
               type: 'p',
               text: 'Only the wrong parts. The law lets you correct mistakes, and it puts a time limit on true entries once the debt is closed. Nobody can sell you a third way.'
            },
            {
               type: 'p',
               text: 'First [get your CIC credit report](/learn/how-to-get-cic-credit-report). If the codes confuse you, see [how to read it](/learn/how-to-read-your-credit-report). Then sort every line.'
            },
            {
               type: 'table',
               caption: 'Sort each line of your report',
               head: ['What you see', 'What it is', 'What to do'],
               rows: [
                  ['A late or unpaid loan, and it is yours', 'True', 'Pay or settle, then get proof'],
                  ['A loan you already paid, still shown as unpaid', 'Outdated', 'Send proof to the lender, then dispute'],
                  ['Wrong amount, date or status', 'Wrong', 'Dispute'],
                  ['A bad mark on a debt you settled more than three years ago', 'Too old to show', 'Dispute'],
                  [
                     'A loan you never took',
                     'Wrong, and maybe fraud',
                     'Write to the lender today, then read the warning below on stolen identity'
                  ]
               ]
            }
         ]
      },
      {
         heading: 'How do you close an old debt the right way?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Find out who holds the debt now',
                     text: 'Ask the original lender. If an agency is calling you, ask the lender to confirm in writing that it collects for them.'
                  },
                  {
                     title: 'Ask for a full breakdown',
                     text: 'Principal, interest and penalties, line by line. Question any charge that is not in your contract.'
                  },
                  {
                     title: 'Agree on full payment or a settlement',
                     text: 'If you cannot pay it all, offer an amount and a date you can really keep. The law accepts a compromise agreement, so have it signed by both sides.'
                  },
                  {
                     title: 'Pay through an official channel',
                     text: 'Pay the company, never the personal account of a collector. Save the receipt.'
                  },
                  {
                     title: 'Ask for a certificate of full payment',
                     text: 'Send the lender your receipt the same day, and ask when they will update your CIC record. Keep everything for at least three years.'
                  }
               ]
            },
            { type: 'h3', text: 'A message you can copy' },
            {
               type: 'p',
               text: 'Is the debt close to ten years old? Talk to a lawyer before you send this. Admitting an old debt in writing can give the lender more time to sue.'
            },
            {
               type: 'quote',
               text: 'Good day. I want to close my account [account number] under the name [full name]. Please send me (1) the total amount due as of [date], with principal, interest and penalties shown separately, (2) your official payment channels, and (3) confirmation that you will issue a certificate of full payment and update my record with the Credit Information Corporation after I pay. Please reply by email so I have a copy. Thank you.'
            },
            {
               type: 'p',
               text: 'More than one debt? Start with [which debt to pay first](/learn/which-debt-to-pay-first).'
            }
         ]
      },
      {
         heading: 'How long does bad credit stay on your record?',
         blocks: [
            {
               type: 'p',
               text: 'In the CIC database, up to three years from the day the debt was paid or settled. That is Section 4(h) of Republic Act 9510. The entry must also be updated within 15 days. The rules under the law count those days from when notice of your payment is received, so send your receipt at once.'
            },
            {
               type: 'p',
               text: 'Say you stopped paying a ₱12,000 loan in March 2025, and you pay it in full on 20 January 2027.'
            },
            {
               type: 'table',
               caption: 'Example timeline',
               head: ['Date', 'What happens'],
               rows: [
                  ['March 2025', 'You miss payments. A negative entry can be reported. The three years have **not** started.'],
                  ['20 January 2027', 'You pay in full. The count starts today.'],
                  ['4 February 2027', 'Day 15, if the lender got your proof the day you paid. The entry should be updated by now.'],
                  ['20 January 2030', 'The latest the negative entry should still be in the CIC database.']
               ]
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'What the law does not say',
               text: 'It gives no end date for a debt that stays unpaid, so waiting it out is a weak plan. It also covers only the CIC database, not a bank’s own files on past customers.'
            }
         ]
      },
      {
         heading: 'How do you dispute a wrong entry?',
         blocks: [
            {
               type: 'p',
               text: 'You file it online with the CIC and attach papers that prove your side. The CIC does not change data by itself. It sends your dispute to the lender, then decides from the papers on both sides.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Have a fresh report',
                     text: 'It must be no more than 30 days old. Copy the 14-digit reference number (TRN) on page 1.'
                  },
                  {
                     title: 'File on the CIC dispute page',
                     text: 'The address is creditinfo.gov.ph/dispute. Use the same email you used to get the report. A wrong contact detail can end the case. The [CIC Helpdesk guide](https://creditinfoph.freshdesk.com/support/solutions/articles/33000316021-how-to-file-a-dispute) shows each step.'
                  },
                  {
                     title: 'Attach your proof',
                     text: 'For a paid loan, the certificate of full payment and receipts. For a wrong amount or date, the contract and a statement of account.'
                  },
                  {
                     title: 'Put every wrong line in one filing',
                     text: 'It is safer to list every wrong line at once. In 2025 the CIC’s dispute page said a TRN works for only one filing, which can cover several lenders. Its Helpdesk guide now says you may file another dispute if the same report has more than one. If you missed a line, ask the Helpdesk before you pay for a new report.'
                  },
                  {
                     title: 'Answer every email on time',
                     text: 'You have **five working days** to reply to the lender, and five more to accept or reject what it recommends. Reply in the same email thread, and check your spam folder.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'The law tells the CIC to investigate within five working days, and to delete data that cannot be verified. Under the CIC’s 2019 rules, the lender has 3, 7 or 20 working days, depending on the case, and can get more. If you lose, you may refile once within 15 calendar days, for new evidence or an honest mistake.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'A loan you never took',
               text: 'Moneymax reports that the online dispute does not settle stolen identity, which goes through the lender and the courts. Write to the lender the same day, ask for the loan papers, and make a police report. Ask the CIC if you should file too.'
            },
            {
               type: 'p',
               text: 'This route is for CIC data. If the mistake is in a TransUnion report, use the dispute option in the app where you bought it. If a lender ignores you, see [where to complain](/learn/why-was-my-loan-denied).'
            }
         ]
      },
      {
         heading: 'Should you pay someone to fix your credit?',
         blocks: [
            {
               type: 'p',
               text: 'No. A fixer can only ask the lender or file a dispute, and you can do both for free. Nothing in the law lets someone delete a true entry early for a fee.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Walk away if they ask for any of these',
               text: 'A fee before any work is done. Your OTP, MPIN or online banking password. A new name or ID to start fresh. Fake receipts to support a dispute.'
            }
         ]
      },
      {
         heading: 'What can you do while you wait?',
         blocks: [
            {
               type: 'ul',
               items: [
                  '**Pay every open account on time**, even a small one. Lenders must report good history too.',
                  '**Order a fresh report** a month or two after you pay, and check that the line really changed.',
                  '**Ask about credit card relief** if cards are the problem. As of December 2026, the Interbank Debt Relief Program needs cards from two or more participating banks, at least six months old, with ₱10,000 owed on each and ₱100,000 in total. Other conditions apply.'
               ]
            },
            {
               type: 'p',
               text: 'Turned down because of an old entry? Here is [how to ask the lender why](/learn/why-was-my-loan-denied). This guide is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Will paying an old debt remove it from my record right away?',
         answer:
            'No. The entry should be updated to show that you paid, but the past default can stay in the CIC database for up to three years from the payment date.'
      },
      {
         question: 'Can I dispute my credit score?',
         answer:
            'You dispute the data, not the number. If a wrong line is corrected, a score computed later can use the corrected data. Here is [what goes into a credit score](/learn/credit-score-philippines-explained).'
      },
      {
         question: 'Can I go to jail for a debt on my credit report?',
         answer:
            'A bad entry is a record, not a criminal case. See [makukulong ba sa utang](/learn/makukulong-ba-sa-utang) for the exceptions.'
      },
      {
         question: 'Is it free to dispute an entry?',
         answer:
            'Yes. The CIC Helpdesk says filing a dispute costs nothing. You do need a report that is no more than 30 days old, and the report itself can have a fee.'
      }
   ],
   sources: [
      {
         label: 'Republic Act 9510, Credit Information System Act, Section 4 (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2008/ra_9510_2008.html'
      },
      {
         label: 'Republic Act 11765, Financial Products and Services Consumer Protection Act (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2022/ra_11765_2022.html'
      },
      {
         label: 'Rules under RA 9510 (IRR), Rule 4.5 on negative information and Rule 4.8 on disputes',
         href: 'https://legaldex.com/laws/implementing-rules-and-regulations-of-ra-no-9510'
      },
      {
         label: 'CIC Helpdesk: how to file a dispute',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316021-how-to-file-a-dispute'
      },
      {
         label: 'CIC Helpdesk: getting your credit report, with the cost of a dispute',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316018-getting-your-credit-report-with-credit-score'
      },
      {
         label: 'CIC: Online Dispute Resolution Process, with the TRN rule (archived copy, 26 November 2025)',
         href: 'https://web.archive.org/web/20251126143259/https://www.creditinfo.gov.ph/online-dispute-resolution-process-0/'
      },
      {
         label: 'CIC Circular 2019-01: dispute rules and deadlines (archived copy)',
         href: 'https://web.archive.org/web/20260221160606/https://www.creditinfo.gov.ph/dispute/public/CIC%20CIRCULAR%20NO.%202019-01%20(with%20ONAR%20Stamp%20and%20Publication%20Date).pdf'
      },
      {
         label: 'Lista: questions on CIBI and TransUnion reports',
         href: 'https://www.lista.com.ph/faq?appDefId=14c92d28-031e-7910-c9a8-a670011e062d&categoryId=d9286d3c-3655-49b5-8edb-ae8683fb2834'
      },
      {
         label: 'Civil Code, Articles 1144 and 1155 (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra1949/ra_386_1949.html'
      },
      {
         label: 'Moneymax: how to dispute your credit report, on stolen identity',
         href: 'https://www.moneymax.ph/money-management/blog/credit-report-dispute'
      },
      {
         label: 'Credit Card Association of the Philippines: Interbank Debt Relief Program',
         href: 'https://ccap.net.ph/credit-card-basics/interbank-debt-relief-program-idrp/'
      }
   ],
   related: [
      '/learn/how-to-get-cic-credit-report',
      '/learn/how-to-read-your-credit-report',
      '/learn/why-was-my-loan-denied',
      '/learn/which-debt-to-pay-first',
      '/learn/credit-score-philippines-explained'
   ]
});
