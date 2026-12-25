import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'delayed-salary-philippines-what-to-do',
   kind: 'guide',
   title: 'Delayed sahod: what to do when your employer pays late',
   seoTitle: 'Delayed Salary in the Philippines: What to Do | Moodeng Credit',
   metaDescription:
      'How late is too late under the Labor Code, two messages to send HR, a payday log to keep, and how to ask DOLE for help online, step by step.',
   dek: 'The 16-day rule, two messages you can send today, and the exact steps for asking DOLE for help if HR keeps saying "next week".',
   category: 'Money basics',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'delayed salary philippines what to do',
      'delayed sahod dole',
      'sweldo delayed ilang araw pwede',
      'how to file complaint dole delayed salary online',
      'sena request for assistance',
      'employer always late salary'
   ],
   quickAnswer: [
      'The Labor Code says wages must be paid at least every two weeks or twice a month, with **no more than 16 days** between paydays.',
      'On day one, ask payroll in writing for the exact release date, and start a log of every late payday.',
      'No clear date, or it keeps happening? File a **Request for Assistance** with DOLE at arms.dole.gov.ph or at the nearest DOLE office.',
      'It is unlawful for an employer to punish you for filing a complaint about your wages.'
   ],
   sections: [
      {
         heading: 'How many days late is too late?',
         blocks: [
            {
               type: 'p',
               text: 'Look at the gap between two paydays. Article 103 of the Labor Code allows paydays "at intervals not exceeding sixteen (16) days". So a pay date can move a little and still be inside the rule. Say your last sweldo came on 30 November:'
            },
            {
               type: 'table',
               caption: 'Example: last payday was 30 November',
               head: ['Next sweldo arrives', 'Gap', 'Inside the 16 days?'],
               rows: [
                  ['15 December', '15 days', 'Yes'],
                  ['16 December', '16 days', 'Yes, at the limit'],
                  ['18 December', '18 days', 'No']
               ]
            },
            {
               type: 'p',
               text: 'This is a plain reading of the law, and DOLE decides real cases. Your contract or handbook may also promise a fixed payday. If it does, point to that too.'
            },
            {
               type: 'p',
               text: 'The law has one exception. If a disaster or something else beyond the control of the employer stops the payment, they must pay right after it ends, and never less than once a month. Is "our client has not paid us yet" such a reason? DOLE would have to decide, so ask for it in writing.'
            }
         ]
      },
      {
         heading: 'What should you do on the first late day?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Ask your teammates',
                     text: 'If only you were not paid, it may be a wrong account number or a missed time record. That can be fixed fast.'
                  },
                  { title: 'Check the account', text: 'Look at the real balance, not only the text alerts.' },
                  {
                     title: 'Write to payroll and copy HR',
                     text: 'Use the message below. A call is fine too, but follow it with a message so there is a record.'
                  },
                  { title: 'Start a payday log', text: 'One line for each payday, from today.' }
               ]
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Message 1 to copy: the first late day',
               text: 'Hi [name], good day. My salary for [1 to 15 December] has not arrived in my account as of today, [date, time]. May I ask for the exact date it will be released, and the reason for the delay? I have bills due on [date], so a clear date will help me a lot. Thank you.'
            }
         ]
      },
      {
         heading: 'What proof should you keep?',
         blocks: [
            {
               type: 'p',
               text: 'Keep it on your own phone or email, not only on the work laptop. You can lose access to company systems overnight.'
            },
            {
               type: 'ul',
               items: [
                  'Your contract or job offer, and any page that names the payday.',
                  'Payslips and time records for the unpaid days.',
                  'The bank or e-wallet history that shows when each sweldo landed.',
                  'Every message where the company gives a date or a reason.'
               ]
            },
            {
               type: 'table',
               caption: 'Example: a payday log',
               head: ['Pay period', 'Due', 'Received', 'Still owed'],
               rows: [
                  ['1 to 15 November', '15 November', '20 November', '₱0'],
                  ['16 to 30 November', '30 November', '4 December, half only', '₱5,500'],
                  ['1 to 15 December', '15 December', 'Not yet', '₱11,000']
               ]
            },
            {
               type: 'p',
               text: 'It shows the total, ₱16,500 here, and that the delay is a pattern.'
            }
         ]
      },
      {
         heading: 'What if the new date passes and there is still no pay?',
         blocks: [
            {
               type: 'p',
               text: 'Write once more, with the amount, the law and a deadline. Stay polite. This message may be read by a DOLE officer one day.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Message 2 to copy: the second time',
               text: 'Dear [name], this is about my unpaid salary of ₱16,500 for [16 November to 15 December]. HR told me it would be released on [date], but I have not received it. Article 103 of the Labor Code sets a limit of 16 days between paydays. I ask that the full amount be released by [date], or that you send me a written schedule by then. I want to settle this inside the company. If we cannot, I will ask DOLE for assistance. Thank you.'
            },
            {
               type: 'p',
               text: 'Keep reporting for work while you do this, unless you get advice to stop. Days you do not show up can become a second problem that the company uses against you.'
            }
         ]
      },
      {
         heading: 'How do you ask DOLE for help?',
         blocks: [
            {
               type: 'p',
               text: 'Through the Single Entry Approach, called SEnA. A trained officer sits both sides down to agree on payment before it becomes a case. The steps and day counts below are from the 2025 rules, as of December 2026. Lawyers are not encouraged to join.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'File the request',
                     text: 'Go to [arms.dole.gov.ph](https://arms.dole.gov.ph/), tap Submit Request and choose Individual Worker. If many of you were not paid, choose Group of Workers and file together. You can also walk in at the DOLE, NCMB or NLRC office nearest your home.'
                  },
                  {
                     title: 'Save the reference number',
                     text: 'You need it to track the request on the same site.'
                  },
                  {
                     title: 'Answer the interview',
                     text: 'An officer checks the facts with you. Have your log and the total ready.'
                  },
                  {
                     title: 'Go to the first conference',
                     text: 'It should happen within 10 days after an officer gets your request. It can be online. Recording is not allowed.'
                  },
                  {
                     title: 'Talk it out',
                     text: 'The talks can run for 30 calendar days from the first conference where both sides show up. Both sides can agree to add up to 15 more.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'If there is no deal, or the company skips two conferences in a row, you can ask the officer to refer the case to the DOLE or NLRC office that can decide it.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'The hotline number is new',
               text: 'DOLE replaced hotline 1349 with **1530** on 3 November 2026. It is open day and night. As of December 2026 we could confirm only PLDT lines, so use the website if your call does not connect.'
            }
         ]
      },
      {
         heading: 'What if the company offers to pay in parts?',
         blocks: [
            {
               type: 'p',
               text: 'You can say yes. Ask for the deal to be written in front of the DOLE officer, with each amount and each date. An agreement made there is final and binding. If the company breaks it, tell the same officer, who can send the case on to be enforced.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Do not sign "fully paid" early',
               text: 'Under the DOLE rules, the waiver and quitclaim should be issued only after the company has done everything it promised. If someone hands you one with the first installment, do not sign it yet.'
            }
         ]
      },
      {
         heading: 'How do you get through the days with no sweldo?',
         blocks: [
            {
               type: 'p',
               text: 'Pay for food, fare to work and electricity first. Message your landlord and lenders before the due date, not after, and give them the release date from HR. If you have several debts, this will help you choose [which one to pay first](/learn/which-debt-to-pay-first).'
            },
            {
               type: 'p',
               text: 'Before you borrow, compare the total each lender wants back, in pesos. [This checklist](/learn/what-to-check-before-you-take-a-loan) shows where to find it. Moodeng Credit is one option, with small loans for [the gap before payday](/payday-gap). Not everyone is approved. You pick the date you pay back, and the loan is still due then even if your sweldo is late again, so message us before that date. If you do not trust the date from HR, do not build a loan on it.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'How far back can I claim unpaid salary?',
         answer:
            'Three years from the day each amount became due. This is in the Labor Code article on money claims, number 291 in older copies and 306 in newer ones.'
      },
      {
         question: 'I already resigned. Is this still the right page?',
         answer:
            'Partly. Unpaid salary after you leave becomes part of your final pay, which has its own 30-day rule. Read [when final pay is due and what goes into it](/learn/final-pay-back-pay-philippines).'
      },
      {
         question: 'I am hired through an agency. Who answers for my late pay?',
         answer:
            'Name both in your request. The DOLE rules say both are invited to the talks. If the agency does not pay, the Labor Code also makes the company you serve answer for your wages for the work you did there.'
      },
      {
         question: 'Does this work for freelancers and VAs?',
         answer:
            'These wage rules are for employees. If you send invoices to a client, start with [what to do when a client does not pay](/learn/client-not-paying-freelancer-philippines).'
      },
      {
         question: 'Can my employer pay me in vouchers or store credit for now?',
         answer: 'No. The Labor Code does not allow wages to be paid in vouchers, coupons or tokens, even if the employee asks for it.'
      }
   ],
   sources: [
      {
         label: 'Labor Code of the Philippines, Articles 102, 103, 106, 118 and 291 (Lawphil)',
         href: 'https://lawphil.net/statutes/presdecs/pd1974/pd_442_1974.html'
      },
      {
         label: 'DOLE Department Order No. 249, series of 2025, Single Entry Approach rules (copy hosted by a law firm)',
         href: 'https://www.alburolaw.com/wp-content/uploads/2025/09/020725-DO-249-25-Revised-Implementing-Rules-and-Regulations-Strengthening-Conciliation-Mediation-as-a-Voluntary-Mode-of-Dispute-Settlement-for-All-Labor-Disputes.pdf'
      },
      { label: 'DOLE ARMS, online Request for Assistance and hotline 1530', href: 'https://arms.dole.gov.ph/' },
      {
         label: 'Republic Act No. 10396, conciliation before labor cases (Lawphil)',
         href: 'https://lawphil.net/statutes/repacts/ra2013/ra_10396_2013.html'
      },
      {
         label: 'BusinessMirror, 3 November 2026, hotline 1530 replaces 1349',
         href: 'https://businessmirror.com.ph/2026/11/03/dole-launches-24-7-labor-hotline-1530-replaces-1349/'
      },
      {
         label: 'Philippine Star, 3 November 2026, who can reach hotline 1530',
         href: 'https://www.philstar.com/headlines/2026/11/03/2567596/dole-opens-1530-hotline-workers-labor-concerns'
      }
   ],
   related: [
      '/learn/final-pay-back-pay-philippines',
      '/learn/what-to-check-before-you-take-a-loan',
      '/learn/which-debt-to-pay-first',
      '/learn/emergency-fund-small-income',
      '/learn/client-not-paying-freelancer-philippines'
   ]
});
