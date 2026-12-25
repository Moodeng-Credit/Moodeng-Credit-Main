import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'credit-score-philippines-explained',
   kind: 'lesson',
   title: 'Credit score in the Philippines, explained',
   seoTitle: 'Credit Score in the Philippines, Explained | Moodeng Credit',
   metaDescription:
      'There is no single national credit score. Learn who makes each score, what counts as good on the CIBI scale, what goes into it, and how to see your own.',
   dek: 'One country, one registry, several scores. This page shows who makes which number, so you know what yours means and what it does not.',
   category: 'Your credit record',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'credit score philippines',
      'what is a good credit score philippines',
      'credit score range philippines',
      'cibi credit score',
      'how to check credit score philippines'
   ],
   quickAnswer: [
      'The Philippines has **no single national credit score**. Private credit bureaus each make their own from the loan data that lenders report.',
      'The CIBI score sold in the Lista app runs from **300 to 850**, and Lista calls 650 to 749 good.',
      'Always read a score together with the name of the bureau. The same number means different things on different scales.',
      'A good score helps, but each lender still decides by its own rules.'
   ],
   sections: [
      {
         heading: 'Who makes your credit score?',
         blocks: [
            {
               type: 'p',
               text: 'A credit bureau does. The Credit Information Corporation (CIC) is the registry that collects the data, and accredited bureaus use it to make reports and scores. TransUnion says its score uses data from banks and other partners. People mix up four different things, so here they are side by side.'
            },
            {
               type: 'table',
               caption: 'Four things people call a credit score',
               head: ['Name', 'What it is', 'Who uses it'],
               rows: [
                  ['CIC data', 'The registry of loans and payments, created by Republic Act 9510', 'Lenders, bureaus and you'],
                  ['Bureau score', 'A number made by a company such as CIBI or TransUnion', 'Lenders that buy it'],
                  ['App score', 'A number inside one app, such as GScore in GCash', 'That app and its partners'],
                  ['Lender’s own rating', 'A bank’s private check of your application', 'Only that bank']
               ]
            },
            {
               type: 'p',
               text: 'The registry is wider than many people expect. The head of the CIC told BusinessWorld in January 2026 that data on postpaid mobile plans from the major telcos was already included, and that the agency wanted electricity and water bills next. If you use GCash loans, see [whether GLoan and GGives affect your credit score](/learn/does-gloan-ggives-affect-credit-score).'
            }
         ]
      },
      {
         heading: 'What is a good credit score in the Philippines?',
         blocks: [
            {
               type: 'p',
               text: 'It depends on whose score it is. No law sets a passing mark, and lenders rarely publish theirs.'
            },
            {
               type: 'table',
               caption: 'Score ranges by bureau, as of December 2026',
               head: ['Score', 'Range', 'What counts as good'],
               rows: [
                  ['CIBI, through Lista', '300 to 850', '650 to 749 is good, according to Lista'],
                  ['TransUnion Philippines', '300 to 950, on its own page in May 2026', 'No cut-off found. It also gives a letter from A to J, and A is the best'],
                  ['CIC', 'None. The CIC says scores come from the bureaus', 'Does not apply']
               ]
            },
            {
               type: 'p',
               text: 'Look at what this does to one number. A 700 on a scale of 300 to 850 sits about 73% of the way up. On a scale of 300 to 950, the same 700 sits about 62% of the way up. Neither figure is a grade. It only shows why “I have a 700” tells you little until you add the bureau’s name.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Be careful with copied charts',
               text: 'Many pages show bands such as poor, fair and excellent without saying which bureau they belong to, and the bands do not agree with each other. Use the range printed on your own report.'
            }
         ]
      },
      {
         heading: 'What goes into the score?',
         blocks: [
            {
               type: 'p',
               text: 'Lista lists five criteria for the CIBI score. The exact weights are not public, so ignore anyone who sells you a secret formula.'
            },
            {
               type: 'table',
               head: ['Criterion', 'In plain words', 'What you control'],
               rows: [
                  ['Payment history', 'Did you pay on time?', 'Pay at least the minimum before each due date'],
                  ['Amount owed', 'How much of your limit do you use?', 'Keep card balances low'],
                  ['Length of history', 'How long have your accounts been open?', 'Keep an old account in good order'],
                  ['Types of credit', 'Cards, loans, instalments', 'Nothing to force. Do not borrow just for variety'],
                  ['New credit', 'How often do you apply?', 'Space out your applications']
               ]
            },
            {
               type: 'p',
               text: 'On the amount owed, Lista suggests using less than 30% of your card limit. With a ₱15,000 limit, that means keeping the balance under ₱4,500. Treat it as a guide, because no law or lender we found makes it a fixed rule.'
            }
         ]
      },
      {
         heading: 'Is a credit report the same as a credit score?',
         blocks: [
            {
               type: 'p',
               text: 'No. The report is the list: your loans, your cards, what you owe and how you paid. The score is one number worked out from that list.'
            },
            {
               type: 'p',
               text: 'The report matters more to you, because it is the part you can check and correct. You cannot argue with a number, but you can prove that a loan was paid. Learn the codes in [how to read your credit report](/learn/how-to-read-your-credit-report). If a line is wrong or an old debt is still open, go to [how to fix a bad credit record](/learn/fix-bad-credit-record-philippines).'
            }
         ]
      },
      {
         heading: 'Why is your score zero or missing?',
         blocks: [
            {
               type: 'p',
               text: 'Usually because there is not enough data yet. Lista says the CIC must hold two years or more of your loan data before CIBI can work out a score. If you have never had a card or a loan, expect “No Match” or a zero.'
            },
            {
               type: 'p',
               text: 'Zero does not mean you are a bad payer. It can also happen when your name or ID details do not match what a lender sent, or when a lender’s data has not reached the CIC. The next steps for each case are in [no credit score or no match](/learn/no-credit-score-no-match-cibi).'
            }
         ]
      },
      {
         heading: 'How do you check your credit score?',
         blocks: [
            {
               type: 'p',
               text: 'You request it in an app, pay a fee, and pass an ID check. The routes, the prices we saw in December 2026 and the ID you need are in [how to get your CIC credit report](/learn/how-to-get-cic-credit-report).'
            },
            {
               type: 'p',
               text: 'Under RA 9510 you may always see your own record, and the fee must be reasonable. Lista’s help page says its credit score is still in beta, and that scores and reports can contain mistakes. Check every line before you trust the number.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'When is it worth paying?',
               text: 'Before a big application such as a car or housing loan, after a rejection, or when you think someone used your name. You do not need a new report every month.'
            }
         ]
      },
      {
         heading: 'Is a good score enough to get a loan?',
         blocks: [
            {
               type: 'p',
               text: 'No. Metrobank tells readers that it also matters what you earn, what your household spends and what you already owe. A person with a high score and no spare income can be turned down. A person with no score but clear papers may still be accepted. If you were refused, [here is how to ask why](/learn/why-was-my-loan-denied).'
            },
            { type: 'p', text: 'What helps on every scale is simple, and slow:' },
            {
               type: 'ul',
               items: [
                  'Pay on or before the due date, every time. Put the reminder on payday.',
                  'Borrow only what the next sweldo can cover.',
                  'Keep receipts and certificates of full payment.',
                  'Check your report once a year and fix mistakes early.'
               ]
            },
            {
               type: 'p',
               text: 'Moodeng Credit, which publishes this page, keeps a record of its own. Every loan you pay back builds your [Moodeng credit record](/credit-record), which you can share with a link. It is not a credit score, and Moodeng does not report to a credit bureau.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is 700 a good credit score in the Philippines?',
         answer:
            'On the CIBI score, yes: it falls inside the 650 to 749 band that Lista calls good. On another bureau’s scale it may mean something else, and a lender can still say no.'
      },
      {
         question: 'Does checking my own score lower it?',
         answer:
            'We found no Philippine source that says it does. The “new credit” part of a score is about applying for loans and cards, which is different from reading your own report.'
      },
      {
         question: 'Can I have two different scores at the same time?',
         answer: 'Yes. Each bureau has its own scale and its own method, so two scores for the same person can differ.'
      },
      {
         question: 'How fast can I raise my score?',
         answer:
            'Nobody can promise a date. It changes as lenders send new data and as your good history gets longer. Be careful with anyone who sells a quick jump.'
      },
      {
         question: 'Does an unpaid utang to a friend affect my score?',
         answer:
            'A private debt to a friend is not something a bank or lending company reports. It can still end up in court, and a court judgment on a debt counts as negative credit information under RA 9510.'
      }
   ],
   sources: [
      {
         label: 'Republic Act 9510, Credit Information System Act (LawPhil copy)',
         href: 'https://lawphil.net/statutes/repacts/ra2008/ra_9510_2008.html'
      },
      { label: 'Lista: questions on CIBI and TransUnion reports', href: 'https://www.lista.com.ph/faq?appDefId=14c92d28-031e-7910-c9a8-a670011e062d&categoryId=d9286d3c-3655-49b5-8edb-ae8683fb2834' },
      { label: 'Lista: how to improve a low credit score', href: 'https://www.lista.com.ph/post/how-to-improve-your-low-credit-score' },
      { label: 'CIBI: products', href: 'https://www.cibi.com.ph/products' },
      {
         label: 'TransUnion Philippines and Lista: consumer credit report access (16 September 2024)',
         href: 'https://newsroom.transunion.ph/transunion-philippines-and-lista-partner-to-offer-easier-consumer-credit-report-access/'
      },
      {
         label: 'TransUnion Philippines: credit score factors, with the 300 to 950 range (archived copy, 11 May 2026)',
         href: 'https://web.archive.org/web/20260511204738/https://www.transunion.ph/credit-learning-center/credit-score-factors'
      },
      {
         label: 'CIC Helpdesk: submission of data, on the registry and the bureaus',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316019-submission-of-data-to-the-cic'
      },
      {
         label: 'CIC Helpdesk: getting your credit report with credit score',
         href: 'https://creditinfoph.freshdesk.com/support/solutions/articles/33000316018-getting-your-credit-report-with-credit-score'
      },
      {
         label: 'BusinessWorld, 30 January 2026: CIC credit reports rise to 27M in 2025',
         href: 'https://bworldonline.com/banking-finance/2026/01/30/727421/cic-credit-reports-rise-to-27m-in-2025-on-strong-demand-from-online-lenders/'
      },
      {
         label: 'GCash: GLoan product page, on GScore',
         href: 'https://gcash.com/services/gloan'
      },
      {
         label: 'Metrobank: how loan applications are assessed',
         href: 'https://earnest.metrobank.com.ph/topics/tag/manage/how-loan-applications-are-assessed'
      }
   ],
   related: [
      '/learn/how-to-get-cic-credit-report',
      '/learn/how-to-read-your-credit-report',
      '/learn/no-credit-score-no-match-cibi',
      '/learn/does-gloan-ggives-affect-credit-score',
      '/blogs/how-to-build-credit-with-no-credit-history'
   ],
   image: '/landing/assets/credit-levels/earned-progress.png',
   imageAlt: 'Moodeng the hippo walks up purple steps, past a card and a calendar with a check mark, to an open door'
});
