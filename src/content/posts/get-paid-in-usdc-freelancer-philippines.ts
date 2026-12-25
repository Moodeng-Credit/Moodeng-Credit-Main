import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'get-paid-in-usdc-freelancer-philippines',
   kind: 'post',
   title: 'Getting paid in USDC as a Filipino freelancer or VA: what to agree on before you say yes',
   seoTitle: 'Get Paid in USDC as a Filipino Freelancer or VA | Moodeng Credit',
   metaDescription:
      'Your client offered to pay in USDC. See when to say yes, a payment clause to copy, how to compare it with PayPal or Wise, what to record, and scam signs.',
   dek: 'When to say yes, when to say no, a payment clause you can copy, and a fair way to compare USDC with how you are paid now.',
   category: 'Dollars and pesos',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 10,
   keywords: [
      'get paid in usdc philippines freelancer',
      'client wants to pay in crypto VA',
      'usdc payment for virtual assistant',
      'paano tumanggap ng bayad sa USDC',
      'is it safe to be paid in usdc'
   ],
   quickAnswer: [
      'Yes, it can work. USDC is a digital dollar. You need an app **in your own name** that accepts it on the network your client uses and turns it into pesos.',
      'Put four things in writing: the dollar amount that must **arrive**, the coin and network, who pays the fees, and a backup way to pay.',
      "Test the whole road first, from the client's wallet to pesos you can spend, before a full invoice depends on it.",
      '**Never send money or buy coins to get paid.** A real client pays you. You do not pay them.'
   ],
   sections: [
      {
         heading: 'Should you say yes when a client offers USDC?',
         blocks: [
            { type: 'p', text: 'It depends less on the coin than on your situation. Find your row.' },
            {
               type: 'table',
               caption: 'Yes, no, or not yet',
               head: ['Your situation', 'Answer', 'Why'],
               rows: [
                  [
                     'A regular client who pays on time, and you have an app ready',
                     'It can work',
                     'The risk left is mostly in the details below'
                  ],
                  ['A new client who has never paid you', 'Not yet', 'Do a test and a small first invoice, as with any new client'],
                  [
                     'You met on Upwork or a similar site',
                     'No, not outside the site',
                     'Upwork bans this unless its Conversion Fee is paid, and can close your account for good. Read the rules of other sites'
                  ],
                  [
                     'You are an employee of a company here',
                     'Ask DOLE first',
                     'The Labor Code says wages must be paid in legal tender, even if the worker asks for something else'
                  ],
                  [
                     'PayPal, Wise or a bank transfer already works well',
                     'No need to change',
                     'Compare the pesos first. The method is below'
                  ]
               ]
            },
            {
               type: 'p',
               text: 'The employee row surprises many people. That rule is about wages. A freelancer who sends invoices under a service contract is in a different position, but some "contractors" are treated as employees by law. If you are not sure which one you are, ask the Department of Labor and Employment (DOLE).'
            },
            {
               type: 'p',
               text: 'You can also just say no. Try this: "Thank you for offering. For now I can only accept Wise or a bank transfer. I will tell you if that changes."'
            }
         ]
      },
      {
         heading: 'What should you agree on before the first invoice?',
         blocks: [
            {
               type: 'p',
               text: 'Agree on the small things, because they are easy to forget. Say the client sends $400, a fee comes off on the way, and $397 arrives. Who owes the $3? Settle it before it happens.'
            },
            {
               type: 'ul',
               items: [
                  '**The amount that arrives.** Set your price in US dollars and say the full amount must reach you.',
                  '**The coin and the network.** "USDC on Base" is complete. "Crypto" or "USDC" alone is not. Here is [which USDC network to pick and why](/learn/usdc-base-ethereum-solana-which-network).',
                  '**Who pays to send.** Normally the client, the same way they would pay a wire fee.',
                  '**When it counts as paid.** When your own app shows it, not when they send a screenshot.',
                  '**A backup.** If the app is down or the rules change, how will they pay you instead?'
               ]
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Payment clause to copy',
               text: "Each invoice is due within [7] days. Fees are set in US dollars and paid in USDC on the Base network, to the address the Contractor confirms in writing. The Client pays all sending costs, so that the full invoice amount arrives. An invoice is paid when the full amount shows in the Contractor's account. If USDC cannot be sent or received, the Client will pay by [Wise, PayPal or bank transfer] within 3 working days after the due date. A change of address is valid only after both sides confirm it on a call."
            },
            {
               type: 'p',
               text: 'That last sentence protects both of you. If somebody gets into your email and sends your client a "new address", the money goes to the thief and nobody can pull it back.'
            }
         ]
      },
      {
         heading: 'Where do you receive it?',
         blocks: [
            {
               type: 'p',
               text: 'In an account that is yours, in an app that turns USDC into pesos. Two that accept USDC on Base, as of December 2026:'
            },
            {
               type: 'ul',
               items: [
                  '**GCrypto, inside GCash.** Open the coin named USDCBASE, which can also show as "USDC (Base)", and tap Receive. You need a Fully Verified GCash account with a verified email, and you must be at least 18.',
                  '**PDAX.** The coin has the same name, USDCBASE. PDAX says checking a new account can take up to 72 hours. It can send your pesos to a bank, or to an e-wallet such as GCash or Maya. As of December 2026 it lists a maximum of ₱50,000 for the real-time route, InstaPay.'
               ]
            },
            {
               type: 'p',
               text: "Thinking of another app? Look for the company on the list of virtual asset service providers that Bangko Sentral publishes, then read the app's own rules on deposits. Ask your client what they will send from, an exchange or a personal wallet, and check that the app accepts it. Be careful with exchanges abroad. A January 2026 Bangko Sentral memo to banks and e-wallets says customers living here may not use them directly, unless they are registered with Bangko Sentral or the SEC. We explain that in [what Bangko Sentral says about USDC](/learn/is-usdc-legal-philippines)."
            },
            {
               type: 'p',
               text: "Do not use a friend's account to save time. The pay, the limits and the records will all be in their name."
            }
         ]
      },
      {
         heading: 'How do you test it before you depend on it?',
         blocks: [
            {
               type: 'p',
               text: 'Do not start with the invoice that pays your rent.'
            },
            {
               type: 'steps',
               items: [
                  { title: 'Open the app now', text: 'ID checks and code emails take time. You do not want to meet them on payday.' },
                  {
                     title: 'Ask for a small amount',
                     text: 'For example 5 USDC. Look at the smallest amount your app lets you sell, and ask for a little more than that.'
                  },
                  {
                     title: 'Take it all the way to pesos',
                     text: 'Sell it and move the pesos to where you spend them. Arriving is half of the test. The exact taps are in [USDC to GCash](/learn/usdc-to-gcash).'
                  },
                  {
                     title: 'Send one small real invoice',
                     text: 'A few days of work, not a month. Note the hour it was sent and the hour you had pesos.'
                  },
                  { title: 'Then decide', text: 'If it was smooth, use it for full invoices. If not, use the backup in your agreement.' }
               ]
            },
            {
               type: 'p',
               text: "Do not plan around the fastest case. GCash says some transfers need a security review of 60 to 120 minutes, and a busy network can add the same again. For transfers worth ₱50,000 or more, Bangko Sentral rules make the app hold the sender's details, so it may ask you who paid. If a bill is due at 5 p.m., ask to be paid the day before."
            }
         ]
      },
      {
         heading: 'Will you get more pesos than with PayPal or Wise?',
         blocks: [
            {
               type: 'p',
               text: 'Maybe. Nobody can promise it, because both the fees and the price of a dollar move every day. What you can do is compare properly. Forget the fee line and look at the pesos that land.'
            },
            {
               type: 'table',
               caption: 'Made-up example: one $400 invoice, two routes',
               head: ['Compare', 'Route A', 'Route B'],
               rows: [
                  ['Fee shown', '₱0', '₱150'],
                  ['Price for one dollar', '₱56.50', '₱57.20'],
                  ['Pesos that land', '₱22,600', '₱22,730']
               ]
            },
            {
               type: 'p',
               text: "Route A looks free and pays you ₱130 less. The cost was inside the price. GCrypto also puts its cost in the price: it lists no charge to receive, and its selling price already includes GCash's fees."
            },
            {
               type: 'p',
               text: 'So on the same day, within the same hour, check what $400 becomes on each route you could use. Write down the pesos and how many hours you waited.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Watch the monthly limit',
               text: 'As of December 2026, GCash lets a Fully Verified user move up to ₱100,000 a month from GCrypto to the GCash wallet. Your GCash wallet has its own monthly limit too, so check Profile Limits in the app. If you earn more than your limit, plan a second route before you need it.'
            }
         ]
      },
      {
         heading: 'Should you keep your pay in USDC or change it?',
         blocks: [
            {
               type: 'p',
               text: 'Change what your next bills need on the day it arrives. Rent and Meralco are in pesos, and the peso price of a dollar can move against you while you wait.'
            },
            {
               type: 'p',
               text: 'The rest is your choice, with open eyes. USDC is made to stay at one US dollar, but it is not a bank deposit and Circle, the company behind it, says it has no deposit insurance. If you lose access to your own wallet, or send to a wrong address, there may be nobody who can bring it back. Read [what USDC is](/learn/what-is-usdc) before you leave a month of pay in it. Moodeng Credit uses USDC on Base for its loans too, and gives [its reasons here](/learn/why-we-use-usdc).'
            }
         ]
      },
      {
         heading: 'What records should you keep?',
         blocks: [
            {
               type: 'p',
               text: 'A bank transfer leaves a paper trail by itself. With USDC, you build it. One line for each payment, made on the same day, is enough.'
            },
            {
               type: 'table',
               caption: 'A pay log, with sample entries',
               head: ['Date and invoice', 'USDC and dollar rate that day', 'Pesos after selling', 'Proof saved'],
               rows: [
                  ['5 January, No. 014', '400 at ₱57.20', '₱22,730', 'Invoice, transaction hash, sale receipt'],
                  ['20 January, No. 015', '400 at ₱57.40', '₱22,810', 'Invoice, transaction hash, sale receipt']
               ]
            },
            {
               type: 'p',
               text: 'The transaction hash is the long code that identifies one transfer. With it, anyone can look the payment up. Your log also helps when a bank or a landlord asks what you earn. See [proof of income without a payslip](/learn/proof-of-income-without-payslip).'
            },
            {
               type: 'p',
               text: 'Tax applies too. The tax code covers what a Filipino citizen living here earns from inside and outside the country, so do not assume that USDC pay is left out. For income in US dollars, the Bureau of Internal Revenue (BIR) uses the exchange rate on the day of the transaction, which is why the log has that column. We did not find a BIR rule written for USDC, so ask your Revenue District Office or an accountant, and bring the log.'
            }
         ]
      },
      {
         heading: 'What are the signs of a fake client?',
         blocks: [
            {
               type: 'p',
               text: 'Scammers like coins because a transfer cannot be reversed. Stop and do not continue if the "client" does any of these:'
            },
            {
               type: 'ul',
               items: [
                  '**Pays too much and asks for the extra back.** The US Federal Trade Commission describes this trick with fake checks. With coins, the "payment" may be only a screenshot or a worthless coin with a similar name. What you send back is your own money, and it is gone.',
                  '**Asks you to pay to unlock your earnings,** or to add coins before you can withdraw. The FBI warns about fake online jobs that work this way.',
                  '**Makes buying crypto part of the job.** The Federal Trade Commission says a job like that is a scam.',
                  '**Asks you to receive money and pass it on.** You could be moving stolen funds in your own name.',
                  '**Sends a link to "claim" your pay,** and it asks for a wallet connection, a recovery phrase, an OTP or your MPIN. To receive, you only need to share an address.',
                  '**Sends a screenshot and says "check again later".** Your app decides if you were paid.'
               ]
            },
            {
               type: 'p',
               text: 'The payment was sent but you see nothing? Follow [USDC not showing in GCrypto or PDAX](/learn/usdc-not-received-gcrypto). The client simply has not paid? Then it is an ordinary late invoice, and our [day 1, day 7 and day 14 messages](/learn/client-not-paying-freelancer-philippines) work for any currency.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Can my client send USDC from any exchange or wallet?',
         answer:
            'Not always. It must be able to send USDC on Base, and your app must accept deposits from it. If theirs has no Base, do not reuse your Base address. Open the USDC for the other network in your app, copy that address, and test a small amount, or use your backup.'
      },
      {
         question: 'Can the client take the payment back after I deliver?',
         answer:
            'Not by reversing the transfer. Once it is finished, it is final. That protects you from a pulled payment. It also means that nobody can undo a mistake for you.'
      },
      {
         question: 'Should my invoice be in dollars, pesos or USDC?',
         answer:
            'Dollars are the clearest. Write "US$400, payable in USDC on Base". Then both sides know the amount, even if you use the backup route that month.'
      },
      {
         question: 'Does the client need my ID or my wallet password?',
         answer:
            'An address is enough to send you USDC. A client may ask for your name and tax details for their books, but never for a password, a recovery phrase, an OTP or an MPIN.'
      },
      {
         question: 'My client offers a bonus if I accept USDC. Is that normal?',
         answer:
            'It can be, because it may be cheaper or easier for them. Ask for the bonus in writing, and be careful with a big bonus from somebody who has never paid you before.'
      }
   ],
   sources: [
      {
         label: 'GCash Help, GCrypto coins and networks, updated December 2026',
         href: 'https://help.gcash.com/hc/en-us/articles/9781218166041-GCrypto-coins-and-networks'
      },
      { label: 'GCash Help, GCrypto fees', href: 'https://help.gcash.com/hc/en-us/articles/22747167650201-GCrypto-fees' },
      {
         label: 'GCash Help, How to sell crypto on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/31306888871833-How-to-sell-crypto-on-GCrypto'
      },
      {
         label: 'GCash Help, GCrypto transaction limits',
         href: 'https://help.gcash.com/hc/en-us/articles/31303981320473-GCrypto-transaction-limits'
      },
      {
         label: 'GCash Help, wallet and transaction limits from 1 October 2026',
         href: 'https://help.gcash.com/hc/en-us/articles/360021112894-What-are-my-GCash-wallet-and-transaction-limits'
      },
      {
         label: 'GCash Help, GCrypto transaction not reflected',
         href: 'https://help.gcash.com/hc/en-us/articles/31310333948697-GCrypto-transaction-not-reflected'
      },
      { label: 'GCash Help, who can open a GCrypto account', href: 'https://help.gcash.com/hc/en-us/articles/31309254502553' },
      {
         label: 'PDAX Support, networks for sending and receiving crypto',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097292'
      },
      {
         label: 'PDAX Support, how long account verification takes',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097550-how-long-will-account-verification-take-'
      },
      {
         label: 'PDAX Support, how to cash out to banks and e-wallets',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097116-how-to-cash-out-using-banks-e-wallets-'
      },
      { label: 'PDAX, cash-out channels, waiting times and limits, read December 2026', href: 'https://pdax.ph/fees/' },
      {
         label: 'Bangko Sentral ng Pilipinas, list of virtual asset service providers, as of 15 July 2026',
         href: 'https://www.bsp.gov.ph/Lists/Directories/Attachments/19/VASP.pdf'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, Circular No. 1108, 2021, on transfers of ₱50,000 or more',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2021/1108.pdf'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, Memorandum M-2026-003, 30 January 2026, on access to offshore providers',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2026/M-2026-003.pdf'
      },
      {
         label: 'Upwork Help, Circumvention, and why it is against the rules',
         href: 'https://support.upwork.com/hc/en-us/articles/360052511133-Circumvention-and-why-it-s-against-the-rules'
      },
      {
         label: 'Labor Code of the Philippines, Article 102, forms of payment (Lawphil)',
         href: 'https://lawphil.net/statutes/presdecs/pd1974/pd_442_1974.html'
      },
      {
         label: 'Republic Act No. 8424, Tax Reform Act of 1997, Section 23 (Lawphil)',
         href: 'https://lawphil.net/statutes/repacts/ra1997/ra_8424_1997.html'
      },
      {
         label: 'Bureau of Internal Revenue, digest of Revenue Memorandum Circular No. 12-2024, on converting foreign currency to pesos',
         href: 'https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2012-2024%20Final.pdf'
      },
      { label: 'Circle, USDC Risk Factors', href: 'https://www.circle.com/legal/usdc-risk-factors' },
      { label: 'FBI Internet Crime Complaint Center, work-from-home scams, 4 June 2024', href: 'https://www.ic3.gov/PSA/2024/PSA240604' },
      {
         label: 'US Federal Trade Commission, What To Know About Cryptocurrency and Scams',
         href: 'https://consumer.ftc.gov/articles/what-know-about-cryptocurrency-scams'
      },
      {
         label: 'US Federal Trade Commission, How To Spot, Avoid, and Report Fake Check Scams, on overpayment',
         href: 'https://consumer.ftc.gov/articles/how-spot-avoid-and-report-fake-check-scams'
      }
   ],
   related: [
      '/learn/usdc-to-gcash',
      '/learn/usdc-base-ethereum-solana-which-network',
      '/learn/client-not-paying-freelancer-philippines',
      '/learn/what-is-usdc',
      '/learn/irregular-income-budget-freelancer',
      '/learn/paypal-payment-on-hold-philippines'
   ],
   image: '/landing/assets/icons/usd-php-coins.png',
   imageAlt: 'A gold coin with a dollar sign next to a gold coin with a peso sign'
});
