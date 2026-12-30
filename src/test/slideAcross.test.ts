import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SlideAcross from '@/components/slide/SlideAcross';
import { SLIDE } from '@/components/slide/slideMath';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PHONE = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const COMPUTER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
/** The track in these tests is 320 wide: the key can go 258 to the right. */
const TRAVEL = 320 - 54 - 8;

// jsdom has no thumbs: a mouse event with the two fields the slide reads.
class TouchLike extends MouseEvent {
   readonly pointerId = 1;
   readonly isPrimary = true;
}

describe('SlideAcross', () => {
   let box: HTMLDivElement;
   let root: Root;
   const device = (userAgent: string, calm = false) => {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced-motion/.test(q) ? calm : userAgent === COMPUTER }));
   };

   beforeEach(() => {
      device(PHONE);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320);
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

   const draw = (props: Partial<Parameters<typeof SlideAcross>[0]> & { onGo: () => unknown }) =>
      act(() =>
         root.render(
            createElement(SlideAcross, {
               button: 'Send request',
               doing: 'Sending your request…',
               label: 'Slide to send your request',
               ...props
            })
         )
      );
   const key = () => box.querySelector('[data-testid="slide-across-key"]') as HTMLElement | null;
   const fire = (type: string, x: number, y = 0) =>
      act(() => {
         key()?.dispatchEvent(new TouchLike(type, { bubbles: true, clientX: x, clientY: y }));
      });
   const drag = (to: number, y = 0) => {
      fire('pointerdown', 0);
      fire('pointermove', to / 2, y);
      fire('pointermove', to, y);
      fire('pointerup', to, y);
   };
   const shownButton = () => Array.from(box.querySelectorAll('button')).find((b) => !b.closest('.sr-only'));

   it('pushed over: sends once and says what we are doing, however often they tap after it', async () => {
      let done: () => void = () => undefined;
      const onGo = vi.fn(() => new Promise<void>((ok) => (done = ok)));
      draw({ onGo });
      expect(box.textContent).toContain('Slide to send your request');
      drag(TRAVEL);
      expect(onGo).toHaveBeenCalledTimes(1);
      expect(key()).toBeNull();
      expect(box.textContent).toContain('Sending your request…');
      expect(box.textContent).not.toContain('Slide to send');
      const button = box.querySelector('button') as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      act(() => button.click());
      act(() => (box.querySelector('[data-testid="slide-across"] > div') as HTMLElement).click());
      expect(onGo).toHaveBeenCalledTimes(1);
      // It failed and the screen is still here: the key is back and it can be sent again.
      await act(async () => done());
      expect(key()).not.toBeNull();
      drag(TRAVEL);
      expect(onGo).toHaveBeenCalledTimes(2);
   });

   it('sends from three quarters of the way, not before', () => {
      const onGo = vi.fn();
      const onTry = vi.fn();
      draw({ onGo, onTry });
      drag(TRAVEL * SLIDE.dropAt - 2);
      expect(onGo).not.toHaveBeenCalled();
      expect(key()?.style.transform).toBe('');
      drag(TRAVEL * SLIDE.dropAt + 2);
      expect(onGo).toHaveBeenCalledTimes(1);
      expect(onTry.mock.calls.map(([end]) => end)).toEqual(['early', 'go']);
   });

   it('a tap on the key or on the words sends nothing, is answered, and after three the plain button is there', () => {
      const onGo = vi.fn();
      const onTry = vi.fn();
      draw({ onGo, onTry });
      expect(shownButton()).toBeUndefined();
      drag(0);
      expect(key()?.dataset.phase).toBe('dip');
      const words = Array.from(box.querySelectorAll('span')).find((s) => s.textContent === 'Slide to send your request') as HTMLElement;
      act(() => words.click());
      act(() => words.click());
      expect(onTry.mock.calls.map(([end]) => end)).toEqual(['tap', 'tap', 'tap']);
      expect(onGo).not.toHaveBeenCalled();
      expect(shownButton()?.textContent).toBe('Send request');
      act(() => {
         shownButton()?.click();
         shownButton()?.click();
      });
      expect(onGo).toHaveBeenCalledTimes(1);
   });

   it('pulled far away from the track: nothing is sent', () => {
      const onGo = vi.fn();
      draw({ onGo });
      drag(TRAVEL, SLIDE.sideways + 5);
      expect(onGo).not.toHaveBeenCalled();
   });

   it('a computer, and a phone with motion off, get the plain button; two presses in one moment send once', () => {
      for (const [ua, calm] of [
         [COMPUTER, false],
         [PHONE, true]
      ] as const) {
         device(ua, calm);
         const onGo = vi.fn(() => new Promise<void>(() => undefined));
         act(() => root.render(null));
         draw({ onGo });
         expect(key()).toBeNull();
         const button = box.querySelector('button') as HTMLButtonElement;
         act(() => {
            button.click();
            button.click();
         });
         expect(onGo).toHaveBeenCalledTimes(1);
         expect(button.textContent).toBe('Sending your request…');
         expect(button.disabled).toBe(true);
      }
   });

   it('keyboard and screen reader: one button with the words, the drawing is not read out', () => {
      draw({ onGo: vi.fn() });
      const heard = Array.from(box.querySelectorAll('button, svg')).filter((el) => !el.closest('[aria-hidden="true"]'));
      expect(heard.map((el) => el.textContent)).toEqual(['Send request']);
   });
});
