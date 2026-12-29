import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'paluwagan-guide',
   kind: 'lesson',
   title: 'Paluwagan: how it works, the risks, and rules that keep it fair',
   seoTitle: 'Paluwagan: How It Works, Risks and Rules | Moodeng Credit',
   metaDescription:
      'How a paluwagan works, with a 10-person example in pesos, what each turn really means, and a rule sheet your group can copy before the first payday.',
   dek: 'Officemates asked you to join? See what your turn really means, what happens when one person stops paying, and the rules to agree on first.',
   category: 'Money basics',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 8,
   keywords: [
      'paluwagan',
      'paano ang paluwagan',
      'paluwagan rules',
      'legal ba ang paluwagan',
      'online paluwagan scam',
      'paluwagan computation'
   ],
   quickAnswer: [
      'In a paluwagan, everyone puts in the same amount every payday, and **one member takes the whole pot each time** until all have had a turn.',
      'You get back what you put in. There is **no interest and no insurance**, so it is only as safe as the people in it.',
      'An early turn works like borrowing from the group. A late turn works like saving, with more of your money at risk.',
      'Join only with people you can find in person, with the order and the rules written down. **If someone promises profit, walk away.**'
   ],
   sections: [
      {
         heading: 'How does a paluwagan work?',
         blocks: [
            {
               type: 'p',
               text: 'Say 10 officemates agree to put in **₱1,000 every payday**, on the 15th and the 30th. Each payday the pot is ₱10,000, and one person takes all of it. After 10 paydays, or five months, everyone has put in ₱10,000 and everyone has received ₱10,000.'
            },
            {
               type: 'p',
               text: 'Nobody earns anything. You get a push to save, and one bigger amount at one time.'
            },
            {
               type: 'p',
               text: 'One person, the organiser, usually collects the money and hands over the pot. Everything depends on that person being honest, and on every member still paying **after** their own turn.'
            }
         ]
      },
      {
         heading: 'Which turn is best, first or last?',
         blocks: [
            {
               type: 'p',
               text: 'The first turn is the safest for you, and the last turn carries the most risk. Here is the same group of 10, looked at on the day each person gets the pot.'
            },
            {
               type: 'table',
               caption: 'Example: 10 people, ₱1,000 each payday, ₱10,000 pot',
               head: ['Your turn', 'You have put in', 'Money from the others', 'You still have to pay'],
               rows: [
                  ['1st', '₱1,000', '₱9,000', '₱9,000 over 9 paydays'],
                  ['5th', '₱5,000', '₱5,000', '₱5,000 over 5 paydays'],
                  ['10th', '₱10,000', '₱0', 'Nothing']
               ]
            },
            {
               type: 'p',
               text: 'The person in turn 1 is holding ₱9,000 of other people’s money. That is a debt to friends, and it has to be paid even if a bill comes up. The person in turn 10 has trusted the group with ₱9,000 before seeing any of it.'
            },
            {
               type: 'p',
               text: 'If your group lets people choose, pick your turn by what you need it for. If tuition is due in June, ask for the May turn. If you only want to save, a late turn is fine **when you know everyone in the group well**.'
            }
         ]
      },
      {
         heading: 'What can go wrong in a paluwagan?',
         blocks: [
            {
               type: 'p',
               text: 'Plan for two problems: a member who stops paying after getting the pot, and an organiser who cannot hand over the money.'
            },
            {
               type: 'p',
               text: 'Suppose the person in turn 1 takes ₱10,000 and never pays again. The next nine pots are each ₱1,000 short. That is **₱9,000 missing**, and nobody has agreed who will carry it.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Do not mix the pot with anything else',
               text: 'The organiser should never lend out the pot “for a few days” or use it for a sideline.'
            }
         ]
      },
      {
         heading: 'What rules should a paluwagan have?',
         blocks: [
            {
               type: 'p',
               text: 'Put these in one message, have every member reply “agree”, and pin it before the first payment. Copy it and fill in the blanks.'
            },
            {
               type: 'ol',
               items: [
                  '**Group and members.** Name of group: ____. Full names and mobile numbers: ____. Only people that at least two of us know in person.',
                  '**Amount and dates.** Each person pays ₱____ every ____, before ____ o’clock.',
                  '**Order.** Agreed by all, or drawn by lots on ____ with everyone watching. A swap needs both people to agree in the group chat.',
                  '**How we pay.** Bank or e-wallet transfer only, with the receipt posted in the chat. Cash only with a signed list.',
                  '**Organiser.** ____ collects and releases the pot on the same day. Thank-you fee, if any: ₱____, known to all.',
                  '**If you miss a payday.** You have ____ days to pay. If you have not had your turn, you move to last.',
                  '**If you already had your turn.** Your backup person, ____, pays for you and collects from you later.',
                  '**Leaving early.** You find a replacement the group accepts, or you wait until the end to get your money back.'
               ]
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Add a small cushion',
               text: 'Ask each member for a little extra at the start, for example ₱200. With 10 people that is ₱2,000, enough for two missed payments. Give it back at the end if nobody used it.'
            },
            {
               type: 'p',
               text: 'Keep the group small, because every extra member is one more person who can miss. To find an amount you can keep even on a bad payday, see [budgeting a 15th and 30th sweldo](/learn/budget-sweldo-15th-30th).'
            }
         ]
      },
      {
         heading: 'Is paluwagan legal, and when is it a scam?',
         blocks: [
            {
               type: 'p',
               text: 'A real paluwagan among people who trust each other is not illegal in itself. The Supreme Court said so in a 1999 decision (G.R. No. 123307), and in 2001 it said a paluwagan is not gambling (A.M. No. P-97-1241).'
            },
            {
               type: 'p',
               text: 'The 1999 decision also says where the line is. When the group is used to pull in “investments” with the promise of big returns, and the real aim is to cheat people, it becomes illegal. A 2022 law (RA 11765) calls it investment fraud when the promised profit really comes from what the investors themselves put in.'
            },
            {
               type: 'p',
               text: 'Use this test before you send any money. Walk away if even one of these is true:'
            },
            {
               type: 'ul',
               items: [
                  'You are told you will receive **more than you put in**.',
                  'You earn something for **bringing in new members**.',
                  'You have never met the organiser, or the group is made up of strangers from a Facebook post.',
                  'You can buy “slots” or pay more to jump the line.',
                  'You are rushed: “last slot”, “today only”.'
               ]
            },
            {
               type: 'p',
               text: 'Do not bring friends into one either. In 2014 the Supreme Court said a woman accused of recruiting people into an unregistered investment scheme could be charged, even though she did not sign their contracts (G.R. No. 195542).'
            },
            {
               type: 'p',
               text: 'A stranger who asks for a “reservation” payment first may be using the same trick as a [fake loan agent who wants a fee](/learn/loan-processing-fee-scam).'
            }
         ]
      },
      {
         heading: 'Paluwagan or savings account: which one fits?',
         blocks: [
            {
               type: 'table',
               head: ['You want to', 'Better fit', 'Why'],
               rows: [
                  ['Save for a date you know', 'Paluwagan with people you trust', 'The group pushes you to pay'],
                  ['Keep money for emergencies', 'Savings account', 'You can take it out any day'],
                  [
                     'Pay a bill due this week',
                     'Neither may be fast enough',
                     'See [how to get to payday](/learn/petsa-de-peligro-short-on-cash-before-payday)'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'Bank deposits are insured by the Philippine Deposit Insurance Corporation (PDIC) up to **₱1 million per depositor, per bank**, as of December 2026. A paluwagan has nothing like that. You can use both: the paluwagan for one goal, and a bank for your [emergency fund](/learn/emergency-fund-small-income). No account yet? Read [what to check before you open one](/learn/first-savings-account-what-to-check).'
            }
         ]
      },
      {
         heading: 'What can you do if someone does not pay or runs away?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Save the proof first',
                     text: 'Keep the member list, the pinned rules, the chat and every transfer receipt. Take screenshots before anyone deletes the group.'
                  },
                  {
                     title: 'Ask in writing',
                     text: 'Send one calm message with the exact amount and a date: “You owe the group ₱4,000. Please pay by 30 January, or tell us today how much you can pay each payday.”'
                  },
                  {
                     title: 'Go to the barangay',
                     text: 'If you both live in the same city or municipality, file at the barangay where the other person lives. For a dispute at work, file where the workplace is. For most money disputes like this, a court will not take the case until you have tried this step (RA 7160). Get any deal in writing. After 10 days it has the force of a court judgment, unless it was challenged in that time.'
                  },
                  {
                     title: 'No deal? Go to court or get legal help',
                     text: 'Ask the barangay for the certificate that lets you file. Then ask the clerk at your city or municipal trial court if small claims fits your case. An organiser holds the money in trust. In 2012 the Supreme Court upheld the conviction of a custodian who could not account for the fund (G.R. No. 170964). In 2022 it cleared another of the crime but still ordered her to pay the money back (G.R. No. 207373). The result depends on the proof.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'If the organiser was a stranger online, treat it as a scam and move quickly. Our page on [e-wallet and online scams](/learn/otp-sim-phishing-scams) covers the first hour. This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Does a paluwagan earn interest?',
         answer:
            'No. In a fair one you get back exactly what you put in, minus any organiser fee you agreed to. If a group promises profit, it is something else, and you should stay out.'
      },
      {
         question: 'Can the organiser take a fee?',
         answer: 'Yes, if everyone knows the amount before the first payday. A fee that appears halfway through is a warning sign.'
      },
      {
         question: 'What if I lose my job in the middle?',
         answer:
            'Tell the group before the payday you will miss. If you have not had your turn, ask to move to last or to find a replacement. If you have had it, offer a smaller amount each payday until it is covered.'
      },
      {
         question: 'Is it safe to join a paluwagan on Facebook?',
         answer:
            'Not with strangers. You cannot visit them, and the chat can be deleted in one tap. A chat group is fine when the members already know each other in real life.'
      }
   ],
   sources: [
      {
         label: 'Supreme Court, G.R. No. 123307 (29 November 1999), on when a paluwagan becomes illegal',
         href: 'https://lawphil.net/judjuris/juri1999/nov1999/gr_123307_1999.html'
      },
      {
         label: 'Supreme Court, A.M. No. P-97-1241 (20 March 2001), paluwagan is not gambling',
         href: 'https://chanrobles.com/scdecisions/jurisprudence2001/mar2001/am_p_97_1241.php'
      },
      {
         label: 'Supreme Court, G.R. No. 170964 (7 March 2012), custodian of paluwagan funds',
         href: 'https://lawphil.net/judjuris/juri2012/mar2012/gr_170964_2012.html'
      },
      {
         label: 'Supreme Court, G.R. No. 207373 (23 March 2022), acquitted but ordered to pay',
         href: 'https://lawphil.net/judjuris/juri2022/mar2022/gr_207373_2022.html'
      },
      {
         label: 'Supreme Court, G.R. No. 195542 (19 March 2014), recruiting for an unregistered investment scheme',
         href: 'https://lawphil.net/judjuris/juri2014/mar2014/gr_195542_2014.html'
      },
      {
         label: 'Republic Act No. 11765, Financial Products and Services Consumer Protection Act (definition of investment fraud)',
         href: 'https://lawphil.net/statutes/repacts/ra2022/ra_11765_2022.html'
      },
      {
         label: 'Republic Act No. 7160, Local Government Code, sections 408 to 416 (barangay settlement)',
         href: 'https://lawphil.net/statutes/repacts/ra1991/ra_7160_1991.html'
      },
      { label: 'PDIC, New Maximum Deposit Insurance Coverage', href: 'https://www.pdic.gov.ph/mdic' }
   ],
   related: [
      '/learn/first-savings-account-what-to-check',
      '/learn/emergency-fund-small-income',
      '/learn/budget-sweldo-15th-30th',
      '/learn/loan-processing-fee-scam',
      '/learn/petsa-de-peligro-short-on-cash-before-payday'
   ]
});
