import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'how-to-judge-a-small-loan-request',
   kind: 'post',
   title: 'How to judge a small loan request from someone you have never met',
   seoTitle: 'How to Judge a Loan Request From a Stranger | Moodeng Credit',
   metaDescription:
      'A calm way to read a small loan request online: what to read first, two sample requests side by side, red flags, a checklist and a tracking sheet to copy.',
   dek: 'Read the record first, the date second, the amount third and the story last. Here is why, with two sample requests and a checklist you can copy.',
   category: 'For lenders',
   audience: 'Lenders',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 9,
   keywords: [
      'how to judge a loan request',
      'should I lend money to a stranger online',
      'how to choose loans on a p2p platform',
      'red flags when someone asks for a loan online',
      'how to evaluate a borrower p2p'
   ],
   quickAnswer: [
      'Set your total before you open the list. **Repayment is not guaranteed. Only fund an amount you can afford to lose.**',
      'Read in this order: **past repayments, due date, amount, reason**. The story comes last because it is the easiest part to make up.',
      'Keep each loan small. If one person does not pay, a small loan costs you little and a big one costs you a lot.',
      'If you are unsure, skip it. You owe nobody a reason, and there is no prize for deciding fast.'
   ],
   sections: [
      {
         heading: 'What should you decide before you read a single request?',
         blocks: [
            {
               type: 'p',
               text: 'Two numbers, while you are calm. Requests are written by people who need money, and good ones make you want to say yes. A limit you set yesterday protects you from that.'
            },
            {
               type: 'ul',
               items: [
                  '**Your total.** The amount that could disappear completely without hurting you. Leave it alone until the first loans have ended.',
                  '**Your most for one person.** Small enough that one unpaid loan is annoying and nothing more.'
               ]
            },
            {
               type: 'p',
               text: 'Say your total is $60. Put it all in one loan, and one person who does not pay costs you $60. Put it in four loans of $15 to four people, and the same event costs you $15. The four people can still all fail, so this does not make lending safe. It only stops one bad choice from deciding everything.'
            }
         ]
      },
      {
         heading: 'What should you read first in a loan request?',
         blocks: [
            {
               type: 'p',
               text: 'Start with the parts that are hardest to make up. It is easy to do the opposite, because the story is what pulls you in.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'The record',
                     text: 'How many loans were repaid? How many late, and is anything still open or never paid? A person who has done this three times on time has shown you something. A person with no record has shown you nothing yet, good or bad. Give the unknown a smaller amount.'
                  },
                  {
                     title: 'The due date',
                     text: 'Money comes back when money comes in. Many workers in the Philippines are paid on the 15th and the 30th. A due date two or three days after payday leaves room for a late transfer. A due date the day before payday is a plan with a hole in it. You only know the payday if the platform shows it or the borrower wrote it in the reason. If you cannot see it, treat it as unknown.'
                  },
                  {
                     title: 'The amount',
                     text: 'Does it fit the reason, and does it look small next to one payday? If you are not shown any income, you cannot answer that. Then the only protection you have is a small amount.'
                  },
                  {
                     title: 'The reason',
                     text: 'Read it last. Look for something specific that agrees with the date and the amount. "Electric bill, due Friday, I am paid on the 15th" can be checked against a calendar. "Personal needs" cannot.'
                  }
               ]
            }
         ]
      },
      {
         heading: 'Does a good story mean a good borrower?',
         blocks: [
            {
               type: 'p',
               text: 'One well-known study suggests not. It looked at personal loan requests on Prosper, a lending site in the United States. The more a borrower wrote about what kind of person they were, the more funding they got, and the less likely they were to pay it back. People who described themselves as successful also got funded more, but that description had no link to who repaid.'
            },
            {
               type: 'p',
               text: 'Be careful with that finding. It comes from another country and a different kind of loan, and it is an average over many people. A few descriptions did match how people paid. It does not tell you that the person in front of you is lying. Plenty of honest people explain themselves at length because they are nervous.'
            },
            {
               type: 'p',
               text: 'What you can take from it is a habit. Before you fund, cover the story with your hand and look at what is left. If the record, the date and the amount would not convince you alone, the story is doing work it should not do. The same goes for a name, a photo or the quality of the English. None of them tells you when payday is.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'When a request really moves you',
               text: 'Decide which one you are doing, lending or giving. If you want to help whatever happens, send what you would be glad to give and expect nothing. Mixing the two is how lenders end up angry at people they wanted to help.'
            }
         ]
      },
      {
         heading: 'What does "verified" tell you, and what does it not?',
         blocks: [
            {
               type: 'p',
               text: 'It tells you that one thing was checked, on one day. Ask each platform what its badges mean. As a general guide:'
            },
            {
               type: 'table',
               caption: 'Reading the usual badges',
               head: ['You see', 'It means', 'It does not mean'],
               rows: [
                  ['ID verified', 'The platform checked an ID for this person', 'That they can or will pay'],
                  ['Income checked', 'They showed proof of pay at that time', 'That they still have the job today'],
                  ['Loans repaid', 'They paid before', 'That they will pay this one'],
                  ['No loans yet', 'Nothing is known', 'That something is wrong']
               ]
            },
            {
               type: 'p',
               text: 'There is a gap that no badge fills. A platform sees what happened on that platform. The borrower may also owe a bank, a loan app, or a cousin, and you will not see it.'
            }
         ]
      },
      {
         heading: 'How do two requests compare side by side?',
         blocks: [
            {
               type: 'p',
               text: 'Both of these are made up. Each asks for $15 and agrees to pay back $16.50. Both people are paid on the 15th and the 30th.'
            },
            {
               type: 'table',
               caption: 'Two invented requests',
               head: ['Compare', 'Request A', 'Request B'],
               rows: [
                  [
                     'Reason',
                     '"Electric bill due on the 8th. My client pays me on the 15th."',
                     '"Urgent please. I am an honest person and I always pay."'
                  ],
                  ['Due date', 'The 18th', 'The 14th'],
                  ['Record', '3 repaid on time, none open', '1 repaid late, 1 still open'],
                  ['What you know', 'What it is for and where the money will come from', 'That it is urgent']
               ]
            },
            {
               type: 'p',
               text: 'A gives you something to reason with. The due date is three days after the pay, and the past matches the plan. B is due one day **before** pay arrives, on top of a loan that is still open. That is two problems before you reach the words.'
            },
            {
               type: 'p',
               text: 'B may be the kinder and more careful person of the two. You cannot know, and that is the point. You are choosing between two plans, and only one of them works on paper. Even A can fail, because a client can pay late in any month.'
            }
         ]
      },
      {
         heading: 'Which red flags mean stop?',
         blocks: [
            {
               type: 'p',
               text: 'A weak request deserves a skip. These deserve a report to the platform.'
            },
            {
               type: 'ul',
               items: [
                  'They ask you to leave the platform and send money to a wallet, a bank account or a gift card.',
                  'They ask you to pay something first, for example to "unlock" a transfer.',
                  'They send a link and ask you to connect your wallet or type a code.',
                  'They offer to pay back far more than the terms on the screen.',
                  'The story changes when you read it twice, or the same words appear under another name.',
                  'It turns into romance, or into advice on how to invest your coins.'
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'A coin payment is hard to undo',
               text: 'The US Federal Trade Commission warns that crypto payments usually cannot be reversed and do not carry the legal protection a card gives you. If you send USDC outside the platform, the platform has no loan on record, sends no reminder and cannot help you.'
            }
         ]
      },
      {
         heading: 'What checklist can you copy?',
         blocks: [
            { type: 'p', text: 'Paste this into your notes. Fund only when you can tick every line.' },
            {
               type: 'ul',
               items: [
                  'If this is never repaid, I am fine.',
                  'It is inside my limit for one person and inside my total.',
                  'I opened the record, including late and unpaid loans.',
                  'Nothing else is open, or I know what is and I accept it.',
                  'The due date falls after a payday, with a few days to spare.',
                  'The reason, the amount and the date agree with each other.',
                  'I would fund it without the sad part, and without the photo.',
                  'I am not in a hurry, and nobody is hurrying me.'
               ]
            },
            {
               type: 'p',
               text: 'Then write down what you did. Memory keeps the loans that went well and loses the others, so a simple sheet tells you more than your feelings will.'
            },
            {
               type: 'table',
               caption: 'Tracking sheet, with sample entries',
               head: ['Sent', 'Agreed back', 'Due', 'What happened'],
               rows: [
                  ['$15', '$16.50', '18 January', 'Paid on 17 January'],
                  ['$15', '$16.50', '2 February', 'Paid on 9 February, late'],
                  ['$15', '$16.50', '4 February', 'Not paid. Loss so far: $15']
               ]
            },
            {
               type: 'p',
               text: 'Judge yourself after about ten finished loans, not after one. One repaid loan proves very little, and so does one that failed.'
            }
         ]
      },
      {
         heading: 'What do you see on Moodeng Credit?',
         blocks: [
            {
               type: 'p',
               text: 'You see the request, the reason the borrower chose to share, and whether the ID is verified. The profile also shows the Credit Level, what is still owed, earlier loans, late payments and defaults. You do not see ID documents or contact details, and you do not need them. "Expected back" is what the borrower agreed to repay, and we do not guarantee it.'
            },
            {
               type: 'p',
               text: "You can [look at how the board works for lenders](/for-lenders) before you fund anything. If the idea is new to you, start with [how lending USDC to a person works](/blogs/lending-usdc-to-real-people). Before your first loan, read [what happens when a borrower does not repay](/blogs/what-happens-when-a-borrower-does-not-repay). To see the borrower's side of a tight month, read [petsa de peligro, the days before payday](/learn/petsa-de-peligro-short-on-cash-before-payday)."
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'How much should I lend to one person?',
         answer:
            'An amount you would not chase. If losing it would make you write angry messages, it is too much. With a first-time borrower, stay at the low end.'
      },
      {
         question: 'Is a first-time borrower too risky?',
         answer:
            'They are unknown, which is different from bad. Everybody with a good record was once a first-time borrower. If you fund one, keep the amount small and spread your other loans.'
      },
      {
         question: 'Should I message the borrower to ask more?',
         answer:
            'Only through the platform, if it offers that. Never move to private chat and never ask for ID photos, passwords or codes. If the request does not give you enough to decide, skip it.'
      },
      {
         question: 'Is one late payment in the past a reason to say no?',
         answer:
            'Not always. Look at what came after. Late once and then on time several times is a better sign than a perfect record of one loan. Late every time is a pattern.'
      },
      {
         question: 'What if somebody else funds a request while I am thinking?',
         answer:
            'Let it go. There will be other requests. A platform or a person who tells you to hurry is working for their own interest, not yours.'
      }
   ],
   sources: [
      {
         label: 'Herzenstein, Sonenshein and Dholakia, Tell Me a Good Story and I May Lend You Money, Journal of Marketing Research, 2011 (full paper, copy at the Russell Sage Foundation)',
         href: 'https://www.russellsage.org/sites/default/files/u137/jmr-M-s138-s149-online.pdf'
      },
      {
         label: 'US Federal Trade Commission, What To Know About Cryptocurrency and Scams',
         href: 'https://consumer.ftc.gov/articles/what-know-about-cryptocurrency-scams'
      }
   ],
   related: [
      '/blogs/lending-usdc-to-real-people',
      '/blogs/what-happens-when-a-borrower-does-not-repay',
      '/for-lenders',
      '/blogs/what-is-a-peer-to-peer-loan-and-is-it-safe'
   ]
});
