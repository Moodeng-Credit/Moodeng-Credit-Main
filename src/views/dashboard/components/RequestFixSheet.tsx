import { useEffect, useRef } from 'react';

import { X } from 'lucide-react';
import { createPortal } from 'react-dom';

import { InfoNeededRows, PdfOpenedLine, useInfoNeeded } from '@/components/InfoNeeded';
import PaperQuestionsCard from '@/components/PaperQuestionsCard';

import { type InfoNeeded, infoNeededCount } from '@/lib/infoNeeded';
import { REQUEST_COPY, type RequestLanguage } from '@/lib/requestStatusCopy';
import { RequestHelp } from '@/views/dashboard/components/RequestStatusCard';

/** "What's missing" for a sent request: each thing by name with the button that sends it, our open question, and help. */
export default function RequestFixSheet({
   language,
   onClose,
   asks = 'no',
   preview
}: {
   language: RequestLanguage;
   onClose: () => void;
   /** Our question about a paper they sent: none, together with things to send, or the only thing. */
   asks?: 'no' | 'too' | 'only';
   preview?: InfoNeeded;
}) {
   const copy = REQUEST_COPY[language];
   const { info, refresh, pdfOpened, onOpened } = useInfoNeeded(true, preview);
   const panel = useRef<HTMLDivElement>(null);
   const closeNow = useRef(onClose);
   closeNow.current = onClose;
   useEffect(() => {
      const before = document.activeElement as HTMLElement | null;
      panel.current?.focus({ preventScroll: true });
      const onKey = (event: KeyboardEvent) => {
         if (event.key === 'Escape') closeNow.current();
      };
      window.addEventListener('keydown', onKey);
      return () => {
         window.removeEventListener('keydown', onKey);
         before?.focus?.({ preventScroll: true });
      };
   }, []);
   const isAllIn = info && !infoNeededCount(info) && !pdfOpened;
   const allIn = isAllIn ? (
      <p className="text-[15px] leading-[21px] text-[#70617F] dark:text-[#A89BB8]" role="status">
         {copy.missingDone}
      </p>
   ) : null;
   return createPortal(
      <div className="fixed inset-0 z-[90] flex items-end justify-center" data-testid="request-fix-sheet">
         <button
            aria-label={copy.close}
            className="absolute inset-0 cursor-default bg-[#040033]/30 dark:bg-black/55"
            onClick={onClose}
            tabIndex={-1}
            type="button"
         />
         <div
            aria-labelledby="request-fix-title"
            aria-modal="true"
            className="relative flex max-h-[92dvh] w-full max-w-[440px] flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-[24px] bg-white px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-5 outline-none dark:bg-[#1A1426]"
            ref={panel}
            role="dialog"
            tabIndex={-1}
         >
            <div className="flex items-center justify-between">
               <h2
                  className="text-[22px] font-bold leading-[28px] tracking-[-0.03em] text-[#040033] dark:text-[#F0EAFF]"
                  id="request-fix-title"
               >
                  {asks === 'only' ? copy.questionTitle : copy.missingTitle}
               </h2>
               <button
                  aria-label={copy.close}
                  className="-mr-2.5 grid size-11 place-items-center text-[#70617F] dark:text-[#A89BB8]"
                  onClick={onClose}
                  type="button"
               >
                  <X aria-hidden="true" className="size-[22px]" />
               </button>
            </div>
            {pdfOpened ? <PdfOpenedLine language={language} /> : null}
            {info && infoNeededCount(info) ? (
               <InfoNeededRows info={info} language={language} onDone={() => void refresh()} onOpened={onOpened} />
            ) : null}
            {asks === 'no' ? allIn : <PaperQuestionsCard className="-mx-1" language={language} otherwise={allIn} />}
            <RequestHelp language={language} source="request_missing" />
         </div>
      </div>,
      document.body
   );
}
