import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'paypal-payment-on-hold-philippines',
   kind: 'guide',
   title: 'PayPal payment on hold: how long it lasts and how to release it for service work',
   seoTitle: 'PayPal Payment on Hold? Freelancer Guide (PH) | Moodeng Credit',
   metaDescription:
      'You did the work, the client paid, and PayPal says on hold. See the date to expect, the steps that can cut the wait to 7 days, and what to tell your client.',
   dek: 'For VAs and freelancers in the Philippines who have no parcel to track: the real dates, the button to press, and how to get the pesos out after.',
   category: 'Money basics',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'paypal payment on hold philippines',
      'paypal money on hold how to release',
      'paypal on hold 21 days',
      'bakit naka-hold ang pera sa paypal',
      'paypal hold services no tracking',
      'paypal to gcash how long'
   ],
   quickAnswer: [
      'PayPal says first payments to a new or returning seller can be held for **up to 21 days**.',
      'For a service, open the payment, tap **Get your money**, choose **Service or virtual product**, and set it to **Completed**. PayPal says it releases the hold **7 days** after that.',
      'The money is already in your account. Your client does not need to send it again.',
      'If the client opens a dispute, the money stays frozen until the case is closed. **Answer within 10 days**, or you can lose it.'
   ],
   sections: [
      {
         heading: 'What date should you expect the money?',
         blocks: [
            {
               type: 'p',
               text: 'Count from the day the payment arrived, and mark the work as completed as soon as it is true. Here is how the dates fall if a client pays you on 1 December. The rules are from PayPal pages for the Philippines, read in December 2026.'
            },
            {
               type: 'table',
               caption: 'Example: a client pays on 1 December',
               head: ['What happens', 'Rule', 'Date'],
               rows: [
                  ['You mark the service Completed on 2 December', '7 days after you confirm', '9 December'],
                  ['You do nothing', 'Up to 21 days', '22 December'],
                  ['PayPal sees a higher risk', 'Generally up to 30 days in the user agreement', '31 December'],
                  ['The client opens a dispute', 'Until the case is closed', 'No fixed date']
               ]
            },
            {
               type: 'p',
               text: 'Why two numbers? The help page says 21 days. The user agreement for the Philippines says risk holds generally last up to 30 days, or longer if the payment is disputed. The copy we could open is from October 2020, so check the current one. Plan your bills around the later date.'
            }
         ]
      },
      {
         heading: 'How do you release a hold when there is no parcel to track?',
         blocks: [
            {
               type: 'p',
               text: 'Tracking numbers are for goods. Service work has its own path.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Finish and send the work',
                     text: 'Get a short written "received, thank you" from the client by email or chat.'
                  },
                  {
                     title: 'Open Activity',
                     text: 'Log in to PayPal yourself, not from a link in an email. Find the payment that is on hold.'
                  },
                  { title: 'Tap Get your money', text: 'Choose **Service or virtual product**.' },
                  { title: 'Set the status to Completed', text: 'Do this only when the work is really delivered. Then tap **Submit**.' },
                  {
                     title: 'Write down the date',
                     text: 'Add 7 days. PayPal warns that in rare cases it can still hold the payment for up to 21 days, for example after an unusual change in your sales.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'No button there? Tap **Know your options** under your balance. It shows the reason for your own hold and what PayPal wants from you.'
            }
         ]
      },
      {
         heading: 'Is it really a hold, or something else?',
         blocks: [
            {
               type: 'p',
               text: 'Each of these has a different fix.'
            },
            {
               type: 'table',
               head: ['What you see', 'What it means', 'What to do'],
               rows: [
                  ['On hold', 'The payment arrived. You cannot use it yet.', 'Once the work is delivered, mark it as Completed.'],
                  [
                     'Pending, eCheck',
                     "The payment is still clearing from your client's bank. Up to 7 business days.",
                     'Wait for it to clear before you hand over the work.'
                  ],
                  [
                     'Unclaimed',
                     'It went to an email or number that is not on a verified account, or it needs you to accept it. It cancels after 30 days.',
                     'Add that email to your account, or accept the payment.'
                  ],
                  [
                     'Dispute or claim',
                     'The client asked for the money back.',
                     'Answer in the Resolution Center within 10 days, with your proof.'
                  ],
                  [
                     'Account limited',
                     'You may not be able to send or withdraw anything.',
                     'Do the steps in the Resolution Center. Review usually takes 3 business days after that.'
                  ]
               ]
            }
         ]
      },
      {
         heading: 'Why does PayPal hold money when you did nothing wrong?',
         blocks: [
            {
               type: 'p',
               text: 'PayPal says it holds early payments so there is money to cover a possible buyer complaint. Its help pages list these common triggers:'
            },
            {
               type: 'ul',
               items: [
                  'You are new to selling, or you have not received business payments for a long time.',
                  'You opened a new account, even if you had an old one.',
                  'Your pattern changed, for example one payment much bigger than usual.',
                  'You have had several refunds or complaints.',
                  'You have not finished verifying your identity.'
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Do not ask for "friends and family"',
               text: 'It may look like a way around the hold. But PayPal tells buyers to use goods and services when they pay a seller, and warns that friends and family payments have no Buyer Protection, so a careful client will refuse. A second account does not help either, because new accounts are what get held.'
            }
         ]
      },
      {
         heading: 'What should you tell your client?',
         blocks: [
            {
               type: 'p',
               text: 'Tell them early. They may think you already have the money. And ask them not to open a case to "help", because a dispute puts its own hold on the payment.'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Message to copy',
               text: 'Hi [name], thank you, your $300 arrived in PayPal today. PayPal is holding it for a review that can take up to 21 days. You do not need to send it again or open a case. Could you please reply here that you received the finished work? If anything needs fixing, tell me first and I will do it right away. For the next invoice, can we agree on a second way to pay in case this happens again?'
            },
            {
               type: 'p',
               text: 'If the client has not paid at all, that is a different problem. See [what to do when a client does not pay](/learn/client-not-paying-freelancer-philippines).'
            }
         ]
      },
      {
         heading: 'After the release, how long until it reaches GCash or your bank?',
         blocks: [
            {
               type: 'table',
               caption: 'From PayPal to pesos, as of December 2026',
               head: ['Where', 'Time', 'Cost to check'],
               rows: [
                  ['GCash', '2 hours to 3 calendar days. Minimum ₱500.', 'GCash shows the fee and the rate before you confirm.'],
                  [
                     'Philippine bank',
                     'Usually 1 business day, sometimes 3 to 5. Holidays do not count.',
                     '₱50 when you withdraw less than ₱7,000. Your bank may add its own.'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'For GCash you need a fully verified GCash account and a verified PayPal account from the Philippines. If your balance is in a currency GCash does not take, convert it in PayPal first.'
            },
            {
               type: 'p',
               text: 'Watch the exchange rate more than the fee. PayPal lists 3% on top of its base rate when it converts a balance. On $300, that is about $9.'
            }
         ]
      },
      {
         heading: 'How do you avoid the next hold, and pay your bills now?',
         blocks: [
            {
               type: 'p',
               text: 'PayPal reviews accounts every month. Once you qualify, it gives you a **monthly release limit**: payments up to that amount are free to use right away, and only the rest is held. You need a verified bank account or card and a confirmed mobile number. PayPal may also ask for some sales history and no recent disputes. You can ask for a higher limit every 30 days.'
            },
            {
               type: 'p',
               text: 'For new clients, bill a small first milestone, so a hold catches ₱5,000 and not a whole month of pay. Agree on a second route too. [Getting paid in USDC](/blogs/get-paid-in-usdc-freelancer-philippines) is one to compare.'
            },
            {
               type: 'p',
               text: 'If rent is due before the release date, show the landlord the hold screen and give the latest date from the table near the top of this page, not the 7 days. If you decide to borrow for the gap, read [what to check before you take a loan](/learn/what-to-check-before-you-take-a-loan) first.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Does the hold start again with every payment?',
         answer:
            'It can. Until you have a monthly release limit, or when a payment goes over it, each new payment can be held. Mark each service as Completed when you deliver it.'
      },
      {
         question: 'How long do I have to answer a dispute?',
         answer:
            '10 days from the day it was opened, says the PayPal seller help page. If you stay silent and the client turns it into a claim, PayPal decides for the client. Another PayPal page mentions 20 days, so follow the date in your Resolution Center and answer the same day if you can.'
      },
      {
         question: 'Is the money safe once the hold is released?',
         answer:
            'Not completely. A client who says nothing was delivered can open a dispute up to 180 days after paying. Keep your agreement, the delivery message and the "received" reply.'
      },
      {
         question: 'I got an email that says my payment is on hold. Is it real?',
         answer:
            'Do not tap the link. Open the PayPal app yourself and look at the payment there. Fake payment emails are a common trick, and our guide to [OTP, SIM and phishing scams](/learn/otp-sim-phishing-scams) shows the signs.'
      },
      {
         question: 'Can I use held PayPal money as proof of income?',
         answer:
            'It shows a client paid you, but money you have received and can use is stronger. See [what to show when you have no payslip](/learn/proof-of-income-without-payslip).'
      }
   ],
   sources: [
      {
         label: 'PayPal Philippines Help, "How can I release my payment(s) on hold?"',
         href: 'https://www.paypal.com/ph/cshelp/article/how-can-i-release-my-payments-on-hold-help129'
      },
      {
         label: 'PayPal Philippines Help, "Why is my payment on hold or unavailable?"',
         href: 'https://www.paypal.com/ph/cshelp/article/why-is-my-payment-on-hold-or-unavailable-help126'
      },
      {
         label: 'PayPal Philippines Help, new sellers, 21 days and the monthly release limit',
         href: 'https://www.paypal.com/ph/cshelp/article/new-paypal-account-%E2%80%93-payments-on-hold-and-accessing-your-money-quicker-help848'
      },
      {
         label: 'PayPal User Agreement for the Philippines, Filipino text effective 31 October 2020, section on holds',
         href: 'https://www.paypalobjects.com/marketing/ua/pdf/PH/tl/ua-103120.pdf'
      },
      {
         label: 'PayPal Philippines Help, payment status guide',
         href: 'https://www.paypal.com/ph/cshelp/article/what-does-the-status-of-my-payment-or-money-request-mean-on-my-paypal-account-help668'
      },
      {
         label: 'PayPal Philippines Help, pending and unclaimed payments',
         href: 'https://www.paypal.com/ph/cshelp/article/why-is-the-payment-i-sent-pending-or-unclaimed-can-i-cancel-it-help111'
      },
      {
         label: 'PayPal Philippines, Resolution Center guide with dispute and claim times',
         href: 'https://www.paypal.com/ph/brc/article/pp-resolution-centre'
      },
      {
         label: 'PayPal Philippines Help, how sellers respond to a dispute, 10-day deadline',
         href: 'https://www.paypal.com/ph/cshelp/article/how-do-i-respond-to-%E2%80%98item-not-received%E2%80%99-and-%E2%80%98significantly-not-as-described%E2%80%99-disputes-help1083'
      },
      {
         label: 'PayPal Philippines Help, how long a buyer has to open a dispute',
         href: 'https://www.paypal.com/ph/cshelp/article/dispute-filing-timeframes-help1173'
      },
      {
         label: 'PayPal Philippines Help, account limitations',
         href: 'https://www.paypal.com/ph/cshelp/article/how-long-will-it-take-to-lift-my-paypal-account-limitation-help531'
      },
      {
         label: 'PayPal Philippines Help, friends and family payments',
         href: 'https://www.paypal.com/ph/cshelp/article/what-are-%E2%80%98friends-and-family%E2%80%99-payment-scams-help1165'
      },
      {
         label: 'PayPal Philippines Help, GCash withdrawal service',
         href: 'https://www.paypal.com/ph/cshelp/article/what-is-the-gcash-withdrawal-service-help1390'
      },
      {
         label: 'PayPal Philippines Help, withdrawing to a bank',
         href: 'https://www.paypal.com/ph/cshelp/article/how-do-i-withdraw-money-from-my-paypal-account-help394'
      },
      { label: 'PayPal Philippines, consumer fees', href: 'https://www.paypal.com/ph/digital-wallet/paypal-consumer-fees' }
   ],
   related: [
      '/learn/client-not-paying-freelancer-philippines',
      '/blogs/get-paid-in-usdc-freelancer-philippines',
      '/learn/irregular-income-budget-freelancer',
      '/learn/proof-of-income-without-payslip',
      '/learn/otp-sim-phishing-scams'
   ]
});
