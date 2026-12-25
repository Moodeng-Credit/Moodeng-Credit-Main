import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'budget-sweldo-15th-30th',
   kind: 'lesson',
   title: 'How to budget your sweldo when you are paid on the 15th and 30th',
   seoTitle: 'How to Budget Your Sweldo, 15th and 30th Payday | Moodeng Credit',
   metaDescription:
      'Give each payday its own bills, even out the two halves, and get one daily number for food and fare. With a full ₱20,000 example you can copy.',
   dek: 'Two paydays, two lists of bills, one daily number. Here is the method with every peso shown, so you can put your own amounts in.',
   category: 'Money basics',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'how to budget sweldo 15th and 30th',
      'paano mag budget ng sweldo kinsenas katapusan',
      'semi monthly salary budget philippines',
      'paano pagkasyahin ang sweldo',
      'budget 20,000 salary philippines'
   ],
   image: '/landing/assets/life/use-bills.jpg',
   imageAlt: 'Hands holding two paper bills over a kitchen table, with a calculator and some peso notes',
   quickAnswer: [
      'Give each payday its **own list of bills**. The 15th pays what is due from the 16th to the 30th. The 30th pays what is due from the 1st to the 15th.',
      'Even out the two halves. If both paydays bring the same amount, subtract the smaller list from the bigger one, divide by two, and set that much aside on the lighter payday.',
      'Divide what is left by the days until the next payday. That is your **daily number** for food and fare.'
   ],
   sections: [
      {
         heading: 'Why does the sweldo run out before the next payday?',
         blocks: [
            {
               type: 'p',
               text: 'Often it is timing. Your pay comes in two halves, but your bills do not split evenly. One payday carries the rent and the electric bill. The other one feels rich, so you spend more, and the heavy half starts with nothing extra in it.'
            },
            {
               type: 'p',
               text: 'A budget that only says "₱20,000 a month" hides this. In a 2025 survey reported by the Bangko Sentral ng Pilipinas (BSP), 86% of adults said they have a personal budget, but only 43% were satisfied with their finances. The same report says budgeting alone is not enough when income is low or bills are high. That is true. What you can fix, starting this payday, is the timing.'
            }
         ]
      },
      {
         heading: 'Which bills should the 15th pay, and which the 30th?',
         blocks: [
            {
               type: 'p',
               text: 'Go by the due date. Write down everything that repeats each month, then pin each bill to the payday that comes just before it is due. In this example, one person rents a room and takes home ₱20,000 a month, ₱10,000 each payday.'
            },
            {
               type: 'table',
               caption: 'Example: every monthly bill, pinned to a payday',
               head: ['Bill', 'Due', 'Paid by', 'Amount'],
               rows: [
                  ['Rent', '5th', '30th', '₱4,500'],
                  ['Electricity', '10th', '30th', '₱1,400'],
                  ['Water', '12th', '30th', '₱300'],
                  ['Internet share', '20th', '15th', '₱900'],
                  ['Phone installment', '25th', '15th', '₱1,200'],
                  ['Padala to parents', 'Any day', '15th', '₱2,000'],
                  ['Load', 'Any day', '15th', '₱300']
               ]
            },
            {
               type: 'p',
               text: 'The 15th pays **₱4,400**. The 30th pays **₱6,200**. Together that is ₱10,600 a month.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Put the "any day" bills on the lighter payday',
               text: 'Padala and load have no fixed date, so they are the easiest to move. For electricity, write down the highest of your last three bills, so a hot month does not break the plan.'
            }
         ]
      },
      {
         heading: 'How do you even out the two halves?',
         blocks: [
            {
               type: 'p',
               text: 'Move half of the difference. It takes four lines of arithmetic. The example also saves ₱200 each payday as ipon.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Add the ipon to each list',
                     text: 'The 15th becomes ₱4,400 + ₱200 = ₱4,600. The 30th becomes ₱6,200 + ₱200 = ₱6,400.'
                  },
                  { title: 'Find the difference', text: '₱6,400 - ₱4,600 = ₱1,800.' },
                  { title: 'Divide it by two', text: '₱1,800 ÷ 2 = ₱900.' },
                  {
                     title: 'Set it aside on the lighter payday',
                     text: 'Every 15th, move ₱900 into a separate pocket or account named **Rent**. On the 30th, the rent is already partly paid.'
                  }
               ]
            },
            {
               type: 'table',
               caption: 'The finished plan. Copy the first column and fill in your own amounts',
               head: ['Line', '15th', '30th'],
               rows: [
                  ['Take-home pay', '₱10,000', '₱10,000'],
                  ['Bills for this half', '- ₱4,400', '- ₱6,200'],
                  ['Ipon', '- ₱200', '- ₱200'],
                  ['Rent pocket', '- ₱900 (put in)', '+ ₱900 (take out)'],
                  ['Left for food and fare', '**₱4,500**', '**₱4,500**'],
                  ['Days to cover, in a month with a 31st', '15', '16'],
                  ['Daily number', '**₱300**', '**₱281**']
               ]
            },
            {
               type: 'p',
               text: 'Without the ₱900 move, the same person would have ₱360 a day after the 15th and only ₱225 a day after the 30th. Start the plan on your lighter payday, because that is when the extra money is there to move.'
            }
         ]
      },
      {
         heading: 'What is a daily number, and how do you use it?',
         blocks: [
            {
               type: 'p',
               text: 'It is what you can spend each day on food, fare and small things until the next sweldo. Count the days from this payday up to the day before the next one. From the 15th to the 29th is 15 days. From the 30th to the 14th is 15 days, or 16 when the month has a 31st. For employees, 16 days is also the longest gap the Labor Code allows between twice-a-month paydays.'
            },
            {
               type: 'p',
               text: 'If you spend ₱350 today on a ₱300 number, tomorrow is ₱250. Check once, five days in. After five days at ₱300, you should still have ₱3,000 of the ₱4,500. If you have ₱2,500, your new number is ₱2,500 ÷ 10 = ₱250, and you found out while there was still time.'
            }
         ]
      },
      {
         heading: 'What if your two paydays are not the same amount?',
         blocks: [
            {
               type: 'p',
               text: 'Use the same rule: after bills and ipon, both halves should have the **same amount left**. Pay can differ because contributions or a company loan are deducted on one cutoff only, or because night differential and overtime change.'
            },
            {
               type: 'p',
               text: 'Say the 15th brings ₱9,000 and the 30th brings ₱11,000. After the lists above, the 15th has ₱4,400 left and the 30th has ₱4,600. The 30th has ₱200 more left, so keep ₱100 of it for the next 15th. Each half then has ₱4,500.'
            },
            {
               type: 'p',
               text: 'If your pay moves every cutoff, plan on the **smallest** of your last four payslips. When a bigger one arrives, treat the difference as extra: some for next month’s bills, some for ipon.'
            }
         ]
      },
      {
         heading: 'Where do school costs, birthdays and Pasko go?',
         blocks: [
            {
               type: 'p',
               text: 'Into every payday, in small pieces. You have 24 paydays a year. Add up the costs that come once or twice a year and divide by 24. If school supplies are ₱2,400, birthdays ₱1,600 and Pasko ₱2,000, that is ₱6,000 a year, or ₱250 each payday.'
            },
            {
               type: 'p',
               text: 'In our example, ₱250 would bring the ₱4,500 down to ₱4,250, or ₱283 a day after the 15th. If that is too tight, let the 13th month pay cover this list first, before anything new. Not sure you will get one? See [who gets 13th month pay and how it is computed](/blogs/13th-month-pay-resigned-prorated-freelancer).'
            }
         ]
      },
      {
         heading: 'What if the sweldo still does not fit?',
         blocks: [
            {
               type: 'p',
               text: 'Then the plan has done its job: it shows you the real gap in pesos. If you need ₱330 a day and the number says ₱300, you are short ₱450 for each 15 days. Work on that amount, in this order.'
            },
            {
               type: 'ol',
               items: [
                  '**Move a due date.** Ask the landlord or the company for a date right after your payday. If they agree, get the new date in writing.',
                  '**Cut one bill that repeats.** Taking ₱450 off a monthly bill closes half of this gap every month.',
                  '**Add income** before you add debt: an extra shift, a sideline, something you can sell.',
                  '**Borrow last.** A loan fills this payday and makes the next one smaller, by the amount plus its cost. If you are short right now, read [how to get to payday and what each way of borrowing costs](/learn/petsa-de-peligro-short-on-cash-before-payday).'
               ]
            },
            {
               type: 'p',
               text: 'When the plan holds for two or three paydays, turn the ₱200 ipon into a real cushion. [How to start an emergency fund on a small income](/learn/emergency-fund-small-income) gives the first targets. If your pay has no fixed date at all, use the [budget for irregular income](/learn/irregular-income-budget-freelancer) instead.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Should rent come out of the 15th or the 30th?',
         answer:
            'If it is due from the 1st to the 15th, pay it from the 30th. But save for it from both paydays, so one half does not carry it alone.'
      },
      {
         question: 'Does the 50-30-20 rule work on a small sweldo?',
         answer:
            'Often it does not. In this example the bills alone take 53% of the pay, before any food. Use your own amounts and keep only the idea: bills, then ipon, then spending.'
      },
      {
         question: 'Should I pay bills first or save first?',
         answer:
            'Do both on payday, before any spending. Pay or set aside the bills, then move the ipon, even if it is ₱50. What is left is safe to spend.'
      },
      {
         question: 'How do I budget if I am paid every week?',
         answer:
            'Divide each monthly bill by four and set that part aside every week. In a month with five paydays, the fifth one has no bills on it, so use it for ipon or yearly costs.'
      },
      {
         question: 'Where should I keep the money I set aside?',
         answer:
            'Anywhere that is not your spending money: a second account, a savings pocket, or an envelope. [What to check in a first savings account](/learn/first-savings-account-what-to-check) can help you pick.'
      }
   ],
   sources: [
      {
         label: 'Bangko Sentral ng Pilipinas, National Strategy for Financial Education 2026-2032 (2025 Consumer Finance and Inclusion Survey figures)',
         href: 'https://www.bsp.gov.ph/Inclusive%20Finance/NSFE/National%20Strategy%20for%20Financial%20Education%202026-2032.pdf'
      },
      {
         label: 'Labor Code of the Philippines, Presidential Decree No. 442, Article 103 (time of payment)',
         href: 'https://lawphil.net/statutes/presdecs/pd1974/pd_442_1974.html'
      }
   ],
   related: [
      '/learn/petsa-de-peligro-short-on-cash-before-payday',
      '/learn/emergency-fund-small-income',
      '/learn/irregular-income-budget-freelancer',
      '/learn/which-debt-to-pay-first',
      '/learn/first-savings-account-what-to-check'
   ]
});
