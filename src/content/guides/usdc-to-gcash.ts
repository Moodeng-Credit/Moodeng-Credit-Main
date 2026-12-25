import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'usdc-to-gcash',
   kind: 'guide',
   title: 'USDC to GCash: how to turn USDC into pesos, step by step',
   seoTitle: 'USDC to GCash: How to Cash Out to Pesos | Moodeng Credit',
   metaDescription:
      'Receive USDC in GCrypto, sell it for pesos, and move the pesos to your GCash wallet. The right coin name, waiting times, limits, and PDAX as a backup.',
   dek: 'The taps in order, the coin name that matters, and a message you can copy for the person who is paying you.',
   category: 'Cashing out',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 6,
   keywords: [
      'usdc to gcash',
      'how to convert usdc to php gcash',
      'gcrypto sell usdc',
      'how to withdraw from gcrypto to gcash wallet',
      'paano i-cash out ang USDC sa GCash'
   ],
   image: '/lessons/img/s2a.jpg',
   imageAlt: 'Moodeng the hippo smiles beside two phones and an open coin purse',
   quickAnswer: [
      'Yes, you can. USDC goes into **GCrypto**, the crypto part of GCash. You sell it there, then withdraw the pesos to your GCash wallet.',
      'If the sender uses the Base network, open **USDC (Base)**, also shown as **USDCBASE**. Plain "USDC" is a different network.',
      'It takes about 5 minutes when all goes well. GCash can also hold a transfer for a check, so do not plan around the fastest case.',
      'No GCrypto account? **PDAX** can sell the USDC and send the pesos to a bank, GCash or Maya.'
   ],
   sections: [
      {
         heading: 'What do you need before anyone sends you USDC?',
         blocks: [
            {
               type: 'ul',
               items: [
                  '**A Fully Verified GCash account.** You must be 18 or older, with a verified email and a profile updated in the last 3 years.',
                  '**GCrypto, already open.** Each person can have only one GCrypto account.',
                  '**An email inbox you can open now.** Alerts and some codes go there.',
                  '**Room in your limit.** As of December 2026, GCash lists ₱100,000 a month from GCrypto to your GCash wallet if you are Fully Verified, and ₱500,000 for GCash Plus.',
                  '**The network name, in writing.** Ask the sender. Do not guess.'
               ]
            },
            {
               type: 'p',
               text: 'GCash says GCrypto is powered by PDAX. That is why a GCrypto code can come from a PDAX email address.'
            }
         ]
      },
      {
         heading: 'How do you cash out USDC with GCrypto?',
         blocks: [
            {
               type: 'steps',
               items: [
                  { title: 'Open GCrypto', text: 'It is inside the GCash app. Look under **View All**, or search for it.' },
                  {
                     title: 'Copy your address',
                     text: 'Tap **USDC (Base)**, then **Receive**. Copy the address, or save the QR code.'
                  },
                  {
                     title: 'Give the address to the sender',
                     text: "Paste it, never type it. Then compare the **whole address**, the middle too. Scammers make addresses with the same start and end. Is the USDC in your own wallet? Paste the address on that app's send screen."
                  },
                  {
                     title: 'Wait until the USDC shows',
                     text: 'Look in GCrypto and in your email. Do not ask for a second transfer because the first one is slow.'
                  },
                  {
                     title: 'Sell it for pesos',
                     text: 'Tap **Trade**, then **Sell**, then **USDC (Base)**. Read the peso amount before you confirm.'
                  },
                  {
                     title: 'Move the pesos to your GCash wallet',
                     text: 'Under **Peso Balance**, tap **Withdraw**. Type the amount, tap Continue, and enter the code sent to your GCash number.'
                  }
               ]
            },
            {
               type: 'image',
               src: '/cashout-guides/gcrypto/step2-withdraw.webp',
               alt: 'GCrypto screen with the Peso Balance and the Withdraw button marked in yellow',
               caption: 'The last tap: Peso Balance, then Withdraw.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Read the coin name twice',
               text: 'GCrypto lists more than one USDC. If the money comes on Base, the coin you open must say **USDC (Base)** or **USDCBASE**. USDC sent on the wrong network can get stuck or be lost for good. Not sure? See [which USDC network to pick](/learn/usdc-base-ethereum-solana-which-network).'
            },
            {
               type: 'p',
               text: 'Is this money a Moodeng Credit loan? Moodeng charges $0 to cash out, but the outside app can charge its own fee. Our own screens are in [how to cash out a Moodeng loan](/how-to-cash-out).'
            }
         ]
      },
      {
         heading: 'What should you tell the person who is paying you?',
         blocks: [
            { type: 'p', text: 'One clear message can prevent a lost transfer. Copy this one and paste your address at the end.' },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Copy this message',
               text: 'Hi! I can receive USDC on the **Base** network only. Please send a small test first, for example 2 USDC. I will tell you when it arrives, then you can send the rest. Here is my address:'
            },
            {
               type: 'p',
               text: 'GCash also suggests a small test the first time you use a new address. The sender pays the network fee twice this way, so agree on it first. You can sell the test amount later, together with the rest.'
            }
         ]
      },
      {
         heading: 'How many pesos will you really get?',
         blocks: [
            {
               type: 'p',
               text: 'Trust the amount on the Sell screen. It can be lower than the dollar rate you find in a search, because GCash puts its fees inside the price.'
            },
            {
               type: 'table',
               caption: 'What GCash lists, as of December 2026',
               head: ['Step', 'Cost to you'],
               rows: [
                  ['Receive USDC', 'None listed. The sender pays the network fee.'],
                  ['Sell for pesos', 'Fees are already inside the price you see. The price updates every 10 seconds.'],
                  ['Withdraw to your GCash wallet', 'None listed.']
               ]
            },
            {
               type: 'p',
               text: 'Want to know what the change costs you? Divide the pesos on the Sell screen by the USDC you are selling. Then compare that with the dollar rate of the day.'
            },
            {
               type: 'p',
               text: 'Only cashing out 1 or 2 USDC? Every coin has a smallest order. The GCash table did not show a line for USDC (Base) when we checked, so look at the Sell screen before you count on it.'
            }
         ]
      },
      {
         heading: 'How long does USDC to GCash take?',
         blocks: [
            {
               type: 'table',
               caption: 'Waiting times, as of December 2026',
               head: ['Stage', 'When all goes well', 'When it is held or slow'],
               rows: [
                  ['USDC arrives', 'A few minutes', 'Security review: 60 to 120 minutes. Busy network: 60 to 120 more.'],
                  ['Sale to pesos', 'Right away', 'Up to 2 business days if the order has a problem'],
                  ['Pesos reach your wallet', 'A few minutes', '1 to 2 hours, in rare cases']
               ]
            },
            {
               type: 'p',
               text: 'If a bill is due tonight, do not bet on the middle column. Start in the morning, or a day early.'
            }
         ]
      },
      {
         heading: 'When should you use PDAX?',
         blocks: [
            {
               type: 'p',
               text: 'Use PDAX when you cannot open GCrypto, or when you want the pesos in a bank or in Maya. Open the account early.'
            },
            {
               type: 'table',
               caption: 'GCrypto and PDAX side by side',
               head: ['What', 'GCrypto', 'PDAX'],
               rows: [
                  ['Coin to open', 'USDC (Base)', 'USDCBASE'],
                  ['Pesos go to', 'Your GCash wallet', 'A bank, GCash or Maya'],
                  ['Usual time', 'About 5 minutes', 'About 30 minutes, sometimes longer'],
                  ['New account', 'Needs Fully Verified GCash', 'PDAX says the check can take up to 72 hours'],
                  ['Cost', 'Inside the sell price', 'PDAX may charge a fee. Check the screen.']
               ]
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Get your PDAX address',
                     text: 'Tap **Portfolio**, **Deposit**, **USDCBASE**. Copy the address and send the USDC there.'
                  },
                  {
                     title: 'Look at your peso balance first',
                     text: 'PDAX often changes the USDC into pesos for you. If it still shows USDCBASE, tap **Markets**, **USDCBASE/PHP**, **Sell**.'
                  },
                  {
                     title: 'Cash out',
                     text: 'Tap **Portfolio**, then **Cash out**. Pick your bank or e-wallet, type the amount and the account number, then the code from your email. PDAX treats a submitted cash-out as final, so check the number first.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'PDAX also says it credits deposits from some kinds of wallets by hand, and those take longer. If yours is slow, ask PDAX support. Do not send again.'
            }
         ]
      },
      {
         heading: 'What if something goes wrong?',
         blocks: [
            {
               type: 'ul',
               items: [
                  '**Nothing after the times above?** Do not send more. Follow [USDC not showing in GCrypto](/learn/usdc-not-received-gcrypto).',
                  '**Someone offers a better rate on Facebook or Telegram?** Do not sell to a stranger. GCash warns about fake buyers who ask for the crypto before they pay.',
                  '**"Support" sends you a message first?** GCash says it never asks for your MPIN or OTP. A "verification fee" is also a scam.',
                  '**All done?** Save the GCrypto and GCash history. If this is your pay, it can help as [proof of income without a payslip](/learn/proof-of-income-without-payslip).'
               ]
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Can USDC go straight into my GCash balance?',
         answer:
            'No. It lands in GCrypto, which is a separate wallet inside the app. It becomes GCash money only after you sell it and withdraw the pesos.'
      },
      {
         question: 'I gave the sender the wrong address. What now?',
         answer:
            'Tell the sender to stop, then send the address from the USDC (Base) screen. If the USDC is already on its way, read [what to do after a wrong-network transfer](/learn/sent-usdc-wrong-network) before you do anything else.'
      },
      {
         question: 'Can I get the pesos in Maya?',
         answer: 'Yes, through PDAX. Sell the USDC there and choose Maya when you cash out. Do not send the USDC itself to a Maya address.'
      },
      {
         question: 'Can I cash out a Moodeng Credit loan with Coins.ph?',
         answer: 'Coins.ph no longer works with Moodeng. Please use GCrypto (GCash) or PDAX.'
      },
      {
         question: 'Do I have to sell all my USDC at once?',
         answer:
            'No, you can sell a part. Just remember that USDC left in an app is not a bank deposit. New to it? Start with [what USDC is](/learn/what-is-usdc).'
      }
   ],
   sources: [
      {
         label: 'GCash Help, How to create a GCrypto account',
         href: 'https://help.gcash.com/hc/en-us/articles/9781079085081-How-to-create-a-GCrypto-account'
      },
      { label: 'GCash Help, What is GCrypto?', href: 'https://help.gcash.com/hc/en-us/articles/47624429776025-What-is-GCrypto' },
      {
         label: 'GCash Help, GCrypto coins and networks',
         href: 'https://help.gcash.com/hc/en-us/articles/9781218166041-GCrypto-coins-and-networks'
      },
      {
         label: 'GCash Help, How to receive crypto on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/10203149752601-How-to-receive-crypto-on-GCrypto'
      },
      {
         label: 'GCash Help, How to sell crypto on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/31306888871833-How-to-sell-crypto-on-GCrypto'
      },
      {
         label: 'GCash Help, How to withdraw from GCrypto Trading Wallet',
         href: 'https://help.gcash.com/hc/en-us/articles/31304830152089-How-to-withdraw-from-GCrypto-Trading-Wallet'
      },
      { label: 'GCash Help, GCrypto fees', href: 'https://help.gcash.com/hc/en-us/articles/22747167650201-GCrypto-fees' },
      {
         label: 'GCash Help, GCrypto transaction limits',
         href: 'https://help.gcash.com/hc/en-us/articles/31303981320473-GCrypto-transaction-limits'
      },
      { label: 'GCash Help, GCrypto order limits', href: 'https://help.gcash.com/hc/en-us/articles/31305985539865-GCrypto-order-limits' },
      {
         label: 'GCash Help, GCrypto transaction not reflected (reviews, test amounts, scams)',
         href: 'https://help.gcash.com/hc/en-us/articles/31310333948697-GCrypto-transaction-not-reflected'
      },
      {
         label: "GCash Help, Can't place a buy or sell order on GCrypto",
         href: 'https://help.gcash.com/hc/en-us/articles/31309437398041-Can-t-place-a-buy-or-sell-order-on-GCrypto'
      },
      {
         label: 'GCash Help, How can I protect my GCash account?',
         href: 'https://help.gcash.com/hc/en-us/articles/19578518834457-How-can-I-protect-my-GCash-account'
      },
      {
         label: 'PDAX Support, networks for each coin',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097292-what-networks-can-i-use-to-transfer-cryptocurrencies-to-and-from-my-pdax-wallet-'
      },
      {
         label: 'PDAX Support, How to cash out using banks and e-wallets',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097116-how-to-cash-out-using-banks-e-wallets-'
      },
      {
         label: 'PDAX Support, deposits from contract-based wallets',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097341-can-i-deposit-eth-usdt-usdc-in-my-pdax-wallet-if-it-comes-from-contract-based-eth-usdt-usdc-wallets-'
      },
      {
         label: 'PDAX Support, how long account verification takes',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097550-how-long-will-account-verification-take-'
      },
      {
         label: 'MetaMask Help, look-alike addresses (address poisoning)',
         href: 'https://support.metamask.com/stay-safe/protect-yourself/wallet-and-hardware/address-poisoning-scams/'
      }
   ],
   related: [
      '/how-to-cash-out',
      '/learn/usdc-not-received-gcrypto',
      '/learn/usdc-base-ethereum-solana-which-network',
      '/learn/how-to-buy-usdc-gcash',
      '/blogs/get-paid-in-usdc-freelancer-philippines',
      '/learn/what-is-usdc'
   ]
});
