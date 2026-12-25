import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'first-savings-account-what-to-check',
   kind: 'lesson',
   title: 'Your first savings account: what to check before you open one',
   seoTitle: 'First Savings Account Philippines: Checklist | Moodeng Credit',
   metaDescription:
      'Check four things before you open a savings account or digital bank in the Philippines: PDIC cover, fees, real interest in pesos, and what ID you need.',
   dek: 'Four checks that take about ten minutes, for a bank branch or a digital bank. No rankings and no “best bank” list.',
   category: 'Money basics',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   image: '/hippos/hippo-wallet.png',
   imageAlt: 'Moodeng the hippo holding a purple coin purse',
   keywords: [
      'how to open first savings account philippines',
      'safe ba ang digital bank',
      'pdic insured digital bank',
      'savings account no maintaining balance',
      'digital bank vs e-wallet',
      'basic deposit account'
   ],
   quickAnswer: [
      '**Is it a bank?** Look for its name in the PDIC list of insured banks. Deposits are covered up to **₱1 million per depositor, per bank**, as of December 2026.',
      '**What does it cost to keep?** Ask for the maintaining balance and the fee if you fall below it. On small savings, one fee can be bigger than a year of interest.',
      '**Can you get your money out?** Test a small deposit and a small withdrawal in the first week.',
      'Starting small? Ask for a **basic deposit account**. By central bank rules it opens with ₱100 or less and has no maintaining balance.'
   ],
   sections: [
      {
         heading: 'Is it a bank, a digital bank or an e-wallet?',
         blocks: [
            {
               type: 'p',
               text: 'This matters most, because deposit insurance covers deposits in **banks**. An app can look like a bank and still be something else.'
            },
            {
               type: 'table',
               head: ['Type', 'What it is', 'PDIC deposit insurance'],
               rows: [
                  ['Bank with branches', 'Takes deposits. You can walk in.', 'Yes'],
                  ['Digital bank', 'A licensed bank that works through an app.', 'Yes'],
                  [
                     'E-wallet balance',
                     'E-money for paying and sending. Central bank rules say it is not a deposit and earns no interest.',
                     'No'
                  ],
                  [
                     'Cooperative savings',
                     'Savings with a co-op you are a member of. A cooperative **bank** is different and is covered.',
                     'No'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'Some e-wallet apps also offer a savings account inside the app. That part may be a real deposit, held by a bank. Find the bank’s name in the terms, then check it in the next step.'
            },
            {
               type: 'p',
               text: 'E-wallets are still useful for daily payments. Keep spending money there, and savings where they are insured.'
            }
         ]
      },
      {
         heading: 'How do you check that a bank is PDIC insured?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Open the PDIC site yourself',
                     text: 'Type **pdic.gov.ph** into your browser. Do not use a link that someone sent you.'
                  },
                  {
                     title: 'Find the directory of insured banks',
                     text: 'PDIC keeps separate lists for big commercial banks, thrift banks, rural and cooperative banks, and digital banks. It updates them every quarter.'
                  },
                  {
                     title: 'Match the full name',
                     text: 'Compare the exact company name in the app’s terms with the name on the list. One changed word can mean a different company.'
                  },
                  {
                     title: 'Look for the PDIC sign',
                     text: 'Banks must show the PDIC decal at the branch and on their website and app. A picture is easy to copy, so the list is the real check.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'The ₱1 million limit started on 15 March 2025. It counts **all your own accounts in one bank together**, so two accounts in the same bank do not double it. Your share in joint accounts is counted separately, up to the same limit. You pay nothing for this cover. The bank does.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Keep your address updated',
               text: 'If a bank closes, PDIC says depositors with ₱500,000 or less do not need to file a claim, as long as they owe that bank nothing and their address in its records is complete. Others must file within two years from the day PDIC takes over the bank. (PDIC guide, checked December 2026.)'
            }
         ]
      },
      {
         heading: 'What does the account cost to keep?',
         blocks: [
            {
               type: 'p',
               text: 'Ask these questions before you sign, and write down the answers. If the staff or the app cannot answer clearly, wait.'
            },
            {
               type: 'table',
               caption: 'Five questions to ask any bank',
               head: ['Ask', 'Why it matters'],
               rows: [
                  ['What is the maintaining balance?', 'It is money you must leave untouched.'],
                  ['What is the fee if I fall below it, and after how long?', 'This is what eats small savings.'],
                  ['What do transfers and withdrawals cost?', 'Two transfers every payday add up.'],
                  ['Is there a fee for the card?', 'You may not need one at the start.'],
                  ['What happens if I do not use it for a long time?', 'Some accounts become dormant and can be charged.']
               ]
            },
            {
               type: 'p',
               text: '“No maintaining balance” means you can drop to a few pesos with no penalty. It does not always mean every service is free, so still ask about transfers and the card.'
            }
         ]
      },
      {
         heading: 'What does “4% per year” mean in pesos?',
         blocks: [
            {
               type: 'p',
               text: 'Take ₱5,000 saved for a whole year at 4% per year, as an example. The interest is ₱200. The bank takes out a 20% tax on interest (as of December 2026), which is ₱40. You keep **₱160, or about ₱13 a month**. The tax is on the interest, not on your ₱5,000.'
            },
            {
               type: 'p',
               text: 'Now say a bank charges ₱300 when you fall below the maintaining balance. That made-up fee, paid once, wipes out almost two years of interest. So for a small first account, **low fees matter more than a high rate**.'
            },
            {
               type: 'p',
               text: 'If an ad shows a very high rate, read the small print for three things: how long the rate lasts, the highest balance that earns it, and what you must do each month to keep it.'
            }
         ]
      },
      {
         heading: 'Which account is best for a very small start?',
         blocks: [
            {
               type: 'p',
               text: 'Ask for a **basic deposit account**. The Bangko Sentral ng Pilipinas (BSP) made it for people opening a first account. Banks that offer it follow these rules, as of December 2026:'
            },
            {
               type: 'ul',
               items: [
                  'You can open it with ₱100 or less.',
                  'There is no maintaining balance.',
                  'There is no dormancy charge.',
                  'The balance can go up to ₱50,000. Above that, the bank may refuse the deposit or move you to a regular account.',
                  'You can have only one in each bank.'
               ]
            },
            {
               type: 'p',
               text: 'Two honest limits. Banks are encouraged to offer it but are not forced to, and they may charge a reasonable fee for an ATM card. The BSP Consumer Corner page has a list of banks that offer it.'
            }
         ]
      },
      {
         heading: 'What do you need to open one?',
         blocks: [
            {
               type: 'p',
               text: 'A valid ID, your mobile number and a few details about your work are the usual start. **Your National ID should be enough proof of who you are.** In April 2025 the BSP reminded all banks to accept it in every form, including the paper and digital versions, without asking for another ID.'
            },
            {
               type: 'p',
               text: 'No ID yet? For a basic deposit account, the BSP says a bank may accept other papers, such as a barangay certificate or a letter from your employer. Call the branch first and ask which papers it takes.'
            },
            {
               type: 'steps',
               items: [
                  { title: 'Day 1', text: 'Open the account and save the terms or take screenshots of the fee page.' },
                  { title: 'Day 2', text: 'Put in a small amount, for example ₱200. Check that it shows.' },
                  { title: 'Day 5', text: 'Take ₱100 out, or send it to your e-wallet. Note the time and the fee.' },
                  {
                     title: 'Next payday',
                     text: 'Move your savings in the first hour, before you spend. Even ₱100 counts. Set up an automatic transfer if the app has one.'
                  }
               ]
            }
         ]
      },
      {
         heading: 'Where will the savings come from? A quick needs and wants test',
         blocks: [
            {
               type: 'p',
               text: 'An account does not save for you, so pick one thing to cut or shrink. Ask three questions about each expense: What happens if I skip it this payday? Is there a cheaper version? Does it help me earn?'
            },
            {
               type: 'table',
               head: ['Expense', 'The need part', 'The part you can move to savings'],
               rows: [
                  ['Mobile data', 'Enough for work and family', 'The bigger promo you do not finish'],
                  ['Padala to parents', 'The amount you agreed on', 'The extra you cannot really spare'],
                  ['Milk tea and delivery', 'A small treat you planned', 'The third one this week']
               ]
            },
            {
               type: 'p',
               text: 'Keep one small want in the plan, so you can stick to it. For how much to aim for, see [an emergency fund on a small income](/learn/emergency-fund-small-income). If saving alone is hard, a [paluwagan with people you trust](/learn/paluwagan-guide) can push you, but it is not insured.'
            },
            {
               type: 'p',
               text: 'Last step: protect the account. Use a different password from your email, and never read out a one-time code. Our page on [OTP and phishing scams](/learn/otp-sim-phishing-scams) shows the tricks to expect. This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Is my money safe in a digital bank?',
         answer:
            'A digital bank licensed by the BSP must be a PDIC member, the same as a bank with branches, so deposits have the same ₱1 million cover. That helps you if the bank closes. It does not cover money lost to a scammer who got your code.'
      },
      {
         question: 'What happens to my money if a bank closes?',
         answer:
            'PDIC pays insured deposits up to the limit and announces the schedule in a notice to depositors. Keep your account number, passbook or statements, and an ID.'
      },
      {
         question: 'Can I use my payroll account as my savings account?',
         answer:
            'You can, but money you see every day is easy to spend. A second account with no ATM card in your wallet makes it harder to touch. Also ask what fees apply to the payroll account if you leave the job.'
      },
      {
         question: 'How many accounts should I have?',
         answer:
            'Two is plenty at the start: one for spending and one for savings. More accounts mean more fees and maintaining balances to watch.'
      }
   ],
   sources: [
      { label: 'PDIC, New Maximum Deposit Insurance Coverage', href: 'https://www.pdic.gov.ph/mdic' },
      {
         label: 'PDIC, Q&A on the New Maximum Deposit Insurance Coverage (what is and is not covered, member banks)',
         href: 'https://www.pdic.gov.ph/files/ccd/Q&A%20on%20the%20New%20MDIC.pdf'
      },
      {
         label: 'PDIC, Filing Deposit Insurance Claims: A Guide for Depositors (2025)',
         href: 'https://www.pdic.gov.ph/files/ENG%20PDIC%20Brochure%202%20-%20Filing%20Deposit%20Insurance%20Claims%20Final%20P1M%20DIS%20approved%20June%2011_compressed.pdf'
      },
      {
         label: 'PDIC, Citizen’s Charter 2026 (joint accounts)',
         href: 'https://www.pdic.gov.ph/files/PDIC_Citizens_Charter_LatestEdition_compressed.pdf'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, Circular No. 1166, s. 2023 (e-money is not a deposit)',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2023/1166.pdf'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, Memorandum No. M-2022-003, FAQs on basic deposit accounts',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2022/M-2022-003.pdf'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, Consumer Corner (list of banks offering basic deposit accounts)',
         href: 'https://www.bsp.gov.ph/SitePages/ConsumerCorner/ConsumerCorner.aspx'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, Memorandum No. M-2025-012 on accepting the National ID',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2025/M-2025-012.pdf'
      },
      {
         label: 'Republic Act No. 12214, Capital Markets Efficiency Promotion Act (20% final tax on interest)',
         href: 'https://lawphil.net/statutes/repacts/ra2025/ra_12214_2025.html'
      }
   ],
   related: [
      '/learn/emergency-fund-small-income',
      '/learn/paluwagan-guide',
      '/learn/budget-sweldo-15th-30th',
      '/learn/otp-sim-phishing-scams',
      '/learn/which-debt-to-pay-first'
   ]
});
