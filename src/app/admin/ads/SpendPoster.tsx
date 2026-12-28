'use client';

import { type CSSProperties, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { createPortal } from 'react-dom';

import { AdsIcon } from '@/app/admin/ads/SpendIcon';
import type { AdsAd } from '@/app/admin/ads/spendModel';

// The ad itself, as people see it: point at its name and the poster with its text shows; move away and it is gone. On a
// phone one tap shows it and the next tap anywhere puts it away. With the keyboard it follows the focus, Escape closes it.

type Props = { ad: Pick<AdsAd, 'name' | 'headline' | 'words' | 'button' | 'poster'>; picture: string | null };

/** Long enough to move from the name onto the card. */
const LEAVE_MS = 160;
const GAP = 12;

export function AdsPoster({ ad, picture }: Props) {
   const id = useId();
   const [open, setOpen] = useState(false);
   const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
   const [broken, setBroken] = useState(false);
   const trigger = useRef<HTMLButtonElement>(null);
   const card = useRef<HTMLDivElement>(null);
   const leaving = useRef<number | undefined>(undefined);
   const shows = picture !== null && !broken;
   const known = shows || ad.words !== null || ad.headline !== null;

   const stay = () => window.clearTimeout(leaving.current);
   const show = () => {
      stay();
      setOpen(true);
   };
   const leave = () => {
      stay();
      leaving.current = window.setTimeout(() => setOpen(false), LEAVE_MS);
   };
   useEffect(() => () => window.clearTimeout(leaving.current), []);

   // Beside the name where there is room, else over the middle; always whole on the screen.
   useLayoutEffect(() => {
      if (!open || !trigger.current || !card.current) return;
      const put = () => {
         const from = trigger.current!.getBoundingClientRect();
         const { width, height } = card.current!.getBoundingClientRect();
         const right = from.right + GAP;
         const left = right + width + GAP <= window.innerWidth ? right : Math.max(GAP, (window.innerWidth - width) / 2);
         const top = Math.min(Math.max(GAP, from.top + from.height / 2 - height / 2), Math.max(GAP, window.innerHeight - height - GAP));
         setPlace({ left, top });
      };
      put();
      const escape = (event: KeyboardEvent) => {
         if (event.key === 'Escape') setOpen(false);
      };
      const beside = (event: PointerEvent) => {
         const at = event.target as Node;
         if (!trigger.current?.contains(at) && !card.current?.contains(at)) setOpen(false);
      };
      // The page moved under it: the card would hang beside something else.
      const moved = (event: Event) => {
         if (!card.current?.contains(event.target as Node)) setOpen(false);
      };
      document.addEventListener('keydown', escape);
      document.addEventListener('pointerdown', beside);
      window.addEventListener('scroll', moved, true);
      window.addEventListener('resize', put);
      return () => {
         document.removeEventListener('keydown', escape);
         document.removeEventListener('pointerdown', beside);
         window.removeEventListener('scroll', moved, true);
         window.removeEventListener('resize', put);
      };
   }, [open, shows]);

   if (!known) return <b>{ad.name}</b>;
   return (
      <>
         <button
            ref={trigger}
            type="button"
            className="spend-poster-name"
            aria-describedby={open ? id : undefined}
            aria-expanded={open}
            onBlur={leave}
            onClick={(event) => {
               // A mouse already opened it by pointing at it; a finger opens and closes it.
               if ((event.nativeEvent as PointerEvent).pointerType === 'mouse') show();
               else setOpen((was) => !was);
            }}
            onFocus={(event) => {
               if (event.currentTarget.matches(':focus-visible')) show();
            }}
            onPointerEnter={(event) => {
               if (event.pointerType === 'mouse') show();
            }}
            onPointerLeave={(event) => {
               if (event.pointerType === 'mouse') leave();
            }}
         >
            {shows ? (
               <img alt="" className="spend-poster-small" height={56} onError={() => setBroken(true)} src={picture} width={56} />
            ) : (
               <AdsIcon name="spend-item" size={44} />
            )}
            <span>
               <b>{ad.name}</b>
               <span className="spend-poster-hint">See the ad</span>
            </span>
         </button>
         {open
            ? createPortal(
                 <div className="bento bento-spend spend-poster-layer">
                    <div
                       ref={card}
                       id={id}
                       role="tooltip"
                       className="spend-poster"
                       style={place}
                       // Not on the way down: the finger's click would then land on the name behind the card and open it again.
                       onClick={(event) => {
                          if ((event.nativeEvent as PointerEvent).pointerType !== 'mouse') setOpen(false);
                       }}
                       onPointerEnter={(event) => {
                          if (event.pointerType === 'mouse') stay();
                       }}
                       onPointerLeave={(event) => {
                          if (event.pointerType === 'mouse') leave();
                       }}
                    >
                       {ad.words ? <p className="spend-poster-words">{ad.words}</p> : null}
                       {shows ? (
                          <img alt={`The picture of the ad ${ad.name}`} className="spend-poster-picture" src={picture} />
                       ) : (
                          <p className="spend-poster-none">Meta did not give us the picture.</p>
                       )}
                       {ad.headline || ad.button ? (
                          <p className="spend-poster-foot">
                             <b>{ad.headline}</b>
                             {ad.button ? <span>{ad.button}</span> : null}
                          </p>
                       ) : null}
                    </div>
                 </div>,
                 document.body
              )
            : null}
      </>
   );
}
