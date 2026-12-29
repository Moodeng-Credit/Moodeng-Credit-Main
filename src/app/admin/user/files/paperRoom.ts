import { useSyncExternalStore } from 'react';

// Where the window with the papers (PaperWindow.tsx) has room, and how the person page makes that room (paperWindow.css,
// `data-paper-room`). The page is laid out again at that moment, so the row that was tapped is held where it is on the
// screen: it must not move away under the pointer.

/** From this width there is room at the side; below it the papers drop down under the row (PaperInline.tsx). */
const ROOM = '(min-width: 1024px)';
const roomQuery = () => window.matchMedia?.(ROOM);
export const useRoomAtSide = (): boolean =>
   useSyncExternalStore(
      (changed) => {
         const query = roomQuery();
         query?.addEventListener('change', changed);
         return () => query?.removeEventListener('change', changed);
      },
      () => Boolean(roomQuery()?.matches),
      () => false
   );

/** What the page is told about the open window. */
export type PaperOpen = { wide: boolean; row: HTMLElement | null; close: () => void };

const onScreen = (el: Element) => {
   const { top, bottom } = el.getBoundingClientRect();
   return bottom > 0 && top < window.innerHeight;
};

/** One for each page. What it gives back is told every time the window opens, changes its width or closes (null). */
export function paperRoom(page: () => HTMLElement | null) {
   let row: HTMLElement | null = null;
   return (open: PaperOpen | null) => {
      const main = page();
      if (!main) return;
      row = open?.row ?? row;
      // Scrolled away to the notes: nothing to hold, and holding it would move the notes.
      const held = row?.isConnected && onScreen(row) ? row : null;
      const top = held?.getBoundingClientRect().top ?? 0;
      if (open) main.dataset.paperRoom = open.wide ? 'wide' : 'side';
      else delete main.dataset.paperRoom;
      if (!held) return;
      const hold = () => {
         const moved = held.getBoundingClientRect().top - top;
         if (Math.abs(moved) > 0.5) window.scrollBy({ top: moved, behavior: 'instant' });
      };
      hold();
      // Once more when the card has settled: narrower, it lays its rows out in another way a frame later.
      requestAnimationFrame(() => requestAnimationFrame(hold));
   };
}
