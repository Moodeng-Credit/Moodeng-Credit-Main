import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'sss-philhealth-pagibig-for-freelancers',
   kind: 'post',
   title: 'SSS, PhilHealth and Pag-IBIG for freelancers: how much and how to pay',
   seoTitle: 'SSS, PhilHealth, Pag-IBIG for Freelancers | Moodeng Credit',
   metaDescription:
      'What a freelancer pays each month for SSS, PhilHealth and Pag-IBIG at three incomes, with payment steps, deadlines and what a missed month really costs.',
   dek: 'No HR does this for you now. Here are the monthly amounts at three incomes, the payment steps, and what each missed month costs you.',
   category: 'Work and pay',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 9,
   keywords: [
      'SSS self-employed how much 2026',
      'SSS voluntary contribution freelancer',
      'PhilHealth freelancer contribution',
      'Pag-IBIG voluntary member',
      'paano magbayad ng SSS voluntary'
   ],
   quickAnswer: [
      'At **₱15,000 a month**, expect about ₱3,230 to ₱3,430 for all three: ₱2,280 SSS, ₱750 PhilHealth and ₱200 or ₱400 Pag-IBIG.',
      'If you earn from clients and have no employer, SSS treats you as **self-employed**. “Voluntary” is for people who stopped earning.',
      'You cannot go back and pay a missed SSS month. A missed PhilHealth month stays as a debt.',
      'PhilHealth for 2026 is due by **31 December 2026**, with a grace period without interest until 31 January 2027.'
   ],
   sections: [
      {
         heading: 'How much will you pay each month?',
         blocks: [
            {
               type: 'p',
               text: 'Roughly 21% to 24% of what you earn, for most freelancers earning ₱10,000 to ₱30,000. As an employee you paid only part of this and your company paid the rest. Now both parts are yours.'
            },
            {
               type: 'table',
               caption: 'Monthly amounts for a self-employed member, as of December 2026',
               head: ['Paid to', 'Income ₱10,000', 'Income ₱15,000', 'Income ₱30,000'],
               rows: [
                  ['SSS', '₱1,510', '₱2,280', '₱4,530'],
                  ['PhilHealth', '₱500', '₱750', '₱1,500'],
                  ['Pag-IBIG', '₱200 or ₱400', '₱200 or ₱400', '₱200 or ₱400'],
                  ['**Total**', '**₱2,210 or ₱2,410**', '**₱3,230 or ₱3,430**', '**₱6,230 or ₱6,430**']
               ]
            },
            {
               type: 'p',
               text: 'Where the numbers come from: SSS is 15% of your salary bracket, plus ₱10 or ₱30 for work injury cover (called EC). PhilHealth is 5% of monthly income, never below ₱500 or above ₱5,000. Pag-IBIG is 2% or 4% of income, counted only up to ₱10,000. The SSS amounts are from its January 2025 table, still the one on its website on 25 December 2026. Amounts can change, so look again before your first payment in 2027.'
            },
            {
               type: 'p',
               text: 'Paid in dollars, and never the same amount twice? Add your last six months in pesos, divide by six, and use that as your monthly income.'
            }
         ]
      },
      {
         heading: 'Are you self-employed or voluntary at SSS?',
         blocks: [
            {
               type: 'p',
               text: 'Most guides mix these up. SSS says a person who earns without an employer is covered as **self-employed**, and it is not optional. Its page warns that refusing to register can mean a fine or even jail. Voluntary is for a member who stopped working or stopped earning and wants to keep paying.'
            },
            {
               type: 'p',
               text: 'The voluntary amount is ₱10 or ₱30 lower because it has no EC cover. When you choose “Voluntary” while making your payment number, SSS takes it as your statement that you had no self-employed income for that period. If you had clients, that statement is not true.'
            },
            {
               type: 'p',
               text: 'Did you have a job before? Keep the same SSS number. Never get a second one. File a Member Data Change Request to change your type to self-employed.'
            }
         ]
      },
      {
         heading: 'How do you choose and pay your SSS amount?',
         blocks: [
            {
               type: 'p',
               text: 'You declare your monthly earnings, and SSS does not ask for proof. If you are under 55, you can move your amount up or down as your income changes, as often as you need. From 55, you can go up only once a year, by one bracket.'
            },
            {
               type: 'steps',
               items: [
                  { title: 'Log in to My.SSS', text: 'Use the website or the MySSS app. Check that your type says self-employed.' },
                  {
                     title: 'Make a Payment Reference Number (PRN)',
                     text: 'Choose the month or quarter and the amount. Nothing can be paid without a PRN.'
                  },
                  {
                     title: 'Pay it',
                     text: 'Use the SSS app, an accredited bank or payment partner, or an SSS branch that accepts payments.'
                  },
                  {
                     title: 'Check that it is posted',
                     text: 'Look again after a few days and save the receipt. Loans and benefits count only posted months.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'The deadline is the last day of the next month. December 2026 is due on 31 January 2027. That is a Sunday, so SSS accepts it on the next working day. Do not plan around that. Set your reminder for the 25th.'
            },
            {
               type: 'p',
               text: 'Is a higher amount better? It raises the base for benefits and loans, but only up to a point. Anything above the ₱20,000 bracket goes to a separate savings account under your name, the Mandatory Provident Fund.'
            }
         ]
      },
      {
         heading: 'What changed at PhilHealth for self-paying members?',
         blocks: [
            {
               type: 'p',
               text: 'You now need a **Statement of Premium Account (SPA)** before you pay. It shows what you owe and which months are unpaid. PhilHealth sends it by text or email, or you can make one in the Member Portal. During 2026 a few exceptions are still allowed. From 1 January 2027 it becomes mandatory at every payment channel, with very few exceptions.'
            },
            {
               type: 'ol',
               items: [
                  'Update your monthly income in the [PhilHealth Member Portal](https://memberinquiry.philhealth.gov.ph/member/), in the eGovPH app or at a PhilHealth office. The SPA uses that number.',
                  'Download the SPA or save its QR code.',
                  'Pay in the portal by card, GCash or Maya, or show the QR code at an accredited payment center.'
               ]
            },
            {
               type: 'p',
               text: 'You can pay monthly or many months at once, but the full year must be paid by 31 December. There is a grace period until 31 January. After that, interest of up to 1.5% a month can be added, and it compounds.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Unpaid months from before 2026?',
               text: 'PhilHealth has a one-time offer to remove the interest on missed months from November 2019 to December 2025. You must pay your 2026 premiums, update your records and choose a YAKAP clinic. You still owe the premiums, and they can be paid in installments. Miss the terms and PhilHealth can cancel the waiver. Had months with no income? You can ask for those to be adjusted, with papers. Apply by 31 December 2027.'
            },
            {
               type: 'p',
               text: 'Truly no money for it? Ask a social worker at your city hall or a public hospital for an assessment. PhilHealth has a category for people found unable to pay.'
            }
         ]
      },
      {
         heading: 'Is Pag-IBIG ₱200 or ₱400 for a freelancer?',
         blocks: [
            {
               type: 'p',
               text: 'It depends on the group Pag-IBIG puts you in. Its Circular No. 460, in force since February 2024, says self-employed members under mandatory coverage pay both the worker and employer shares, which is 4%. On ₱10,000 or more, that is ₱400. Another group, which includes service providers and people with occasional work, pays 2%, or ₱200. So do voluntary members who stopped working.'
            },
            {
               type: 'p',
               text: 'Ask one question when you register: “Freelancer po ako, walang employer. Anong category ko, magkano ang monthly savings, at saan ako magbabayad?” Ask at a branch or check in Virtual Pag-IBIG. You can also save more than the minimum. Unlike the PhilHealth premium, this money is your savings, and what you can borrow later depends on it.'
            }
         ]
      },
      {
         heading: 'What does a missed month cost you?',
         blocks: [
            {
               type: 'p',
               text: 'Each agency treats it differently. That matters in a month when you cannot pay all three.'
            },
            {
               type: 'table',
               caption: 'If you skip one month',
               head: ['Agency', 'What happens', 'Can you fix it later?'],
               rows: [
                  [
                     'SSS',
                     'The month becomes a gap. No contribution is asked for a month with no earnings.',
                     'No. Late payment for old months is not allowed.'
                  ],
                  [
                     'PhilHealth',
                     'You can still use your benefits, but the premium is owed.',
                     'Yes. After 31 January, interest can be added.'
                  ],
                  ['Pag-IBIG', 'Your savings and your count of months stop growing.', 'Ask Pag-IBIG how it treats late months.']
               ]
            },
            {
               type: 'p',
               text: 'So in a thin month, look at the SSS deadline first, because that month cannot come back. Lower your SSS amount to match what you really earned instead of skipping it. The lowest is ₱760. PhilHealth can wait a little, as long as you pay it within the year. One catch: for the new 20% top-up below, a late payment counts only if you made it at least three months before you are confined.'
            }
         ]
      },
      {
         heading: 'What do these payments unlock?',
         blocks: [
            {
               type: 'p',
               text: 'The main reason is protection. SSS covers sickness, maternity, disability, retirement and death, and PhilHealth lowers hospital bills. A steady record also opens low-interest SSS loans. Count your posted months.'
            },
            {
               type: 'table',
               caption: 'What your record opens, as of December 2026',
               head: ['Posted months', 'What it opens'],
               rows: [
                  [
                     '12 at SSS',
                     'LoanLite, from ₱1,000. The offer grows with your months and your declared income. See [the full LoanLite guide](/blogs/sss-loanlite-microloan-guide)'
                  ],
                  [
                     '15 of the last 18 at PhilHealth',
                     'A 20% top-up on the main hospital benefit when you are confined. It starts on 1 January 2027 and is set for one year at first'
                  ],
                  ['18 at SSS, 6 of them recent', 'Emergency Loan, only while SSS has it open for a national calamity or emergency'],
                  ['36 at SSS, 6 of them recent', 'Salary Loan, at 8% a year']
               ]
            },
            {
               type: 'p',
               text: 'One rule surprises people who just left a job. For the Emergency and Salary loans, 6 of your months must be posted under your current type, for example self-employed. Pag-IBIG also lends against your own savings, so ask it how many months you need.'
            },
            {
               type: 'p',
               text: 'Costs and choices are in [where to borrow ₱5,000](/blogs/where-to-borrow-5000-options-compared). Start paying before you need any of these loans. Twelve months cannot be bought in one day.'
            }
         ]
      },
      {
         heading: 'A starter plan for your first month',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Week 1: find your numbers',
                     text: 'Look for your SSS number, PhilHealth number and Pag-IBIG MID number on old payslips or IDs. If you had a job, you probably have all three.'
                  },
                  {
                     title: 'Week 2: change your status',
                     text: 'Self-employed at SSS, self-paying at PhilHealth, and the right group at Pag-IBIG. Update your mobile number at each one.'
                  },
                  {
                     title: 'Week 3: open a pocket',
                     text: 'From every client payment, move 25% if you earn about ₱10,000 a month, 23% at ₱15,000 or 22% at ₱30,000. Do it before you spend. This is separate from tax.'
                  },
                  {
                     title: 'Week 4: pay all three on one day',
                     text: 'Pick a day after your usual client payment and repeat it every month. Keep the receipts in one folder.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'If your income jumps around, a holding account makes this much easier. Here is [how to give yourself a steady sweldo](/learn/irregular-income-budget-freelancer). And if you are planning next year’s rates, add these costs and [a 13th month for yourself](/blogs/13th-month-pay-resigned-prorated-freelancer). This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Paano magbayad ng SSS voluntary o self-employed online?',
         answer:
            'Log in to My.SSS, generate a PRN for the month and amount, then pay that PRN in the SSS app or through an accredited bank or payment partner. Pareho ang steps for both types. Piliin lang ang tamang membership type.'
      },
      {
         question: 'Can I pay SSS for the past year in one go?',
         answer:
            'No. Months that passed the deadline stay as gaps, and SSS does not accept back payment for them. You can pay for the current month or quarter and continue from there. Your old posted months still count.'
      },
      {
         question: 'Do I need BIR registration first?',
         answer:
            'SSS does not ask self-employed members for proof of earnings. PhilHealth can use your income tax return, but it also accepts an income you declare and sign. Tax registration is a separate duty, so ask your BIR district office about it.'
      },
      {
         question: 'I have a job and freelance clients. Do I pay twice?',
         answer:
            'Your employer already pays for your job. Whether you must add something for the freelance income depends on each agency’s rules and on how much you earn. Bring a payslip and ask SSS and PhilHealth before you create a second payment.'
      },
      {
         question: 'My foreign client will not pay any of this. Is that allowed?',
         answer:
            'If you are truly a freelancer, these payments are yours, so put them in your rate. If the client controls your hours and methods like an employer, you may be an employee. See [the signs in our 13th month guide](/blogs/13th-month-pay-resigned-prorated-freelancer).'
      }
   ],
   sources: [
      { label: 'SSS: contribution tables in force', href: 'https://www.sss.gov.ph/sss-contribution-table/' },
      {
         label: 'SSS Circular No. 2024-008: self-employed contributions from January 2025',
         href: 'https://www.sss.gov.ph/wp-content/uploads/2024/12/Cir-2024-008-Self-Employed-scaled.jpg'
      },
      { label: 'SSS: rules for self-employed members, deadlines and payment', href: 'https://www.sss.gov.ph/self-employed/' },
      { label: 'SSS: who counts as a voluntary member', href: 'https://www.sss.gov.ph/voluntary-member/' },
      { label: 'SSS: Salary Loan, rate and months needed under your current type', href: 'https://www.sss.gov.ph/salary-loan' },
      { label: 'SSS: Emergency Loan Program', href: 'https://www.sss.gov.ph/sss-emergency-loan-program/' },
      {
         label: 'SSS Circular No. 2026-005: LoanLite rules (PDF)',
         href: 'https://www.sss.gov.ph/wp-content/uploads/2026/08/CI2026-005-External.pdf'
      },
      {
         label: 'PhilHealth Advisory No. 2026-0042: 5% premium with sample amounts (July 2026)',
         href: 'https://www.philhealth.gov.ph/advisories/2026/PA2026-0042.pdf'
      },
      {
         label: 'PhilHealth: questions on Circular No. 2026-0011 for self-paying members, SPA and deadlines',
         href: 'https://www.philhealth.gov.ph/circulars/2026/TS-PC-2026-0011-English.pdf'
      },
      {
         label: 'PhilHealth Advisory No. 2026-0016: how to get the SPA and pay in the Member Portal',
         href: 'https://www.philhealth.gov.ph/advisories/2026/PA2026-0016.pdf'
      },
      {
         label: 'PhilHealth Circular No. 2026-0011: accepted proof of income',
         href: 'https://www.philhealth.gov.ph/circulars/2026/PC2026-0011.pdf'
      },
      {
         label: 'PhilHealth Circular No. 2026-0010: one-time waiver of interest on missed premiums',
         href: 'https://www.philhealth.gov.ph/circulars/2026/PC2026-0010.pdf'
      },
      {
         label: 'PhilHealth: questions on Circular No. 2026-0023, the 20% TAPAT top-up',
         href: 'https://www.philhealth.gov.ph/circulars/2026/TS-PC-2026-0023-ENGLISH.pdf'
      },
      {
         label: 'Pag-IBIG Fund Circular No. 460: monthly savings from February 2024 (copy hosted by Grant Thornton Philippines)',
         href: 'https://www.grantthornton.com.ph/contentassets/3696729c37164538add37945681d7d6f/circular-no.-460---guidelines-on-the-pag-ibig-funds-implementation-of-increase-in-the-mfs-effective-february-2024-1.pdf'
      },
      {
         label: 'GMA News, 2026: SSS and DICT agreement on freelancers and virtual assistants',
         href: 'https://www.gmanetwork.com/news/money/companies/1007718/sss-inks-pact-with-dict-to-expand-social-security-coverage-for-freelancers/story/'
      },
      {
         label: 'GMA News, May 2025: Pag-IBIG cash loans are based on a member’s savings',
         href: 'https://www.gmanetwork.com/news/money/personalfinance/944607/pag-ibig-hikes-cash-loan-limit-to-90-of-savings/story/'
      }
   ],
   related: [
      '/blogs/sss-loanlite-microloan-guide',
      '/learn/irregular-income-budget-freelancer',
      '/blogs/13th-month-pay-resigned-prorated-freelancer',
      '/learn/proof-of-income-without-payslip',
      '/blogs/where-to-borrow-5000-options-compared'
   ]
});
