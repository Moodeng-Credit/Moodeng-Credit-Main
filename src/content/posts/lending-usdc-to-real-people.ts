import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'lending-usdc-to-real-people',
   kind: 'post',
   title: 'Peer-to-peer USDC lending: how it works and what can go wrong',
   seoTitle: 'P2P USDC Lending: How It Works and the Risks | Moodeng Credit',
   metaDescription:
      'Lend USDC to a real person and you can lose all of it. Follow one $15 loan from your wallet and back, see what can break, and ask a platform nine questions.',
   dek: 'Follow one $15 loan from a wallet abroad to a borrower in the Philippines and back, with every place it can break. Then nine questions for any platform.',
   category: 'For lenders',
   audience: 'Lenders',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 9,
   keywords: [
      'peer to peer lending with usdc',
      'lend usdc to real people',
      'stablecoin microloans',
      'lend money to people in the philippines',
      'risks of lending usdc'
   ],
   quickAnswer: [
      '**You can lose all of it.** A small personal loan has nothing pledged behind it. If the borrower does not pay, there is usually nothing to sell and nobody who has to cover your loss.',
      'You send USDC, a digital dollar, to one person. They change it into local money, use it, then buy USDC again to pay you back by an agreed date.',
      'USDC only carries the money. It is quick, and it is built to stay at one dollar. **It does nothing to make a person repay.**',
      'Before you fund anyone on any platform, ask the nine questions near the end of this page.'
   ],
   sections: [
      {
         heading: 'Can you lose the money you lend?',
         blocks: [
            {
               type: 'p',
               text: 'Yes, and not only in theory. The rule we give every lender is short: **Repayment is not guaranteed. Only fund an amount you can afford to lose.**'
            },
            {
               type: 'p',
               text: 'Others in this field say the same. The financial regulator in the United Kingdom calls loan-based crowdfunding a high-risk investment and says its national compensation scheme does not cover it. Kiva, a nonprofit site for small loans, tells its lenders they may not get the full amount back.'
            },
            {
               type: 'p',
               text: 'So put the question the other way round. If the whole amount were gone next month, would it change anything about your rent, your family or your sleep? If it would, the amount is too big.'
            }
         ]
      },
      {
         heading: 'What happens to your dollars, from your wallet and back?',
         blocks: [
            {
               type: 'p',
               text: 'Here is one loan on Moodeng Credit from start to finish. The borrower asks for $15 and agrees to pay back $16.50. Read the last column as closely as the middle one.'
            },
            {
               type: 'table',
               caption: 'One $15 loan, step by step',
               head: ['Step', 'What happens', 'What can go wrong'],
               rows: [
                  ['1. You choose', 'You read the request and decide to fund it.', 'You decide on too little information.'],
                  ['2. The USDC moves', '$15 goes from your wallet to the borrower.', 'A blockchain transfer cannot be called back.'],
                  [
                     '3. It becomes pesos',
                     'The borrower sells the USDC in a local app.',
                     'The app can be slow, charge a fee or hold the transfer.'
                  ],
                  [
                     '4. You wait',
                     'The money pays a bill or buys goods to sell. The due date comes closer.',
                     'Pay comes late, or a bigger bill arrives first.'
                  ],
                  [
                     '5. Repayment',
                     'The borrower buys USDC with pesos and pays the loan in the app.',
                     'They pay late, pay a part, or never pay.'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'Most of the risk sits in steps 4 and 5, and technology touches neither. Step 5 is also more work than people abroad expect. The borrower has to change pesos into dollars, pick the right network and finish the payment. You can see what that takes in our guide on [how a borrower repays](/how-to-repay).'
            }
         ]
      },
      {
         heading: 'Is this the same as earning yield on USDC in crypto?',
         blocks: [
            {
               type: 'p',
               text: 'No. The two share a coin and very little else.'
            },
            {
               type: 'p',
               text: 'In most automated crypto lending, nobody has to say who they are. The borrower locks up other coins as security, and the lender receives those coins if the loan is not repaid. A person who needs $15 for the electric bill has no pile of coins to lock up. That is the whole reason they are asking.'
            },
            {
               type: 'ul',
               items: [
                  '**No security.** You cannot take and sell anything.',
                  '**No pool.** One request, one borrower, one due date. If that person does not pay, the loss is yours and is not shared.',
                  '**A person.** Your money now depends on someone with a job, a payday and other bills.'
               ]
            },
            {
               type: 'p',
               text: 'We do not recommend any yield product here. The point is only that what you know about one kind of lending does not carry over to the other.'
            }
         ]
      },
      {
         heading: 'What does USDC fix, and what does it leave open?',
         blocks: [
            {
               type: 'p',
               text: 'It fixes the journey. Even $15 can cross a border without the network fee eating it. On Base, the network we use, a transfer costs under a cent and is done in less than a second, according to Base itself in December 2026. The apps at each end still set their own price and can charge their own fee.'
            },
            { type: 'p', text: 'It leaves these open:' },
            {
               type: 'ul',
               items: [
                  '**It is not a bank deposit.** Circle, the company behind USDC, says it has no deposit insurance.',
                  '**You may not get exactly one dollar.** Circle swaps USDC for dollars one to one, but only directly with exchanges, banks and other large institutions. You and the borrower buy and sell in apps, at the price the app shows.',
                  '**Mistakes stay made.** USDC sent to a wrong address may be gone for good.',
                  '**Circle can block an address** it links to illegal activity, and the USDC there can no longer be moved.'
               ]
            },
            {
               type: 'p',
               text: 'There is one more that lenders rarely think about. You count in dollars, but the borrower is paid in pesos. Say $16.50 costs ₱957 when a dollar is ₱58. If the dollar climbs to ₱60 before the due date, the same $16.50 costs ₱990. Your side did not move. Theirs did. On a loan of a few weeks the difference is small, but it always lands on the person with less room. More on the coin itself is in [what USDC is](/learn/what-is-usdc).'
            }
         ]
      },
      {
         heading: 'What can you see on the blockchain?',
         blocks: [
            {
               type: 'p',
               text: 'You can see that an amount moved from one address to another, and when. Anyone can, for any address, including yours.'
            },
            {
               type: 'p',
               text: 'You cannot see who owns the address, why they needed the money, whether they have a job, or whether they owe three other lenders. A clean transfer record proves that a payment happened. It says nothing about the next one. Everything human has to come from the platform, which is why the questions below matter more than the technology.'
            }
         ]
      },
      {
         heading: 'What are the ways to lend to someone in the Philippines from abroad?',
         blocks: [
            {
               type: 'p',
               text: 'There are three main routes. The need is real: in a 2025 national survey quoted by the central bank, 25% of adults had a loan to pay, and only 30% said their money or savings would last through difficult times.'
            },
            {
               type: 'table',
               caption: 'Three routes compared',
               head: ['Route', 'Who chooses and follows up', 'If it is not repaid'],
               rows: [
                  [
                     'A nonprofit lending site with loans in the Philippines, such as Kiva',
                     'You choose the loan. A local partner organisation lends and collects. Kiva lenders earn no interest.',
                     'You can lose some or all of it.'
                  ],
                  [
                     'A person-to-person platform',
                     'You choose the request. The platform keeps the record and sends the reminders.',
                     'You carry the loss on that loan.'
                  ],
                  [
                     'Straight to someone you know',
                     'You do everything, including asking for the money back.',
                     'You lose the money, and it can cost the friendship too.'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'Does the person work for you? Then read [what to do when a Filipino VA asks for an advance](/blogs/filipino-va-asks-for-salary-advance) first. A boss who is also the lender is in a different position. And if you would be happy never to see the money again, a gift is simpler for both of you.'
            }
         ]
      },
      {
         heading: 'What should you ask a platform before you fund anyone?',
         blocks: [
            {
               type: 'p',
               text: 'Copy this list. A platform worth using can answer each one in plain words, in writing. If one answer is missing, wait until you have it.'
            },
            {
               type: 'ol',
               items: [
                  'Who runs it, and how do I reach a person there?',
                  "Whose money is lent: mine, the platform's, or both?",
                  'Does the borrower have to prove who they are? What will I be able to see?',
                  'Do I choose each loan, or is my money spread for me?',
                  'What does the borrower pay in total, and is it shown to them before they accept?',
                  'What happens the day after a missed due date? Who contacts the borrower, and how?',
                  'What share of past loans was not repaid, over which months, and how do you count late ones?',
                  'What do I pay, and what does it cost to bring money in and take it out?',
                  'If the platform closes, who keeps the records and collects what is still owed?'
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Two answers that should end the conversation',
               text: 'A promise that you will always be paid back, and a promise of a fixed profit. Nobody can promise either on a loan with nothing behind it.'
            }
         ]
      },
      {
         heading: 'How does it work on Moodeng Credit?',
         blocks: [
            {
               type: 'p',
               text: "You pick each request yourself. There is no portfolio and nothing is shared out for you. You can look at the live request board before you fund anything, and see the borrower's repayment record before you decide."
            },
            {
               type: 'p',
               text: 'This page does not answer all nine questions for us. Send us the ones that are missing at support@moodeng.app, and wait for our answers before you fund anyone.'
            },
            {
               type: 'p',
               text: 'When you fund, the USDC goes straight from your wallet to the borrower. In the $15 example, the extra $1.50 is what the borrower agreed to pay on top, not money you can count on. "Expected back" on the screen means exactly that, an agreement. We do not guarantee it, we do not insure the loan, and we do not harass anyone to collect it.'
            },
            {
               type: 'p',
               text: 'The [page for lenders](/for-lenders) shows the screens. For the next step, read [how to judge a small loan request](/blogs/how-to-judge-a-small-loan-request). For the worst case, read [what happens when a borrower does not repay](/blogs/what-happens-when-a-borrower-does-not-repay).'
            },
            {
               type: 'p',
               text: 'Rules and taxes on lending depend on where you live, so check yours before you start. This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Do I need to live in the Philippines to lend?',
         answer:
            'It depends on the platform and on the law where you live, so check both before you send any money. On Moodeng Credit, a lender may be asked to verify their ID too.'
      },
      {
         question: 'Can I get my money back early?',
         answer:
            'Plan as if you cannot. The dollars have been changed into pesos and spent. If you may need the money before the due date, or soon after it, do not lend it.'
      },
      {
         question: 'What if the borrower sends the repayment on the wrong network?',
         answer:
            "It may not arrive, and it may not be recoverable. This is the borrower's problem to fix, but it can delay you. Our guide on [USDC sent on the wrong network](/learn/sent-usdc-wrong-network) explains when it can be traced."
      },
      {
         question: 'Is lending to a person a kind of charity?',
         answer:
            'No. The borrower owes the money and has agreed to a date. Some people lend because they like to help, and that is a fine reason, but treat the borrower as a customer who made a deal with you.'
      },
      {
         question: 'Does USDC change in value while the loan is out?',
         answer:
            'It is built to stay at one US dollar and is backed by cash and similar assets, says Circle. The price in an app can still differ a little, and if your own money is not in dollars, your exchange rate can move too.'
      }
   ],
   sources: [
      {
         label: 'Financial Conduct Authority (UK), Understanding crowdfunding, updated 10 July 2026',
         href: 'https://www.fca.org.uk/investsmart/understanding-crowdfunding'
      },
      { label: 'Kiva, Due diligence and the risks of lending, read December 2026', href: 'https://www.kiva.org/about/risk/overview' },
      { label: 'Kiva, How Kiva works, on interest and lending partners', href: 'https://www.kiva.org/about/how' },
      { label: 'Kiva, loans to borrowers in the Philippines', href: 'https://www.kiva.org/lend?country=PH' },
      { label: 'Circle, USDC: backing, redemption and who can use Circle Mint', href: 'https://www.circle.com/usdc' },
      {
         label: 'Circle, USDC Risk Factors: no deposit insurance, transfers that cannot be reversed, blocked addresses',
         href: 'https://www.circle.com/legal/usdc-risk-factors'
      },
      { label: 'Base documentation, on transfer speed and cost', href: 'https://docs.base.org/get-started/base' },
      { label: 'Ethereum.org, on how crypto lending uses collateral', href: 'https://ethereum.org/defi/' },
      {
         label: 'Bangko Sentral ng Pilipinas, National Strategy for Financial Education 2026-2032, with the 2025 Consumer Finance and Inclusion Survey',
         href: 'https://www.bsp.gov.ph/Inclusive%20Finance/NSFE/National%20Strategy%20for%20Financial%20Education%202026-2032.pdf'
      }
   ],
   related: [
      '/blogs/how-to-judge-a-small-loan-request',
      '/blogs/what-happens-when-a-borrower-does-not-repay',
      '/for-lenders',
      '/learn/what-is-usdc',
      '/blogs/what-is-a-peer-to-peer-loan-and-is-it-safe'
   ]
});
