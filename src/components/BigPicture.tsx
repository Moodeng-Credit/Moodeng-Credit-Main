import { type ReactNode, useEffect, useRef, useState } from 'react';

import { X } from 'lucide-react';
import { createPortal } from 'react-dom';

// A small picture of a paper or an example that opens large on a tap (people tap them to read them, and nothing happened). A tap anywhere, the
// cross or Escape closes it. Two fingers still zoom: the page has no zoom lock.

export default function BigPicture({
   src,
   label,
   closeLabel = 'Close',
   className = '',
   own = false,
   children
}: {
   src: string;
   /** What is on it, for a screen reader. */
   label: string;
   closeLabel?: string;
   className?: string;
   /** Their own paper: never in a recording. */
   own?: boolean;
   /** The small picture. */
   children: ReactNode;
}) {
   const [open, setOpen] = useState(false);
   const opener = useRef<HTMLButtonElement>(null);
   const close = useRef<HTMLButtonElement>(null);
   useEffect(() => {
      if (!open) return undefined;
      const back = opener.current;
      close.current?.focus({ preventScroll: true });
      // Caught first: a sheet or form behind that Escape closes never hears it.
      const onKey = (event: KeyboardEvent) => {
         if (event.key !== 'Escape') return;
         event.stopPropagation();
         setOpen(false);
      };
      window.addEventListener('keydown', onKey, true);
      return () => {
         window.removeEventListener('keydown', onKey, true);
         back?.focus({ preventScroll: true });
      };
   }, [open]);
   return (
      <>
         <button aria-haspopup="dialog" aria-label={label} className={className} onClick={() => setOpen(true)} ref={opener} type="button">
            {children}
         </button>
         {open
            ? createPortal(
                 <div
                    aria-label={label}
                    aria-modal="true"
                    className={`fixed inset-0 z-[1100] grid place-items-center overflow-auto overscroll-contain bg-[#1b1230]/90 p-3 ${own ? 'ph-no-capture' : ''}`}
                    data-clarity-mask={own ? 'true' : undefined}
                    data-testid="big-picture"
                    // The page under it has taps of its own (React hands them on through a portal).
                    onClick={(event) => {
                       event.stopPropagation();
                       setOpen(false);
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                    role="dialog"
                 >
                    <img alt="" className="max-h-[calc(100dvh-24px)] w-full max-w-[720px] rounded-[12px] object-contain" src={src} />
                    <button
                       aria-label={closeLabel}
                       className="fixed right-3 top-[max(12px,env(safe-area-inset-top))] grid size-12 place-items-center rounded-full !bg-[#ffffff] !text-[#3b2f4a] shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
                       ref={close}
                       type="button"
                    >
                       <X aria-hidden="true" size={24} strokeWidth={2.5} />
                    </button>
                 </div>,
                 document.body
              )
            : null}
      </>
   );
}
