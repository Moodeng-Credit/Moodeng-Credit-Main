import { type FaultCardWords, faultPicture } from '@/lib/paperFaults';
import { keepDates } from '@/lib/papersStep';

// What is wrong with the paper they sent, where they sent it: the picture, the one fact, the one thing to send. What comes
// after it (the way to the guide, the one button) belongs to the page: PapersStep, /documents. Each variant has its picture, and
// only the card on screen loads its own.

export default function FaultCard({
   fault,
   paperName = null,
   also = null,
   skipTranslate
}: {
   fault: FaultCardWords;
   /** For screen readers: the row's own name. */
   paperName?: string | null;
   /** One more line that changes what they send. */
   also?: string | null;
   skipTranslate: boolean;
}) {
   return (
      <div
         className="flex items-center gap-3"
         data-code={fault.code}
         data-i18n-skip={skipTranslate ? true : undefined}
         data-testid="paper-fault"
         data-variant={fault.variant}
      >
         <img
            alt={fault.alt ?? ''}
            className="size-24 shrink-0 select-none object-contain"
            decoding="async"
            draggable={false}
            height={96}
            src={faultPicture(fault)}
            width={96}
         />
         <div className="min-w-0 flex-1">
            <h3 className="text-balance text-[18px] font-bold leading-[22px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
               {paperName ? <span className="sr-only">{paperName}: </span> : null}
               {keepDates(fault.title)}
            </h3>
            <p className="mt-1 text-pretty text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]" data-testid="paper-fix">
               {keepDates(fault.send)}
               {fault.list?.map((line) => (
                  <span className="mt-1 block font-semibold tabular-nums text-[#3b2f4a] dark:text-[#f5f0ff]" data-i18n-skip="" key={line}>
                     {keepDates(line)}
                  </span>
               ))}
               {also ? <span className="mt-1 block">{keepDates(also)}</span> : null}
            </p>
         </div>
      </div>
   );
}
