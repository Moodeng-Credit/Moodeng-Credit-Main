import { Fragment } from 'react';

import type { InAppBrowserInfo } from '@/lib/inAppBrowser';
import { keepDates } from '@/lib/papersStep';
import { allowTaps, videoFault, type VideoFaultId } from '@/lib/videoFaults';
import type { VideoLanguage } from '@/lib/videoQuestions';

/** What stopped the video and what to do, built like the papers' FaultCard. The buttons belong to the page. */
export default function VideoFaultCard({ fault, lang, where }: { fault: VideoFaultId; lang: VideoLanguage; where: InAppBrowserInfo }) {
   const words = videoFault(fault, lang);
   const taps = allowTaps(fault, where, typeof navigator === 'undefined' ? '' : navigator.userAgent, lang);
   return (
      <div className="flex flex-col gap-3" data-fault={fault} data-testid="video-fault" role="alert">
         <div className="flex items-center gap-3">
            <img
               alt=""
               className="size-24 shrink-0 select-none object-contain"
               decoding="async"
               draggable={false}
               height={96}
               src={words.picture}
               width={96}
            />
            <div className="min-w-0 flex-1">
               <h3 className="text-balance text-[18px] font-bold leading-[22px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
                  {keepDates(words.title)}
               </h3>
               <p className="mt-1 text-pretty text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">{keepDates(words.send)}</p>
            </div>
         </div>
         {taps ? (
            <p className="text-[15px] leading-[22px] text-[#594d65] dark:text-[#d9cfe8]" data-testid="video-fault-taps">
               <span className="block">{taps.start}</span>
               {/* The phone's own menu words: never translated. */}
               <span className="font-bold text-[#3b2f4a] dark:text-[#f5f0ff]" data-i18n-skip="" lang="en">
                  {taps.menu.map((word, i) => (
                     <Fragment key={word}>
                        {i > 0 ? <span className="font-normal"> → </span> : null}
                        <span className="whitespace-nowrap">{word}</span>
                     </Fragment>
                  ))}
               </span>
            </p>
         ) : null}
      </div>
   );
}
