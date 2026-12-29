import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';

import type { EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { STATE_LOOK } from '@/app/admin/scorecard/stateLook';
import { PAPER_WINDOW_ID } from '@/app/admin/scorecard/useRowPapers';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { PaperList } from '@/app/admin/user/files/PaperInline';
import '@/app/admin/user/files/paperWindow.css';

// The papers behind one row of the evidence card, in a window of their own (Emma, 2026-12-29: "a window on the right which can
// be closed", so she can scroll up to Team Notes during a call). It is no dialog: nothing behind it is dimmed or locked. On the
// person page it stands at the right and the page makes room (paperRoom.ts); on the call sheet the form is at the right, so
// there it lies over the left side. The row's own words are on top, so the number and its paper are read together.

/** A page is the one being read until this little of it is left at the top. */
const LEFT_PX = 80;
const GAP_PX = 8;
/** How long the way to another page takes, at most. */
const GLIDE_MS = 600;

/** Every page of every paper, in order. A PDF counts by its pages, anything else by its file. */
const pagesIn = (list: HTMLElement): HTMLElement[] =>
   [...list.querySelectorAll<HTMLElement>('[data-page], [data-file]')].filter((el) => !el.querySelector('[data-page]'));

/** "Page 3 of 6" of what is in the list, and the way to the next one. */
function usePages() {
   const list = useRef<HTMLDivElement>(null);
   const [at, setAt] = useState({ n: 1, of: 1 });
   /** The page it is on its way to: a second press counts from there, not from what passes by. 0 = none. */
   const aim = useRef(0);
   const glide = useRef(0);
   const put = (n: number, of: number) => setAt((was) => (was.n === n && was.of === of ? was : { n, of }));
   const look = useCallback(() => {
      const el = list.current;
      if (!el || aim.current) return;
      const pages = pagesIn(el);
      const top = el.getBoundingClientRect().top + LEFT_PX;
      const atEnd = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      const n = atEnd ? -1 : pages.findIndex((p) => p.getBoundingClientRect().bottom > top);
      put((n < 0 ? Math.max(pages.length, 1) - 1 : n) + 1, Math.max(pages.length, 1));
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
      put(n, pages.length);
      el.scrollTo?.({ top: el.scrollTop + page.getBoundingClientRect().top - el.getBoundingClientRect().top - GAP_PX, behavior: 'smooth' });
   };
   return { list, at, go };
}

export type PaperWindowProps = {
   /** The row its papers are of. */
   row: EvidenceRow;
   items: SentItem[];
   urls: Record<string, string>;
   quoted: { key: string; file: number; page?: number } | null;
   onBig: (key: string, file: number, page?: number) => void;
   /** `back` = they were in the window: the row's button gets the focus back. */
   onClose: (back: boolean) => void;
   /** At the right of the screen, or over the column it is drawn in. */
   place: 'side' | 'column';
   wide: boolean;
   onWide: () => void;
   /** Opened with the keyboard: the focus goes to the papers. With the mouse it stays where it is. */
   byKey?: boolean;
};

export function PaperWindow({ row, items, urls, quoted, onBig, onClose, place, wide, onWide, byKey = false }: PaperWindowProps) {
   const box = useRef<HTMLElement>(null);
   const { list, at, go } = usePages();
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
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else return;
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
            <PaperList items={items} onBig={onBig} quoted={quoted} urls={urls} whole />
         </div>
         <div className="pw-foot">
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
