import { Fragment, type ReactNode } from 'react';

import clsx from 'clsx';
import { ArrowDown, BadgeCheck, Check, HandCoins, Smartphone, Wallet, X } from 'lucide-react';

/*
 * The picture of repaying in pesos, for the helper: who does what, in order. Shown above the add-on she signs, and
 * once more after she signed. The numbers are an example, not her rate.
 */

const MUTED = 'text-[#7b6b8c] dark:text-[#a99cba]';
const INK = 'text-[#2f2540] dark:text-white';

type Who = 'borrower' | 'you' | 'moodeng';
const WHO: Record<Who, { label: string; dot: string; chip: string }> = {
   borrower: { label: 'Borrower', dot: '#e8590c', chip: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200' },
   you: { label: 'You', dot: '#6b55f7', chip: 'bg-[#ece9ff] text-[#5a44e6] dark:bg-[#2a2448] dark:text-[#b3a6ff]' },
   moodeng: {
      label: 'Moodeng',
      dot: '#0b8457',
      chip: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
   }
};

const STEPS: { who: Who; icon: ReactNode; title: string; text: string }[] = [
   {
      who: 'borrower',
      icon: <Smartphone />,
      title: 'Sends the pesos',
      text: 'On their Repay screen they see your GCash or bank and the exact amount. They send it and tap "I\'ve sent it".'
   },
   {
      who: 'you',
      icon: <HandCoins />,
      title: 'Check your GCash or bank',
      text: 'The payment shows under "Pesos in". Is the money there? Tap "Got it". If not, tap "Not there".'
   },
   {
      who: 'you',
      icon: <Wallet />,
      title: 'Send the USDC',
      text: 'The page shows their loan wallet and the amount. Send it on Base, then paste the transfer hash.'
   },
   {
      who: 'moodeng',
      icon: <BadgeCheck />,
      title: 'The loan gets paid',
      text: 'With auto-pay on, it pays by itself. If it is off, the borrower opens Moodeng and taps Repay.'
   }
];

function MoneyLine() {
   const parts: { who: Who; big: string; small: string }[] = [
      { who: 'borrower', big: '₱966', small: 'GCash or bank' },
      { who: 'you', big: '$16.50', small: 'USDC on Base' },
      { who: 'moodeng', big: 'Paid', small: 'their loan' }
   ];
   return (
      <div
         className="mt-4 flex items-stretch gap-1.5"
         role="img"
         aria-label="Example: 966 pesos to you, 16.50 dollars in USDC from you, loan paid"
      >
         {parts.map((p, i) => (
            <Fragment key={p.who}>
               {i ? (
                  <span className={clsx('self-center text-[18px] font-black', MUTED)} aria-hidden>
                     →
                  </span>
               ) : null}
               <div
                  className="min-w-0 flex-1 rounded-[14px] px-1.5 py-3 text-center text-white"
                  style={{ backgroundColor: WHO[p.who].dot }}
               >
                  <p className="text-[12px] font-bold leading-4">{WHO[p.who].label}</p>
                  <p className="mt-0.5 text-[20px] font-black tabular-nums leading-6">{p.big}</p>
                  <p className="text-[12px] leading-4">{p.small}</p>
               </div>
            </Fragment>
         ))}
      </div>
   );
}

export default function PesoHowItWorks() {
   return (
      <section className="rounded-[18px] bg-dv2-card p-5" aria-label="How peso payments work">
         <h2 className={clsx('text-[22px] font-black italic leading-7', INK)}>How peso payments work</h2>
         <p className={clsx('mt-1 text-[15px] leading-[21px]', MUTED)}>
            Some borrowers can pay in pesos but can&apos;t buy USDC. You take the pesos and send the USDC for them.
         </p>
         <MoneyLine />
         <p className={clsx('mt-1.5 text-center text-[13px]', MUTED)}>Example only. Your rate is agreed with you.</p>

         <ol className="mt-5">
            {STEPS.map((step, i) => (
               <li key={step.title} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < STEPS.length - 1 ? (
                     <span className="absolute bottom-0 left-[21px] top-[44px] w-0.5 bg-[#e4def5] dark:bg-[#3a3150]" aria-hidden />
                  ) : null}
                  <span
                     className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white [&_svg]:h-5 [&_svg]:w-5"
                     style={{ backgroundColor: WHO[step.who].dot }}
                     aria-hidden
                  >
                     {step.icon}
                  </span>
                  <div className="min-w-0 pt-0.5">
                     <span className={clsx('inline-block rounded-full px-2.5 py-0.5 text-[12px] font-bold leading-4', WHO[step.who].chip)}>
                        {WHO[step.who].label}
                     </span>
                     <p className={clsx('mt-1 text-[17px] font-extrabold leading-[22px]', INK)}>
                        {i + 1}. {step.title}
                     </p>
                     <p className="mt-0.5 text-[15px] leading-[21px] text-[#594d65] dark:text-[#d9cfe6]">{step.text}</p>
                     {i === 1 ? (
                        <p className="mt-2 inline-flex items-center gap-1.5 rounded-[10px] bg-[#fff4e6] px-2.5 py-1.5 text-[14px] font-bold text-[#a33c00] dark:bg-orange-900/30 dark:text-orange-200">
                           <ArrowDown className="h-4 w-4" aria-hidden />
                           24 hours for steps 2 and 3
                        </p>
                     ) : null}
                  </div>
               </li>
            ))}
         </ol>

         <div className="mt-5 rounded-[14px] bg-[#f6f3ff] p-4 dark:bg-[#241e33]">
            <h3 className={clsx('text-[17px] font-extrabold italic leading-6', INK)}>In Messenger</h3>
            <p className={clsx('mt-0.5 text-[14px] leading-5', MUTED)}>You can help them there. They still pay from the Repay screen.</p>
            <ul className="mt-3 space-y-2 text-[15px] leading-[21px] text-[#3d3347] dark:text-[#e6def2]">
               {['Send them the link to their Repay screen', 'Answer their questions', 'Ask for a photo of the receipt'].map((t) => (
                  <li key={t} className="flex gap-2">
                     <Check
                        className="mt-0.5 h-[18px] w-[18px] shrink-0 text-emerald-700 dark:text-emerald-300"
                        strokeWidth={3}
                        aria-label="Yes"
                     />
                     {t}
                  </li>
               ))}
               {['Never type your GCash or bank number in a chat', 'Never ask for a PIN, password or one-time code'].map((t) => (
                  <li key={t} className="flex gap-2">
                     <X className="mt-0.5 h-[18px] w-[18px] shrink-0 text-red-600 dark:text-red-400" strokeWidth={3} aria-label="No" />
                     {t}
                  </li>
               ))}
            </ul>
         </div>
      </section>
   );
}
