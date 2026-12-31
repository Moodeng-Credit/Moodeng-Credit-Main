/** What a day looks like, on the card's row of days and in the calendar: the same marks mean the same thing in both. */
export interface RepayDayLook {
   chosen?: boolean;
   off?: boolean;
   best?: boolean;
   out?: boolean;
}

export const repayDayLook = ({ chosen, off, out, best }: RepayDayLook, plain: string): string => {
   if (chosen) return 'bg-md-primary-1200 font-semibold text-md-neutral-100';
   if (off) return 'bg-md-neutral-300 text-md-neutral-1200 line-through decoration-[1.5px]';
   if (out) return 'text-md-neutral-600';
   if (best) return 'bg-md-primary-100 font-semibold text-md-primary-1200';
   return plain;
};

/** The gold coin on a payday. Its edge keeps it readable: the yellow alone is too light on white. */
export function PaydayCoin({ onChosen = false, className = '' }: { onChosen?: boolean; className?: string }) {
   return (
      <span
         aria-hidden="true"
         className={`size-[7px] rounded-full bg-md-yellow-700 ring-[1.5px] ${onChosen ? 'ring-md-neutral-100' : 'ring-[#8a5a00]'} ${className}`}
      />
   );
}

/** Where the coin sits in a day. */
export const COIN_IN_DAY = 'absolute bottom-1 left-1/2 -translate-x-1/2';
