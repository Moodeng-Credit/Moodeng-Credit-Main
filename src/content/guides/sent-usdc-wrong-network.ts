import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'sent-usdc-wrong-network',
   kind: 'guide',
   title: 'Sent USDC on the wrong network? What to do next',
   seoTitle: 'Sent USDC on the Wrong Network? What to Do | Moodeng Credit',
   metaDescription:
      'Nagkamali ng network? Find out who controls the address your USDC reached, what GCash and PDAX say about getting it back, and how to avoid fake helpers.',
   dek: 'Sometimes the money is still yours. Sometimes it is gone. This page helps you find out which, and keeps you from losing more.',
   category: 'Dollars and pesos',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'sent usdc wrong network',
      'wrong network gcrypto',
      'nagkamali ng network sa pag-send ng USDC',
      'usdc sent to ethereum instead of base',
      'can i recover usdc sent to wrong network',
      'world app usdc to gcash not received'
   ],
   quickAnswer: [
      '**Nobody can press undo.** GCash, PDAX and Circle, the company behind USDC, all say they cannot take a finished transfer back.',
      '**What matters is who controls the address it reached.** If it is your own wallet and you hold its recovery phrase, the USDC is often still yours, on the other network.',
      '**If it went to a GCrypto or PDAX address on a network the app does not support, expect a loss.** Still report it the same day with the transaction hash.',
      '**Do not pay anyone who offers to recover it,** and never share a recovery phrase, private key or OTP.'
   ],
   sections: [
      {
         heading: 'What should you do in the first ten minutes?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Stop sending',
                     text: 'Do not send a second transfer to "fix" the first one. Do not send a fee to anyone.'
                  },
                  {
                     title: 'Copy the transaction hash',
                     text: "It is in your sending app's history, also called TxID. Support uses this code to look up the transfer."
                  },
                  {
                     title: 'Write down two network names',
                     text: 'The one you sent on, and the one the receiver needed. Take screenshots of both screens.'
                  },
                  {
                     title: 'Keep it off Facebook',
                     text: 'A public post about lost USDC can bring fake helpers to your inbox.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'Next, make sure it really is the wrong network. GCash lists the network of USDCBASE as "Ethereum on Base (ETHBASE)", which looks wrong but is Base. If you have not looked up the transfer yet, [check it on a block explorer](/learn/usdc-not-received-gcrypto) first. It may only be slow.'
            }
         ]
      },
      {
         heading: 'Can you get the USDC back?',
         blocks: [
            { type: 'p', text: 'It depends on who holds the keys to the address where the USDC landed.' },
            {
               type: 'table',
               caption: 'Where it landed, and your real chances',
               head: ['Where it landed', 'Who controls it', 'Chances'],
               rows: [
                  ['Your own wallet, and you hold its recovery phrase', 'You', 'Good, if both networks use 0x addresses'],
                  ["A friend's own wallet, same case", 'Your friend', 'Good, if your friend will send it back'],
                  ['A GCrypto or PDAX address', 'The company', 'Poor. PDAX calls it a permanent loss.'],
                  ['An address nobody you know owns', 'A stranger, or nobody', 'Close to none'],
                  ['A different system, such as Solana and Ethereum mixed', 'Often nobody', 'Close to none']
               ]
            }
         ]
      },
      {
         heading: 'It landed in your own wallet: what now?',
         blocks: [
            {
               type: 'p',
               text: 'Your USDC may be there, out of view. Ethereum, Base, Polygon and Arbitrum use the same kind of address, and one recovery phrase gives you the same address on all of them. The wallet only needs to look at the right network.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Switch the network in your wallet',
                     text: 'Choose the network you really sent on, for example Ethereum.'
                  },
                  {
                     title: 'Show the coin',
                     text: "If the balance is still zero, add USDC by hand. Copy its address for that network from [Circle's official list](https://developers.circle.com/stablecoins/usdc-contract-addresses), not from a search result or a chat. Use it only to show the coin. **Never send money to it.**"
                  },
                  {
                     title: 'Check the cost before you move it',
                     text: "Moving it usually needs a little of that network's own coin for the fee. On Ethereum that can be a lot for a small amount. If you do send it on, the coin name and network on the receiving screen must match where it is now."
                  }
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'This does not cover app addresses',
               text: 'It works only when **you** hold the recovery phrase. An address from GCrypto, PDAX or any app you open with a login is different, even if it also starts with 0x. And no real fix ever asks you to type your phrase into a website.'
            }
         ]
      },
      {
         heading: 'It went to GCrypto or PDAX: what do they say?',
         blocks: [
            { type: 'h3', text: 'GCrypto' },
            {
               type: 'p',
               text: "GCash gives no refund for a finished GCrypto transfer. For USDC, its help page names three networks: Ethereum, Base and Solana. Its example of a mismatch is World App, which uses World Chain. GCrypto does not support that network. GCash asks you to contact the sending wallet's support first, then GCash."
            },
            { type: 'h3', text: 'PDAX' },
            {
               type: 'p',
               text: 'PDAX says the wrong network means a permanent loss of funds. It also has a page on "unclaimed" deposits, which covers unsupported networks. That page says you should not expect to get them back in most cases, but asks you to email support@pdax.ph quickly so the team can review the transfer.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'PDAX charges a monthly penalty, so write the same day',
               text: 'As of December 2026, PDAX takes **3% of the amount or ₱3,000 a month, whichever is higher**, from unclaimed deposits. If what is left is worth less than ₱3,000, the penalty takes it all and you can no longer claim it.'
            },
            {
               type: 'p',
               text: "An example with PDAX's own dates: you send USDC worth ₱2,500 on 8 January, on a network it does not support. The first penalty comes on 20 February. After that day there is nothing left to claim. For a deposit made from the 21st to the end of the month, the first penalty comes one month later."
            },
            { type: 'h3', text: 'A network they do support, but the wrong coin' },
            {
               type: 'p',
               text: "Say you copied the USDCBASE address but the USDC went out on Ethereum. The app also lists USDC on Ethereum, so look at that coin's balance too, then ask support. Neither help page promises to credit it."
            },
            { type: 'h3', text: 'Another exchange' },
            {
               type: 'p',
               text: 'Open its official help center yourself. Check if it handles wrong-network deposits, and at what fee.'
            }
         ]
      },
      {
         heading: 'What if you were repaying a Moodeng Credit loan?',
         blocks: [
            {
               type: 'p',
               text: 'Moodeng Credit works with USDC on Base only. USDC sent on another network may not be recoverable, and Moodeng cannot reverse a blockchain transfer. Do not count on the "own wallet" case above for your Moodeng address.'
            },
            {
               type: 'ul',
               items: [
                  '**Your loan is still due on the date you picked.** Sending USDC does not by itself mean the loan is paid.',
                  '**Message Moodeng before the due date,** in the app chat or at support@moodeng.app. Give the hash, the network, the amount and the time.',
                  '**To pay again,** follow [how to buy USDC in GCash and send it on Base](/learn/how-to-buy-usdc-gcash). The [GCrypto picture guide](/gcrypto) shows each screen. Then go back to the Repay screen, tap Pay if the button is there, and check that the loan shows as paid.'
               ]
            }
         ]
      },
      {
         heading: 'How do you spot a fake recovery agent?',
         blocks: [
            {
               type: 'p',
               text: 'In October 2025 the SEC warned about pages and groups that offer to recover lost money, then ask for a fee or personal details, as reported by NewsLine Philippines. Some pretend to work with the government or the police.'
            },
            {
               type: 'ul',
               items: [
                  'They message you first.',
                  'They want a fee, a "tax" or a deposit before anything happens.',
                  'They say the money is already found and only needs to be "released".',
                  'They ask for your recovery phrase, private key, OTP or MPIN.',
                  'They ask you to connect your wallet or share your screen.'
               ]
            },
            {
               type: 'p',
               text: 'One of these is enough to walk away. With a real exchange, **you** start the request from your own account, and any fee is in its official help center. The rest works like a [loan processing fee scam](/learn/loan-processing-fee-scam).'
            }
         ]
      },
      {
         heading: 'How do you avoid this next time?',
         blocks: [
            {
               type: 'p',
               text: 'Open the receiving screen first, read the network name, pick the same one, and send a small test. The names to look for in each app are in [which USDC network to pick](/learn/usdc-base-ethereum-solana-which-network). This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'I sent plain USDC from GCrypto, not USDCBASE. Is it gone?',
         answer:
            "Not always. Look up the hash to see the network it used. If the receiver holds the recovery phrase of that wallet, they can switch to that network and look for it. If the address belongs to an app, only that app's support can tell you."
      },
      {
         question: 'Can Circle freeze the transfer and send it back to me?',
         answer:
            'No. Circle says it cannot reverse or recall a transfer. It can block addresses linked to illegal activity, but that is not a refund service for mistakes.'
      },
      {
         question: 'Will the money come back by itself after a few days?',
         answer: 'Do not expect it. A finished transfer does not bounce back. Report it instead of waiting.'
      },
      {
         question: 'Can I complain to the BSP if the app will not help?',
         answer:
            'Yes, if the company is supervised by the BSP. The BSP wants you to go to the company first, so keep your ticket number. If you are not satisfied, use BOB, the chatbot on bsp.gov.ph. A complaint cannot undo the transfer.'
      },
      {
         question: 'Is a bridge a way to fix it?',
         answer: 'Only if the USDC is in a wallet you control. A bridge cannot pull coins out of an address that belongs to someone else.'
      }
   ],
   sources: [
      {
         label: 'GCash Help Center, GCrypto transaction not reflected (USDC networks, World App, no reversal)',
         href: 'https://help.gcash.com/hc/en-us/articles/31310333948697-GCrypto-transaction-not-reflected'
      },
      {
         label: 'GCash Help Center, GCrypto coins and networks',
         href: 'https://help.gcash.com/hc/en-us/articles/9781218166041-GCrypto-coins-and-networks'
      },
      {
         label: 'PDAX Support, supported networks and what happens on the wrong one',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097292-what-networks-can-i-use-to-transfer-cryptocurrencies-to-and-from-my-pdax-wallet-'
      },
      {
         label: 'PDAX Support, Unclaimed Asset and Funds (penalty and dates, updated October 2026)',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000155276-unclaimed-asset-and-funds'
      },
      {
         label: 'BSP, how to file a complaint against a BSP-supervised company (September 2025)',
         href: 'https://www.bsp.gov.ph/Inclusive%20Finance/How-to-file-a-complaint-with-BSP-CAM-Sep2025.pdf'
      },
      { label: 'Circle, USDC Terms (transfers are irreversible)', href: 'https://www.circle.com/legal/usdc-terms' },
      {
         label: 'Circle, official USDC addresses on each network',
         href: 'https://developers.circle.com/stablecoins/usdc-contract-addresses'
      },
      {
         label: 'MetaMask Help, I sent crypto to the wrong place (same address on similar networks)',
         href: 'https://support.metamask.com/manage-crypto/move-crypto/send/funds-sent-on-wrong-network/'
      },
      {
         label: 'NewsLine Philippines, SEC warning on fake recovery agents, October 2025',
         href: 'https://newsline.ph/regulator-flags-bogus-groups-posing-as-recovery-agents-online/'
      },
      {
         label: 'US Commodity Futures Trading Commission, warning signs of recovery fraud',
         href: 'https://www.cftc.gov/LearnAndProtect/AdvisoriesAndArticles/RecoveryFrauds.html'
      }
   ],
   related: [
      '/learn/usdc-base-ethereum-solana-which-network',
      '/learn/usdc-not-received-gcrypto',
      '/learn/loan-processing-fee-scam',
      '/learn/otp-sim-phishing-scams',
      '/learn/usdc-to-gcash',
      '/how-to-repay'
   ]
});
