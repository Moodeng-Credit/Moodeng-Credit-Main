import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'usdc-not-received-gcrypto',
   kind: 'guide',
   title: 'USDC not showing in GCrypto or PDAX? How to check a transfer',
   seoTitle: 'USDC Not Received in GCrypto or PDAX? Check This | Moodeng Credit',
   metaDescription:
      'The sender says "sent" but GCrypto or PDAX shows nothing. See how long to wait, how to look up the transfer yourself, and what to tell support.',
   dek: 'Slow or lost? You can find out yourself in about five minutes, without giving anyone your password or codes.',
   category: 'Cashing out',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'gcrypto usdc not received',
      'gcrypto transaction not reflected',
      'hindi pumasok ang USDC sa GCrypto',
      'usdc pending gcash',
      'pdax deposit not credited',
      'how long does usdc transfer take'
   ],
   quickAnswer: [
      '**Look inside the app first.** Open the right coin (USDCBASE is separate from USDC) and the transaction history. On PDAX, check your peso balance too.',
      '**Then ask the sender for the transaction hash** and look it up on a block explorer. It shows if the money moved, on which network, and to which address.',
      '**If the explorer says success, right network, right address: wait.** GCash says a security review can take 60 to 120 minutes, and a busy network can add 60 to 120 more.',
      '**Still nothing after that? Contact official support** with the hash. Never give anyone an OTP, MPIN or recovery phrase.'
   ],
   sections: [
      {
         heading: 'Did it arrive somewhere you did not look?',
         blocks: [
            { type: 'p', text: 'Hindi pumasok ang USDC? Rule out these three places before you worry.' },
            {
               type: 'ul',
               items: [
                  '**The other USDC in GCrypto.** USDCBASE, USDC and USDCSOL are [different networks](/learn/usdc-base-ethereum-solana-which-network) with separate balances. Open the one whose address you gave.',
                  '**Your GCrypto Transaction History and your email.** GCash sends an email about the transfer. Look in spam too, and check that GCrypto is not still linked to your old email.',
                  '**Your peso balance in PDAX.** PDAX often changes USDC on Base into pesos for you. Zero USDC but more pesos than before? It has probably arrived.'
               ]
            },
            {
               type: 'p',
               text: 'USDC does not go straight to your main GCash balance. It lands in GCrypto, and you still have to [sell it and withdraw the pesos](/learn/usdc-to-gcash).'
            }
         ]
      },
      {
         heading: 'How long should you wait?',
         blocks: [
            {
               type: 'p',
               text: 'The network is quick. The app usually takes longer. These are the times each company gives, as of December 2026.'
            },
            {
               type: 'table',
               caption: 'Stated waiting times',
               head: ['Where it is', 'Stated time'],
               rows: [
                  ['Moving on Base', 'Under a second to settle, says Base'],
                  ['GCrypto security review', '60 to 120 minutes. GCash emails you.'],
                  ['Busy network, GCrypto', 'Wait another 60 to 120 minutes'],
                  ['GCrypto support', 'They contact you within 24 hours'],
                  ['PDAX', 'No fixed time given. You get an email when it is credited.']
               ]
            },
            {
               type: 'p',
               text: 'So for GCrypto, about four hours is a fair point to write to support. You can check the transfer yourself right now.'
            }
         ]
      },
      {
         heading: 'How do you look up a USDC transfer yourself?',
         blocks: [
            {
               type: 'p',
               text: 'You need the **transaction hash**, also called transaction ID or TxID. It is the receipt number of the transfer. On Base and Ethereum it is a long code that starts with 0x. The sender finds it in their own transaction history. A block explorer is a public website that shows every transfer on a network.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Ask for the hash and the network',
                     text: 'Then open that network\'s explorer yourself. For Base, one is [Blockscout](https://base.blockscout.com). Do not trust a link or screenshot from a stranger. A fake page can say "success" too.'
                  },
                  {
                     title: 'Search for the hash',
                     text: 'Paste it in the search box. You are only reading, so you never need to log in or connect a wallet.'
                  },
                  {
                     title: 'Read five things',
                     text: 'The status, the network, the coin and amount, the receiving address, and the time.'
                  },
                  {
                     title: 'Find the real receiving address',
                     text: 'Look at the line that shows the USDC moving. On Blockscout that is under **Token transfers**. The main "to" address higher up can be the coin\'s own program, so do not panic if that one is not yours.'
                  },
                  {
                     title: 'Compare it with your app',
                     text: 'Open the same coin in GCrypto and tap Receive, or tap Deposit in PDAX. Compare the **whole address**, the middle too. Fake look-alikes copy the start and the end.'
                  }
               ]
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Is it real USDC?',
               text: 'Anyone can make a coin and call it USDC. Circle publishes [the official USDC address for each network](https://developers.circle.com/stablecoins/usdc-contract-addresses). Compare it with the coin shown in the transfer. Use that address only for checking. Never send money to it.'
            }
         ]
      },
      {
         heading: 'What does the result mean?',
         blocks: [
            {
               type: 'table',
               caption: 'Match what you see with what to do',
               head: ['The explorer shows', 'What to do'],
               rows: [
                  [
                     'Nothing found',
                     "You may be on the wrong network's explorer, or it was not sent yet. Ask the sender for the network and the hash again."
                  ],
                  ['Pending', 'It is not finished. Wait, and do not ask for a second transfer.'],
                  ['Failed', 'It did not go through. Ask the sender to check their balance before they try again.'],
                  [
                     'Success, right network, right address',
                     "The money reached your app's address. The app has not shown it yet. Wait the stated time, then contact support."
                  ],
                  ['Success, different network', 'Stop here and read [what to do about a wrong network](/learn/sent-usdc-wrong-network).'],
                  ['Success, address is not yours', 'It went to someone else. Only the owner of that address can send it back.']
               ]
            },
            {
               type: 'p',
               text: 'Say a client sent 50 USDC at 2:00 p.m. At 2:20 your USDCBASE balance is zero. You paste the hash and see: success, Base, 50 USDC, and an address that matches yours. The network did its part, so you wait for the app. Still zero at 6:00 p.m.? Write to support with the message below.'
            }
         ]
      },
      {
         heading: 'Why does PDAX sometimes need the hash?',
         blocks: [
            {
               type: 'p',
               text: 'Some wallets run on a small program called a smart contract. PDAX says USDC sent from a contract-based wallet is **processed by hand** and can take longer. You send the transaction hash through its Contact Us form, and the team reviews it.'
            },
            {
               type: 'p',
               text: 'That page is from October 2025 and mentions only Ethereum (ERC-20) addresses. It does not say how long the review takes or whether Base is treated the same way. If the explorer shows success and PDAX shows nothing, send the hash early.'
            }
         ]
      },
      {
         heading: 'Who should you contact, and what should you say?',
         blocks: [
            {
               type: 'ul',
               items: [
                  "**Sent from another wallet to GCrypto:** GCash says to ask the sending wallet's support first, then GCash.",
                  "**Sent from GCrypto to another app:** ask the receiving app's support first, then GCash.",
                  '**Sent to PDAX:** file a ticket at support.pdax.ph or email support@pdax.ph.'
               ]
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Message for support',
               text: 'A USDC deposit has not shown in my account. Coin: USDCBASE. Network: Base. Amount: 50 USDC. Sent on: 5 January 2027, 2:00 p.m. Transaction hash: (paste it). My receiving address: (paste it). The explorer shows success and the address matches. Please check if it is under review.'
            },
            {
               type: 'p',
               text: 'Attach a screenshot of the explorer page and of your receiving screen, and keep the ticket number. If the explorer shows success, send the same message to both sides on the same day.'
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Support never needs your codes',
               text: 'GCash says it never asks for your MPIN or OTP, and that you should report only through Gigi or the GCash Help Center. You do not need a code to receive USDC. If someone asks for one to "release" your money, it is a scam. See [OTP and phishing scams](/learn/otp-sim-phishing-scams).'
            }
         ]
      },
      {
         heading: 'What if the USDC was for your Moodeng Credit loan?',
         blocks: [
            {
               type: 'p',
               text: '**Cashing out:** GCrypto usually takes about 5 minutes and PDAX about 30, and both can take longer. If it is not there after 10 minutes, tap "Not showing up after 10 minutes?" in the app.'
            },
            {
               type: 'p',
               text: '**Repaying:** USDC you just sent can take up to 30 minutes to show. Its arrival does not by itself mean the loan is paid. Go back to the Repay screen, tap Pay if the button is there, and stop only when the loan shows as paid. A late transfer does not move your due date, so message Moodeng before that date if something is stuck. The full steps are in [how to repay](/how-to-repay).'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Can I cancel a USDC transfer that has not arrived?',
         answer:
            "Not once it is finished. GCash does not reverse or refund a completed transfer. If the explorer still says pending, only the sender's own wallet might be able to stop it."
      },
      {
         question: 'Should I ask the sender to send it again?',
         answer:
            'Not until the first one is explained. If it is only slow, you will be paid twice and must send money back. If the network was wrong, the second one can go wrong the same way.'
      },
      {
         question: 'The sender only gave me a screenshot. Is that proof?',
         answer:
            'No. A screenshot can be edited, or can show a transfer that never finished. You can look up a hash yourself. If someone refuses to give it, treat the money as not sent.'
      },
      {
         question: 'Is it safe to share a transaction hash?',
         answer:
            'Yes. Nobody can take money with it. It does show the addresses and amounts, so share it with support or the sender, not in public groups.'
      }
   ],
   sources: [
      {
         label: 'GCash Help Center, GCrypto transaction not reflected (waiting times, who to contact)',
         href: 'https://help.gcash.com/hc/en-us/articles/31310333948697-GCrypto-transaction-not-reflected'
      },
      {
         label: "GCash Help Center, Can't send or receive crypto on GCrypto (checking the hash, 24-hour reply)",
         href: 'https://help.gcash.com/hc/en-us/articles/31309702924441-Can-t-send-or-receive-crypto-on-GCrypto'
      },
      {
         label: 'GCash Help Center, How to receive crypto on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/10203149752601-How-to-receive-crypto-on-GCrypto'
      },
      {
         label: "GCash Help Center, Didn't receive a verification code on GCrypto (old email still linked)",
         href: 'https://help.gcash.com/hc/en-us/articles/31309336362649-Didn-t-receive-a-verification-code-on-GCrypto'
      },
      {
         label: 'GCash Help Center, How can I protect my GCash account?',
         href: 'https://help.gcash.com/hc/en-us/articles/19578518834457-How-can-I-protect-my-GCash-account'
      },
      {
         label: "PDAX Support, Why hasn't my crypto deposit been credited to my account?",
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097259-why-hasn-t-my-crypto-deposit-been-credited-to-my-account-'
      },
      {
         label: 'PDAX Support, How do I deposit digital assets into my PDAX wallet? (email when credited)',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097160-how-do-i-deposit-digital-assets-into-my-pdax-wallet-'
      },
      {
         label: 'PDAX Support, deposits from contract-based wallets (October 2025)',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097341-can-i-deposit-eth-usdt-usdc-in-my-pdax-wallet-if-it-comes-from-contract-based-eth-usdt-usdc-wallets-'
      },
      {
         label: 'MetaMask Help, checking a transfer and its status on a block explorer',
         href: 'https://support.metamask.com/manage-crypto/move-crypto/send/funds-sent-on-wrong-network/'
      },
      {
         label: 'MetaMask Help, look-alike addresses (address poisoning)',
         href: 'https://support.metamask.com/stay-safe/protect-yourself/wallet-and-hardware/address-poisoning-scams/'
      },
      { label: 'Base documentation, how fast transfers settle', href: 'https://docs.base.org/get-started/base' },
      {
         label: 'Blockscout, how to read a blockchain transaction',
         href: 'https://www.blog.blockscout.com/how-to-read-a-blockchain-transaction-block-explorer-guide/'
      },
      {
         label: 'Circle, official USDC addresses on each network',
         href: 'https://developers.circle.com/stablecoins/usdc-contract-addresses'
      }
   ],
   related: [
      '/learn/sent-usdc-wrong-network',
      '/learn/usdc-base-ethereum-solana-which-network',
      '/learn/usdc-to-gcash',
      '/learn/otp-sim-phishing-scams',
      '/how-to-cash-out'
   ]
});
