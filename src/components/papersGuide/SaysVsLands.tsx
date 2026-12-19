import { ReceiptText, Smartphone } from 'lucide-react';

import GuidePic from '@/components/papersGuide/GuidePic';

import { guideWords, type PairCard } from '@/lib/papersGuide';
import type { PapersLanguage } from '@/lib/papersStep';

// "Says vs lands": the payslip SAYS your pay, the GCash or bank history SHOWS it land. The same ₱9,300 is ringed on
// both and joined by a dotted line, so one look says why we need both. On /send/<token> with no known paper the two
// halves are buttons ("What are you sending?"): a tap shows that paper's guide. Never required.

export type PairSide = 'says' | 'lands';

export default function SaysVsLands({
   pair,
   language,
   title,
   picked,
   onPick
}: {
   pair: PairCard;
   language: PapersLanguage;
   /** Another title (/send: "What are you sending?" / "Send the whole month"). */
   title?: string;
   /** /send's chooser: which half is lit. */
   picked?: PairSide | null;
   /** Given = the halves are buttons, no foot line. */
   onPick?: (side: PairSide) => void;
}) {
   const w = guideWords(language).pair;
   const seller = pair.left === 'earnings';
   const halves: Array<{
      side: PairSide;
      slot: 'says-pay' | 'earnings-month' | 'lands';
      icon: typeof ReceiptText;
      name: string;
      job: string;
   }> = [
      {
         side: 'says',
         slot: seller ? 'earnings-month' : 'says-pay',
         icon: ReceiptText,
         name: seller ? w.earnings : w.payslip,
         job: seller ? w.earningsJob : w.payslipJob
      },
      { side: 'lands', slot: 'lands', icon: Smartphone, name: w.lands, job: w.landsJob }
   ];
   const half = (h: (typeof halves)[number]) => {
      const Icon = h.icon;
      const body = (
         <>
            <GuidePic size="pair" slot={h.slot} />
            <span className="flex items-start gap-1 text-[13px] font-bold leading-[16px] text-[#3b2f4a] dark:text-[#f5f0ff]">
               <Icon aria-hidden="true" className="mt-px shrink-0 text-[#6b55f7]" size={14} strokeWidth={2.5} />
               {h.name}
            </span>
            <span className="self-start rounded-[8px] bg-[#f3ecff] px-[7px] py-0.5 text-[13px] font-bold leading-[17px] text-[#6b55f7] dark:bg-[#2a1740] dark:text-[#b4a6ff]">
               {h.job}
            </span>
         </>
      );
      if (!onPick)
         return (
            <div className="flex min-w-0 flex-col gap-[5px]" key={h.side}>
               {body}
            </div>
         );
      const on = picked === h.side;
      return (
         <button
            aria-pressed={on}
            className={`flex min-w-0 flex-col gap-[5px] rounded-[14px] border-2 border-b-4 p-2 text-left transition duration-100 ease-out active:translate-y-[2px] active:border-b-2 ${
               on
                  ? 'border-[#6b55f7] bg-[#faf7ff] dark:bg-[#211735]'
                  : 'border-[#e5ddf0] bg-white dark:border-[#3a2d4f] dark:bg-transparent'
            }`}
            data-testid={`pair-pick-${h.side}`}
            key={h.side}
            onClick={() => onPick(h.side)}
            type="button"
         >
            {body}
         </button>
      );
   };

   return (
      <section
         className="flex flex-col gap-2 rounded-[16px] border-2 border-[#e5ddf0] p-3 dark:border-[#3a2d4f]"
         data-testid="says-vs-lands"
      >
         <h3 className="text-[16px] font-bold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]">{title ?? w.title}</h3>
         <div className="pgx-pair">
            {half(halves[0])}
            {onPick ? <span /> : <span aria-hidden="true" className="pgx-join" />}
            {half(halves[1])}
         </div>
         {onPick ? null : (
            <p className="text-center text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
               {pair.sameAccount ? w.footAccount : w.footPay}
            </p>
         )}
      </section>
   );
}
