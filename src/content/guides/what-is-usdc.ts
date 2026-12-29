import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'what-is-usdc',
   kind: 'lesson',
   title: 'What is USDC? The digital dollar, explained for first-time users',
   seoTitle: 'What Is USDC? A Digital Dollar in Plain Words | Moodeng Credit',
   metaDescription:
      'USDC is a digital dollar made to equal one US dollar. See what stands behind it, how it differs from a bank deposit, and what to check before you accept it.',
   dek: 'A client, a lender or a relative says they will send you USDC. Here is what that is, what it is not, and what to check before you say yes.',
   category: 'Dollars and pesos',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 6,
   keywords: ['what is usdc philippines', 'ano ang USDC', 'legit ba ang USDC', 'is usdc safe', 'usdc digital dollar gcash'],
   image: '/lessons/img/s3b.jpg',
   imageAlt: 'Moodeng the hippo holds a big blue coin with a dollar sign, next to a phone',
   quickAnswer: [
      'USDC is **a digital dollar** issued by a company called Circle. One USDC is made to equal one US dollar.',
      'It is a real coin, but it is **not a bank deposit, not legal tender in the Philippines, and not covered by PDIC**.',
      'It moves on networks such as Base. The sender and the receiver must use the same one, and **a finished transfer cannot be taken back**.',
      'To spend it here, you sell it for pesos in an app, for example [GCrypto inside GCash](/learn/usdc-to-gcash).'
   ],
   sections: [
      {
         heading: 'What is USDC in plain words?',
         blocks: [
            {
               type: 'p',
               text: 'One USDC is a digital token that stands for one US dollar. Circle, a company and not a government, makes new USDC when a business hands it dollars. When a business gives USDC back, Circle returns the dollars and removes those tokens.'
            },
            {
               type: 'p',
               text: 'You do not deal with Circle yourself. You see USDC as a balance in an app or a wallet, much like you see pesos in an e-wallet. You can hold a part of one, such as 0.50 USDC.'
            },
            {
               type: 'p',
               text: 'You may also hear the word **stablecoin**. It means a coin designed to keep a steady value. For USDC, that value is one dollar.'
            }
         ]
      },
      {
         heading: 'What stands behind each USDC?',
         blocks: [
            {
               type: 'p',
               text: 'Circle says USDC is fully backed by cash and by assets that can quickly be turned into cash. Every month it publishes a report on these reserves, with checks by a Big Four accounting firm.'
            },
            { type: 'p', text: 'Know the two limits of that promise:' },
            {
               type: 'ul',
               items: [
                  '**It comes from a company.** No government guarantees it.',
                  '**You cannot swap with Circle directly.** That service is for banks, exchanges and other large institutions. Everyone else sells USDC in an app, at the price the app shows.'
               ]
            }
         ]
      },
      {
         heading: 'How is USDC different from money in a bank?',
         blocks: [
            {
               type: 'table',
               caption: 'As of December 2026',
               head: ['Question', 'Money in a Philippine bank', 'USDC'],
               rows: [
                  ['What is it?', 'A deposit that the bank owes you', 'A digital token made to equal one US dollar'],
                  ['Is it insured?', 'Yes, by PDIC, up to ₱1 million per depositor, per bank', 'No'],
                  ['What must match when you send?', 'Bank and account number', 'Coin, network and address'],
                  ['Sent it to the wrong place?', 'Call your bank right away', 'It cannot be reversed'],
                  ['Paying a bill in the Philippines?', 'Pay in pesos', 'Sell it for pesos first']
               ]
            },
            {
               type: 'p',
               text: 'This is why USDC works best as a way to move money. Receive it, change it into pesos, then keep your savings in a place made for savings.'
            }
         ]
      },
      {
         heading: 'Legit ba ang USDC, and can it lose value?',
         blocks: [
            {
               type: 'p',
               text: '**The coin is real.** Circle issues it, and both GCash and PDAX list it in their apps. That says nothing about the person who offers it to you. A scammer can use a real coin, the same way a scammer can use real pesos.'
            },
            {
               type: 'p',
               text: '**Its value can slip.** Circle itself says it does not guarantee that one USDC will equal one dollar on every platform. Over one weekend in March 2023, USDC traded below a dollar because part of its reserves was stuck in a US bank that had failed. It recovered that Monday. It was designed to hold steady, and that is not a guarantee.'
            },
            {
               type: 'p',
               text: 'Want to know what the central bank says? We went through its papers in [is USDC legal in the Philippines](/learn/is-usdc-legal-philippines).'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'USDC is not made to grow',
               text: 'If someone promises you profit for sending them USDC, or asks for a fee to "release" USDC that is waiting for you, stop. GCash lists fake investments, fake buyers and fake support staff among the common crypto scams.'
            }
         ]
      },
      {
         heading: 'Why does the app show more than one USDC?',
         blocks: [
            {
               type: 'p',
               text: 'Because USDC travels on many networks. Circle counted 39 of them in December 2026. Think of USDC as the passenger and the network as the jeep. If that jeep does not stop at your app, your money does not arrive.'
            },
            {
               type: 'table',
               caption: 'Names you may see in GCrypto',
               head: ['Name on the screen', 'What it means'],
               rows: [
                  ['**USDC (Base)** or **USDCBASE**', 'USDC on the Base network. One coin, two labels.'],
                  ['**USDCSOL**', 'USDC on the Solana network.'],
                  ['**USDC**, with nothing after it', 'USDC on a different network. Not Base.']
               ]
            },
            {
               type: 'p',
               text: 'Each one is worth about a dollar, but you cannot mix them in a transfer. If you have to choose, read [which USDC network to pick](/learn/usdc-base-ethereum-solana-which-network) first.'
            }
         ]
      },
      {
         heading: 'What do people use USDC for?',
         blocks: [
            {
               type: 'ul',
               items: [
                  '**Pay from a client abroad.** Some clients offer it in place of a bank transfer. See [what to check before you get paid in USDC](/blogs/get-paid-in-usdc-freelancer-philippines).',
                  '**Money from family or friends overseas.** The sender buys USDC there, and you sell it here.',
                  '**Small online loans.** Moodeng Credit is one example. A funded loan arrives as USDC, and you turn it into pesos. The steps are in [how it works](/how-it-works). Thinking of lending instead? Read [how lending USDC works and what can go wrong](/blogs/lending-usdc-to-real-people) first.'
               ]
            }
         ]
      },
      {
         heading: 'What should you check before you say yes to USDC?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Who is sending it, and why?',
                     text: 'A client you have a contract with is one thing. A stranger who wants to "pass money through you" is another. Say no to that.'
                  },
                  { title: 'Which network?', text: 'Ask for the name in writing. "USDC" alone is not a full answer.' },
                  {
                     title: 'Can your app receive that exact coin?',
                     text: 'Open the coin in your app and look at the Receive screen before you send anyone your address.'
                  },
                  {
                     title: 'How many pesos will you really get?',
                     text: 'Look at the Sell screen in the app you will use. It can show less than the dollar rate you see in a search.'
                  },
                  {
                     title: 'Can you wait a few hours?',
                     text: 'Transfers can be quick, but an app can hold one for a check. GCash gives 60 to 120 minutes for a security review.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'Here is how that looks. Say a new client offers you 100 USDC. You agree on Base, and you ask for 5 USDC first. The 5 arrives, you sell it, and you see the pesos in your wallet. Now you ask for the other 95. If something was wrong, only 5 was at risk.'
            }
         ]
      },
      {
         heading: 'How do you change USDC to pesos, or pesos to USDC?',
         blocks: [
            {
               type: 'p',
               text: 'Both ways go through an app that handles pesos and USDC. To get pesos, follow [USDC to GCash, step by step](/learn/usdc-to-gcash). It also covers PDAX, which can pay out to a bank. To get USDC, follow [how to buy USDC in GCash and send it](/learn/how-to-buy-usdc-gcash).'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is USDC the same as USDT?',
         answer:
            'No. They are two coins from two companies. Circle issues USDC and Tether issues USDT. If someone asks for one, do not send the other.'
      },
      {
         question: 'Is USDC like Bitcoin?',
         answer:
            'Both are digital coins that move on a blockchain. The difference is the goal. USDC is designed to stay at one US dollar. The value of Bitcoin is not tied to any currency.'
      },
      {
         question: 'Do I need a bank account to receive USDC?',
         answer:
            'Not always. With GCrypto, the pesos go to your GCash wallet. You do need to verify your ID, because GCash opens GCrypto only to Fully Verified users aged 18 and up.'
      },
      {
         question: 'What happens to my USDC if the app closes?',
         answer:
            'There is no deposit insurance to claim. Bangko Sentral says virtual currencies are not deposits, so PDIC does not pay for them. That is a good reason not to leave a large amount in any app.'
      },
      {
         question: 'Can Circle or GCash return USDC that I sent by mistake?',
         answer:
            'Circle says it cannot reverse or recall a transfer, and GCash says finished transfers are final. Your best chance is the person or the app that received it.'
      }
   ],
   sources: [
      { label: 'Circle, USDC (what it is, reserves, networks, who can redeem)', href: 'https://www.circle.com/usdc' },
      {
         label: 'Circle, USDC Risk Factors (value on other platforms, no deposit insurance, no reversal)',
         href: 'https://www.circle.com/legal/usdc-risk-factors'
      },
      { label: 'Tether, How it works (who issues USDT)', href: 'https://tether.to/en/how-it-works/' },
      {
         label: 'US Federal Reserve, FEDS Notes, on USDC during the March 2023 bank failure',
         href: 'https://www.federalreserve.gov/econres/notes/feds-notes/in-the-shadow-of-bank-run-lessons-from-the-silicon-valley-bank-failure-and-its-impact-on-stablecoins-20251217.html'
      },
      {
         label: 'BSP, M-Regulations, Section 101-M, definition of virtual assets, updated as of 30 June 2026',
         href: 'https://www.bsp.gov.ph/Regulations/MORNBFI/202606_MORNBFI/M%20Regulations.pdf'
      },
      {
         label: 'BSP, FAQs on Virtual Currencies, on PDIC and deposits',
         href: 'https://www.bsp.gov.ph/Media_and_Research/Primers%20Faqs/VC.pdf'
      },
      { label: 'PDIC, New Maximum Deposit Insurance Coverage', href: 'https://www.pdic.gov.ph/mdic' },
      {
         label: 'GCash Help, GCrypto coins and networks',
         href: 'https://help.gcash.com/hc/en-us/articles/9781218166041-GCrypto-coins-and-networks'
      },
      {
         label: 'GCash Help, GCrypto transaction not reflected (review time, common scams, no reversal)',
         href: 'https://help.gcash.com/hc/en-us/articles/31310333948697-GCrypto-transaction-not-reflected'
      },
      {
         label: 'GCash Help, How to create a GCrypto account',
         href: 'https://help.gcash.com/hc/en-us/articles/9781079085081-How-to-create-a-GCrypto-account'
      },
      {
         label: 'PDAX Support, networks for each coin',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097292-what-networks-can-i-use-to-transfer-cryptocurrencies-to-and-from-my-pdax-wallet-'
      }
   ],
   related: [
      '/learn/usdc-to-gcash',
      '/learn/how-to-buy-usdc-gcash',
      '/learn/usdc-base-ethereum-solana-which-network',
      '/blogs/get-paid-in-usdc-freelancer-philippines',
      '/learn/is-usdc-legal-philippines'
   ]
});
