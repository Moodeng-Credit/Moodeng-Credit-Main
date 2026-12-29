// The map of the call sheet's left side: which parts there are, and which one is in view. The bar that draws it is
// SectionBar.tsx. A part is any element with `data-part` inside the scroller; one that draws nothing is not on the map.

/** The order of the chips, and their words. */
export const PART_NAMES = {
   brief: 'Brief',
   notes: 'Notes',
   evidence: 'Evidence',
   told: 'Told us',
   sent: 'Sent',
   files: 'Files',
   videos: 'Videos',
   checks: 'Checks',
   filled: 'Filled in'
} as const;
export type PartKey = keyof typeof PART_NAMES;
export type MapPart = { key: PartKey; el: HTMLElement; attention: boolean };

const isPart = (k: string | undefined): k is PartKey => k != null && k in PART_NAMES;
/** "Sent since the call" stays on the page, hidden, when there is nothing in it. */
const draws = (el: Element) => [...el.children].some((c) => !c.classList.contains('hidden'));

/** The parts on the page right now, in the order they are read. */
export function partsOn(scroller: HTMLElement): MapPart[] {
   return [...scroller.querySelectorAll<HTMLElement>('[data-part]')].flatMap((el) => {
      const key = el.dataset.part;
      return isPart(key) && draws(el) ? [{ key, el, attention: el.dataset.attention === 'true' }] : [];
   });
}

/**
 * The part in view: the last one that starts at or above `line`. At the very end nothing more can scroll up to the line, so
 * it is the last part, or the one whose chip was just pressed (`held`). Pure.
 */
export function currentPart(
   spots: ReadonlyArray<{ key: PartKey; top: number }>,
   line: number,
   end: { atEnd: boolean; held: PartKey | null } = { atEnd: false, held: null }
): PartKey | null {
   if (!spots.length) return null;
   if (end.atEnd) return spots.find((s) => s.key === end.held)?.key ?? spots[spots.length - 1].key;
   return (spots.filter((s) => s.top <= line).at(-1) ?? spots[0]).key;
}

/** "3 of 8"; empty while there is nothing to count. Pure. */
export function placeText(keys: readonly PartKey[], current: PartKey | null): string {
   const at = current ? keys.indexOf(current) : -1;
   return at < 0 ? '' : `${at + 1} of ${keys.length}`;
}

/** Marks the side's own scroller. On a phone it does not scroll: the whole sheet does, under its header. */
const SCROLLER = '[data-part-scroller]';
/** A little air under the bar; on a phone the sheet's header (two or three lines) lies over the top. */
const AIR = 8;
const UNDER_HEADER = 160;
/** Sent to what scrolls just before a jump, so the bar can tell it from scrolling by hand. */
export const JUMP = 'part-jump';

/**
 * Puts an element at the top of what scrolls, at once: no animation to wait for. Not scrollIntoView: the boxes of the
 * evidence card clip what is in them, and that keeps its margin from working.
 */
export function jumpTo(el: HTMLElement) {
   let box = el.parentElement;
   while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
   if (!box) return;
   const air = box.matches(SCROLLER) ? AIR : UNDER_HEADER;
   box.dispatchEvent(new Event(JUMP));
   box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - air;
}
