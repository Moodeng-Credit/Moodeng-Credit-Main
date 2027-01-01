import type { ReactNode } from 'react';

import GuideCards, { type GuideCard } from '@/components/guide/GuideCards';

// Repay: how to get USDC from <app> into the Moodeng wallet, one card at a time (GuideCards). The
// last card is the live "waiting for your money" check that Repay passes in (`finalStep`).
//
// Pictures: real screenshots live in /public/repay-guides/<app>/ (wallet addresses redacted). Only
// GCrypto and PDAX have them so far; the other apps show their tap path until screenshots are added.

export type GuideAppId = 'gcrypto' | 'pdax' | 'coinsph' | 'moneybees' | 'binance' | 'reku' | 'tokocrypto' | 'indodax' | 'pintu';

const GCRYPTO_IMG = '/repay-guides/gcrypto';
const PDAX_IMG = '/repay-guides/pdax';

const buildCards = ({
   appId,
   appName,
   path,
   buyTip,
   money,
   addressCard,
   howMuch = null,
   buyField = null,
   topUp = null,
   renderCopyCard,
   copyAgain
}: {
   appId: GuideAppId;
   appName: string;
   path: string;
   buyTip: string | null;
   money: string;
   addressCard: ReactNode;
   howMuch?: ReactNode;
   buyField?: ReactNode;
   topUp?: string | null;
   renderCopyCard?: (card: ReactNode) => ReactNode;
   /** Their address, one tap to copy, on the card where they paste it. */
   copyAgain?: ReactNode;
}): GuideCard[] => {
   const copy: GuideCard = {
      key: 'copy',
      title: 'Copy your Moodeng address',
      content: addressCard,
      confirm:
         appId === 'moneybees'
            ? 'I’ll ask Moneybees to send USDC on Base'
            : appId === 'gcrypto'
              ? 'I’ll pick USDC (Base) in GCrypto'
              : appId === 'pdax'
                ? `I’ll pick USDCBASE in ${appName}`
                : `I’ll pick the Base network in ${appName}`,
      doneLabel: 'Copied, next',
      wrap: renderCopyCard
   };

   if (appId === 'gcrypto') {
      return [
         {
            key: 'open',
            title: 'Open GCrypto, top up pesos',
            text: 'GCash → GCrypto → Top Up.',
            img: `${GCRYPTO_IMG}/step1-topup.webp`,
            tip: topUp ? `Top up at least ${topUp}` : null,
            open: true,
            // Each button says what they did, not "Done": one borrower tapped all of them in 2 minutes without
            // buying anything (Dec 2026), then waited on an empty wallet.
            doneLabel: 'I topped up'
         },
         // The number on its own card first (they read it, tap Got it), then the buy card with one thing to
         // copy: the amount (owner 2026-12-05). Always here, so the card count never moves mid-flow.
         {
            key: 'howmuch',
            title: 'How much USDC to buy',
            content: howMuch,
            tip: howMuch ? null : buyTip,
            doneLabel: 'Got it'
         },
         {
            key: 'buy',
            title: 'Buy USDC (Base)',
            text: 'Tap Trade, then Buy, then USDC (Base).',
            img: `${GCRYPTO_IMG}/step2-trade.webp`,
            content: buyField,
            tip: buyField ? null : buyTip,
            doneLabel: 'I bought it'
         },
         copy,
         // Paste + check + send were two cards; one is enough (the send form already shows "USDC (Base)").
         {
            key: 'send',
            title: 'Paste it, tap MAX, Send',
            text: 'Check it says USDC (Base).',
            img: `${GCRYPTO_IMG}/step3-send.webp`,
            content: copyAgain,
            doneLabel: 'I tapped Send'
         },
         {
            key: 'processing',
            title: 'You’ll see “processing”',
            text: 'GCrypto emails you when it’s sent. Come back here.',
            img: `${GCRYPTO_IMG}/step5-processing.webp`,
            doneLabel: 'I sent it'
         }
      ];
   }

   // PDAX: cash in pesos → buy USDCBASE → Send it out on Base (the team's PDAX repay guide).
   // Pictures: frames from Moodeng's own PDAX Short (youtube.com/shorts/IyObBHW3Sbg) and PDAX's
   // "Cash in via the UnionBank app" reel (facebook.com/reel/1479406229395251), "How to send crypto from
   // your PDAX wallet" (youtube.com/watch?v=Q89OLTa9pd8) and a borrower's own screenshots.
   if (appId === 'pdax') {
      return [
         {
            key: 'cashin',
            title: 'Open PDAX → Cash in',
            text: 'Copy your PDAX account number.',
            img: `${PDAX_IMG}/step0a-cashin.webp`,
            tip: 'New to PDAX? Approval takes up to 24 hours.',
            open: true
         },
         // Was 12 cards, one tap each; now two or three taps per card, each with the one screenshot
         // that shows all of them (the boxed bits are what to tap).
         {
            key: 'instapay',
            title: 'Send pesos to PDAX',
            text: 'Your bank or GCash → InstaPay → PDAX. Type the pesos, confirm.',
            img: `${PDAX_IMG}/step0b-instapay.webp`,
            tip: topUp ? `Send at least ${topUp}` : null,
            doneLabel: 'I sent the pesos'
         },
         {
            key: 'find',
            title: 'Markets → search “usdc” → USDCBASE/PHP',
            text: 'Markets is at the bottom. Pick the one that says Base.',
            img: `${PDAX_IMG}/step4-usdcbase.webp`
         },
         {
            key: 'amount',
            title: 'Buy → type the pesos → Buy USDC',
            text: 'Type it in pesos (₱), not USDC.',
            img: `${PDAX_IMG}/step6-amount.webp`,
            content: buyField,
            tip: buyField ? null : buyTip,
            danger: 'Says “Insufficient PHP Balance”? Cash in more pesos first.',
            doneLabel: 'I bought it'
         },
         copy,
         {
            key: 'send-coin',
            title: 'Portfolio → Send → USDCBASE',
            text: 'Send is bottom right. Search “usdc”, tap USDCBASE.',
            img: `${PDAX_IMG}/step8-coin.webp`,
            open: true
         },
         {
            key: 'send-max',
            title: 'Paste your address, tap Max, Send',
            text: 'PDAX may send a code to your email.',
            img: `${PDAX_IMG}/step10-max-send.webp`,
            content: copyAgain,
            danger: 'USDCBASE only',
            tip: 'You’ll see “Your USDCBASE is on its way!”',
            doneLabel: 'I sent it'
         }
      ];
   }

   if (appId === 'moneybees') {
      return [
         { key: 'open', title: 'Open Moneybees', text: 'Follow their steps.', open: true, tip: buyTip },
         copy,
         { key: 'send', title: 'Pay Moneybees', text: 'Only after they confirm.', doneLabel: 'I paid them' }
      ];
   }

   return [
      {
         key: 'open',
         title: `Open ${appName}, buy USDC`,
         text: `Buy USDC with ${money}.`,
         open: true,
         tip: buyTip,
         doneLabel: 'I bought it'
      },
      copy,
      { key: 'send', title: 'Send it to your address', text: 'Paste your address. Pick Base.', path, content: copyAgain, doneLabel: 'I sent it' }
   ];
};

