import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { markLanding, rowScroll, scrolled } from '@/app/admin/call/motion';
import { currentPart, JUMP, jumpTo, type MapPart, PART_NAMES, type PartKey, partsOn, placeText } from '@/app/admin/call/sectionMap';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import '@/app/admin/scorecard/tiles.css';

// The bar above the call sheet's left side: one chip with its picture for each part that is there, the one in view filled,
// and its place ("3 of 8"). No chip ever changes its width, so none of them moves. The fill is a chip of its own that lies on
// the marked one and slides to the next, and a thin line under them, with a little hippo on its end, says how far down they
// are. A press jumps. A dot on a chip: something in that part is marked amber or red.

const ART: Record<PartKey, BentoIconName> = {
   brief: 'brief',
   notes: 'note',
   evidence: 'look',
   told: 'ask',
   sent: 'sent',
   files: 'folder',
   videos: 'video',
   checks: 'checks',
   filled: 'pencil'
};

/** The strip at the top of the scroller that a part has to reach to be the one in view. */
const STRIP = 0.05;

/** This long after the last scroll they have stopped. */
const STILL_MS = 140;
/** A press moves the side in one step; the line and the hippo take it as smoothly as the fill (tiles.css). */
const GLIDE_MS = 180;
/** Time for the first frame of it. */
const LATE_MS = 100;
/** Any part of a chip out of sight; not 1, for the rounding of a zoomed page. */
const WHOLE = 0.98;

type Shown = { parts: Array<{ key: PartKey; attention: boolean }>; current: PartKey | null };
const NOTHING: Shown = { parts: [], current: null };
const same = (a: Shown, b: Shown) => JSON.stringify(a) === JSON.stringify(b);

/** Follows the scroller. The browser says when a part reaches the strip or the page changes; per frame of scrolling only the
 *  thin line and the hippo on its end (`line`) are written, past React. */
