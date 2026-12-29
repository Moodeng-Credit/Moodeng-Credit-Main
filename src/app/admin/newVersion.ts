import { reloadIfNewBuild } from '@/lib/staleChunkReload';

// An admin tab stays open for days and keeps running the version it was opened with, so a fix does not reach it.
// It loads the newest version by itself, but only when nobody is in the middle of something and it costs little:
// we go live many times a day, and one load of Home is about 50 reads.

/** Away this long: the tab reads everything again anyway when they come back (useAdminLive.tsx). */
export const AWAY_MS = 10 * 60_000;
/** On screen, but nobody touched it for this long. */
export const IDLE_MS = 10 * 60_000;
/** A tab that is on screen all day is only updated when its version is at least this old. */
export const OLD_PAGE_MS = 6 * 60 * 60_000;

const TEXT_BOX = 'textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range])';
/** The last one is the window with a borrower's papers (PaperWindow.tsx): open during a whole call, often with Zoom on top. */
const DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], #paper-window';

const textIn = (box: Element): string =>
   box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement ? box.value : (box.textContent ?? '');

/** Watches this tab until the returned function is called. `loadedAt` = when the page was opened. */
export function watchForNewVersion(
   reloadIfNew: (stillFine: () => boolean) => Promise<boolean> = reloadIfNewBuild,
   loadedAt = performance.timeOrigin
): () => void {
   let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : null;
   let pressedAt = Date.now();
   let movedAt = Date.now();
   const typedIn = new Set<Element>();

   /** Half-typed text, an open window or a recording that plays: a reload would lose it. */
   const inTheMiddle = (): boolean => {
      for (const box of typedIn) if (!box.isConnected) typedIn.delete(box);
      return (
         [...typedIn].some((box) => textIn(box).trim() !== '') ||
         document.querySelector(DIALOG) !== null ||
         [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some((media) => !media.paused && !media.muted)
      );
   };
   /** Asked again right before the reload: they may have started something while we looked. */
   const update = () => {
      const from = Date.now();
      const fine = () => pressedAt <= from && document.visibilityState === 'visible' && !inTheMiddle();
      if (fine()) void reloadIfNew(fine);
   };

   const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
         hiddenAt ??= Date.now();
         return;
      }
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      movedAt = Date.now();
      if (away >= AWAY_MS) update();
   };
   const onPress = () => {
      pressedAt = Date.now();
   };
   const onMove = () => {
      movedAt = Date.now();
   };
   const onInput = (event: Event) => {
      const box = event.target instanceof Element ? event.target.closest(TEXT_BOX) : null;
      if (box) typedIn.add(box);
   };
   const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - Math.max(pressedAt, movedAt) >= IDLE_MS && now - loadedAt >= OLD_PAGE_MS) update();
   }, IDLE_MS);

   const heard: Array<[string, (event: Event) => void]> = [
      ['visibilitychange', onVisibility],
      ['pointerdown', onPress],
      ['keydown', onPress],
      ['wheel', onMove],
      ['pointermove', onMove],
      ['input', onInput]
   ];
   heard.forEach(([name, listener]) => document.addEventListener(name, listener, { capture: true, passive: true }));
   return () => {
      window.clearInterval(timer);
      heard.forEach(([name, listener]) => document.removeEventListener(name, listener, { capture: true }));
   };
}
