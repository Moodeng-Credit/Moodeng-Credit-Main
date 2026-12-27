import { type ReactNode, useEffect, useMemo, useRef } from 'react';

import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { readTrail, saveTrail, trailStep } from '@/app/admin/trail/adminTrail';
import '@/app/admin/user/personTopBar.css';

// The bar at the top of a person's page: back to the list they were opened from, the person before and after them on
// that list (also with the keys j / k or ] / [), and links to the pages used most. Opened without a list, it offers
// all users. Team only.

const SURFACE = 'border-b border-[#2a1453] bg-[#120429]';
const LINK_BUTTON =
   'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-[#3d1f6e] px-3 text-[13px] font-semibold text-white no-underline hover:bg-[#241044] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6b55f7]';
const PLACES = [
   ['/admin/home', 'Home'],
   ['/admin/calls', 'Calls'],
   ['/admin/collect', 'Collect']
] as const;

/** Which way a key press goes: 1 = next, -1 = previous, 0 = not for us (typing, a shortcut, or a window is open). */
function stepOf(event: KeyboardEvent): 1 | -1 | 0 {
   if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return 0;
   const target = event.target;
   if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return 0;
   if (document.querySelector('[aria-modal="true"], dialog[open]')) return 0;
   if (event.key === 'j' || event.key === ']') return 1;
   if (event.key === 'k' || event.key === '[') return -1;
   return 0;
}

export default function PersonTopBar({ userId, search }: { userId: string; search?: ReactNode }) {
   const navigate = useNavigate();
   // The list, only when this person is on it.
   const place = useMemo(() => {
      const trail = readTrail();
      const step = trailStep(trail, userId);
      return trail && step ? { trail, step } : null;
   }, [userId]);
   const prevId = place?.step.prevId ?? null;
   const nextId = place?.step.nextId ?? null;

   // A new person starts at the top, unless the link points at a part of their page.
   useEffect(() => {
      if (!window.location.hash) window.scrollTo(0, 0);
   }, [userId]);

   // A box they typed in on this person. J and K leave at once, so a half-written note is asked about first.
   const typedIn = useRef<HTMLTextAreaElement | null>(null);
   useEffect(() => {
      typedIn.current = null;
      const onInput = (event: Event) => {
         const box = event.target;
         if (box instanceof HTMLTextAreaElement) typedIn.current = box;
      };
      document.addEventListener('input', onInput);
      return () => document.removeEventListener('input', onInput);
   }, [userId]);

   useEffect(() => {
      if (!place) return;
      const onKey = (event: KeyboardEvent) => {
         const way = stepOf(event);
         const id = way === 1 ? nextId : way === -1 ? prevId : null;
         if (!id) return;
         event.preventDefault();
         const box = typedIn.current;
         if (box?.isConnected && box.value.trim() && !window.confirm('You typed a note here that may not be saved. Leave this person anyway?')) return;
         saveTrail(place.trail);
         navigate(`/admin/user/${id}`);
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
   }, [navigate, nextId, place, prevId]);

   // Written again on every move: another tab may have opened a different list since, and a long sitting stays fresh.
   const keepTrail = () => {
      if (place) saveTrail(place.trail);
   };

   const step = (id: string | null, name: 'Previous' | 'Next') => {
      const words = (
         <>
            {name === 'Previous' ? <ChevronLeft aria-hidden="true" className="size-4" /> : null}
            <span className="ptb-word">{name}</span>
            {name === 'Next' ? <ChevronRight aria-hidden="true" className="size-4" /> : null}
         </>
      );
      return id ? (
         <Link
            className={LINK_BUTTON}
            onClick={keepTrail}
            title={name === 'Next' ? 'Next person (J)' : 'Previous person (K)'}
            to={`/admin/user/${id}`}
         >
            {words}
         </Link>
      ) : (
         <span aria-disabled="true" className={LINK_BUTTON} role="link">
            {words}
         </span>
      );
   };

   return (
      <div className={`ptb ${SURFACE}`} data-testid="person-top-bar">
         <div className={`ptb-trail ${SURFACE}`}>
            <Link className={`ptb-back ${LINK_BUTTON}`} onClick={keepTrail} to={place?.trail.path ?? '/admin/users'}>
               <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
               <span>{place ? `Back to ${place.trail.label}` : 'All users'}</span>
            </Link>
            {place ? (
               <nav aria-label="People on this list" className="ptb-steps">
                  {step(prevId, 'Previous')}
                  <span className="ptb-place text-[13px] font-semibold text-[#a89bb8]">
                     {place.step.index + 1} of {place.step.total}
                  </span>
                  {step(nextId, 'Next')}
               </nav>
            ) : null}
         </div>
         <div className="ptb-links">
            <nav aria-label="Admin pages" className="flex gap-2">
               {PLACES.map(([to, label]) => (
                  <Link className={LINK_BUTTON} key={to} to={to}>
                     {label}
                  </Link>
               ))}
            </nav>
            {search}
         </div>
      </div>
   );
}
