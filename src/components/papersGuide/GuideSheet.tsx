import { type ReactNode, useEffect, useRef } from 'react';

import { Upload, X } from 'lucide-react';
import { createPortal } from 'react-dom';

import GuideBody from '@/components/papersGuide/GuideBody';
import '@/components/papersGuide/papersGuide.css';

import type { GuideSheetSpec } from '@/lib/papersGuide';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// The example sheet (pattern: SafariHelpSheet / MenuGuide, over the page): title, one helper line, the pictures,
// ONE button. That button is the row's own upload: the caller closes the sheet and opens the photo picker in the
// same tap (Facebook's browser only opens it from a tap). The ✕ and a tap outside close it; nothing else.

export default function GuideSheet({
   spec,
   button,
   closeLabel,
   onPick,
   onClose,
   children
}: {
   /** ok and no: the pictures, unless there is a body of its own (children). */
   spec: Pick<GuideSheetSpec, 'title' | 'helper'> & Partial<Pick<GuideSheetSpec, 'ok' | 'no'>>;
   /** The row's upload words (PAPERS_COPY.upload / uploadAgain). */
   button: string;
   closeLabel: string;
   /** Synchronous: close, then picker.open(input). */
   onPick: () => void;
   onClose: () => void;
   children?: ReactNode;
}) {
   const panelRef = useRef<HTMLDivElement>(null);
   const closeNow = useRef(onClose);
   closeNow.current = onClose;
   // Once when it opens (the page behind re-renders while papers are read: focus must not jump).
   useEffect(() => {
      panelRef.current?.focus({ preventScroll: true });
      // Escape closes the sheet only: caught first, so the loan form behind (which Escape closes) never hears it.
      const onKey = (event: KeyboardEvent) => {
         if (event.key !== 'Escape') return;
         event.stopPropagation();
         closeNow.current();
      };
      window.addEventListener('keydown', onKey, true);
      return () => window.removeEventListener('keydown', onKey, true);
   }, []);

   if (typeof document === 'undefined') return null;
   return createPortal(
      <div className="fixed inset-0 z-[1003] flex items-end justify-center" data-testid="guide-sheet">
         <button
            aria-label={closeLabel}
            className="absolute inset-0 cursor-default bg-[#281c3c]/45"
            onClick={onClose}
            tabIndex={-1}
            type="button"
         />
         <div
            aria-labelledby="guide-sheet-title"
            aria-modal="true"
            className="pgx-sheet relative flex outline-none max-h-[100dvh] w-full max-w-[440px] flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-[20px] bg-white px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-left text-[#3b2f4a] dark:bg-[#171024] dark:text-[#f5f0ff]"
            ref={panelRef}
            role="dialog"
            tabIndex={-1}
         >
            <button
               aria-label={closeLabel}
               className="absolute right-2 top-1.5 grid size-11 place-items-center rounded-full text-[#8a7c9c] dark:text-[#b9abcc]"
               onClick={onClose}
               type="button"
            >
               <X aria-hidden="true" size={20} strokeWidth={2.5} />
            </button>
            <h3 className="pr-10 text-[20px] font-extrabold leading-[25px] tracking-[-0.01em]" id="guide-sheet-title">
               {spec.title}
            </h3>
            <p className="-mt-1.5 text-[15px] leading-[20px] text-[#7b6b8c] dark:text-[#b9abcc]">{spec.helper}</p>
            {children ?? (spec.ok && spec.no ? <GuideBody spec={{ ok: spec.ok, no: spec.no }} /> : null)}
            <PrimaryButton className="mt-1 flex items-center justify-center gap-2" data-testid="guide-sheet-pick" onClick={onPick}>
               <Upload aria-hidden="true" size={18} strokeWidth={2.5} />
               {button}
            </PrimaryButton>
         </div>
      </div>,
      document.body
   );
}
