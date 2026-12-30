import { useEffect, useState } from 'react';

import { Check } from 'lucide-react';

import { fetchMyPapers } from '@/lib/papersApi';
import { type Paper, PAPERS_COPY, type PapersLanguage, papersWeHave, paperText } from '@/lib/papersStep';

// The loan form's stop while their paper waits to be read ("We have your paper"): the papers we hold from them, each with
// a tick and "We have this". Nothing here can be tapped, so nothing invites a second send. The list is asked once, when
// the stop shows; no list (the papers rule is off for them, or the read failed) = only the words above it.
export default function PapersWeHave({ language, reason, amount }: { language: PapersLanguage; reason: string; amount: number | null }) {
   const [papers, setPapers] = useState<Paper[]>([]);
   useEffect(() => {
      let live = true;
      void fetchMyPapers(reason, amount).then((res) => {
         if (live) setPapers(papersWeHave(res));
      });
      return () => {
         live = false;
      };
   }, [reason, amount]);
   if (!papers.length) return null;
   const copy = PAPERS_COPY[language] ?? PAPERS_COPY.en;
   return (
      <ul
         className="flex flex-col gap-3 rounded-[16px] border-2 border-[#e5ddf0] px-4 py-4 dark:border-[#3a2d4f]"
         data-testid="papers-we-have"
      >
         {papers.map((paper) => (
            <li className="flex items-start gap-3" key={paper.id}>
               <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[#2f8a4a] text-white">
                  <Check aria-hidden="true" size={15} strokeWidth={3} />
               </span>
               <span className="flex min-w-0 flex-col">
                  <span className="text-[16px] font-semibold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {paperText(paper.label, language)}
                  </span>
                  <span className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.have}</span>
               </span>
            </li>
         ))}
      </ul>
   );
}
