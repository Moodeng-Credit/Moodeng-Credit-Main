import { useState } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import { PurpleButton, QuietButton } from '@/components/cards2/primitives';
import ShareCard from '@/components/cards2/ShareCard';
import { drawShareCardImage } from '@/components/cards2/shareCardImage';

// The share step of D1 (cards v2): the D2 picture, ONE purple "Share" (the picture with the invite message,
// else the message alone, else the link is copied), and "Done".

export default function ShareSheetV2({
   copy,
   code,
   caption,
   onClose
}: {
   copy: Cards2Copy;
   code: string;
   caption: string;
   onClose: () => void;
}) {
   const [busy, setBusy] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   const share = async () => {
      setBusy(true);
      setNote(null);
      try {
         const blob = await drawShareCardImage(copy, code).catch(() => null);
         const file = blob ? new File([blob], 'moodeng.png', { type: 'image/png' }) : null;
         if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: caption });
         else if (navigator.share) await navigator.share({ text: caption });
         else {
            await navigator.clipboard?.writeText(caption);
            setNote(copy.copied);
         }
      } catch {
         // Closed the share sheet: nothing to do.
      } finally {
         setBusy(false);
      }
   };
   return (
      <div
         className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
         role="dialog"
         aria-modal="true"
         aria-label={copy.share}
      >
         <div className="c2 w-full max-w-[370px]">
            <div className="flex flex-col gap-3 rounded-[22px] bg-[#f0f7e6] p-4">
               <ShareCard copy={copy} code={code} />
               <PurpleButton onClick={() => void share()} disabled={busy} data-testid="cards2-share-now">
                  {copy.share}
               </PurpleButton>
               {note ? <p className="line sm">{note}</p> : null}
               <QuietButton onClick={onClose}>{copy.done}</QuietButton>
            </div>
         </div>
      </div>
   );
}
