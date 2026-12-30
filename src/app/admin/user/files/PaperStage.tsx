import {
   type CSSProperties,
   type PointerEvent as ReactPointerEvent,
   useCallback,
   useEffect,
   useLayoutEffect,
   useRef,
   useState
} from 'react';

import { Maximize, Minus, Plus, Search } from 'lucide-react';

import { isLine } from '@/app/admin/user/files/labelSteps';
import { Magnifier, useMagnifierSwitch } from '@/app/admin/user/files/Magnifier';
import {
   fitView,
   keepIn,
   MARK_LOOK,
   type Size,
   spreadTags,
   startView,
   TAG_ROOM,
   type View,
   viewOf,
   zoomAt
} from '@/app/admin/user/files/theatreModel';

import type { PaperMark } from '../../../../../supabase/functions/_shared/paperMarkKinds';

// One page on the dark stage, as wide as the stage. The wheel or dragging moves it; pinch, Ctrl and the wheel, double-click or
// the buttons bring it closer, and the magnifying glass shows one spot large. The marks are
// drawn over it in screen pixels, so the lines stay thin however close it is. A picked mark is zoomed to and the rest of
// the page goes dark around it.

export type StageMark = { mark: PaperMark; id: string; no: number; main: boolean; name: string };
const TAG_GAP = 30;
/** An arrow longer than this share of the page would run through what is written there: such a mark gets a number. */
const ARROW_MAX = 0.3;
const PAD = 5;
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function PaperStage({
   src,
   alt,
   marks,
   picked,
   onPick,
   names = false
}: {
   src: string;
   alt: string;
   marks: StageMark[];
   picked: string | null;
   onPick: (id: string | null) => void;
   /** The list with the names of the marks is hidden: room for them beside the page. */
   names?: boolean;
}) {
   const [glass, flipGlass] = useMagnifierSwitch();
   const box = useRef<HTMLDivElement>(null);
   const [stage, setStage] = useState<Size | null>(null);
   const [page, setPage] = useState<Size | null>(null);
   const [gone, setGone] = useState(false);
   const [view, setView] = useState<View | null>(null);
   const viewNow = useRef<View | null>(null);
   const frame = useRef(0);
   const show = useCallback((v: View) => {
      viewNow.current = v;
      setView(v);
   }, []);
   const fit = stage && page ? fitView(stage, page, names) : null;
   const start = stage && page ? startView(stage, page, names) : null;

   useLayoutEffect(() => {
      const el = box.current;
      if (!el) return undefined;
      const read = () => setStage({ w: el.clientWidth, h: el.clientHeight });
      read();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const ro = new ResizeObserver(read);
      ro.observe(el);
      return () => ro.disconnect();
   }, []);

   const glide = useCallback(
      (to: View) => {
         cancelAnimationFrame(frame.current);
         const from = viewNow.current;
         if (!from || still()) {
            show(to);
            return;
         }
         const t0 = performance.now();
         const step = (now: number) => {
            const t = Math.min(1, Math.max(0, (now - t0) / 320));
            const e = 1 - (1 - t) ** 4;
            const mix = (a: number, b: number) => a + (b - a) * e;
            show({ x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h) });
            if (t < 1) frame.current = requestAnimationFrame(step);
         };
         frame.current = requestAnimationFrame(step);
      },
      [show]
   );
   useEffect(() => () => cancelAnimationFrame(frame.current), []);

   // A new page or a new window size starts from the top, as wide as it goes; a picked mark brings it closer.
   const target = marks.find((m) => m.id === picked)?.mark;
   const placed = useRef('');
   useEffect(() => {
      if (!stage || !start) return;
      const at = `${stage.w}x${stage.h}:${page?.w}x${page?.h}`;
      const to = target ? viewOf(target, stage, start) : start;
      if (placed.current === at) glide(to);
      else show(to);
      placed.current = at;
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [stage, page, picked]);

   const zoom = (by: number, at?: { x: number; y: number }, smooth = false) => {
      const v = viewNow.current;
      if (!v || !stage || !fit) return;
      const to = zoomAt(v, by, at ?? { x: stage.w / 2, y: stage.h / 2 }, stage, fit);
      if (smooth) glide(to);
      else {
         cancelAnimationFrame(frame.current);
         show(to);
      }
   };
   const pan = (dx: number, dy: number) => {
      const v = viewNow.current;
      if (!v || !stage) return;
      cancelAnimationFrame(frame.current);
      show(keepIn({ ...v, x: v.w > stage.w ? v.x + dx : v.x, y: v.h > stage.h ? v.y + dy : v.y }, stage));
   };
   const zoomRef = useRef(zoom);
   const panRef = useRef(pan);
   const flipRef = useRef(flipGlass);
   useEffect(() => {
      zoomRef.current = zoom;
      panRef.current = pan;
      flipRef.current = flipGlass;
   });
   useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
         if (e.altKey || e.ctrlKey || e.metaKey || (e.target as Element | null)?.closest?.('input, textarea, select')) return;
         const far = (box.current?.clientHeight ?? 0) * 0.85;
         const by = { ArrowDown: -90, ArrowUp: 90, PageDown: -far, PageUp: far }[e.key];
         if (by) panRef.current(0, by);
         else if (e.key === 'm' || e.key === 'M') flipRef.current();
         else return;
         e.preventDefault();
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
   }, []);
   const spot = (e: { clientX: number; clientY: number }) => {
      const r = (box.current as HTMLDivElement).getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
   };
   const spotRef = useRef(spot);
   // React listens to the wheel passively, and then the page behind scrolls along.
   useEffect(() => {
      const el = box.current;
      if (!el) return undefined;
      const wheel = (e: WheelEvent) => {
         e.preventDefault();
         // A trackpad says a pinch as Ctrl and the wheel. Without it the wheel moves the page, as everywhere else.
         if (!e.ctrlKey && !e.metaKey) {
            const px = e.deltaMode === 1 ? 24 : 1;
            panRef.current(-(e.shiftKey ? e.deltaY : e.deltaX) * px, e.shiftKey ? 0 : -e.deltaY * px);
            return;
         }
         zoomRef.current(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0045)), spotRef.current(e));
      };
      el.addEventListener('wheel', wheel, { passive: false });
      return () => el.removeEventListener('wheel', wheel);
   }, []);

   const fingers = useRef(new Map<number, { x: number; y: number }>());
   const moved = useRef(0);
   const down = (e: ReactPointerEvent) => {
      if ((e.target as Element).closest('button')) return;
      cancelAnimationFrame(frame.current);
      if (!fingers.current.size) moved.current = 0;
      fingers.current.set(e.pointerId, spot(e));
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
   };
   const move = (e: ReactPointerEvent) => {
      const was = fingers.current.get(e.pointerId);
      const v = viewNow.current;
      if (!was || !v || !stage || !fit) return;
      const now = spot(e);
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
      moved.current += Math.hypot(now.x - was.x, now.y - was.y);
      fingers.current.set(e.pointerId, now);
      if (other) {
         const gap = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
         zoom(gap(now) / gap(was), { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 });
      } else show(keepIn({ ...v, x: v.x + now.x - was.x, y: v.y + now.y - was.y }, stage));
   };
   const up = (e: ReactPointerEvent) => {
      if (!fingers.current.delete(e.pointerId) || fingers.current.size || moved.current > 6 || e.type === 'pointercancel') return;
      // A tap: on a mark picks it, anywhere else lets go of it.
      const v = viewNow.current;
      if (!v) return;
      const p = spot(e);
      const hit = marks.find(({ mark: m }) => {
         const x = v.x + (m.x / 1000) * v.w;
         const y = v.y + (m.y / 1000) * v.h;
         return p.x >= x - 8 && p.x <= x + (m.w / 1000) * v.w + 8 && p.y >= y - 6 && p.y <= y + (m.h / 1000) * v.h + 6;
      });
      if (hit) onPick(hit.id === picked ? null : hit.id);
      else if (picked) onPick(null);
   };

   const boxes = view
      ? marks.map((m) => {
           // Lines of a list lie close together: a ring around one would run through the next, so it gets a colour instead.
           const line = isLine(m.mark);
           const pad = line ? 1 : PAD;
           return {
              ...m,
              line,
              x: view.x + (m.mark.x / 1000) * view.w - pad,
              y: view.y + (m.mark.y / 1000) * view.h - pad,
              w: (m.mark.w / 1000) * view.w + pad * 2,
              h: (m.mark.h / 1000) * view.h + pad * 2
           };
        })
      : [];
   const roomRight = view && stage ? stage.w - (view.x + view.w) : 0;
   const beside = roomRight >= TAG_ROOM - 8;
   // The page goes on below the stage: only what can be seen has its name beside it.
   const tagged = boxes.filter((b) => b.main && stage !== null && b.y + b.h / 2 > 0 && b.y + b.h / 2 < stage.h);
   const tagX = view ? view.x + view.w + 30 : 0;
   const tagY =
      beside && stage
         ? spreadTags(
              tagged.map((b) => b.y + b.h / 2),
              TAG_GAP,
              stage.h
           )
         : [];
   const arrow = (b: { x: number; w: number }) => beside && view !== null && view.x + view.w - (b.x + b.w) <= view.w * ARROW_MAX;
   const lit = boxes.find((b) => b.id === picked);
   const round = (b: { h: number; line: boolean }) => (b.line ? 3 : Math.min(b.h / 2, 16));

   return (
      <div
         className="pt-stage"
         onDoubleClick={(e) => {
            if ((e.target as Element).closest('button')) return;
            if (view && start && view.w > start.w * 1.05) glide(start);
            else zoom(2, spot(e), true);
         }}
         onPointerCancel={up}
         onPointerDown={down}
         onPointerMove={move}
         onPointerUp={up}
         ref={box}
      >
         {gone ? <p className="pt-word">This picture did not load. Close it and open it again.</p> : null}
         <img
            alt={alt}
            className="pt-page"
            draggable={false}
            onError={() => setGone(true)}
            onLoad={(e) => setPage({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
            src={src}
            style={
               view && page
                  ? {
                       width: page.w,
                       height: page.h,
                       transform: `translate(${view.x}px, ${view.y}px) scale(${view.w / page.w})`,
                       opacity: 1
                    }
                  : { opacity: 0 }
            }
         />
         {view && stage && boxes.length ? (
            <svg aria-hidden="true" className="pt-ink" height={stage.h} width={stage.w}>
               {lit ? (
                  <path
                     className="pt-dim"
                     d={`M0 0H${stage.w}V${stage.h}H0ZM${lit.x + round(lit)} ${lit.y}h${lit.w - 2 * round(lit)}a${round(lit)} ${round(lit)} 0 0 1 ${round(lit)} ${round(lit)}v${lit.h - 2 * round(lit)}a${round(lit)} ${round(lit)} 0 0 1 ${-round(lit)} ${round(lit)}h${-(lit.w - 2 * round(lit))}a${round(lit)} ${round(lit)} 0 0 1 ${-round(lit)} ${-round(lit)}v${-(lit.h - 2 * round(lit))}a${round(lit)} ${round(lit)} 0 0 1 ${round(lit)} ${-round(lit)}z`}
                     fillRule="evenodd"
                  />
               ) : null}
               {boxes.map((b, i) => (
                  <g
                     className="pt-mark"
                     data-line={b.line || undefined}
                     data-main={b.main || b.id === picked || undefined}
                     data-off={(lit && b.id !== picked) || undefined}
                     data-picked={b.id === picked || undefined}
                     data-tone={MARK_LOOK[b.mark.kind].tone}
                     key={b.id}
                     style={{ '--i': i } as CSSProperties}
                  >
                     <rect height={b.h} pathLength={1} rx={round(b)} width={b.w} x={b.x} y={b.y} />
                     {tagged.includes(b) && arrow(b) ? (
                        <path
                           className="pt-arrow"
                           d={(() => {
                              const y = b.y + b.h / 2;
                              const to = tagY[tagged.indexOf(b)];
                              const x = b.x + b.w;
                              return `M${tagX - 4} ${to}C${tagX - 26} ${to} ${Math.max(x + 34, tagX - 60)} ${y} ${x + 5} ${y}m7 -4.5l-7 4.5l7 4.5`;
                           })()}
                           pathLength={1}
                        />
                     ) : null}
                  </g>
               ))}
            </svg>
         ) : null}
         {boxes
            .filter((b) => b.id === picked || (b.main && !arrow(b)))
            .map((b) => (
               <span
                  aria-hidden="true"
                  className="pt-no"
                  data-off={(lit && b.id !== picked) || undefined}
                  data-tone={MARK_LOOK[b.mark.kind].tone}
                  key={b.id}
                  style={{ left: Math.max(11, b.x - 7), top: b.y + b.h / 2 }}
               >
                  {b.no}
               </span>
            ))}
         {beside
            ? tagged.map((b, i) => (
                 <button
                    aria-pressed={b.id === picked}
                    className="pt-tag"
                    data-off={(lit && b.id !== picked) || undefined}
                    data-tone={MARK_LOOK[b.mark.kind].tone}
                    key={b.id}
                    onClick={() => onPick(b.id === picked ? null : b.id)}
                    style={{ left: tagX, top: tagY[i], '--i': i } as CSSProperties}
                    type="button"
                 >
                    {b.no}. {b.name}
                 </button>
              ))
            : null}
         {glass ? (
            <Magnifier
               find={(at) => (at.closest('button') ? null : box.current?.querySelector<HTMLImageElement>('.pt-page'))}
               scope={box}
            />
         ) : null}
         <div className="pt-zoom">
            <button
               aria-label="Magnifying glass"
               aria-pressed={glass}
               className="pt-only-wide"
               onClick={flipGlass}
               title="Magnifying glass: move over the paper (M)"
               type="button"
            >
               <Search aria-hidden="true" />
            </button>
            <button aria-label="Closer" className="pt-only-wide" onClick={() => zoom(1.6, undefined, true)} title="Closer" type="button">
               <Plus aria-hidden="true" />
            </button>
            <button
               aria-label="Further"
               className="pt-only-wide"
               onClick={() => zoom(1 / 1.6, undefined, true)}
               title="Further"
               type="button"
            >
               <Minus aria-hidden="true" />
            </button>
            <button
               aria-label="Whole page, or as wide as it goes"
               onClick={() => {
                  if (picked) onPick(null);
                  else if (fit && start) glide(view && view.w <= fit.w * 1.02 ? start : fit);
               }}
               title="Whole page, or as wide as it goes"
               type="button"
            >
               <Maximize aria-hidden="true" />
            </button>
         </div>
      </div>
   );
}
