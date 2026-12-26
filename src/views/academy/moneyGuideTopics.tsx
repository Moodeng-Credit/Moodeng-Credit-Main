import type { ComponentType, ReactNode } from 'react';

import { Building2, RefreshCw, Wallet } from 'lucide-react';

import { GCashTile, PdaxTile, UsdcMark } from '@/components/brand/ProviderLogos';

export type MoneyGuideOption = {
   logo?: ReactNode;
   name: string;
   text: string;
   href?: string;
};

export type MoneyGuideTopicConfig = {
   id: string;
   Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
   iconWrap: string;
   iconColor: string;
   title: string;
   subtitle: string;
   /** Short card blurb on the index screen. */
   summary: string;
   /** Opening paragraph on the topic page. */
   intro: string;
   /** Numbered how-to steps. */
   steps?: string[];
   /** Provider/service options with logos. */
   options?: { heading: string; items: MoneyGuideOption[] };
   callout: string;
   /** The article in src/content/guides that goes deeper. Written by hand: the article list would load every article here. */
   guide?: { slug: string; title: string };
};

// 'verify' is deliberately absent: it has its own page at /academy/money/verify
// (see VerifyGuide) because it needs real guide content rather than a provider list.
export const MONEY_GUIDE_TOPICS: MoneyGuideTopicConfig[] = [
   {
      id: 'add-funds',
      Icon: Wallet,
      iconWrap: 'bg-[#e6f1fb]',
      iconColor: 'text-md-blue-800',
      title: 'Add funds to your wallet',
      subtitle: 'USDC on the Base network',
      summary: 'Buy USDC in GCrypto (inside GCash) or PDAX, then send it to your own Moodeng wallet. Always pick USDC on Base.',
      intro: 'You need USDC, a digital dollar, to repay a Moodeng loan. Here is how to buy it with pesos and send it to your own Moodeng wallet. Sending it does not pay your loan yet. You finish on the Repay screen.',
      options: {
         heading: 'Ways to buy and send USDC',
         items: [
            {
               logo: <GCashTile className="h-6 w-6" />,
               name: 'GCrypto (GCash)',
               text: 'You need a fully verified GCash. Open GCrypto, tap Top Up to add pesos, and buy USDC (Base). Buy the amount you need plus 0.01 for the GCrypto send fee, and at least 1.01 USDC. Then send it to your own Moodeng address.'
            },
            {
               logo: <PdaxTile className="h-6 w-6" />,
               name: 'PDAX',
               text: 'Tap Cash in to add pesos, and buy USDCBASE. Then send it to your own Moodeng address. PDAX may charge a fee, so check the screen. PDAX says checking a new account can take up to 72 hours.'
            },
            {
               logo: <UsdcMark className="h-6 w-6" />,
               name: 'Another exchange or wallet',
               text: 'Buy USDC on an exchange you already use, or send USDC you hold elsewhere to your wallet address — always USDC on Base.'
            }
         ]
      },
      callout: 'The key detail: always choose Base as the network. Sending on the wrong network can result in lost funds.',
      guide: { slug: 'how-to-buy-usdc-gcash', title: 'How to buy USDC in GCash and send it on the Base network' }
   },
   {
      id: 'withdraw',
      Icon: Building2,
      iconWrap: 'bg-md-green-100',
      iconColor: 'text-md-green-900',
      title: 'Cash out to pesos',
      subtitle: 'To GCash, or to a bank through PDAX',
      summary: 'Turn your USDC into pesos. Use GCrypto to get pesos in your GCash, or PDAX to send pesos to a bank, GCash or Maya.',
      intro: 'Your loan arrives as USDC, a digital dollar. Send it to GCrypto or PDAX, sell it there, then move the pesos to your GCash or your bank. Moodeng charges $0 to cash out. The outside app can charge its own fee.',
      options: {
         heading: 'Common ways to cash out',
         items: [
            {
               logo: <GCashTile className="h-6 w-6" />,
               name: 'GCrypto (GCash)',
               text: 'Try this first. You need a fully verified GCash. Copy your USDC (Base) address in GCrypto and send your USDC there from Moodeng. Sell it for pesos, then tap Withdraw to move the pesos to your GCash. It takes about 5 minutes, sometimes longer.'
            },
            {
               logo: <PdaxTile className="h-6 w-6" />,
               name: 'PDAX',
               text: 'Copy your USDCBASE address in PDAX and send your USDC there from Moodeng. PDAX often changes it into pesos for you. If not, sell it there. Then cash out to a bank, GCash or Maya. It takes about 30 minutes, sometimes longer. PDAX says checking a new account can take up to 72 hours.'
            }
         ]
      },
      callout:
         'The key detail: always select Base as the network when depositing to an exchange. Using the wrong network can result in lost funds.',
      guide: { slug: 'usdc-to-gcash', title: 'USDC to GCash: how to turn USDC into pesos, step by step' }
   },
   {
      id: 'repay',
      Icon: RefreshCw,
      iconWrap: 'bg-[#fbe4d6]',
      iconColor: 'text-[#a2481f]',
      title: 'Repay your loan',
      subtitle: 'On-time repayment builds trust',
      summary: 'Buy USDC in GCrypto or PDAX, send it to your own Moodeng wallet, then pay your loan on the Repay screen.',
      intro: 'You repay in USDC, a digital dollar. There are two parts. First the USDC reaches your own Moodeng wallet. Then you pay the loan on the Repay screen.',
      steps: [
         'Open the Repay screen in Moodeng. Choose how much to pay, then pick GCash or PDAX.',
         'Buy USDC on the Base network in that app. GCrypto calls it USDC (Base). PDAX calls it USDCBASE.',
         'Copy your own Moodeng address from the Repay screen and send the USDC there. Never send it to a person.',
         'Go back to the Repay screen and wait for the USDC. It can take up to 30 minutes to show.',
         'Tap Pay if the button is there. You are finished only when your loan shows as paid.'
      ],
      options: {
         heading: 'Where to buy USDC first',
         items: [
            {
               logo: <GCashTile className="h-6 w-6" />,
               name: 'GCrypto (GCash)',
               text: 'Buy the amount you are paying plus 0.01, and at least 1.01 USDC. The extra 0.01 is the GCrypto send fee, so check the fee on the screen. Tap here to see a picture of each step.',
               href: '/gcrypto'
            },
            {
               logo: <PdaxTile className="h-6 w-6" />,
               name: 'PDAX',
               text: 'Type the peso amount that Moodeng shows you, and buy USDCBASE. PDAX may charge a fee, so check the screen. PDAX says checking a new account can take up to 72 hours, so open it early.',
               href: '/pdax'
            }
         ]
      },
      callout:
         'Pay on or before your due date. A late payment stays on your record and can cost you your next loan. If you see a problem coming, message Moodeng before the date.',
      guide: { slug: 'how-to-buy-usdc-gcash', title: 'How to buy USDC in GCash and send it on the Base network' }
   }
];

export const getMoneyGuideTopic = (id: string | undefined) => MONEY_GUIDE_TOPICS.find((topic) => topic.id === id);
