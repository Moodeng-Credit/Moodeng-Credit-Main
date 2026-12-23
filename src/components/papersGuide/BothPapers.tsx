import { ReceiptText, Smartphone } from 'lucide-react';

import { guideWords, type PairCard } from '@/lib/papersGuide';
import type { PapersLanguage } from '@/lib/papersStep';

// "Says vs lands" without the pictures, for the loan form (George, 2026-12-24: the screen was 1.7 phones long and the
// pictures' own words were 8 to 10 px). Same words, same two papers, one look: the payslip says your pay, the history
// shows it land. The picture card (SaysVsLands) stays on /send.

export default function BothPapers({ pair, language }: { pair: PairCard; language: PapersLanguage }) {
   const w = guideWords(language).pair;
   const seller = pair.left === 'earnings';
   const halves = [
      { icon: ReceiptText, name: seller ? w.earnings : w.payslip, job: seller ? w.earningsJob : w.payslipJob },
      { icon: Smartphone, name: w.lands, job: w.landsJob }
   ];
   return (
      <section className="flex flex-col gap-1.5" data-testid="says-vs-lands">
         <h3 className="text-[15px] font-bold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]">
            {w.title}{' '}
            <span className="inline-block text-[14px] font-normal leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
               {pair.sameAccount ? w.footAccount : w.footPay}
            </span>
         </h3>
         <div className="grid grid-cols-2 gap-2">
            {halves.map(({ icon: Icon, name, job }) => (
               <p
                  className="flex min-w-0 flex-col gap-0.5 rounded-[12px] bg-[#f3ecff] px-3 py-2 text-[13px] leading-[17px] dark:bg-[#2a1740]"
                  key={name}
               >
                  <span className="flex items-start gap-1.5 font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">
                     <Icon aria-hidden="true" className="mt-px shrink-0 text-[#6b55f7] dark:text-[#b4a6ff]" size={15} strokeWidth={2.5} />
                     {name}
                  </span>
                  <span className="font-semibold text-[#5a45e0] dark:text-[#b4a6ff]">{job}</span>
               </p>
            ))}
         </div>
      </section>
   );
}
