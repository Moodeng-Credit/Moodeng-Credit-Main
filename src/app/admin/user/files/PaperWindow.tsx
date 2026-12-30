import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';

import type { EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { STATE_LOOK } from '@/app/admin/scorecard/stateLook';
import { PAPER_WINDOW_ID } from '@/app/admin/scorecard/useRowPapers';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { LabelLine } from '@/app/admin/user/files/LabelLine';
import { isLine, labelGroups, type LabelStep, labelSteps, quotedStep } from '@/app/admin/user/files/labelSteps';
import { Magnifier, useMagnifierSwitch } from '@/app/admin/user/files/Magnifier';
import { PaperList } from '@/app/admin/user/files/PaperInline';
import { LabelsContext } from '@/app/admin/user/files/PaperLabels';
import '@/app/admin/user/files/paperWindow.css';
import { quotedAmount, ROW_LOOK } from '@/app/admin/user/files/theatreModel';
import { useMarks } from '@/app/admin/user/files/useMarks';

// The papers behind one row of the evidence card, in a window of their own (Emma, 2026-12-29: "a window on the right which can
// be closed", so she can scroll up to Team Notes during a call). It is no dialog: nothing behind it is dimmed or locked. On the
// person page it stands at the right and the page makes room (paperRoom.ts); on the call sheet the form is at the right, so
// there it lies over the left side. The row's own words are on top, so the number and its paper are read together.
// "Show labels" (Emma, 2026-12-29) lays what our AI marked over the pages, only what this row is about; it stays on or off for
// the next row and the next person. Labels show where to look and decide nothing.

/** A page is the one being read until this little of it is left at the top. */
const LEFT_PX = 80;
const GAP_PX = 8;
/** How long the way to another page takes, at most. */
const GLIDE_MS = 600;
/** The page a number was read on is held in place this long, while the pages above it get their sizes. */
const HOLD_MS = 5000;
/** So long the window waits for the saved labels, which know that page best. */
const WAIT_MS = 1500;
/** Somebody who asked their computer for less movement is taken there at once. */
const glideOrJump = (): ScrollBehavior => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
const LABELS_KEY = 'moodeng_admin_paper_labels';
const labelsWereOn = (): boolean => {
   try {
      return window.localStorage.getItem(LABELS_KEY) === '1';
   } catch {
      return false;
   }
};
const keepLabels = (on: boolean) => {
   try {
      window.localStorage.setItem(LABELS_KEY, on ? '1' : '0');
   } catch {
      // A browser that keeps nothing: off again next time.
   }
};

/** Every page of every paper, in order. A PDF counts by its pages, anything else by its file. */
const pagesIn = (list: HTMLElement): HTMLElement[] =>
   [...list.querySelectorAll<HTMLElement>('[data-page], [data-file]')].filter((el) => !el.querySelector('[data-page]'));

type Place = { path: string; page: number };
const placeOf = (el: HTMLElement | undefined): Place => ({
   path: el?.closest<HTMLElement>('[data-file]')?.dataset.file ?? '',
   page: Number(el?.dataset.page ?? 1)
});
const findPage = (list: HTMLElement, at: Place): HTMLElement | undefined =>
   pagesIn(list).find((el) => {
      const here = placeOf(el);
      return here.path === at.path && here.page === at.page;
   });
/** The picture itself, without the words above it; the whole page while it is not drawn yet. */
const sheetOf = (page: HTMLElement): HTMLElement => page.querySelector<HTMLElement>('[data-sheet]') ?? page;

/** "Page 3 of 6" of what is in the list, and the way to the next one. */
function usePages() {
   const list = useRef<HTMLDivElement>(null);
   const [at, setAt] = useState({ n: 1, of: 1, path: '', page: 1 });
   /** The page it is on its way to: a second press counts from there, not from what passes by. 0 = none. */
   const aim = useRef(0);
   const glide = useRef(0);
   const put = (pages: HTMLElement[], n: number) => {
      const of = Math.max(pages.length, 1);
      const { path, page } = placeOf(pages[n - 1]);
      setAt((was) => (was.n === n && was.of === of && was.path === path && was.page === page ? was : { n, of, path, page }));
   };
   const look = useCallback(() => {
      const el = list.current;
      if (!el || aim.current) return;
      const pages = pagesIn(el);
      const top = el.getBoundingClientRect().top + LEFT_PX;
      const atEnd = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      const n = atEnd ? -1 : pages.findIndex((p) => p.getBoundingClientRect().bottom > top);
      put(pages, (n < 0 ? Math.max(pages.length, 1) - 1 : n) + 1);
   }, []);
   useEffect(() => {
      const el = list.current;
      if (!el) return undefined;
      look();
      // Pages come in one by one, and a picture has its height only once it is loaded.
      const changes = new MutationObserver(look);
      changes.observe(el, { childList: true, subtree: true });
      el.addEventListener('load', look, true);
      el.addEventListener('scroll', look, { passive: true });
      return () => {
         changes.disconnect();
         el.removeEventListener('load', look, true);
         el.removeEventListener('scroll', look);
      };
   }, [look]);
   const go = (by: 1 | -1) => {
      const el = list.current;
      if (!el) return;
      const pages = pagesIn(el);
      const n = Math.min(pages.length, Math.max(1, (aim.current || at.n) + by));
      const page = pages[n - 1];
      if (!page) return;
      aim.current = n;
      window.clearTimeout(glide.current);
      glide.current = window.setTimeout(() => (aim.current = 0), GLIDE_MS);
      // Said at once: the last pages can be too short to reach the top.
      put(pages, n);
      el.scrollTo?.({ top: el.scrollTop + page.getBoundingClientRect().top - el.getBoundingClientRect().top - GAP_PX, behavior: 'smooth' });
   };
   return { list, at, go };
}

/** Opens on the page the row's number was read on, and holds it there until the pages above have their sizes. The first touch,
 *  turn of the wheel or key ends that: from then on the page only moves when they move it. */
function useStart(list: { current: HTMLDivElement | null }, start: Place | null) {
   const wanted = useRef<Place | null>(null);
   const free = useRef(false);
   const letGo = useCallback(() => {
      free.current = true;
      wanted.current = null;
   }, []);
   useEffect(() => {
      const el = list.current;
      if (!el || !start || free.current) return undefined;
      wanted.current = start;
      const hold = () => {
         const page = wanted.current && findPage(el, wanted.current);
         if (!page || page === pagesIn(el)[0]) return;
         const off = page.getBoundingClientRect().top - el.getBoundingClientRect().top - GAP_PX;
         if (Math.abs(off) > 1) el.scrollTop += off;
      };
      hold();
      const changes = new MutationObserver(hold);
      changes.observe(el, { childList: true, subtree: true });
      el.addEventListener('load', hold, true);
      const touches = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;
      touches.forEach((t) => el.addEventListener(t, letGo, { passive: true }));
      const done = window.setTimeout(letGo, HOLD_MS);
      return () => {
         changes.disconnect();
         el.removeEventListener('load', hold, true);
         touches.forEach((t) => el.removeEventListener(t, letGo));
         window.clearTimeout(done);
      };
   }, [list, start, letGo]);
   return letGo;
}

export type PaperWindowProps = {
   userId: string;
   /** The row its papers are of. */
   row: EvidenceRow;
   items: SentItem[];
   urls: Record<string, string>;
   quoted: { key: string; file: number; page?: number } | null;
   /** `here` = the page they are reading: the big view opens on it. */
   onBig: (key: string, file: number, page?: number, here?: boolean) => void;
   /** `back` = they were in the window: the row's button gets the focus back. */
   onClose: (back: boolean) => void;
   /** At the right of the screen, or over the column it is drawn in. */
   place: 'side' | 'column';
   wide: boolean;
   onWide: () => void;
   /** Opened with the keyboard: the focus goes to the papers. With the mouse it stays where it is. */
   byKey?: boolean;
};

export function PaperWindow({ userId, row, items, urls, quoted, onBig, onClose, place, wide, onWide, byKey = false }: PaperWindowProps) {
   const box = useRef<HTMLElement>(null);
   const { list, at, go: goPage } = usePages();
   const { kinds, none } = ROW_LOOK[row.key];
   const files = useMemo(() => items.flatMap((i) => i.files.map((f, n) => ({ f, key: i.key, n, group: i.group }))), [items]);
   const reading = files.find(({ f }) => f.path === at.path);
   const now = reading?.f;
   const [glass, flipGlass] = useMagnifierSwitch();
   /** "Open big" of the paper being read opens the page being read; of another one, that paper as before. */
   const openBig = (key: string, file: number, page?: number) => {
      const first = quoted?.key === key ? quoted.file : 0;
      if (reading?.key === key && (file === reading.n || file === first)) onBig(key, reading.n, at.page, true);
      else onBig(key, file, page);
   };
   const [on, setOn] = useState(labelsWereOn);
   const [picked, setPicked] = useState<string | null>(null);
   // What is saved is free to ask for. New labels cost money: made only while they are shown.
   const found = useMarks(
      userId,
      files.map(({ f }) => f),
      now,
      true,
      on
   );
   const steps = labelSteps(
      files.map(({ f, group }) => {
         const marks = found.of(f);
         return { path: f.path, marks: Array.isArray(marks) ? marks : [], full: found.full(f), group };
      }),
      kinds
   );
   const ids = steps.map((s) => s.id).join('\n');
   const pickedNow = on && steps.some((s) => s.id === picked) ? picked : null;
   // The page with the number the row quotes, as the labels know it.
   const spot = quotedAmount(
      files.map(({ f, key, n }) => {
         const marks = found.of(f);
         return { key, file: n, marks: Array.isArray(marks) ? marks : null };
      }),
      row.quote,
      quoted?.key,
      kinds
   ).on;
   const spotPath = files.find(({ key, n }) => key === spot?.key && n === spot.file)?.f.path;
   const quotedId = quotedStep(steps, row.quote?.amount, spot && spotPath ? { path: spotPath, page: spot.page } : null);
   const labels = useMemo(
      () => (on ? { steps, picked: pickedNow, quoted: quotedId, pick: setPicked } : null),
      // The steps are made anew each time; they changed when their names did.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [on, ids, pickedNow, quotedId]
   );
   const groups = labelGroups(steps, kinds, quotedId);

   // Where to start: the saved labels know the page of the number best, else the reader's own note.
   const [start, setStart] = useState<Place | null>(null);
   const begin = useRef<() => void>(() => undefined);
   begin.current = () => {
      if (!quoted || start) return;
      const to = spot?.key === quoted.key ? spot : quoted;
      const file = files.find(({ key, n }) => key === to.key && n === to.file)?.f;
      if (file) setStart({ path: file.path, page: to.page ?? 1 });
   };
   useEffect(() => {
      if (found.ready) begin.current();
   }, [found.ready]);
   useEffect(() => {
      const late = window.setTimeout(() => begin.current(), WAIT_MS);
      return () => window.clearTimeout(late);
   }, []);
   const letGo = useStart(list, start);
   const go = (by: 1 | -1) => {
      letGo();
      goPage(by);
   };

   const show = (to: boolean) => {
      setOn(to);
      setPicked(null);
      keepLabels(to);
   };
   /** Brings a label into view; one that can be seen already stays where it is. */
   const goTo = (s: LabelStep) => {
      letGo();
      setPicked(s.id);
      const el = list.current;
      const page = el && findPage(el, s);
      if (!el || !page) return;
      const sheet = sheetOf(page);
      const r = sheet.getBoundingClientRect();
      const view = el.getBoundingClientRect();
      const top = r.top + (r.height * s.box.y) / 1000;
      const bottom = top + (r.height * s.box.h) / 1000;
      if (top < view.top + 60 || bottom > view.bottom - 60)
         el.scrollTo?.({ top: el.scrollTop + top - view.top - view.height / 3, behavior: glideOrJump() });
      // Made larger, a small spot can be at the side of what is shown. A whole line is read from its start.
      const frame = sheet.parentElement;
      if (frame && frame.scrollWidth > frame.clientWidth + 1)
         frame.scrollTo?.({
            left: isLine(s.box) ? 0 : (r.width * (s.box.x + s.box.w / 2)) / 1000 - frame.clientWidth / 2,
            behavior: glideOrJump()
         });
   };
   /** A button under the paper: its first label, and with each press the next one of it. */
   const goToGroup = (its: string[]) => {
      const id = its[(its.indexOf(pickedNow ?? '') + 1) % its.length];
      const s = steps.find((x) => x.id === id);
      if (s) goTo(s);
   };
   const next = (by: 1 | -1 = 1) => {
      const el = list.current;
      if (!on || !el || !steps.length) return;
      const i = steps.findIndex((s) => s.id === pickedNow);
      if (i >= 0) {
         goTo(steps[(i + by + steps.length) % steps.length]);
         return;
      }
      // The first one below what they are reading, never back to page 1.
      const top = el.getBoundingClientRect().top;
      const below = steps.find((s) => {
         const page = findPage(el, s);
         const r = page && sheetOf(page).getBoundingClientRect();
         return r !== undefined && r.top + (r.height * s.box.y) / 1000 >= top;
      });
      goTo(below ?? steps[0]);
   };
   const { Icon, tone } = STATE_LOOK[row.state];
   const warns = row.state === 'ask' || row.state === 'found';

   useEffect(() => {
      if (byKey) list.current?.focus({ preventScroll: true });
   }, [byKey, list]);

   const close = useRef(onClose);
   close.current = onClose;
   useEffect(() => {
      // The call sheet has its own Escape, which closes this first.
      if (place !== 'side') return undefined;
      const onKey = (e: globalThis.KeyboardEvent) => {
         if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"]')) return;
         const from = e.target instanceof HTMLElement ? e.target : null;
         const inside = Boolean(from && box.current?.contains(from));
         // Not while they write a note.
         if (!inside && from?.closest('input, textarea, select, [contenteditable="true"]')) return;
         close.current(inside);
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
   }, [place]);

   const onArrow = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'l' || e.key === 'L') show(!on);
      else if (e.key === 'm' || e.key === 'M') flipGlass();
      else if (on && (e.key === 'n' || e.key === 'N')) next(e.shiftKey ? -1 : 1);
      else if (e.key === 'Escape' && pickedNow) {
         // The first one lets go of the label, the next one closes the window.
         setPicked(null);
         e.stopPropagation();
      } else return;
      e.preventDefault();
   };

   return (
      <aside
         aria-label={`Papers: ${row.label}`}
         className="pw ph-no-capture"
         data-clarity-mask="true"
         data-place={place}
         data-testid="paper-window"
         data-wide={wide || undefined}
         id={PAPER_WINDOW_ID}
         onKeyDown={onArrow}
         ref={box}
      >
         <header className="pw-head" data-tone={warns ? row.state : undefined}>
            <div className="pw-top">
               <h2 className="pw-title">{row.label}</h2>
               <span className="ev-state" data-tone={tone}>
                  <Icon aria-hidden="true" strokeWidth={2.6} />
                  {row.word}
               </span>
               <button aria-label="Close the paper" className="pw-btn" data-kind="close" onClick={() => onClose(true)} type="button">
                  <X aria-hidden="true" size={18} strokeWidth={2.6} /> Close
               </button>
            </div>
            <p className="pw-line">{row.fact}</p>
            {row.more ? (
               <p className="pw-more" data-warns={warns || undefined}>
                  {row.more}
               </p>
            ) : null}
         </header>
         {/* Its own scrolling: at either end the page behind stays where it is. Focusable, so the arrow keys work in it. */}
         <div aria-label="Pages" className="pw-body" ref={list} role="group" tabIndex={0}>
            <LabelsContext.Provider value={labels}>
               <PaperList items={items} onBig={openBig} quoted={quoted} urls={urls} whole />
            </LabelsContext.Provider>
         </div>
         {on ? (
            <LabelLine
               again={found.again}
               at={at}
               file={now}
               groups={groups}
               marks={now ? found.of(now) : undefined}
               none={none}
               onGo={goToGroup}
               onNext={() => next()}
               picked={pickedNow}
               quoted={quotedId}
               steps={steps}
            />
         ) : null}
         {glass ? <Magnifier find={(at) => at.closest('[data-sheet]')?.querySelector('img')} scope={list} /> : null}
         <div className="pw-foot">
            <span className="pw-tools">
               <button aria-pressed={on} className="pw-btn" data-kind="labels" onClick={() => show(!on)} type="button">
                  <span className="pw-word">{on ? 'Hide ' : 'Show '}</span>
                  labels
               </button>
               <button
                  aria-label="Magnifying glass"
                  aria-pressed={glass}
                  className="pw-btn"
                  data-kind="glass"
                  onClick={flipGlass}
                  title="Magnifying glass: move over the paper (M)"
                  type="button"
               >
                  <Search aria-hidden="true" size={18} strokeWidth={2.6} />
               </button>
            </span>
            <span className="pw-steps">
               <button aria-label="Page before" className="pw-btn" disabled={at.n <= 1} onClick={() => go(-1)} type="button">
                  <ChevronLeft aria-hidden="true" size={20} strokeWidth={2.6} />
               </button>
               <span className="pw-count" data-testid="paper-count">
                  Page {at.n} of {at.of}
               </span>
               <button aria-label="Next page" className="pw-btn" disabled={at.n >= at.of} onClick={() => go(1)} type="button">
                  <ChevronRight aria-hidden="true" size={20} strokeWidth={2.6} />
               </button>
            </span>
            <button aria-pressed={wide} className="pw-btn" data-kind="wide" onClick={onWide} type="button">
               {wide ? 'Narrower' : 'Wider'}
            </button>
         </div>
      </aside>
   );
}