function useSectionInView(scroller: HTMLElement | null, line: RefObject<HTMLElement | null>) {
   const [shown, setShown] = useState<Shown>(NOTHING);
   const parts = useRef<MapPart[]>([]);
   /** The chip pressed last, for a part too near the end to reach the top. */
   const held = useRef<PartKey | null>(null);
   const lookRef = useRef<() => void>(() => undefined);

   useEffect(() => {
      if (!scroller) return undefined;
      let frame = 0;
      let lineFrame = 0;
      let stopped = 0;
      let was = scroller.scrollTop;
      let glide = 0;
      let jumped = false;
      const glided = () => {
         window.clearTimeout(glide);
         glide = 0;
         jumped = false;
         delete line.current?.dataset.glide;
      };
      const onJump = () => {
         glided();
         if (!line.current) return;
         line.current.dataset.glide = '';
         jumped = true;
         glide = window.setTimeout(glided, GLIDE_MS + LATE_MS);
      };
      const drawLine = () => line.current?.style.setProperty('--at', scrolled(scroller).toFixed(4));
      const walk = () => {
         lineFrame = 0;
         // The first scroll after a press is the jump itself; the next is by hand, and the line stays with the hand.
         if (jumped) jumped = false;
         else if (glide) glided();
         drawLine();
         const el = line.current;
         const now = scroller.scrollTop;
         if (!el || now === was) return;
         // It looks where it goes: back when they scroll up.
         el.dataset.walk = now < was ? 'back' : 'on';
         was = now;
         window.clearTimeout(stopped);
         stopped = window.setTimeout(() => delete el.dataset.walk, glide ? GLIDE_MS : STILL_MS);
      };
      const onScroll = () => {
         lineFrame ||= requestAnimationFrame(walk);
      };
      scroller.addEventListener('scroll', onScroll, { passive: true });
      scroller.addEventListener(JUMP, onJump);
      let watched: Element[] = [];
      const look = () => {
         const box = scroller.getBoundingClientRect();
         const atEnd = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
         if (!atEnd) held.current = null;
         const next: Shown = {
            parts: parts.current.map(({ key, attention }) => ({ key, attention })),
            current: currentPart(
               parts.current.map(({ key, el }) => ({ key, top: el.getBoundingClientRect().top })),
               box.top + box.height * STRIP,
               { atEnd, held: held.current }
            )
         };
         setShown((prev) => (same(prev, next) ? prev : next));
         drawLine();
      };
      lookRef.current = look;
      const has = typeof IntersectionObserver !== 'undefined';
      const strip = has ? new IntersectionObserver(look, { root: scroller, rootMargin: `0px 0px -${100 - STRIP * 100}% 0px` }) : null;
      const end = has ? new IntersectionObserver(look, { root: scroller }) : null;
      // Parts load at their own pace, and rows open and close: once a frame at most.
      const again = () => {
         frame ||= requestAnimationFrame(find);
      };
      const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
      const find = () => {
         frame = 0;
         parts.current = partsOn(scroller);
         const els = parts.current.map((p) => p.el);
         for (const el of watched)
            if (!els.includes(el as HTMLElement)) {
               strip?.unobserve(el);
               size?.unobserve(el);
            }
         // A part also grows on its own, when a picture in it has loaded.
         for (const el of els)
            if (!watched.includes(el)) {
               strip?.observe(el);
               size?.observe(el);
            }
         watched = els;
         look();
      };
      find();
      const last = scroller.querySelector('[data-part-end]');
      if (last) end?.observe(last);
      const changes = new MutationObserver(again);
      changes.observe(scroller, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-attention'] });
      size?.observe(scroller);
      return () => {
         cancelAnimationFrame(frame);
         cancelAnimationFrame(lineFrame);
         window.clearTimeout(stopped);
         glided();
         scroller.removeEventListener('scroll', onScroll);
         scroller.removeEventListener(JUMP, onJump);
         strip?.disconnect();
         end?.disconnect();
         changes.disconnect();
         size?.disconnect();
      };
   }, [scroller, line]);

   const go = useCallback((key: PartKey) => {
      const part = parts.current.find((p) => p.key === key);
      if (!part) return;
      const head = part.el.querySelector<HTMLElement>('[data-part-head]') ?? part.el;
      jumpTo(head);
      markLanding(head.querySelector<HTMLElement>('h2, h3, summary') ?? head);
      held.current = key;
      lookRef.current();
   }, []);
   return { ...shown, go };
}

/** The dark fill lies on the marked chip and slides to the next one. */
function usePill(row: RefObject<HTMLElement | null>, pill: RefObject<HTMLElement | null>, current: PartKey | null, chips: string) {
   useLayoutEffect(() => {
      const line = row.current;
      const el = pill.current;
      if (!line || !el) return undefined;
      const place = () => {
         const chip = line.querySelector<HTMLElement>('[aria-current]');
         // No chip, or no bar at all (a phone).
         if (!chip?.offsetWidth) {
            delete el.dataset.placed;
            el.style.width = '0px';
            return;
         }
         el.style.transform = `translateX(${chip.offsetLeft}px)`;
         el.style.width = `${chip.offsetWidth}px`;
         if (el.dataset.placed != null) return;
         // The first time it is just there. Read, so the browser has drawn it before it may slide.
         void el.offsetWidth;
         el.dataset.placed = '';
      };
      place();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const size = new ResizeObserver(place);
      size.observe(line);
      for (const chip of line.querySelectorAll('[data-chip]')) size.observe(chip);
      return () => size.disconnect();
   }, [row, pill, current, chips]);
}

/** Fades the end of the row behind which there are more chips. */
function useMoreChips(row: RefObject<HTMLElement | null>, chips: string) {
   useEffect(() => {
      const line = row.current;
      const all = line?.querySelectorAll('[data-chip]');
      if (!line || !all?.length || typeof IntersectionObserver === 'undefined') return undefined;
      const first = all[0];
      const last = all[all.length - 1];
      const seen = new IntersectionObserver(
         (entries) => {
            for (const { target, intersectionRatio } of entries) {
               if (target === first) line.toggleAttribute('data-more-left', intersectionRatio < WHOLE);
               if (target === last) line.toggleAttribute('data-more-right', intersectionRatio < WHOLE);
            }
         },
         { root: line, threshold: WHOLE }
      );
      seen.observe(first);
      seen.observe(last);
      return () => seen.disconnect();
   }, [row, chips]);
}

/** What is on a chip, and on the fill that covers it. */
function ChipFace({ part, attention }: { part: PartKey; attention: boolean }) {
   return (
      <>
         <BentoIcon eager name={ART[part]} size={16} />
         {PART_NAMES[part]}
         {attention ? <span aria-hidden="true" className="ev-dot size-2 rounded-full bg-[#f59e0b]" /> : null}
      </>
   );
}

export default function SectionBar({
   scroller,
   onGo
}: {
   scroller: HTMLElement | null;
   /** A part was pressed: what lies over the side goes away. */
   onGo?: () => void;
}) {
   const row = useRef<HTMLDivElement>(null);
   const pill = useRef<HTMLSpanElement>(null);
   const thinLine = useRef<HTMLSpanElement>(null);
   const { parts, current, go } = useSectionInView(scroller, thinLine);
   const chips = parts.map((p) => p.key).join();
   const marked = parts.find((p) => p.key === current);
   // Ready before the first press: the flash is shorter than a slow picture.
   useEffect(() => {
      new Image().src = '/icons/bento/move-spark.webp';
   }, []);
   usePill(row, pill, current, chips);
   useMoreChips(row, chips);
   // The chips are one line: the marked one is brought into it. Only the line moves, never the page.
   useEffect(() => {
      const line = row.current;
      const chip = line?.querySelector<HTMLElement>('[aria-current]');
      if (!line || !chip) return undefined;
      const keep = () => {
         const left = rowScroll(
            { left: chip.offsetLeft, width: chip.offsetWidth },
            { scroll: line.scrollLeft, width: line.clientWidth, full: line.scrollWidth }
         );
         line.scrollTo?.({ left, behavior: 'smooth' });
      };
      keep();
      if (typeof ResizeObserver === 'undefined') return undefined;
      // The side is wider while a paper is open, and narrow again after.
      const size = new ResizeObserver(keep);
      size.observe(line);
      return () => size.disconnect();
   }, [current, chips]);
   return (
      // On a phone the two sides are one page under a tall header: no bar there.
      <nav aria-label="Parts of this side" className="relative hidden min-h-9 shrink-0 items-center gap-2 pr-1 lg:flex">
         <div className="ev-chips relative flex min-w-0 flex-1 gap-1 overflow-x-auto px-0.5 pb-1 pt-0.5" ref={row}>
            {parts.map(({ key, attention }) => (
               <button
                  aria-current={key === current || undefined}
                  className="ev-chip"
                  data-chip={key}
                  data-no-press=""
                  key={key}
                  onClick={() => {
                     go(key);
                     onGo?.();
                  }}
                  type="button"
               >
                  <ChipFace attention={attention} part={key} />
                  {attention ? <span className="sr-only">needs attention</span> : null}
               </button>
            ))}
            {/* On top of the chips, with a word of its own: on its way it covers their dark words, never lies under them. */}
            <span aria-hidden="true" className="ev-pill" data-testid="part-pill" ref={pill}>
               {marked ? (
                  <span className="ev-pill-face" key={marked.key}>
                     <ChipFace attention={marked.attention} part={marked.key} />
                  </span>
               ) : null}
            </span>
         </div>
         <span className="shrink-0 text-[13px] tabular-nums text-[#6b6280]" data-testid="part-place">
            {placeText(
               parts.map((p) => p.key),
               current
            )}
         </span>
         <span aria-hidden="true" className="ev-progress" data-testid="part-progress" ref={thinLine}>
            <span className="ev-progress-fill" />
            <span className="ev-walker" />
         </span>
      </nav>
   );
}
