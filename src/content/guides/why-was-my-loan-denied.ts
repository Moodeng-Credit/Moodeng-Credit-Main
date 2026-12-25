import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'why-was-my-loan-denied',
   kind: 'lesson',
   title: 'Why was my loan denied, and can I ask the lender for the reason?',
   seoTitle: 'Why Was My Loan Denied in the Philippines? | Moodeng Credit',
   metaDescription:
      'Bakit na-decline ang loan mo? See the usual reasons, when the law lets you ask the lender why, a message to copy, and what to fix before you apply again.',
   dek: 'Many rejections come with no reason. Here is when you have the right to ask, what to write, and what to check while you wait for the answer.',
   category: 'Your credit record',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'why was my loan denied philippines',
      'bakit na-decline ang loan ko',
      'loan application rejected reasons',
      'blacklisted ba ako sa bangko',
      'what to do after loan denied'
   ],
   quickAnswer: [
      'The usual reasons are details that do not match, income that could not be confirmed, too much monthly debt, late payments on record, or no record at all.',
      '**You can ask why.** If the lender used your credit data as a ground for saying no, Republic Act 9510 gives you the right to know the cause.',
      'Get your own credit report before you apply anywhere else, so you fix the real problem and not a guess.'
   ],
   sections: [
      {
         heading: 'Does a lender have to tell you why you were denied?',
         blocks: [
            {
               type: 'p',
               text: 'Sometimes. Section 4(n) of the Credit Information System Act gives a borrower “the right to know the causes of refusal” when a financial institution used basic credit data as the basis for it. In plain words: if they looked at your credit file and said no because of it, you may ask what the cause was.'
            },
            {
               type: 'p',
               text: 'The right has limits. The CIC Helpdesk says the lender owes you a reason only if it used your credit report or credit data. A refusal for something else, such as your income, is not clearly covered. A 2025 essay in the Philippine Law Journal makes the same point. The law also sets no deadline for the reply.'
            },
            {
               type: 'p',
               text: 'Ask anyway. Moneymax says lenders here usually do not share the reason, so do not be surprised by a vague answer. A short, polite message costs nothing, and it tells the lender that you know the rule.'
            }
         ]
      },
      {
         heading: 'What should you write to the lender?',
         blocks: [
            {
               type: 'p',
               text: 'Send it by email or through the help section of the app, so that you have a copy. Change the parts in brackets.'
            },
            {
               type: 'quote',
               text: 'Good day. My application for [loan or card name], reference number [number], was declined on [date]. If my credit data was used as a basis for this decision, I am asking for the causes of the refusal under Section 4(n) of Republic Act 9510. Please also tell me which credit bureau or report you used, and when I may apply again. Thank you. [Full name and mobile number]'
            },
            {
               type: 'p',
               text: 'No useful reply? Every bank, lending company and e-wallet must have a free channel for complaints under the financial consumer protection law. Use it first and keep the ticket number. After that you may raise it with the regulator: the BSP for banks and e-wallets, the SEC for lending and financing companies.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'If the decision was made by a computer',
               text: 'The Data Privacy Act lets you ask a company what personal data it holds about you and where it came from. It also covers information on automated processes when they are the sole basis of a decision that affects you.'
            }
         ]
      },
      {
         heading: 'What are the most common reasons for a denied loan?',
         blocks: [
            {
               type: 'p',
               text: 'Start with the boring ones. A wrong birthday or an old address is easier to fix than a debt, and it is easy to miss. The first four reasons come from what Metrobank and Moneymax publish about loan checks. The last one simply leaves a lender with less to go on.'
            },
            {
               type: 'table',
               caption: 'Reason, check, fix',
               head: ['Possible reason', 'How to check', 'What to do'],
               rows: [
                  [
                     'Details or papers do not match',
                     'Compare your form with your ID, letter by letter',
                     'Correct the form, or update the ID first'
                  ],
                  [
                     'Income not confirmed, or too low for the amount',
                     'Look at what you sent: is it recent, complete and readable?',
                     'Send stronger [proof of income](/learn/proof-of-income-without-payslip), or ask for less'
                  ],
                  ['Too much monthly debt', 'Do the math in the next section', 'Finish one loan before you add another'],
                  [
                     'Late or unpaid loans on record',
                     'Read your own credit report',
                     '[Pay, settle or dispute](/learn/fix-bad-credit-record-philippines) the entry'
                  ],
                  [
                     'No credit history',
                     'Your report shows no match or no score',
                     'See [what no match means](/learn/no-credit-score-no-match-cibi)'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'You may have more than one of these, and a lender may have a reason that is not on the list. That is why the message above comes first.'
            }
         ]
      },
      {
         heading: 'How much debt is too much for a lender?',
         blocks: [
            {
               type: 'p',
               text: 'Banks look at how much of your income already goes to loan payments. Metrobank calls this the Debt Burden Ratio. Add up every monthly loan payment, with the new loan included. Then divide by what your family earns in a month before deductions.'
            },
            { type: 'p', text: 'Here is an example. Say your household earns ₱40,000 a month before deductions.' },
            {
               type: 'table',
               caption: 'Example only',
               head: ['Monthly payment', 'Amount'],
               rows: [
                  ['Motorcycle loan', '₱4,500'],
                  ['Phone on instalment', '₱2,000'],
                  ['New loan you want', '₱5,500'],
                  ['Total', '**₱12,000**']
               ]
            },
            {
               type: 'p',
               text: '₱12,000 divided by ₱40,000 is 30%. If you wait until the phone is paid, the total drops to ₱10,000, or 25%. Same salary, same new loan, and a lighter load. Each lender sets its own cut-off and most do not publish it, so treat this as a way to compare your options, not a pass mark.'
            }
         ]
      },
      {
         heading: 'Na-blacklist ba ako?',
         blocks: [
            {
               type: 'p',
               text: 'Probably not in the way people mean it. RA 9510 set up a registry of credit information, good and bad. It did not create a national list of people who are banned from borrowing. But a bad mark can sit in more than one place.'
            },
            {
               type: 'ul',
               items: [
                  '**The CIC registry.** Lenders send data here, and you have a right to see yours.',
                  '**A credit bureau’s report.** Bureaus such as CIBI and TransUnion prepare reports that lenders buy.',
                  '**A file shared among banks.** The bankers’ association says its data exchange company has kept a database of problem loan accounts since 1994.',
                  '**The lender’s own records.** The GLoan terms, for example, say a borrower who defaults may be put on the “negative listings” of the lender and its partners.'
               ]
            },
            {
               type: 'p',
               text: 'So one lender can say no and another can say yes in the same week. We did not find a public page on how a borrower checks the shared bank file. If you suspect it, ask the bank that turned you down whether it used one, and ask the bank where you had the old account to confirm in writing that it is settled.'
            }
         ]
      },
      {
         heading: 'What should you do before you apply again?',
         blocks: [
            { type: 'p', text: 'Change something first. The same form with the same numbers will likely get the same answer.' },
            {
               type: 'steps',
               items: [
                  { title: 'Send the message', text: 'Do it today, while the reference number is easy to find.' },
                  {
                     title: 'Get your credit report',
                     text: 'Follow [how to get your CIC credit report](/learn/how-to-get-cic-credit-report). Look for late marks, loans that are not yours, and paid loans that still look open.'
                  },
                  {
                     title: 'Fix one real thing',
                     text: 'Correct a wrong detail, close a small balance, or collect recent, readable income papers.'
                  },
                  {
                     title: 'Ask for the waiting period',
                     text: 'Lenders set their own. Ask, because applying too early can waste an application.'
                  },
                  {
                     title: 'Apply to one lender, for a smaller amount',
                     text: 'New credit is one of the things that count in a score, so do not send five applications in one night.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'If your request was with Moodeng Credit and you disagree with the decision, email support@moodeng.app and ask for a person to review it. Not everyone is approved, but you can always ask.'
            }
         ]
      },
      {
         heading: 'What should you avoid after a rejection?',
         blocks: [
            {
               type: 'p',
               text: 'Avoid anyone who says yes too fast. The hours after a rejection are when bad offers look good.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Three traps',
               text: 'A “processing fee” you must send before the money is released. A fixer who says he knows someone inside the bank. An app that wants your contacts and photos before it shows you any price.'
            },
            {
               type: 'p',
               text: 'Read about the [loan processing fee scam](/learn/loan-processing-fee-scam) and [what to check before you take a loan](/learn/what-to-check-before-you-take-a-loan) before you install anything. Never edit a payslip or an ID to get past a check. That turns a money problem into a legal one.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Does a denied loan show on my credit record?',
         answer: 'We could not confirm how Philippine reports show a rejection. Your own report is the best place to see what is there.'
      },
      {
         question: 'How long should I wait before I apply again?',
         answer:
            'We found no single rule in law. Ask the lender first. Moneymax suggests three to six months if the lender does not say, which gives you time to fix the reason.'
      },
      {
         question: 'Can I be denied even if I have never borrowed?',
         answer:
            'Yes. With no history, a lender has less to go on. Clear proof of income and a small first loan, repaid on time, are the usual way to start. See [how to build credit with no credit history](/blogs/how-to-build-credit-with-no-credit-history).'
      },
      {
         question: 'Can a lender say no because of a mistake in my report?',
         answer:
            'It can happen if the data is wrong. You have the right to dispute wrong, incomplete, outdated or misleading data with the CIC, and then ask the lender to look again.'
      }
   ],
   sources: [
      {
         label: 'Republic Act 9510, Credit Information System Act, Section 4(n) and 4(o) (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2008/ra_9510_2008.html'
      },
      {
         label: 'Republic Act 11765, Financial Products and Services Consumer Protection Act (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2022/ra_11765_2022.html'
      },
      {
         label: 'Republic Act 10173, Data Privacy Act, Section 16 (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html'
      },
      {
         label: 'Philippine Law Journal, volume 98: essay on credit denial transparency (2025)',
         href: 'https://philippinelawjournal.org/wp-content/uploads/2025/08/98PLJ670_Credit-Denial-Transparency-Rentoy.pdf'
      },
      {
         label: 'Metrobank: how loan applications are assessed',
         href: 'https://earnest.metrobank.com.ph/topics/tag/manage/how-loan-applications-are-assessed'
      },
      {
         label: 'Moneymax: reasons for a rejected personal loan application',
         href: 'https://www.moneymax.ph/personal-loan/blog/reasons-rejected-personal-loan-application'
      },
      { label: 'GLoan terms and conditions, on default', href: 'https://gcash.com/terms-and-conditions/gloan' },
      {
         label: 'CIC Helpdesk: about your credit report, on declined loans and what goes into a score',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316017-about-your-cic-credit-report'
      },
      {
         label: 'Bankers Association of the Philippines: subsidiaries and affiliates (BAP Data Exchange)',
         href: 'https://bap.org.ph/subsidiaries-affiliates.html'
      }
   ],
   related: [
      '/learn/how-to-get-cic-credit-report',
      '/learn/fix-bad-credit-record-philippines',
      '/learn/proof-of-income-without-payslip',
      '/learn/no-credit-score-no-match-cibi',
      '/learn/what-to-check-before-you-take-a-loan'
   ]
});
