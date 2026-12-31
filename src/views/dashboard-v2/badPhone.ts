// DEV previews only: a cheap phone, by address flags. &theme=dark: the app's own dark mode. &text=130 or 150: big text as Facebook's and
// Messenger's browser does it (Android's WebView multiplies every font size, and line heights in px, by the phone's setting; the boxes
// keep their size). It is done the same way here: every element's own size times the number. Not the same as zoom, which grows the boxes too.
import { useEffect } from 'react';

import { applyThemeMode } from '@/lib/themeMode';

function bigText(times: number): () => void {
   const mine = new Set<HTMLElement>();
   let waiting = 0;
   const undo = () => {
      for (const el of mine) for (const p of ['font-size', 'line-height']) el.style.removeProperty(p);
      mine.clear();
   };
   const apply = () => {
      waiting = 0;
      watch.disconnect();
      undo();
      const sizes = [...document.body.querySelectorAll<HTMLElement>('*')]
         .filter((el) => el instanceof HTMLElement)
         .map((el) => ({ el, style: getComputedStyle(el) }))
         .map(({ el, style }) => ({ el, font: parseFloat(style.fontSize), line: parseFloat(style.lineHeight) }));
      for (const { el, font, line } of sizes) {
         el.style.setProperty('font-size', `${font * times}px`, 'important');
         if (Number.isFinite(line)) el.style.setProperty('line-height', `${line * times}px`, 'important');
         mine.add(el);
      }
      watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
   };
   const watch = new MutationObserver(() => {
      if (!waiting) waiting = window.requestAnimationFrame(apply);
   });
   apply();
   return () => {
      watch.disconnect();
      window.cancelAnimationFrame(waiting);
      undo();
   };
}

export function useBadPhone(): void {
   useEffect(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('theme') === 'dark') applyThemeMode('dark');
      const times = Number(params.get('text')) / 100;
      return times > 1 && times <= 3 ? bigText(times) : undefined;
   }, []);
}
