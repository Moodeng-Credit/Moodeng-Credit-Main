import { Camera } from 'lucide-react';

import { ORIGINALS_ONLY, type OriginalsLang } from '@/lib/originalsOnly';

/** "Original photos only": shown above the button that adds a paper. */
export function OriginalsOnly({ lang = 'en' }: { lang?: OriginalsLang }) {
   const words = ORIGINALS_ONLY[lang];
   return (
      <div
         className="flex items-start gap-3 rounded-[14px] bg-[#fff6e0] px-4 py-3 text-left text-[#5a4300] dark:bg-[#2e2512] dark:text-[#f3dfa8]"
         data-testid="originals-only"
      >
         <Camera aria-hidden="true" className="mt-0.5 size-5 shrink-0" strokeWidth={2.2} />
         <p className="text-[15px] leading-[20px]">
            <b className="block font-bold">{words.title}</b>
            {words.body}
         </p>
      </div>
   );
}