type Props = {
   appId: GuideAppId;
   appName: string;
   appLogo: ReactNode;
   /** Full tap path from Repay (FUND_SOURCE_PATHS). */
   path: string;
   /** "Buy $X USDC", or null when nothing is needed. */
   buyTip: string | null;
   /** 'pesos' | 'rupiah' | … for "Buy USDC with …". */
   money: string;
   openApp: () => void;
   /** Replaces the "Open <app>" button inside in-app browsers, where it can't be trusted. */
   openAppNote?: string | null;
   /** Under the "Open <app>" button when the app did not come up (OpenAppHelp). */
   openAppHelp?: ReactNode;
   /** The tap-to-copy address card + Base warning. */
   addressCard: ReactNode;
   /** The live "waiting for your money" card shown after the last step. */
   finalStep: ReactNode;
   /** GCrypto: the "How much USDC to buy" box (its own card, before the buy card). */
   howMuch?: ReactNode;
   /** GCrypto / PDAX: the amount to paste, with its Copy button, on the buy card. */
   buyField?: ReactNode;
   /** GCrypto / PDAX: the pesos to top up / send in first (the same figure the buy cards use). */
   topUp?: string | null;
   /** Wraps the address card (Repay: the Base games show in its place until they're done). */
   renderCopyCard?: (card: ReactNode) => ReactNode;
   copyAgain?: ReactNode;
   memoryKey?: string;
   onStep?: (index: number, key: string) => void;
   onAway?: (index: number, key: string, seconds: number) => void;
   /** Change to send them back to card 1. */
   resetSignal?: number;
};

export default function AppGuideSteps({
   appId,
   appName,
   appLogo,
   path,
   buyTip,
   money,
   openApp,
   openAppNote,
   openAppHelp,
   addressCard,
   finalStep,
   howMuch,
   buyField,
   topUp,
   copyAgain,
   renderCopyCard,
   memoryKey,
   onStep,
   onAway,
   resetSignal
}: Props) {
   return (
      <GuideCards
         appName={appName}
         appLogo={appLogo}
         cards={buildCards({ appId, appName, path, buyTip, money, addressCard, howMuch, buyField, topUp, renderCopyCard, copyAgain })}
         onOpenApp={openApp}
         openAppNote={openAppNote}
         openAppHelp={openAppHelp}
         finalStep={finalStep}
         memoryKey={memoryKey}
         onStep={onStep}
         onAway={onAway}
         resetSignal={resetSignal}
      />
   );
}

/** How many cards the app's guide shows, the waiting card included (the "6 steps" on the app picker). */
export function guideCardTotal(appId: GuideAppId): number {
   return buildCards({ appId, appName: '', path: '', buyTip: null, money: '', addressCard: null }).length + 1;
}
