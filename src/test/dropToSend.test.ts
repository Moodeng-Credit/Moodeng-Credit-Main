import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DropToSend from '@/components/slide/DropToSend';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PHONE = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
/** In a box of 280: from the middle of the paper (52) to the middle of the folder (216). */
const WAY = 280 - 18 - 46 - 52;

class TouchLike extends MouseEvent {
   readonly pointerId = 1;
   readonly isPrimary = true;
}

describe('DropToSend', () => {
   let box: HTMLDivElement;
   let root: Root;
   const calm = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && /reduced-motion/.test(q) }));

   beforeEach(() => {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(PHONE);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(280);
      calm(false);
      box = document.createElement('div');
      document.body.appendChild(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
   });

   const draw = (props: Partial<Parameters<typeof DropToSend>[0]> & { onGo: () => unknown }) =>
      act(() =>
         root.render(
            createElement(DropToSend, {
               button: 'Send 2 photos',
               count: 2,
               doing: 'Sending your papers…',
               label: 'Drag your papers into the folder',
               ...props
            })
         )
      );
   const paper = () => box.querySelector('[data-testid="drop-paper"]') as HTMLElement | null;
   const drag = (x: number, y = 0) => {
      for (const [type, k] of [
         ['pointerdown', 0],
         ['pointermove', 0.5],
         ['pointermove', 1],
         ['pointerup', 1]
      ] as const)
         act(() => {
            paper()?.dispatchEvent(new TouchLike(type, { bubbles: true, clientX: x * k, clientY: y * k }));
         });
   };
   const shownButton = () => Array.from(box.querySelectorAll('button')).find((b) => !b.closest('.sr-only'));

   it('dropped in the folder: sends once and says so; nothing here sends again', async () => {
      let done: () => void = () => undefined;
      const onGo = vi.fn(() => new Promise<void>((ok) => (done = ok)));
      draw({ onGo });
      drag(WAY);
      expect(onGo).toHaveBeenCalledTimes(1);
      expect(paper()).toBeNull();
      expect(box.textContent).toContain('Sending your papers…');
      act(() => box.querySelector('button')?.click());
      act(() => (box.querySelector('[data-testid="drop-to-send"] > div') as HTMLElement).click());
      expect(onGo).toHaveBeenCalledTimes(1);
      // It did not go through: the paper is out again.
      await act(async () => done());
      expect(paper()?.style.transform).toBe('');
      drag(WAY);
      expect(onGo).toHaveBeenCalledTimes(2);
   });

   it('let go beside the folder, above it, or on the way: the paper goes back', () => {
      const onGo = vi.fn();
      const onTry = vi.fn();
      draw({ onGo, onTry });
      drag(WAY / 2);
      drag(WAY, 90);
      expect(onGo).not.toHaveBeenCalled();
      expect(paper()?.style.transform).toBe('');
      expect(onTry.mock.calls.map(([end]) => end)).toEqual(['early', 'early']);
   });

   it('three tries that did not send: the plain button is there, and two presses send once', () => {
      const onGo = vi.fn(() => new Promise<void>(() => undefined));
      draw({ onGo });
      expect(shownButton()).toBeUndefined();
      for (let n = 0; n < 3; n += 1) drag(0);
      expect(shownButton()?.textContent).toBe('Send 2 photos');
      act(() => {
         shownButton()?.click();
         box.querySelector('button')?.click();
      });
      expect(onGo).toHaveBeenCalledTimes(1);
   });

   it('motion off: only the plain button', () => {
      calm(true);
      const onGo = vi.fn(() => new Promise<void>(() => undefined));
      draw({ onGo });
      expect(paper()).toBeNull();
      act(() => shownButton()?.click());
      expect(onGo).toHaveBeenCalledTimes(1);
      expect(shownButton()?.textContent).toBe('Sending your papers…');
      expect(shownButton()?.disabled).toBe(true);
   });
});
