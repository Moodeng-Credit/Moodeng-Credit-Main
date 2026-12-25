import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'no-credit-score-no-match-cibi',
   kind: 'lesson',
   title: 'No credit score or “No Match”? What it means and how to start a record',
   seoTitle: 'No Credit Score or No Match? What It Means | Moodeng Credit',
   metaDescription:
      'A CIBI “No Match” or zero score usually means an empty record, not a bad one. See why it happens, which bills count, and how to start safely.',
   dek: 'You paid for a credit score and got a blank. Here is what the blank says about you, what it does not say, and what to do next.',
   category: 'Your credit record',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'no credit score Philippines',
      'CIBI no match',
      'credit score zero Philippines',
      'bakit wala akong credit score',
      'no credit history loan denied',
      'how long to get a credit score Philippines'
   ],
   quickAnswer: [
      '**“No Match” means the search found no loan record under the details you gave.** It does not say that you failed to pay anyone.',
      'The usual reason: you have never had a card, loan or installment plan from a lender that reports to the Credit Information Corporation (CIC), the government credit registry.',
      'The other reason is a mismatch. Your name, birthday or ID differs from what your lender sent.',
      'A score takes longer than a record. The app that sells CIBI scores says CIBI needs at least **24 months** of credit data.'
   ],
   sections: [
      {
         heading: 'What does each result mean?',
         blocks: [
            {
               type: 'table',
               caption: 'Results you can get when you ask for a CIBI score',
               head: ['You see', 'It means', 'Do this next'],
               rows: [
                  ['No Match', 'No record under the details you typed', 'Check your details, then plan a first entry'],
                  [
                     'Zero, or no score yet',
                     'Too little credit data, or data that has not arrived',
                     'See if your loan is listed in the report'
                  ],
                  [
                     'Multiple Matches',
                     'Two or more profiles carry your name',
                     'File a dispute right away. In Lista, use the dispute email inside the app'
                  ],
                  [
                     'A low number',
                     'You have a record, and something in it hurts',
                     '[Read the report line by line](/learn/how-to-read-your-credit-report)'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'Blank results are common. The CIC says 79.6% of searches in its database found a matching record in 2025. So about 2 in every 10 searches found nothing.'
            }
         ]
      },
      {
         heading: 'Why is your record empty when you pay everything on time?',
         blocks: [
            {
               type: 'p',
               text: 'Because most of what you pay is not credit. The credit information law covers loans, cards and similar credit from lenders: banks, credit card companies, financing companies, cooperatives and microfinance groups. Good habits outside that circle rarely leave a mark.'
            },
            {
               type: 'table',
               caption: 'Does it put you on the CIC record?',
               head: ['What you have', 'On the record?'],
               rows: [
                  ['Credit card, bank loan, financing or cooperative loan', 'Yes. These lenders must send your data'],
                  [
                     'Buy now, pay later plan',
                     'Only if the company behind it reports. See [GLoan, GGives and pay-later](/learn/does-gloan-ggives-affect-credit-score)'
                  ],
                  ['Savings, payroll or debit account', 'No. Money you keep in a bank is yours, so there is no debt to report'],
                  ['Electricity and water bills', 'Not yet, says a February 2026 study of the CIC database'],
                  [
                     'Postpaid mobile plan',
                     'It can count. The CIC said in January 2026 that data from the major telcos was already included. A February 2026 study says it mostly shows up when you fall behind, so do not rely on it alone'
                  ],
                  ['Loan from your employer', 'Generally no, says the CIC, when it is part of your pay package'],
                  ['Family utang, paluwagan, 5-6', 'No. There is no reporting lender']
               ]
            },
            {
               type: 'p',
               text: 'The list may grow. In August 2026 the CIC said it wants to add more data, and named utility companies as an example.'
            }
         ]
      },
      {
         heading: 'Could it be a mismatch instead?',
         blocks: [
            {
               type: 'p',
               text: 'Yes, if you have had a card or loan before. Then an empty result needs checking. Go through these first:'
            },
            {
               type: 'ul',
               items: [
                  '**The ID.** Use the same one you gave when you applied for the loan or card. Lista, the app that sells CIBI scores, gives the same advice.',
                  '**The name.** Look for a maiden name, a missing Jr., a second given name, or one wrong letter.',
                  '**The birthday.** Day and month swapped is enough to make you a different person.',
                  '**The timing.** Lenders have up to 30 days to send an update, so a loan from last week may not be there.',
                  '**The lender.** It may not have sent your data at all.'
               ]
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Message to send your lender',
               text: 'Hello. Do you submit my loan to the Credit Information Corporation? Which name, birthday and ID number did you use? When did you last send an update?'
            },
            {
               type: 'p',
               text: 'If the lender says yes and the loan is still missing, file a dispute. If you asked through Lista, its help page says to use the ready-made dispute email inside the app. You can also file with the CIC for free. Our guide on [fixing a credit record](/learn/fix-bad-credit-record-philippines) covers how.'
            }
         ]
      },
      {
         heading: 'How long until you have a score?',
         blocks: [
            {
               type: 'p',
               text: 'There are two clocks. The record can start about a month after your first loan. The score comes much later, because a bureau needs enough history to work with.'
            },
            {
               type: 'p',
               text: 'Lista’s help page says CIBI needs at least 24 months of credit data. It does not say if a short loan that has already closed keeps counting. An older CIC page, as reported by TaxCalculator.com.ph, also said no score can be made if your report shows no loan in the last two years. So your history has to be long enough, and recent enough. Another bureau can have a different rule. See [who makes each score and what counts as good](/learn/credit-score-philippines-explained).'
            },
            {
               type: 'table',
               caption: 'Made-up example: a ₱12,000 phone on a 6-month plan, from a lender that reports',
               head: ['Date', 'What your record may show'],
               rows: [
                  ['10 January 2027', 'Nothing yet. You sign the plan'],
                  ['Mid-February 2027', 'One active contract'],
                  ['July 2027', 'The same contract, closed and fully paid'],
                  ['After that', 'Only about 6 months of data. That may not be enough for a CIBI score until you add more history']
               ]
            },
            {
               type: 'p',
               text: 'A blank score with one clean, closed contract is already better than a blank page. A lender who opens your report can see that you finished what you started.'
            }
         ]
      },
      {
         heading: 'How do you start a record without getting into debt trouble?',
         blocks: [
            {
               type: 'p',
               text: 'Use credit for something that is already in your budget. A loan you take only to “make a score” costs you real interest for a number you may not see for two years.'
            },
            {
               type: 'ol',
               items: [
                  'Before you sign, ask: “Do you submit to the CIC?” If the lender cannot answer, the loan may do nothing for your record.',
                  'Take one, not three. The CIC says that applying for many cards or loans at once can hurt a score.',
                  'Set the due date a few days after sweldo, so late pay does not make you late.',
                  'Pay the full amount due, every time. One missed payment on your only loan becomes your whole history.',
                  'Keep the last receipt, then check your report about a month later.'
               ]
            },
            {
               type: 'p',
               text: 'Most new files start small. CIBI says personal loans and buy now, pay later plans made up 95.5% of the accounts of new borrowers in June 2026. For the longer plan, see [how to build credit with no credit history](/blogs/how-to-build-credit-with-no-credit-history).'
            }
         ]
      },
      {
         heading: 'What can you tell a lender while your record is empty?',
         blocks: [
            {
               type: 'p',
               text: 'Say it first, then hand over what you do have. An empty record can raise the bar. RCBC, for example, asks employed applicants for a personal loan to earn at least ₱15,000 a month if they have a credit history, and ₱25,000 if they have none, as of December 2026.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Words you can use',
               text: 'I have no credit record yet because this is my first loan. I have worked as a [job] since [month and year]. Here are three months of my income papers and the account my pay goes into. I can pay [amount] every [date].'
            },
            {
               type: 'p',
               text: 'No payslip? See [which income papers to use instead](/learn/proof-of-income-without-payslip).'
            }
         ]
      },
      {
         heading: 'Will a Moodeng loan fix a “No Match”?',
         blocks: [
            {
               type: 'p',
               text: 'Do not count on it. Moodeng Credit does not report to a credit bureau. It keeps its own [credit record](/credit-record) of how you repay. You can share it with a link, for example with a landlord or a new client. It is not a credit score, and each person decides how much weight to give it.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is having no credit record worse than having a bad one?',
         answer:
            'They are different problems. A bad record shows missed payments, and those can stay for up to three years after you settle the debt. An empty one gives a lender nothing to judge, and one well-paid loan starts to change that.'
      },
      {
         question: 'Does using GCash every day give me a credit score?',
         answer:
            'Cash-ins, transfers and bill payments are not loans, so they do not create a CIC record. A loan taken inside the app is a separate question.'
      },
      {
         question: 'Should I pay for a report if I have never borrowed?',
         answer:
            'Expect a “No Match”, so you can usually keep your money. It is worth paying if you lost an ID or fear that someone borrowed in your name. Then a blank result is good news.'
      },
      {
         question: 'Does “No Match” prove that I am not blacklisted?',
         answer:
            'Only that this database has nothing under the details you gave. A lender can still keep its own notes about an old account with them.'
      },
      {
         question: 'Can someone create a credit score for me for a fee?',
         answer:
            'No. A score is worked out from data that lenders send. Do not give your ID or a one-time code to anyone who offers to make or fix one.'
      }
   ],
   sources: [
      {
         label: 'Lista help page, CIBI questions (No Match, zero score, 24 months, Multiple Matches), read 25 December 2026',
         href: 'https://lista.com.ph/faq?appDefId=14c92d28-031e-7910-c9a8-a670011e062d&categoryId=d9286d3c-3655-49b5-8edb-ae8683fb2834'
      },
      {
         label: 'Credit Information Corporation, presentation by its president, 13 August 2026 (share of searches that find a record, plans for utility data)',
         href: 'https://microfinancecouncil.org/wp-content/uploads/2026/08/Breakout_CIC_Atty.-Ben-Baltazar.pdf'
      },
      {
         label: 'Republic Act No. 9510, Credit Information System Act (who must report, bank deposits, three-year limit)',
         href: 'https://lawphil.net/statutes/repacts/ra2008/ra_9510_2008.html'
      },
      {
         label: 'CIC Helpdesk, Submission of Data to the CIC (employee loans), modified 1 September 2026',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316019-submission-of-data-to-the-cic'
      },
      {
         label: 'CIC Helpdesk, About your CIC Credit Report (30-day updates, what moves a score), modified 1 September 2026',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316017-about-your-cic-credit-report'
      },
      {
         label: 'Boston Consulting Group, Activating the Philippine Credit Flywheel, February 2026 (utility and mobile plan data)',
         href: 'https://web-assets.bcg.com/de/50/447eb4124a8f8244d20523b0b1ea/activating-the-philippine-credit-flywheel-vf.pdf'
      },
      {
         label: 'BusinessWorld, 30 January 2026: CIC credit reports rise to 27M in 2025 (postpaid mobile data)',
         href: 'https://bworldonline.com/banking-finance/2026/01/30/727421/cic-credit-reports-rise-to-27m-in-2025-on-strong-demand-from-online-lenders/'
      },
      { label: 'CIBI, Philippine Consumer Credit Insights, June 2026', href: 'https://www.cibi.com.ph/resources/industry-insights' },
      {
         label: 'RCBC, personal loans (minimum pay with and without a credit history), read December 2026',
         href: 'https://www.rcbc.com/personal-loans'
      },
      {
         label: 'TaxCalculator.com.ph, credit report and credit score (report of an older CIC page on the two-year rule), updated 15 November 2026',
         href: 'https://taxcalculator.com.ph/loans/credit-report-and-credit-score'
      }
   ],
   related: [
      '/learn/how-to-get-cic-credit-report',
      '/learn/proof-of-income-without-payslip',
      '/blogs/how-to-build-credit-with-no-credit-history',
      '/learn/credit-score-philippines-explained',
      '/learn/does-gloan-ggives-affect-credit-score'
   ],
   image: '/landing/assets/credit-levels/earned-progress.png',
   imageAlt: 'Moodeng the hippo walks up small steps, past a card and a calendar with a check mark, toward an open door.'
});
