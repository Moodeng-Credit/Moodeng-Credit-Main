import type { ReactNode } from 'react';

import { type IntakePicture, poseSrc, sceneSrc } from '@/lib/intake/pictures';

// Income question pictures (switch intake_pictures): the card's header with a painted scene behind it and the
// card's own Moodeng pose, saying the question in the same speech bubble as ConnectHero. Same words, same
// order; the pictures carry no text (alt="").
// Height: never taller than today's header (progress line + 112 px hippo). Short screens (≤ 620 px tall or
// ≤ 340 px wide, e.g. 320×568) get a smaller pose and title, very short ones (≤ 480 px tall) no pose at all, so the
// answers and the main button stay where they were or move up. The pose rises in; not with reduced motion.
// (Tailwind reads class names as written: the media variants are spelled out in full below.)

export default function IntakeScene({
   picture,
   title,
   subtitle,
   trail
}: {
   picture: IntakePicture;
   title: ReactNode;
   subtitle?: ReactNode;
   trail?: ReactNode;
}) {
   return (
      <div
         className="relative -mx-5 -mt-5 flex flex-col gap-2 overflow-hidden rounded-t-[20px] bg-[#dcebf3] bg-cover bg-no-repeat px-5 pb-1 pt-3 dark:bg-[#2a2235] [@media(max-height:620px)]:gap-1.5 [@media(max-height:620px)]:pb-0 [@media(max-height:620px)]:pt-2"
         data-pose={picture.pose}
         data-scene={picture.scene}
         style={{ backgroundImage: `url(${sceneSrc(picture)})`, backgroundPosition: 'center 62%' }}
      >
         <span aria-hidden="true" className="pointer-events-none absolute inset-0 hidden bg-[#100d17]/35 dark:block" />
         <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
            style={{ background: 'linear-gradient(180deg, transparent, var(--dv2-card) 88%)' }}
         />
         {trail ? (
            <div className="relative w-full rounded-full bg-white/85 px-2 py-1.5 shadow-[0_1px_3px_rgba(59,47,74,0.18)] dark:bg-[#1b1525]/85">
               {trail}
            </div>
         ) : null}
         <div className={`relative flex items-end gap-1 ${trail ? '' : 'pt-1'}`}>
            <img
               alt=""
               aria-hidden="true"
               className="intake-pose-in h-[112px] w-[96px] shrink-0 select-none object-contain object-bottom drop-shadow-[0_4px_5px_rgba(59,47,74,0.22)] [@media(max-height:620px)]:h-[84px] [@media(max-height:620px)]:w-[72px] [@media(max-width:340px)]:h-[84px] [@media(max-width:340px)]:w-[72px] [@media(max-height:480px)]:hidden"
               decoding="async"
               draggable={false}
               src={poseSrc(picture)}
            />
            <div className="connect-bubble-in relative mb-5 min-w-0 flex-1 rounded-[18px] border-2 border-white bg-white px-4 py-3 text-left [@media(max-height:620px)]:mb-4 [@media(max-height:620px)]:py-2.5 shadow-[0_3px_0_rgba(59,47,74,0.14),0_6px_16px_rgba(59,47,74,0.12)] dark:border-[#3a2d4f] dark:bg-dv2-card">
               <span
                  aria-hidden="true"
                  className="absolute -left-[9px] bottom-4 size-4 rotate-45 border-b-2 border-l-2 border-white bg-white dark:border-[#3a2d4f] dark:bg-dv2-card [@media(max-height:480px)]:hidden"
               />
               <h3 className="relative text-[20px] font-extrabold leading-[24px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff] [@media(max-height:620px)]:text-[18px] [@media(max-height:620px)]:leading-[22px] [@media(max-width:340px)]:text-[18px] [@media(max-width:340px)]:leading-[22px]">
                  {title}
               </h3>
               {subtitle ? (
                  <p className="relative mt-1 text-[14px] font-normal leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc] [@media(max-height:620px)]:text-[13px] [@media(max-height:620px)]:leading-[17px]">
                     {subtitle}
                  </p>
               ) : null}
            </div>
         </div>
      </div>
   );
}
