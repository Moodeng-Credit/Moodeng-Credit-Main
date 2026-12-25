import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'makukulong-ba-sa-utang',
   kind: 'lesson',
   title: 'Makukulong ba sa utang? What the law says about jail and unpaid loans',
   seoTitle: 'Makukulong Ba sa Utang? Jail and Unpaid Loans | Moodeng Credit',
   metaDescription:
      'No, you cannot be jailed just for unpaid debt in the Philippines. Learn the exceptions, how to check a warrant text, and what to do if you are sued.',
   dek: 'The short answer is no. Here are the exceptions people should know, how to check a scary text, and what a real court case for a small debt looks like.',
   category: 'Staying safe',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 8,
   keywords: [
      'makukulong ba sa utang',
      'can you go to jail for debt Philippines',
      'online loan warrant of arrest text',
      'estafa unpaid loan',
      'small claims online loan'
   ],
   quickAnswer: [
      '**No. Nobody goes to jail in the Philippines just for being unable to pay a debt.** The Constitution says so.',
      'A criminal case needs something more, such as lying to get the loan or paying with a check that bounces.',
      'A lender can still sue you for the money. For claims of up to ₱1,000,000 this is usually a small claims case, where lawyers do not appear for either side.',
      'In a small claims case, answer within **10 calendar days** and go to the hearing. Other papers from a court or a prosecutor state their own deadline. Ignoring them is the real danger.'
   ],
   sections: [
      {
         heading: 'What does the Constitution say about debt?',
         blocks: [
            { type: 'p', text: 'The rule is in the Bill of Rights, Article III, Section 20.' },
            {
               type: 'quote',
               text: 'No person shall be imprisoned for debt or non-payment of a poll tax.',
               cite: '1987 Constitution of the Philippines'
            },
            {
               type: 'p',
               text: 'So an unpaid online loan, credit card bill or utang to a neighbor is normally a **civil** matter. The lender can ask a court to make you pay. A court does not send you to jail because you have no money.'
            }
         ]
      },
      {
         heading: 'When can a loan become a criminal case?',
         blocks: [
            {
               type: 'p',
               text: 'When there was deceit or another act that is a crime by itself. The crime is what was done, and the unpaid balance alone is not enough.'
            },
            {
               type: 'table',
               caption: 'Unpaid debt compared with acts that can be crimes',
               head: ['Situation', 'Can it be criminal?', 'Why'],
               rows: [
                  [
                     'You borrowed honestly and lost your income',
                     'Ordinarily no',
                     'Failing to repay a loan is ordinarily a civil matter, the Supreme Court has said.'
                  ],
                  [
                     'You used a fake name or fake papers to get the loan',
                     'Yes, possibly estafa',
                     'The lender gave money because of a lie told before or when the loan was given.'
                  ],
                  [
                     'You issued a check that bounced',
                     'Yes, possibly BP 22',
                     'The Bouncing Checks Law punishes issuing it. Paying in full within 5 banking days of the notice matters a lot here.'
                  ],
                  [
                     'You moved or left your job without telling your credit card company',
                     'Possibly',
                     'The law can presume intent to defraud, but only if the balance was over ₱200,000 and at least 90 days past due when you left.'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'If any row except the first sounds like your case, talk to a lawyer before you reply to anyone.'
            }
         ]
      },
      {
         heading: 'Is that text about a warrant real?',
         blocks: [
            {
               type: 'p',
               text: 'Treat it as unproven until you check with the office it names. A collector cannot issue a warrant. Under the Constitution, only a judge can, after personally finding probable cause.'
            },
            { type: 'p', text: 'These are warning signs that a message is pressure and not a legal notice:' },
            {
               type: 'ul',
               items: [
                  'It says you will be arrested today unless you pay in the next hour.',
                  "It names no court or prosecutor's office, and gives no case number.",
                  'It asks you to pay a personal GCash or bank account to "cancel" a case.',
                  'It calls itself a subpoena or a warrant, but it comes from a collection agency or a law office.',
                  'It threatens your family or your employer.'
               ]
            },
            {
               type: 'steps',
               items: [
                  { title: 'Save the message', text: 'Keep the number, date and time in the screenshot.' },
                  {
                     title: 'Look for the office and the case number',
                     text: "Real papers come from a court or a prosecutor's office. If the message names neither, save it and do not panic, but open every paper that is delivered to your home."
                  },
                  {
                     title: 'Ask that office itself',
                     text: 'Find its contact details on your own, not from the message. Ask the staff if the case exists.'
                  },
                  { title: 'Act on the answer', text: 'If it is real, get legal help at once. If it is fake, report it.' }
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Some papers are real',
               text: "A complaint for estafa or a bounced check can start with a subpoena from a **prosecutor's office**, before any court case. It tells you the date to answer. If you do not answer, the prosecutor can decide using only the other side's papers. Check it the same day and call a lawyer or PAO."
            },
            {
               type: 'p',
               text: 'Threatening action that cannot legally be taken is on the SEC list of unfair collection practices. Our [OLA harassment guide](/learn/ola-harassment-what-to-do-where-to-report) shows where to report it.'
            }
         ]
      },
      {
         heading: 'What happens if the lender sues you?',
         blocks: [
            { type: 'p', text: 'For a small loan, expect a small claims case. It is quick, and court staff can help you with the forms.' },
            {
               type: 'steps',
               items: [
                  {
                     title: 'You get a summons',
                     text: "A sheriff or court officer normally brings it, with the lender's claim, its papers and a blank Response form. The court can also let the lender deliver it, so check with the court before you call it fake."
                  },
                  {
                     title: 'You answer within 10 calendar days',
                     text: 'Count from the day you receive it. This period cannot be extended. Attach your receipts, screenshots and loan terms, because the court may refuse proof you bring later.'
                  },
                  {
                     title: 'You go to the hearing',
                     text: 'You speak for yourself. Lawyers may not appear for either side, unless the lawyer is the one suing or being sued.'
                  },
                  {
                     title: 'The judge tries to settle it first',
                     text: 'This is a good time to offer instalments you can keep. A signed settlement becomes a court decision.'
                  },
                  {
                     title: 'The court decides',
                     text: 'If nobody settles, the decision comes within 24 hours after the hearing, and it cannot be appealed.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'If you lose and do not pay, the lender can ask the court to enforce the decision. That is about your money and property. It is still not a jail sentence for the debt.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Sued in a faraway court?',
               text: 'A lender with a branch in the city or town where you live or do business must file its small claims case there. Since mid-December 2026 this holds even if your contract names another place, as reported by the Daily Tribune. If this is your case, say so in your Response and ask the clerk of court.'
            }
         ]
      },
      {
         heading: 'Will debt show on your NBI clearance or stop you from travelling?',
         blocks: [
            {
               type: 'p',
               text: 'An unpaid loan is not a criminal record. The NBI says a "HIT" means your name is the same as, or close to, the name of someone with a pending case or record. You are usually asked to come back in 5 to 10 working days.'
            },
            {
               type: 'p',
               text: 'For travel, the Bureau of Immigration says a hold departure order needs a **criminal case** pending in a Regional Trial Court and an order from that court. A collector cannot place you on a list. If you are worried, you can pay the Bureau to check your record. Bring your passport.'
            }
         ]
      },
      {
         heading: 'Can they take your sweldo or your things?',
         blocks: [
            {
               type: 'p',
               text: 'Not on their own. For an unsecured loan, the lender needs a court order before your property can be taken to pay it. Taking your things by force can be a crime, even when you really owe the money. If you gave collateral, read that contract closely, because other rules apply.'
            },
            {
               type: 'p',
               text: "Pay has some protection. The Labor Code limits what an employer may deduct from wages. The Civil Code also protects a laborer's wages from being seized, with exceptions. A court decides who is covered, so do not count on it. If you signed a salary deduction for the loan, ask HR for a copy."
            }
         ]
      },
      {
         heading: 'Where can you get free legal help?',
         blocks: [
            { type: 'p', text: 'Two places to try. Go early, because 10 days pass quickly.' },
            {
               type: 'ul',
               items: [
                  '**Integrated Bar of the Philippines (IBP).** Its [contact page](https://www.ibp.ph/contacts) lists the National Center for Legal Aid at (02) 8631-3013, local 120, as of December 2026. Ask if you qualify for free help, and which chapter is near you.',
                  "**Public Attorney's Office (PAO).** By law it gives free legal help to people who cannot afford a lawyer, in criminal and civil cases. Ask the nearest office what proof of income to bring."
               ]
            },
            {
               type: 'p',
               text: 'Bring your ID, the loan terms, your receipts, every message and any court paper. Write the date you received each one.'
            },
            {
               type: 'p',
               text: 'If no case exists yet, the better use of this week is a payment plan. Start with [what to do when you cannot pay an online loan](/learn/cant-pay-online-loan-what-to-do). It has two messages you can copy. Check if the charges pass the [SEC interest cap](/learn/interest-cap-small-loans-philippines). If you owe more than one lender, decide [which debt to pay first](/learn/which-debt-to-pay-first).'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is it estafa if I cannot pay my online loan?',
         answer:
            'Not by itself. Estafa by deceit needs a lie that made the lender release the money, told before or at the time of the loan. Losing your job later is not that.'
      },
      {
         question: 'Can my parents or spouse be jailed for my loan?',
         answer: 'No, not for the debt. Whether a spouse or co-maker can be asked to pay is a separate civil question, so ask a lawyer.'
      },
      {
         question: 'Can the barangay have me arrested for utang?',
         answer:
            'No. The barangay helps people settle. If you sign a settlement there, it can become as binding as a court judgment after 10 days, so agree only to amounts you can pay.'
      },
      {
         question: 'What if I missed the 10 days to answer a small claims case?',
         answer:
            "Still go to the hearing and explain. If you neither answer nor appear, the court can decide using only the lender's papers."
      },
      {
         question: 'Does a debt disappear if I wait long enough?',
         answer:
            'Do not plan on it. A lender generally has 10 years to sue on a written contract, and a written demand or your own written admission can restart the count.'
      }
   ],
   sources: [
      { label: '1987 Constitution, Article III, Sections 2 and 20', href: 'https://lawphil.net/consti/cons1987.html' },
      {
         label: 'Supreme Court, Gabionza v. Court of Appeals, G.R. No. 161057 (2008): unpaid loans and estafa',
         href: 'https://lawphil.net/judjuris/juri2008/sep2008/gr_161057_2008.html'
      },
      { label: 'Rules of Court, Rule 112: subpoena from the prosecutor', href: 'https://lawphil.net/courts/rules/rc_110-127_crim.html' },
      { label: 'Batas Pambansa Blg. 22, Bouncing Checks Law', href: 'https://lawphil.net/statutes/bataspam/bp1979/bp_22_1979.html' },
      {
         label: 'Republic Act No. 11449: credit card and access device fraud',
         href: 'https://lawphil.net/statutes/repacts/ra2019/ra_11449_2019.html'
      },
      {
         label: "Supreme Court rules on small claims (A.M. No. 08-8-7-SC), the Court's booklet as copied on a law office site",
         href: 'https://palasanlaw.com/wp-content/uploads/2022/04/08-8-7-SC.pdf'
      },
      {
         label: 'Daily Tribune: Supreme Court requires lenders to file claims where the borrower is (December 2026)',
         href: 'https://tribune.net.ph/2026/12/03/sc-requires-banks-lenders-to-file-claims-in-borrowers-locality'
      },
      {
         label: 'SEC Memorandum Circular No. 18, series of 2019 (copy in the ADB law library)',
         href: 'https://lpr.adb.org/sites/default/files/2024-04/philippines-2019-mc-no-18.pdf'
      },
      { label: 'National Bureau of Investigation: NBI clearance and what a HIT means', href: 'https://nbi.gov.ph/nbi-clearance/' },
      { label: 'Bureau of Immigration: frequently asked questions on hold departure orders', href: 'https://immigration.gov.ph/faqs/' },
      { label: 'Civil Code: Articles 1144, 1155 and 1708', href: 'https://lawphil.net/statutes/repacts/ra1949/ra_386_1949.html' },
      { label: 'Labor Code: Article 113 on wage deductions', href: 'https://lawphil.net/statutes/presdecs/pd1974/pd_442_1974.html' },
      {
         label: "Republic Act No. 10951: taking a debtor's property by force (Article 287)",
         href: 'https://lawphil.net/statutes/repacts/ra2017/ra_10951_2017.html'
      },
      { label: 'Republic Act No. 7160: barangay settlement', href: 'https://lawphil.net/statutes/repacts/ra1991/ra_7160_1991.html' },
      { label: 'Integrated Bar of the Philippines: legal aid contact', href: 'https://www.ibp.ph/contacts' },
      {
         label: "Republic Act No. 9406: free help from the Public Attorney's Office",
         href: 'https://lawphil.net/statutes/repacts/ra2007/ra_9406_2007.html'
      }
   ],
   related: [
      '/learn/ola-harassment-what-to-do-where-to-report',
      '/learn/cant-pay-online-loan-what-to-do',
      '/learn/which-debt-to-pay-first',
      '/learn/fix-bad-credit-record-philippines',
      '/learn/interest-cap-small-loans-philippines'
   ]
});
