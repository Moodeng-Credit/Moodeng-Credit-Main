// The how-to card of the games: a sheet at the bottom of the screen, a moving picture on top, a few short lines, one button.
import { type ReactNode, useRef } from 'react';

import { useVisualViewportFit } from '@/views/tansan/viewportFit';

/** A card at the bottom of the screen, on the visual viewport (a zoomed-in page must still show its buttons). */
export function Sheet({
   label,
   onClose,
   children,
   ...data
}: { label: string; onClose: () => void; children: ReactNode } & Record<`data-${string}`, string>) {
   const ref = useRef<HTMLDivElement>(null);
   useVisualViewportFit(ref);
   return (
      <div
         ref={ref}
         className="howwrap"
         {...data}
         role="dialog"
         aria-modal="true"
         aria-labelledby={label}
         // a tap outside the card closes it (nothing is running)
         onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
         }}
      >
         <div className="howcard">{children}</div>
      </div>
   );
}

/** How to play, where there is nothing to start from it: the picture, the lines, "Got it". */
export function HowCard({
   title,
   lines,
   ok,
   onClose,
   children
}: {
   title: string;
   lines: readonly string[];
   ok: string;
   onClose: () => void;
   children: ReactNode;
}) {
   return (
      <Sheet label="how-card" data-how="" onClose={onClose}>
         <h2 className="h1" id="how-card">
            {title}
         </h2>
         {children}
         {lines.map((l, i) => (
            <p key={l} className={i ? 'line sm' : 'line'}>
               {l}
            </p>
         ))}
         <div className="ft">
            <button type="button" className="go" data-act="howok" onClick={onClose}>
               {ok}
            </button>
         </div>
      </Sheet>
   );
}
