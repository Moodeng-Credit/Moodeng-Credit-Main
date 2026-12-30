import { keepDates, type PaperFault } from '@/lib/papersStep';

// What is wrong with the paper they sent, in the row itself: the picture, the one fact, the one thing to send. The strip,
// the way to the guide and the one button come after it (PapersStep). One picture per kind of fault, not per variant.

export default function FaultCard({ fault, paperName, skipTranslate }: { fault: PaperFault; paperName: string; skipTranslate: boolean }) {
   return (
      <div
         className="flex items-center gap-3"
         data-i18n-skip={skipTranslate ? true : undefined}
         data-testid="paper-fault"
         data-variant={fault.variant}
      >
         <img
            alt=""
            className="size-24 shrink-0 select-none object-contain"
            decoding="async"
            draggable={false}
            height={96}
            src="/papers-faults/short-history.webp"
            width={96}
         />
         <div className="min-w-0 flex-1">
            <h3 className="text-balance text-[18px] font-bold leading-[22px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
               <span className="sr-only">{paperName}: </span>
               {keepDates(fault.title)}
            </h3>
            <p className="mt-1 text-pretty text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]" data-testid="paper-fix">
               {keepDates(fault.send)}
            </p>
         </div>
      </div>
   );
}
