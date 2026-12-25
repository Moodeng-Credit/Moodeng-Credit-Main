import GuidePic from '@/components/papersGuide/GuidePic';

import type { GuideShot } from '@/lib/papersGuide';

// The small "this ✓ / not this ✗" strip under a paper row's hint. One tap opens that paper's example sheet.

export function ShotCaption({ shot, className = '' }: { shot: GuideShot; className?: string }) {
   return (
      <span
         className={`block text-[13px] font-bold leading-[16px] ${
            shot.ok ? 'text-[#2f7a3a] dark:text-[#7ee2a0]' : 'text-[#c0392b] dark:text-[#f2a39b]'
         } ${className}`}
      >
         {shot.caption}
      </span>
   );
}

export default function GuideStrip({
   shots,
   label,
   describedBy,
   onOpen,
   tall = false
}: {
   shots: GuideShot[];
   label: string;
   /** The id of the paper's name on screen, when `label` alone doesn't say which paper this is. */
   describedBy?: string;
   onOpen: () => void;
   /** The whole picture, not a slice of it (screens with the room: the loan form). */
   tall?: boolean;
}) {
   return (
      <button
         aria-describedby={describedBy}
         aria-label={label}
         className={`grid w-full gap-2.5 pt-1 text-left ${shots.length > 1 ? 'grid-cols-[1.35fr_1fr]' : 'grid-cols-[1fr_0.6fr]'}`}
         data-testid="guide-strip"
         onClick={onOpen}
         type="button"
      >
         {shots.map((shot) => (
            <span className="flex min-w-0 flex-col gap-1" key={shot.slot}>
               <GuidePic ok={shot.ok} size={tall ? 'tall' : 'strip'} slot={shot.slot} />
               <ShotCaption shot={shot} />
            </span>
         ))}
      </button>
   );
}
