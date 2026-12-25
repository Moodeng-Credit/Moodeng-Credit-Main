import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'usdc-base-ethereum-solana-which-network',
   kind: 'guide',
   title: 'Base, Ethereum or Solana? Which USDC network to pick in GCrypto and PDAX',
   seoTitle: 'USDC Network in GCash: Base, Ethereum or Solana | Moodeng Credit',
   metaDescription:
      'USDCBASE, USDC or USDCSOL? See what each USDC name means in GCrypto and PDAX, which network it uses, and how to check before you send any money.',
   dek: 'The app asks for a network, and a wrong tap can lose the money. Here are the exact names you will see, and a two-minute check before you send.',
   category: 'Dollars and pesos',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'usdc base network gcash',
      'usdcbase gcrypto meaning',
      'which network for usdc gcash',
      'pdax usdc base',
      'usdc erc20 vs base',
      'ano ang Base network'
   ],
   quickAnswer: [
      '**Pick the network the receiver uses.** If the receiving screen says Base, send on Base. Nothing else matters as much as this.',
      'In GCrypto and PDAX, USDC on Base has its own name: **USDCBASE**. Plain "USDC" is a different network.',
      'On Solana the name is **USDCSOL** in both apps.',
      'Not sure? Do not guess. Ask the receiver for a screenshot of the receiving screen, then send a small test first.'
   ],
   sections: [
      {
         heading: 'What is a network, in plain words?',
         blocks: [
            {
               type: 'p',
               text: 'A network is the road your digital dollar travels on. Picture two jeeps with different routes, one marked Base and one marked Ethereum. The same USDC can ride in either one. But if the receiver waits on the Base route and your USDC takes the Ethereum jeep, it never reaches their stop.'
            },
            {
               type: 'p',
               text: 'USDC is made by one company, Circle, and it runs on many networks at the same time. One USDC is meant to equal one US dollar on all of them. If the coin itself is new to you, start with [what USDC is](/learn/what-is-usdc).'
            }
         ]
      },
      {
         heading: 'Which USDC name do you tap in GCrypto and PDAX?',
         blocks: [
            {
               type: 'p',
               text: 'Both apps put most networks inside the coin name. Plain "USDC" is the exception. These are the names on the GCash and PDAX help pages, as of December 2026.'
            },
            {
               type: 'table',
               caption: 'USDC names in each app, by network',
               head: ['Network', 'In GCrypto', 'In PDAX'],
               rows: [
                  ['**Base**', '**USDCBASE**', '**USDCBASE**'],
                  ['Ethereum', 'USDC', 'USDC'],
                  ['Solana', 'USDCSOL', 'USDCSOL'],
                  ['Avalanche', 'Also "USDC" (see below)', 'Not on the help page'],
                  ['Polygon', 'Not on the help page', 'USDCPOL'],
                  ['Arbitrum One', 'Not on the help page', 'USDCARB'],
                  ['Worldchain', 'Not on the help page', 'USDCWLD'],
                  ['Stellar', 'Not on the help page', 'USDCXLM']
               ]
            },
            { type: 'p', text: 'Three things in this table catch people out.' },
            {
               type: 'ul',
               items: [
                  '**Plain "USDC" is not the safe default.** It looks like the normal one, but it is not Base.',
                  '**GCrypto\'s Base coin mentions Ethereum.** GCash lists its network as "Ethereum on Base (ETHBASE)". That is Base. Some GCrypto screens also call the coin "USDC (Base)". It is the same coin as USDCBASE.',
                  '**Two coins can share the name "USDC".** GCash\'s coin list has one on Ethereum and one on Avalanche. Another GCash page names only Ethereum, Base and Solana. So read the network line too, and do not use Avalanche unless your own receiving screen shows it.'
               ]
            },
            {
               type: 'image',
               src: '/base-lessons/gcrypto-usdcbase.jpg',
               alt: 'GCrypto send screen titled Send USDCBASE, with a yellow warning to send only within the USDCBASE (Base) network',
               caption: 'GCrypto repeats the network at the top of the screen. Read that line every time.'
            }
         ]
      },
      {
         heading: 'If you are free to choose, which one is best?',
         blocks: [
            {
               type: 'p',
               text: "If both sides support Base, it is a good choice for small amounts. By Base's own figures, a transfer costs less than one US cent and is done in less than a second. Ethereum is the older main road. When it is busy, its fees go up, and a fee that is small next to $5,000 can hurt on $20."
            },
            {
               type: 'p',
               text: 'That is the cost on the network itself. Your app can charge its own fee to send. In GCrypto the sender pays, the fee depends on the coin, and the Send page shows the exact amount. So open that page and compare before you decide.'
            },
            {
               type: 'table',
               caption: 'The three you will meet most',
               head: ['Network', 'Address looks like', 'Good to know'],
               rows: [
                  ['Base', 'Starts with 0x', 'Low network cost. Built by Coinbase.'],
                  ['Ethereum', 'Starts with 0x', 'Costs more when it is busy.'],
                  ['Solana', 'Letters and numbers, no 0x', 'A separate system. A Base or Ethereum address does not work there.']
               ]
            }
         ]
      },
      {
         heading: 'Can the address tell you the network?',
         blocks: [
            {
               type: 'p',
               text: 'Only partly. A Solana address looks different, so an app will usually refuse it if you picked Base. But Base, Ethereum, Polygon and Arbitrum all use the same style of address, starting with 0x. **You can paste a Base address into an Ethereum transfer and see no error at all.**'
            },
            {
               type: 'p',
               text: 'This is how a wrong-network mistake slips through. The address was right, so everything looked right. Read the network name too, every time.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Sending from World App?',
               text: 'GCash says World App uses World Chain, a network GCrypto does not support for USDC. PDAX lists a separate coin for it, USDCWLD. Never send World Chain USDC to an address you copied from USDCBASE.'
            }
         ]
      },
      {
         heading: 'How do you check the network before you send?',
         blocks: [
            { type: 'p', text: 'Do this even if you have paid this person before, because people change apps.' },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Start on the receiving side',
                     text: 'The receiver opens the coin they want, for example USDCBASE in GCrypto, and taps **Receive**. In PDAX, pick the coin in the portfolio and tap **Deposit**. If the screen also shows a memo or destination tag, the sender needs that too.'
                  },
                  {
                     title: 'Send a screenshot, not only the address',
                     text: 'Paste the address as text and add the screenshot. The screenshot shows the coin name and the network. The address alone shows neither.'
                  },
                  {
                     title: 'Pick the same network on the sending side',
                     text: 'Some apps ask for the network in a list. Others hide it in the coin name. Look for the word **Base**.'
                  },
                  {
                     title: 'Scan the QR code, or paste and compare',
                     text: 'Compare the **whole address**, the middle too. Scammers make addresses with the same start and end as a real one. Do not type an address by hand, and do not copy one from an old transaction.'
                  },
                  {
                     title: 'Send a small test',
                     text: 'Wait until the receiver sees it. Then send the rest the same way. Check the smallest amount your app allows, and remember the test has its own fee.'
                  }
               ]
            }
         ]
      },
      {
         heading: 'What should you tell a client who asks "which network?"',
         blocks: [
            {
               type: 'p',
               text: 'Say a client abroad will pay you 50 USDC and you want it in GCrypto. If you answer "just USDC", they may choose Ethereum because it is first in their list. Send this instead:'
            },
            {
               type: 'callout',
               tone: 'tip',
               title: 'Reply to send your client',
               text: 'Hi! Please send the USDC on the **Base** network. My address is below, and the screenshot shows the network name and the QR code. Can you send 5 USDC first? I will confirm when it arrives, then please send the other 45. If your app does not have Base, please tell me before you send anything.'
            },
            {
               type: 'p',
               text: 'The last line does the most work. It stops a client from picking "something close". See also [getting paid in USDC as a freelancer](/blogs/get-paid-in-usdc-freelancer-philippines).'
            }
         ]
      },
      {
         heading: 'What if you already hold USDC on another network?',
         blocks: [
            {
               type: 'p',
               text: 'Do not send it straight to a Base address. Inside GCrypto or PDAX, the simple way is to sell that coin for pesos and [buy USDCBASE](/learn/how-to-buy-usdc-gcash). You lose the difference between the sell and buy price, plus any fee the app shows, so look at both amounts first.'
            },
            {
               type: 'p',
               text: 'The other way is a "bridge", a separate service that moves USDC from one network to another, with its own fee and its own risk. If you have never used one, do not learn on money you need this week. Never open a bridge link that a stranger sent you.'
            },
            {
               type: 'p',
               text: 'Already sent it? If it is only slow, [check the transfer](/learn/usdc-not-received-gcrypto). If the networks did not match, read [what to do after a wrong-network transfer](/learn/sent-usdc-wrong-network). This is for learning. It is not financial or legal advice.'
            }
         ]
      }
   ],
   faq: [
      {
         question: 'Is USDCBASE real USDC?',
         answer:
            'Yes. Circle, the company behind USDC, lists Base as one of its networks. GCrypto and PDAX add "BASE" to the name so you can tell it apart from USDC on other networks.'
      },
      {
         question: 'Will I get more pesos on one network than on another?',
         answer:
            'One USDC is meant to be worth one US dollar on every network. The price in your app can differ a little between coins, so check the peso amount on the sell screen before you confirm.'
      },
      {
         question: 'Does my address change when I change the network?',
         answer:
            'It can. In an app like GCrypto or PDAX, open the exact coin you will receive and copy the address from that screen each time. Do not reuse the address of another coin, even if it looks the same.'
      },
      {
         question: 'Which network does Moodeng Credit use?',
         answer:
            'Base only. In GCrypto and PDAX that is USDCBASE, also shown as USDC (Base) in GCrypto. The [picture guide for paying with GCrypto](/gcrypto) shows each screen.'
      }
   ],
   sources: [
      {
         label: 'GCash Help Center, GCrypto coins and networks (updated December 2026)',
         href: 'https://help.gcash.com/hc/en-us/articles/9781218166041-GCrypto-coins-and-networks'
      },
      {
         label: 'GCash Help Center, GCrypto transaction not reflected (USDC networks, World App, test amount)',
         href: 'https://help.gcash.com/hc/en-us/articles/31310333948697-GCrypto-transaction-not-reflected'
      },
      {
         label: 'GCash Help Center, GCrypto fees',
         href: 'https://help.gcash.com/hc/en-us/articles/22747167650201-GCrypto-fees'
      },
      {
         label: 'GCash Help Center, How to receive crypto on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/10203149752601-How-to-receive-crypto-on-GCrypto'
      },
      {
         label: 'PDAX Support, networks you can use to transfer to and from a PDAX wallet',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097292-what-networks-can-i-use-to-transfer-cryptocurrencies-to-and-from-my-pdax-wallet-'
      },
      {
         label: 'PDAX Support, How to deposit cryptocurrency into your PDAX wallet',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097399-how-to-deposit-cryptocurrency-into-your-pdax-wallet-'
      },
      {
         label: 'MetaMask Help, look-alike addresses (address poisoning)',
         href: 'https://support.metamask.com/stay-safe/protect-yourself/wallet-and-hardware/address-poisoning-scams/'
      },
      { label: 'Base documentation, what Base is, speed and cost', href: 'https://docs.base.org/get-started/base' },
      {
         label: 'Circle, USDC addresses on each supported network',
         href: 'https://developers.circle.com/stablecoins/usdc-contract-addresses'
      },
      { label: 'ethereum.org, why fees rise on the main Ethereum network', href: 'https://ethereum.org/layer-2/learn/' },
      {
         label: 'Blockscout, networks that share the same address format, and those that do not',
         href: 'https://www.blog.blockscout.com/sent-crypto-to-wrong-network/'
      }
   ],
   related: [
      '/learn/sent-usdc-wrong-network',
      '/learn/usdc-not-received-gcrypto',
      '/learn/usdc-to-gcash',
      '/learn/how-to-buy-usdc-gcash',
      '/learn/what-is-usdc',
      '/gcrypto'
   ]
});
