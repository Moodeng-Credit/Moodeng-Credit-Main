import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';

import clsx from 'clsx';
import { Check } from 'lucide-react';

import { MoodengFilm } from '@/components/waiting/MoodengFilm';

import { filmFor, getFilmReady, SAVED_FILMS, type SavedFilm } from '@/app/follow-up/savedFilms';

/** One of the clay pictures the admin uses too. Decorative: the words are always beside it. */
export function Clay({ name, size, className }: { name: string; size: number; className?: string }) {
   return (
      <img
         src={`/icons/bento/${name}.webp`}
         alt=""
         width={size}
         height={size}
         draggable={false}
         className={clsx('shrink-0 select-none', className)}
      />
   );
}

/** The answers of "What happened?" as tiles with a picture. */
export function AnswerTiles<T extends string>({
   options,
   value,
   onPick
}: {
   options: readonly { value: T; label: string; icon: string }[];
   value: T | null;
   onPick: (v: T) => void;
}) {
   return (
      <div
         className={clsx('mt-3 grid gap-2', options.length === 4 ? 'grid-cols-2' : 'grid-cols-3')}
         role="group"
         aria-label="What happened?"
      >
         {options.map((o, i) => {
            const on = value === o.value;
            return (
               <button
                  key={o.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                     onPick(o.value);
                     getFilmReady(filmFor(o.value));
                  }}
                  style={{ animationDelay: `${i * 30}ms` }}
                  className={clsx(
                     'fu-tile fu-press relative flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-[16px] border-2 px-1.5 py-2.5 text-center text-[14px] font-bold leading-[17px] text-[#2f2540] dark:text-[#e6def2]',
                     on
                        ? 'border-[#613def] bg-[#ece4ff] dark:border-[#a792ff] dark:bg-[#332a5c]'
                        : 'border-transparent bg-white dark:bg-[#2a2235]'
                  )}
               >
                  {/* A new key on the chosen one: the hop plays each time. */}
                  <span key={on ? 'on' : 'off'} className={clsx('block', on && 'fu-hop')}>
                     <Clay name={o.icon} size={38} />
                  </span>
                  {o.label}
                  {on ? (
                     <span className="fu-tick absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#613def] text-white">
                        <Check className="h-3.5 w-3.5" strokeWidth={3.5} aria-hidden />
                     </span>
                  ) : null}
               </button>
            );
         })}
      </div>
   );
}

/** How much of today is done. */
export function Ring({ done, total }: { done: number; total: number }) {
   const r = 23;
   const round = 2 * Math.PI * r;
   const part = total > 0 ? done / total : 1;
   return (
      <span className="relative block h-14 w-14 shrink-0" aria-hidden>
         <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90">
            <circle cx="28" cy="28" r={r} fill="none" strokeWidth="8" className="stroke-[#e8dfff] dark:stroke-[#33294f]" />
            <circle
               cx="28"
               cy="28"
               r={r}
               fill="none"
               strokeWidth="8"
               strokeLinecap="round"
               strokeDasharray={round}
               strokeDashoffset={round * (1 - part)}
               className={clsx('fu-ring', part >= 1 ? 'stroke-[#3bb273]' : 'stroke-[#613def] dark:stroke-[#9d86ff]')}
               // A round end on an empty ring would draw a dot.
               opacity={part > 0 ? 1 : 0}
            />
         </svg>
         <Check
            className={clsx(
               'absolute inset-0 m-auto h-5 w-5',
               part >= 1 ? 'fu-tick text-[#2c9a60] dark:text-[#6fdca0]' : 'text-[#613def] dark:text-[#b3a6ff]'
            )}
            strokeWidth={3.2}
         />
      </span>
   );
}

/** A part that opens on a tap (the button is the caller's). */
export function Fold({ open, children, id }: { open: boolean; children: ReactNode; id?: string }) {
   return (
      <div className="fu-fold" data-open={open} id={id}>
         <div>{children}</div>
      </div>
   );
}

export interface SavedNote {
   id: number;
   film: SavedFilm;
   title: string;
   line: string;
}

const STAY_MS: Record<SavedFilm, number> = { pin: 2900, later: 2900, note: 2900, done: 4200 };
const OUT_MS = 240;

/** What was just saved, with its film. One at a time; it goes away by itself. */
export function useSavedNote(): { note: SavedNote | null; show: (film: SavedFilm, title: string, line: string) => void } {
   const [note, setNote] = useState<SavedNote | null>(null);
   const nextId = useRef(0);
   const show = useCallback((film: SavedFilm, title: string, line: string) => {
      nextId.current += 1;
      setNote({ id: nextId.current, film, title, line });
   }, []);
   useEffect(() => {
      if (!note) return undefined;
      const timer = setTimeout(() => setNote(null), STAY_MS[note.film] + OUT_MS);
      return () => clearTimeout(timer);
   }, [note]);
   return { note, show };
}

export function SavedCard({ note }: { note: SavedNote | null }) {
   return (
      // Always there, so a screen reader hears the change. Taps go through to the page.
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-5">
         {note ? (
            <div
               key={note.id}
               data-testid="follow-up-saved"
               className="fu-saved flex w-full max-w-[400px] items-center gap-2 overflow-hidden rounded-[24px] bg-[#ede5ff] pl-2 pr-5 shadow-[0_16px_40px_-8px_rgba(48,21,102,0.45)] dark:bg-[#33295a]"
               style={{ '--fu-stay': `${STAY_MS[note.film]}ms` } as CSSProperties}
            >
               <MoodengFilm scene={SAVED_FILMS[note.film]} size={note.film === 'done' ? 116 : 98} always className="-my-1" />
               <div className="min-w-0 flex-1">
                  <p className="fu-title text-[22px] leading-6 text-[#271d40] dark:text-white">{note.title}</p>
                  <p className="mt-1 break-words text-[16px] font-semibold leading-5 text-[#4b3a78] dark:text-[#d9cfff]">{note.line}</p>
               </div>
            </div>
         ) : null}
      </div>
   );
}

/** Farther than this a card does not travel, it just comes in. */
const GLIDE_MAX = 700;

/**
 * When a card changes place on the list, the cards glide to their new place instead of jumping. Marked with
 * data-glide=<key>. `order` says when the list really changed; another `view` (tab, search) starts fresh.
 */
export function useGlide(box: RefObject<HTMLElement | null>, order: string, view: string): void {
   const last = useRef<{ order: string; view: string; tops: Map<string, number> } | null>(null);
   useLayoutEffect(() => {
      const el = box.current;
      if (!el) return;
      const before = last.current;
      const moved = !!before && before.view === view && before.order !== order;
      const tops = new Map<string, number>();
      // Places inside the list, so scrolling in between does not count as a move.
      const base = el.getBoundingClientRect().top;
      const cards = Array.from(el.querySelectorAll<HTMLElement>('[data-glide]'));
      for (const card of cards) tops.set(card.dataset.glide ?? '', card.getBoundingClientRect().top - base);
      last.current = { order, view, tops };
      if (!moved) return;
      for (const card of cards) {
         const key = card.dataset.glide ?? '';
         const from = before.tops.get(key);
         const by = from === undefined ? null : from - (tops.get(key) ?? 0);
         if (typeof card.animate !== 'function' || by === 0) continue;
         if (by !== null && Math.abs(by) <= GLIDE_MAX) {
            card.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], {
               duration: 340,
               easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
            });
         } else {
            card.animate(
               [
                  { opacity: 0, transform: 'scale(0.97)' },
                  { opacity: 1, transform: 'none' }
               ],
               { duration: 260, easing: 'ease-out' }
            );
         }
      }
   });
}
