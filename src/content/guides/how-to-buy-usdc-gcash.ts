import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'how-to-buy-usdc-gcash',
   kind: 'guide',
   title: 'How to buy USDC in GCash and send it on the Base network',
   seoTitle: 'How to Buy USDC in GCash and Send It on Base | Moodeng Credit',
   metaDescription:
      'Top up GCrypto with pesos, buy USDC (Base), and send it to the right address. With the exact amount to type, the send fee, and the checks before you tap.',
   dek: 'You have pesos in GCash and someone needs USDC. Here is how much to buy, which coin to tap, and how to know the payment is really finished.',
   category: 'Repaying',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 6,
   keywords: [
      'how to buy usdc in gcash',
      'gcrypto buy usdc',
      'how to send usdc from gcash',
      'gcrypto send crypto fee',
      'paano bumili ng USDC sa GCash'
   ],
   image: '/repay-story/scene-source.webp',
   imageAlt: 'Moodeng the hippo thinks between two phones, next to a big gold coin',
   quickAnswer: [
      'In GCash, open **GCrypto** and tap **Top Up**. Then tap **Trade**, **Buy**, **USDC (Base)**.',
      'Buy the amount that must arrive **plus 0.01 USDC** for the send fee, and never less than **1.01 USDC** in all (as of December 2026). Check the fee on the Send screen.',
      'Paste the address, tap **MAX**, and check that the screen says USDC (Base) before you send. A finished transfer cannot be reversed.',
      'Repaying a Moodeng Credit loan? **Sending is not paying.** Go back to the Repay screen, tap Pay if the button is there, and stop only when the loan shows as paid.'
   ],
   sections: [
      {
         heading: 'How much USDC should you buy?',
         blocks: [
            {
               type: 'p',
               text: 'Start from the amount that must arrive, then add the send fee. As of December 2026, GCrypto takes 0.01 USDC to send USDC (Base), and it sends 1 USDC or more. That makes 1.01 the smallest useful purchase.'
            },
            {
               type: 'table',
               caption: 'What to type when you buy',
               head: ['Must arrive', 'Type this in GCrypto'],
               rows: [
                  ['16.50 USDC', '16.51 USDC'],
                  ['5.00 USDC, a part payment', '5.01 USDC'],
                  ['0.50 USDC', '1.01 USDC. The smallest send is 1 USDC, so 1.00 arrives']
               ]
            },
            {
               type: 'p',
               text: 'The first line is an example from Moodeng Credit: a $15 loan with $16.50 to pay back. To pay all of it, type 16.51. Moodeng charges $0 to repay, but the outside app can charge its own fee.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'Fees can change',
               text: 'GCash does not print the send fee on its help page. It says fees differ for each coin, and that the exact fee is on the Send screen. If you see a number other than 0.01 there, add that number.'
            }
         ]
      },
      {
         heading: 'How do you put pesos in GCrypto?',
         blocks: [
            {
               type: 'p',
               text: 'You cannot buy USDC straight from your GCash balance. GCrypto keeps its own peso balance, so you move pesos there first.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Open GCrypto',
                     text: 'Look under **View All** in the GCash app, or search for it. You need a Fully Verified account.'
                  },
                  { title: 'Tap Top Up', text: 'Type the pesos, tap Continue, check the details, then tap Pay.' },
                  { title: 'Look at the Peso Balance', text: 'The pesos should show there before you buy.' }
               ]
            },
            {
               type: 'image',
               src: '/repay-guides/gcrypto/step1-topup.webp',
               alt: 'GCrypto screen with the Peso Balance and the Top Up button marked in purple',
               caption: 'Top Up is under your Peso Balance. Trade is at the top right.'
            },
            {
               type: 'p',
               text: 'Put in a little more than you think you need, because the price updates every 10 seconds. You can withdraw what is left. As of December 2026, GCash lists a top-up limit of ₱100,000 a day.'
            }
         ]
      },
      {
         heading: 'How do you buy USDC (Base)?',
         blocks: [
            {
               type: 'steps',
               items: [
                  { title: 'Tap Trade, then Buy', text: 'Choose **USDC (Base)**. Some screens call it **USDCBASE**. It is the same coin.' },
                  {
                     title: 'Use the bottom box',
                     text: 'The top box is pesos. The bottom box, **Crypto Quantity**, is USDC. Type your number in the bottom box, so you get exactly the USDC you need.'
                  },
                  {
                     title: 'Read the peso total',
                     text: 'Fees are already inside the price. Tap Buy if you accept it. GCash says a confirmed order cannot be canceled.'
                  }
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Not the coin that says only "USDC"',
               text: 'That one is on a different network. If the other side is waiting for USDC on Base and you send plain USDC, the money can get stuck or be lost. See [which USDC network to pick](/learn/usdc-base-ethereum-solana-which-network).'
            }
         ]
      },
      {
         heading: 'How do you send the USDC?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Copy the address from the app that will receive it',
                     text: 'For a Moodeng loan, that is your own Moodeng address on the Repay screen. Never send to a person who gives you an address in a chat and says it is for your loan.'
                  },
                  {
                     title: 'Open USDC (Base) and tap Send',
                     text: 'Paste the address. Compare the **whole address** with the original, the middle too. Scammers make addresses with the same start and end. If the original shows only in a short form, copy it again and paste it fresh, right before you send.'
                  },
                  {
                     title: 'Tap MAX',
                     text: 'GCrypto takes out the fee and sends the rest. If you keep other USDC (Base) there, type the amount yourself, because MAX sends everything. The next screen shows the amount being sent and the fee.'
                  },
                  {
                     title: 'Check four things',
                     text: 'The coin says **USDC (Base)** or **USDCBASE**. The address is right. The amount is right. The network fee is what you planned for.'
                  },
                  {
                     title: 'Send, then type the code',
                     text: 'The one-time code comes by email from PDAX, the company that powers GCrypto. If you do not see it, look in Spam for donotreply@pdax.ph. Type it with care. GCash says several wrong codes in a row can lock you out for 24 hours.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'Want pictures of each tap? Our [GCash repay guide with screenshots](/gcrypto) is open to everyone, with no sign-in.'
            }
         ]
      },
      {
         heading: 'I sent the USDC. Is my loan paid?',
         blocks: [
            {
               type: 'p',
               text: 'Not yet. Two separate things must happen. First the USDC reaches your Moodeng wallet. Then you pay the loan with it.'
            },
            {
               type: 'ol',
               items: [
                  'GCrypto shows "processing". Wait. USDC can take up to 30 minutes to show in Moodeng.',
                  'Go back to the Repay screen at moodeng.app/repay.',
                  'When the USDC has arrived, tap **Pay** if the button is there.',
                  'Stop only when the loan shows as **paid**. If you paid a part, check how much is left.'
               ]
            },
            {
               type: 'p',
               text: 'Do not send a second time because the first one is slow. If the wait gets long, use [how to check a missing USDC transfer](/learn/usdc-not-received-gcrypto). There is more about part payments in [how to repay](/how-to-repay).'
            }
         ]
      },
      {
         heading: 'How early should you start before a due date?',
         blocks: [
            {
               type: 'p',
               text: 'Start three business days early. It can be done in one sitting, but GCash says a top-up can take up to 2 business days to show, and a security review can take 60 to 120 minutes.'
            },
            {
               type: 'table',
               caption: 'A calm plan for a due date',
               head: ['When', 'What to do'],
               rows: [
                  ['3 business days before', 'Check that you can open GCrypto and your email. Then top up your pesos.'],
                  ['2 business days before', 'Buy and send the USDC. Then go back to Moodeng and finish the payment.'],
                  ['1 business day before', 'Spare day, in case the top-up or the transfer was held.'],
                  ['Due date', 'Check once more that the loan shows as paid.']
               ]
            },
            {
               type: 'p',
               text: 'Weekends and holidays are not business days. For a loan due on Monday, start by Wednesday. Paying late is serious. It stays on your record, future funders see it, and it can cost you your next loan. If you can see a problem coming, message Moodeng before the date.'
            }
         ]
      },
      {
         heading: 'Can you buy USDC on PDAX instead?',
         blocks: [
            {
               type: 'p',
               text: 'Yes. Both work for repaying a Moodeng loan. On PDAX the coin is **USDCBASE**, and you type pesos, not USDC.'
            },
            {
               type: 'ol',
               items: [
                  'Tap **Cash in** and copy your PDAX account number. Send pesos to it by InstaPay, from your bank or GCash.',
                  'Tap **Markets**, search "usdc", and pick **USDCBASE/PHP**. Tap Buy and type the peso amount that Moodeng shows you.',
                  'Tap **Portfolio**, **Send**, **USDCBASE**. Paste your Moodeng address, tap Max, then Send.',
                  'Go back to the Repay screen and finish, the same as above.'
               ]
            },
            {
               type: 'p',
               text: 'PDAX says checking a new account can take up to 72 hours, so open it at least four days before your due date. PDAX may charge a fee, so check the screen.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'What is the smallest amount of USDC I can buy in GCrypto?',
         answer:
            'GCash prints a table of smallest orders, but it had no line for USDC (Base) in December 2026. The Buy screen shows what it accepts. If you plan to send it out, buy at least 1.01.'
      },
      {
         question: 'I bought plain USDC by mistake. What can I do?',
         answer:
            'If it is still in GCrypto, do not send it. Sell it back to pesos, then buy USDC (Base). You may get back a little less, because the buy and sell prices include fees. Already sent it? Read [what to do after a wrong-network transfer](/learn/sent-usdc-wrong-network).'
      },
      {
         question: 'Why did less USDC arrive than I bought?',
         answer:
            'The send fee comes out of your USDC. If you buy 16.50 and tap MAX, only 16.49 arrives. That is why you add 0.01 when you buy.'
      },
      {
         question: 'Can I cancel after I tap Send?',
         answer: 'No. GCash says a completed send is final, with no refund. Do all your checking before you type the code.'
      },
      {
         question: 'How do I change USDC back into pesos?',
         answer:
            'Sell it in GCrypto and withdraw the pesos to your GCash wallet. The full steps are in [USDC to GCash](/learn/usdc-to-gcash).'
      }
   ],
   sources: [
      {
         label: 'Moodeng Credit, picture guide for paying with GCash (GCrypto steps and the extra 0.01)',
         href: 'https://moodeng.app/gcrypto'
      },
      {
         label: 'GCash Help, How to buy crypto on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/9781977718425-How-to-buy-crypto-on-GCrypto'
      },
      {
         label: 'GCash Help, How to cash in to GCrypto Trading Wallet',
         href: 'https://help.gcash.com/hc/en-us/articles/10200245771545-How-to-cash-in-to-GCrypto-Trading-Wallet'
      },
      {
         label: 'GCash Help, What is the GCrypto Trading Wallet?',
         href: 'https://help.gcash.com/hc/en-us/articles/31303868127897-What-is-the-GCrypto-Trading-Wallet'
      },
      { label: 'GCash Help, GCrypto fees', href: 'https://help.gcash.com/hc/en-us/articles/22747167650201-GCrypto-fees' },
      {
         label: 'GCash Help, GCrypto coins and networks',
         href: 'https://help.gcash.com/hc/en-us/articles/9781218166041-GCrypto-coins-and-networks'
      },
      {
         label: 'GCash Help, GCrypto transaction limits',
         href: 'https://help.gcash.com/hc/en-us/articles/31303981320473-GCrypto-transaction-limits'
      },
      { label: 'GCash Help, GCrypto order limits', href: 'https://help.gcash.com/hc/en-us/articles/31305985539865-GCrypto-order-limits' },
      {
         label: 'GCash Help, How to send crypto below PHP 50,000 on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/10203037376025-How-to-send-crypto-below-PHP-50-000-to-another-wallet-or-exchange-on-GCrypto'
      },
      {
         label: "GCash Help, Didn't receive a verification code on GCrypto",
         href: 'https://help.gcash.com/hc/en-us/articles/31309336362649-Didn-t-receive-a-verification-code-on-GCrypto'
      },
      {
         label: "GCash Help, Can't send or receive crypto on GCrypto (wrong codes)",
         href: 'https://help.gcash.com/hc/en-us/articles/31309702924441-Can-t-send-or-receive-crypto-on-GCrypto'
      },
      {
         label: 'GCash Help, Top up not reflected on GCrypto',
         href: 'https://help.gcash.com/hc/en-us/articles/31309647263001-Top-up-not-reflected-on-GCrypto'
      },
      {
         label: 'GCash Help, GCrypto transaction not reflected (review time)',
         href: 'https://help.gcash.com/hc/en-us/articles/31310333948697-GCrypto-transaction-not-reflected'
      },
      {
         label: 'PDAX Support, networks for each coin',
         href: 'https://support.pdax.ph/support/solutions/articles/1060000097292-what-networks-can-i-use-to-transfer-cryptocurrencies-to-and-from-my-pdax-wallet-'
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
      '/gcrypto',
      '/how-to-repay',
      '/learn/usdc-to-gcash',
      '/learn/usdc-not-received-gcrypto',
      '/learn/sent-usdc-wrong-network',
      '/learn/what-is-usdc'
   ]
});
