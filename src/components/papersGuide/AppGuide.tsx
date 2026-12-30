import { useEffect, useRef } from 'react';

import { CalendarRange, Camera, ChevronLeft, FileText, List, type LucideIcon, Mail, Smartphone, Upload } from 'lucide-react';

import { APP_GUIDE_COPY, type AppGuideSpec } from '@/lib/papersHowTo';
import { keepDates, type PapersLanguage } from '@/lib/papersStep';
import type { HowToPic } from '@/lib/statement/howto';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// How to get the right one from the app they use, in the row, in place of the fix card (no sheet over the page). At most
// four steps; the one that fixes what was wrong is open. Steps and dates: @/lib/papersHowTo.

/** Until each step has its own picture. */
const ICONS: Record<HowToPic, LucideIcon> = {
   open: Smartphone,
   menu: List,
   range: CalendarRange,
   shot: Camera,
   file: FileText,
   mail: Mail
};

export default function AppGuide({
   spec,
   language,
   onBack,
   onSend
}: {
   spec: AppGuideSpec;
   language: PapersLanguage;
   onBack: () => void;
   /** Synchronous: the phone's file picker only opens from the tap itself. */
   onSend: () => void;
}) {
   const copy = APP_GUIDE_COPY[language];
   const card = useRef<HTMLDivElement>(null);
   const title = useRef<HTMLHeadingElement>(null);
   // It takes the fix card's place: keep it in view, and let a screen reader start at its name.
   useEffect(() => {
      title.current?.focus({ preventScroll: true });
      card.current?.scrollIntoView?.({ block: 'nearest' });
   }, []);
   return (
      <div className="flex flex-col gap-3" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="app-guide" ref={card}>
         <div className="-ml-3 -mt-1 flex items-center gap-1">
            <button
               aria-label={copy.back}
               className="grid size-11 shrink-0 place-items-center rounded-full text-[#6b55f7] dark:text-[#b4a6ff]"
               data-testid="app-guide-back"
               onClick={onBack}
               type="button"
            >
               <ChevronLeft aria-hidden="true" size={22} strokeWidth={2.5} />
            </button>
            <img alt="" className="size-8 rounded-[8px] object-contain" height={32} src={spec.logo} width={32} />
            <h3
               className="ml-1.5 text-[18px] font-bold leading-[22px] tracking-[-0.01em] text-[#3b2f4a] outline-none dark:text-[#f5f0ff]"
               ref={title}
               tabIndex={-1}
            >
               {spec.name}
            </h3>
         </div>
         <ol className="flex flex-col gap-1">
            {spec.steps.map((step, i) => {
               const Icon = ICONS[step.pic];
               return (
                  <li
                     aria-current={step.fix ? 'step' : undefined}
                     className={`-mx-2 flex items-start gap-3 rounded-[12px] px-2 ${
                        step.fix ? 'bg-[#f3e8ff] py-3 dark:bg-[#2a1f45]' : 'py-1.5'
                     }`}
                     data-testid={step.fix ? 'app-guide-fix' : undefined}
                     key={step.text}
                  >
                     <span
                        className={`grid size-6 shrink-0 place-items-center rounded-full text-[13px] font-bold leading-none ${
                           step.fix
                              ? 'bg-[#6b55f7] text-white'
                              : 'border-2 border-[#d6cfe0] text-[#594d65] dark:border-[#4a3d60] dark:text-[#d9cfe8]'
                        }`}
                     >
                        {i + 1}
                     </span>
                     <span className="min-w-0 flex-1">
                        {step.first ? (
                           <span className="block text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">{step.first}</span>
                        ) : null}
                        <span
                           className={
                              step.fix
                                 ? 'block text-pretty text-[18px] font-bold leading-[23px] text-[#3b2f4a] dark:text-[#f5f0ff]'
                                 : 'block text-pretty pt-0.5 text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]'
                           }
                        >
                           {keepDates(step.text)}
                        </span>
                        {step.note ? (
                           <span className="mt-0.5 block text-[14px] leading-[19px] text-[#70617f] dark:text-[#b9abcc]">{step.note}</span>
                        ) : null}
                     </span>
                     {step.fix ? (
                        <Icon aria-hidden="true" className="shrink-0 text-[#6b55f7] dark:text-[#b4a6ff]" size={28} strokeWidth={2} />
                     ) : null}
                  </li>
               );
            })}
         </ol>
         <PrimaryButton className="mb-1 flex items-center justify-center gap-2" data-testid="app-guide-send" onClick={onSend}>
            <Upload aria-hidden="true" size={18} strokeWidth={2.5} />
            {copy.now}
         </PrimaryButton>
      </div>
   );
}
