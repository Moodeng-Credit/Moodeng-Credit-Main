import { useCallback, useEffect, useRef, useState } from 'react';

import { currentPart, jumpTo, type MapPart, PART_NAMES, type PartKey, partsOn, placeText } from '@/app/admin/call/sectionMap';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import '@/app/admin/scorecard/tiles.css';

// The bar above the call sheet's left side: one chip for each part that is there, the one in view filled and with its
// picture (a picture on each would push half of the chips out of sight), and its place
// ("3 of 8"). A press jumps. A dot on a chip: something in that part is marked amber or red.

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

type Shown = { parts: Array<{ key: PartKey; attention: boolean }>; current: PartKey | null };
const NOTHING: Shown = { parts: [], current: null };
const same = (a: Shown, b: Shown) => JSON.stringify(a) === JSON.stringify(b);

/** Follows the scroller. The browser says when a part reaches the strip or the page changes; nothing is measured per frame. */
function useSectionInView(scroller: HTMLElement | null) {
   const [shown, setShown] = useState<Shown>(NOTHING);
   const parts = useRef<MapPart[]>([]);
   /** The chip pressed last, for a part too near the end to reach the top. */
   const held = useRef<PartKey | null>(null);
   const lookRef = useRef<() => void>(() => undefined);

   useEffect(() => {
      if (!scroller) return undefined;
      let frame = 0;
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
      };
      lookRef.current = look;
      const has = typeof IntersectionObserver !== 'undefined';
      const strip = has ? new IntersectionObserver(look, { root: scroller, rootMargin: `0px 0px -${100 - STRIP * 100}% 0px` }) : null;
      const end = has ? new IntersectionObserver(look, { root: scroller }) : null;
      const find = () => {
         frame = 0;
         parts.current = partsOn(scroller);
         const els = parts.current.map((p) => p.el);
         for (const el of watched) if (!els.includes(el as HTMLElement)) strip?.unobserve(el);
         for (const el of els) if (!watched.includes(el)) strip?.observe(el);
         watched = els;
         look();
      };
      find();
      const last = scroller.querySelector('[data-part-end]');
      if (last) end?.observe(last);
      // Parts load at their own pace, and rows open and close: once a frame at most.
      const again = () => {
         frame ||= requestAnimationFrame(find);
      };
      const changes = new MutationObserver(again);
      changes.observe(scroller, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-attention'] });
      const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
      size?.observe(scroller);
      return () => {
         cancelAnimationFrame(frame);
         strip?.disconnect();
         end?.disconnect();
         changes.disconnect();
         size?.disconnect();
      };
   }, [scroller]);

   const go = useCallback((key: PartKey) => {
      const part = parts.current.find((p) => p.key === key);
      if (!part) return;
      jumpTo(part.el.querySelector<HTMLElement>('[data-part-head]') ?? part.el);
      held.current = key;
      lookRef.current();
   }, []);
   return { ...shown, go };
}

export default function SectionBar({ scroller }: { scroller: HTMLElement | null }) {
   const { parts, current, go } = useSectionInView(scroller);
   const row = useRef<HTMLDivElement>(null);
   // The chips are one line: the marked one is brought into it. Only the line moves, never the page.
   useEffect(() => {
      const line = row.current;
      const chip = line?.querySelector<HTMLElement>('[aria-current]');
      if (!line || !chip) return;
      line.scrollLeft = chip.offsetLeft - (line.clientWidth - chip.offsetWidth) / 2;
   }, [current, parts.length]);
   return (
      // On a phone the two sides are one page under a tall header: no bar there.
      <nav aria-label="Parts of this side" className="hidden min-h-9 shrink-0 items-center gap-2 pr-1 lg:flex">
         {/* It fades out on the right: there may be more chips. */}
         <div
            className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto px-0.5 pb-1 pt-0.5 pr-5 [mask-image:linear-gradient(to_right,#000_calc(100%-20px),transparent)] [scrollbar-width:none]"
            ref={row}
         >
            {parts.map(({ key, attention }) => {
               const on = key === current;
               return (
                  <button
                     aria-current={on || undefined}
                     className="ev-chip"
                     data-chip={key}
                     key={key}
                     onClick={() => go(key)}
                     type="button"
                  >
                     {on ? <BentoIcon name={ART[key]} size={18} /> : null}
                     {PART_NAMES[key]}
                     {attention ? (
                        <>
                           <span aria-hidden="true" className="size-2 rounded-full bg-[#f59e0b]" />
                           <span className="sr-only">needs attention</span>
                        </>
                     ) : null}
                  </button>
               );
            })}
         </div>
         <span className="shrink-0 text-[13px] tabular-nums text-[#6b6280]" data-testid="part-place">
            {placeText(
               parts.map((p) => p.key),
               current
            )}
         </span>
      </nav>
   );
}
