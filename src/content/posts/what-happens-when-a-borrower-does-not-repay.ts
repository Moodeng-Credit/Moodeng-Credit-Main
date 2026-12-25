import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'what-happens-when-a-borrower-does-not-repay',
   kind: 'post',
   title: 'What happens when a borrower does not repay? Late, default and loss, explained for lenders',
   seoTitle: 'What Happens When a Borrower Does Not Repay | Moodeng Credit',
   metaDescription:
      'Late, default and loss are three different things. See what a lender can really do, what one unpaid $15 loan costs, and how to read a repayment rate.',
   dek: 'The honest version, written before you lend and not after. What late means, what default means, what one unpaid loan does to your total, and what you can still do.',
   category: 'For lenders',
   audience: 'Lenders',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 9,
   keywords: [
      'what happens when a p2p borrower defaults',
      'late payment vs default',
      'can you recover money from a p2p loan',
      'p2p lending losses',
      'how to read a repayment rate'
   ],
   quickAnswer: [
      'You may be paid late, paid in part, or never paid. **Repayment is not guaranteed. Only fund an amount you can afford to lose.**',
      '**Late is not the same as default.** Each platform draws the line in its own place, so ask where.',
      'For a small loan across a border, going to court will usually cost more than the loan. What protects you is how little you lent to each person.',
      'If you lend $15 and are due $16.50, it takes **at least ten** fully repaid loans to make up for **one** that is never repaid.'
   ],
   sections: [
      {
         heading: 'What happens first when a due date is missed?',
         blocks: [
            {
               type: 'p',
               text: 'At first, very little. The loan shows as late, the borrower gets reminders, and you wait. What a lender feels as silence is often somebody waiting for their own pay. These are the stages a loan can pass through.'
            },
            {
               type: 'table',
               caption: 'From due date to loss',
               head: ['Stage', 'What it means', 'What you can expect'],
               rows: [
                  ['Late', 'The date passed and money is still owed', 'It may come in full, in parts, or not yet'],
                  ['Default', 'So late that the platform no longer counts on it', 'Money can still come, but do not plan on it'],
                  ['Loss', 'You stop waiting and count it as gone', 'Write zero in your sheet. Anything later is a surprise']
               ]
            },
            {
               type: 'p',
               text: 'A loan can stop at any stage. Some end at the first one, a few days late and paid. The mistake is to treat the first stage as the last, or the last as if it were still the first.'
            }
         ]
      },
      {
         heading: 'When does a late loan become a default?',
         blocks: [
            {
               type: 'p',
               text: 'There is no single worldwide rule. Two examples show how far apart they can be.'
            },
            {
               type: 'ul',
               items: [
                  "In the UK regulator's rules for person-to-person platforms, a loan with no property behind it is in default once it is **more than 90 days** past its due date.",
                  'Kiva counts one of its direct US loans as defaulted when the borrower has paid less than was expected **six months** before.'
               ]
            },
            {
               type: 'p',
               text: 'Take a loan with one due date that is now 100 days late. Under the first rule it is a default. Under the second it is only late. The borrower and the money are the same in both cases, and the report you read is different. So before you compare two platforms, ask each one on what day a late loan becomes a default.'
            }
         ]
      },
      {
         heading: 'Why do people pay late?',
         blocks: [
            {
               type: 'p',
               text: 'Often because their own money came late. A client delays an invoice, a payday moves, a school fee and an electric bill land in the same week. Others have borrowed in several places. The Philippine central bank reports that a substantial minority of borrowers have trouble repaying, and that some take a new loan to pay an old one. And some people never meant to pay.'
            },
            {
               type: 'p',
               text: 'From abroad you usually cannot tell which one you have. The best clue is whether the person speaks up. Somebody who says "my client pays on Friday" before the date is in a different place from somebody who goes quiet.'
            },
            {
               type: 'p',
               text: 'There is useful evidence from the Philippines on what helps. Researchers worked with two small lenders there and tested text message reminders. The messages reliably improved repayment only when they carried the name of the loan officer, and only for clients that officer had served before. They did not do it for first-time borrowers. A person they know seems to count for more than a clever message.'
            }
         ]
      },
      {
         heading: 'What can a platform do, and what must nobody do?',
         blocks: [
            {
               type: 'p',
               text: 'A platform can remind, record and refuse. It can keep contacting the borrower, keep the result where future lenders will see it, and stop the person from borrowing again. Some also use collection agencies or go to court. Ask which of these yours does.'
            },
            {
               type: 'p',
               text: "On Moodeng Credit, a loan you fund can be paid late, be paid in part, stay open longer than planned, or default, and you can lose what you funded. Late payments and defaults show on the borrower's profile, where lenders see them. We do not insure the loan, promise repayment or harass the borrower. This page does not answer every question for us, such as on what day we count a late loan as a default. Ask us at support@moodeng.app before you fund."
            },
            {
               type: 'p',
               text: "If you have just lost money, you may wish somebody would push harder. Here is why we do not. In the Philippines, abuse by collectors is a real and painful problem. The rules there for lending and financing companies ban threats, insults, publishing the names of people who owe, and contacting people in the borrower's phone who did not guarantee the loan. That is a fair standard for anybody who lends."
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Do not collect on your own',
               text: "Do not look for the borrower on Facebook, write to their boss or relatives, or post their name. It can break the law, it can hurt somebody who had nothing to do with the loan, and it does not make anybody's pay arrive sooner."
            }
         ]
      },
      {
         heading: 'Can you take the borrower to court?',
         blocks: [
            {
               type: 'p',
               text: 'In theory a loan is a debt you can claim. In practice, not for this size. Filing in another country costs time, papers and fees, and somebody has to do it there. For a loan this small, you would probably spend more than you could win.'
            },
            {
               type: 'p',
               text: "Jail is not a tool either. The Philippine Constitution says no person shall be imprisoned for debt. Fraud is a separate matter, with its own proof. We explain the borrower's side in [can you go to jail for debt in the Philippines](/learn/makukulong-ba-sa-utang)."
            },
            { type: 'p', text: 'What is left for you is modest, and worth doing:' },
            {
               type: 'ul',
               items: [
                  'Check the loan in the app once a week, not every hour.',
                  'If a part payment comes, note the amount and the date.',
                  'Do not fund the same person again to "help them pay". That is a second loan to somebody who has not repaid the first.',
                  'Report anything that looks like fraud to the platform, with screenshots.',
                  'Never pay a stranger who offers to recover your coins. The FBI warns against paying for that service.'
               ]
            }
         ]
      },
      {
         heading: 'How much does one unpaid loan cost you?',
         blocks: [
            {
               type: 'p',
               text: 'More than it looks, because the extra on each loan is small and the loss is the whole loan. Take the example we use across this site. You lend $15 and the borrower agrees to pay back $16.50. If they pay, you have $1.50 more than you sent. If they never pay, you have $15 less. **It takes at least ten loans repaid in full to cover one that is not.**'
            },
            {
               type: 'p',
               text: 'Now say you send ten such loans, $150 in all, and some are never repaid.'
            },
            {
               type: 'table',
               caption: 'Ten loans of $15, an example and not a forecast',
               head: ['Never repaid', 'Comes back', 'Compared with the $150 you sent'],
               rows: [
                  ['1 of 10', '$148.50', '$1.50 less'],
                  ['2 of 10', '$132.00', '$18.00 less'],
                  ['3 of 10', '$115.50', '$34.50 less']
               ]
            },
            {
               type: 'p',
               text: 'Look at the first row again. Nine people out of ten kept their word, and you still ended with less than you sent. That is before what it cost you to buy the USDC or to change it back.'
            },
            {
               type: 'p',
               text: 'This is why the word "return" can mislead on small loans. The number on the screen is what happens if that one person pays. What you end up with depends on the ones who do not.'
            }
         ]
      },
      {
         heading: "How do you read a platform's repayment rate?",
         blocks: [
            {
               type: 'p',
               text: 'Slowly, and with four questions. CGAP, a group based at the World Bank that studies small loans, wrote a paper on this in 1999. It warns that a "98 percent recovery rate" can describe a healthy lender or one close to collapse, because each lender puts different things into the number.'
            },
            {
               type: 'ol',
               items: [
                  '**Which loans are counted?** All of them, or only the ones already finished?',
                  '**What counts as repaid?** Is a loan paid two months late in the same pile as one paid on the day?',
                  '**Which months?** A new group of loans can look very good, because few of them have had time to go wrong.',
                  "**Which kind of borrower?** Kiva's own page shows why. In December 2026 it gave 96.3% for all loans and 72.8% for direct loans in the US. One website, two very different risks."
               ]
            },
            {
               type: 'p',
               text: 'Short loans add a trap of their own. When you lend the same money again and again, you take the loss again each round. CGAP works out that a lender who collects 95% on three-month loans paid in instalments can lose around 40% of its average amount on loan in a year. So when you hear "95% repaid" on short loans, ask more questions.'
            },
            {
               type: 'p',
               text: 'In the UK, a platform that sets the price of its loans must publish, every year, the default rate it expected next to the one it got. Ask your platform for those two numbers, wherever it is.'
            }
         ]
      },
      {
         heading: 'What should you decide before your next loan?',
         blocks: [
            {
               type: 'p',
               text: 'Decide what would make you stop, while nothing is late. For example: "I started with $150. If I am down to $110, I stop and do not add money." Write it where you will see it. Without a limit, it is easy to lend more just to win back a loss.'
            },
            {
               type: 'p',
               text: 'Then go back to how you choose. Our guide on [judging a small loan request](/blogs/how-to-judge-a-small-loan-request) has a checklist and a tracking sheet. If you are still deciding whether to lend at all, [lending USDC to real people](/blogs/lending-usdc-to-real-people) covers every step where it can break, and the [lender page](/for-lenders) shows what you see on Moodeng Credit.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Does the platform cover my loss?',
         answer:
            'Usually not, so ask before you fund. Moodeng Credit does not. Some platforms elsewhere keep a reserve fund. In the UK they must warn lenders that it gives no right to be paid, so do not lean on it.'
      },
      {
         question: 'Can a loan still be repaid after a default?',
         answer:
            "Yes, sometimes. On Kiva's direct loans, for example, borrowers can still pay after a default, but Kiva no longer follows up. Count it as gone and be glad if you are wrong."
      },
      {
         question: 'What does a default do to the borrower?',
         answer:
            "On Moodeng Credit, late payments and defaults show on the profile that lenders look at before they fund. Elsewhere it varies. On Kiva's direct loans, for example, a borrower who defaults cannot get another Kiva loan."
      },
      {
         question: 'Should I ever lend again to someone who paid late?',
         answer:
            'Look at how late it was, whether they paid in full, and what they have done since. A few days late and then finished is a different story from weeks of silence.'
      },
      {
         question: 'Can I claim the loss on my taxes?',
         answer:
            'That depends on the country you pay tax in, and the rules for personal loans and for crypto can differ. Keep your records and ask a tax professional there.'
      }
   ],
   sources: [
      {
         label: 'Financial Conduct Authority (UK), Policy Statement PS19/14, definition of default, reserve funds and yearly outcomes statement for person-to-person platforms',
         href: 'https://www.fca.org.uk/publication/policy/ps19-14.pdf'
      },
      {
         label: 'FCA Handbook, Conduct of Business Sourcebook, section 18.12, December 2026 edition',
         href: 'https://api-handbook.fca.org.uk/files/sourcebook/COBS.pdf'
      },
      {
         label: 'Kiva, Direct loans: when a loan is defaulted, read December 2026',
         href: 'https://www.kiva.org/about/due-diligence/direct-loans'
      },
      { label: 'Kiva, Due diligence: repayment rates, read December 2026', href: 'https://www.kiva.org/about/risk/overview' },
      {
         label: 'CGAP, Measuring Microcredit Delinquency: Ratios Can Be Harmful to Your Health, Occasional Paper No. 3, 1999',
         href: 'https://www.cgap.org/sites/default/files/CGAP-Occasional-Paper-Measuring-Microcredit-Delinquency-Ratios-Can-Be-Harmful-to-Your-Health-Jun-1999.pdf'
      },
      {
         label: 'Karlan, Morten and Zinman, A Personal Touch: Text Messaging for Loan Repayment, NBER Working Paper 17952, 2012 (summary)',
         href: 'https://www.nber.org/papers/w17952'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, National Strategy for Financial Education 2026-2032, on borrowing and repayment difficulties',
         href: 'https://www.bsp.gov.ph/Inclusive%20Finance/NSFE/National%20Strategy%20for%20Financial%20Education%202026-2032.pdf'
      },
      {
         label: 'Philippine SEC Memorandum Circular No. 18, series of 2019: unfair debt collection practices (copy in the ADB law library)',
         href: 'https://lpr.adb.org/sites/default/files/2024-04/philippines-2019-mc-no-18.pdf'
      },
      { label: '1987 Philippine Constitution, Article III, Section 20', href: 'https://lawphil.net/consti/cons1987.html' },
      {
         label: 'FBI Internet Crime Complaint Center, notice on work-from-home scams, 4 June 2024, with its warning on paid recovery services',
         href: 'https://www.ic3.gov/PSA/2024/PSA240604'
      }
   ],
   related: [
      '/blogs/how-to-judge-a-small-loan-request',
      '/blogs/lending-usdc-to-real-people',
      '/for-lenders',
      '/learn/makukulong-ba-sa-utang'
   ]
});
