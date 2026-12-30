import { useEffect, useRef, useState } from 'react';

import GuideShot from '@/components/guide/GuideShot';

import { formatCurrency } from '@/utils/decimalHelpers';

import { suggestedBuyAmount } from '@/views/repay/gcryptoBuyAmount';

// GCrypto (inside GCash, run by PDAX) step by step, with real screenshots. Borrowers kept
// stopping at "I have pesos in GCrypto" — pesos can't be sent, only USDC (Base) can, so the
// Buy step is the one that matters. Screenshots live in /public/repay-guides/gcrypto (wallet
// address redacted).
const STEPS = [
   { title: 'Top up pesos', text: 'Tap Top Up and add pesos from GCash.', img: '/repay-guides/gcrypto/step1-topup.webp' },
   {
      title: 'Buy USDCBASE',
      text: 'Tap Trade → Buy → USDCBASE. Pesos can’t be sent, only USDC.',
      img: '/repay-guides/gcrypto/step2-trade.webp'
   },
   {
      title: 'Send to your Moodeng wallet',
      text: 'Open Send USDCBASE. Paste your Moodeng address, then tap MAX.',
      img: '/repay-guides/gcrypto/step3-send.webp'
   },
   {
      title: 'Check it says USDCBASE, then Send',
      text: 'It arrives in a few minutes. Then come back here and tap Pay.',
      img: '/repay-guides/gcrypto/step4-confirm.webp'
   }
] as const;

interface GcryptoPictureStepsProps {
   shortfall: number | null;
}

/** The step of which the largest part is on the screen: the paw plays on that one only. */
function useShownPicture(count: number) {
   const boxes = useRef<(HTMLDivElement | null)[]>([]);
   const [shown, setShown] = useState(0);
   useEffect(() => {
      if (typeof IntersectionObserver === 'undefined') return undefined;
      const parts = new Array<number>(count).fill(0);
      const observer = new IntersectionObserver(
         (entries) => {
            entries.forEach((entry) => {
               parts[boxes.current.indexOf(entry.target as HTMLDivElement)] = entry.intersectionRatio;
            });
            const most = Math.max(...parts);
            if (most > 0) setShown(parts.indexOf(most));
         },
         { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] }
      );
      boxes.current.forEach((box) => box && observer.observe(box));
      return () => observer.disconnect();
   }, [count]);
   return { boxes, shown };
}

const GcryptoPictureSteps = ({ shortfall }: GcryptoPictureStepsProps) => {
   const { boxes, shown } = useShownPicture(STEPS.length);
   return (
      <div className="mt-3 space-y-3">
         {shortfall !== null && shortfall > 0 ? (
            <p className="rounded-lg bg-[#fff6d6] px-3 py-2 text-[12px] font-semibold leading-snug text-[#4a2a00] dark:bg-[#3a2e10] dark:text-[#ffe27a]">
               Buy ${formatCurrency(suggestedBuyAmount(shortfall))} USDC. That includes GCrypto’s 0.01 USDC send fee.
            </p>
         ) : null}
         {STEPS.map((step, i) => (
            <div
               key={step.img}
               ref={(el) => {
                  boxes.current[i] = el;
               }}
               className="overflow-hidden rounded-xl border border-[#e9e3f8] bg-white dark:border-[#3d2a60] dark:bg-[#1a1240]"
            >
               <div className="flex items-start gap-2.5 px-3 py-2.5">
                  <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#6c3fe0] text-[10px] font-bold text-white">
                     {i + 1}
                  </span>
                  <div className="min-w-0">
                     <p className="text-[13px] font-semibold text-[#1a1240] dark:text-white">{step.title}</p>
                     <p className="text-[12px] leading-snug text-[#6b6090] dark:text-[#a095c8]">{step.text}</p>
                  </div>
               </div>
               <GuideShot
                  src={step.img}
                  alt={step.title}
                  loading="lazy"
                  active={i === shown}
                  className="border-t border-[#e9e3f8] dark:border-[#3d2a60]"
               />
            </div>
         ))}
      </div>
   );
};

export default GcryptoPictureSteps;
