import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SLIDE, slideEnd, slideOffset, willDrop } from '@/components/slide/slideMath';
import SlideToSend from '@/components/slide/SlideToSend';
import { useMoneySlide } from '@/components/slide/useMoneySlide';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no thumbs: a mouse event with the two fields the slide reads.
class TouchLike extends MouseEvent {
   readonly pointerId: number;
   readonly isPrimary: boolean;
   constructor(type: string, init: PointerEventInit) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.isPrimary = init.isPrimary ?? true;
   }
}

vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }) }));

describe('the numbers of the slide', () => {
   it('the coin stays inside the track', () => {
      expect(slideOffset(100, 40)).toBe(0);
      expect(slideOffset(100, 130)).toBe(30);
      expect(slideOffset(100, 900)).toBe(SLIDE.travel);
   });

   it('sends only from the point where the edge turns gold', () => {
      const line = SLIDE.travel * SLIDE.dropAt;
      expect(willDrop(line - 1)).toBe(false);
      expect(slideEnd(line - 1)).toBe('early');
      expect(slideEnd(line)).toBe('go');
      expect(slideEnd(2)).toBe('tap');
   });
});

describe('SlideToSend', () => {
   let box: HTMLDivElement;
   let root: Root;

   beforeEach(() => {
      box = document.createElement('div');
      document.body.appendChild(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });

   const draw = (props: Partial<Parameters<typeof SlideToSend>[0]> & { onGo: () => unknown }) =>
      act(() => root.render(createElement(SlideToSend, { into: 'envelope', label: 'Send 20 USDC to GCash', ...props })));
   const coin = () => box.querySelector('[data-testid="money-slide-coin"]') as HTMLElement;
   const fire = (type: string, y: number, x = 0) =>
      act(() => {
         coin().dispatchEvent(new TouchLike(type, { bubbles: true, clientX: x, clientY: y, isPrimary: true, pointerId: 1 }));
      });
   const drag = (to: number, x = 0) => {
      fire('pointerdown', 0);
      fire('pointermove', to / 2, x);
      fire('pointermove', to, x);
      fire('pointerup', to, x);
   };
   const shownButton = () => Array.from(box.querySelectorAll('button')).find((b) => !b.closest('.sr-only'));

   it('dropped in: sends once, however often they drag, tap or press after it', async () => {
      let done: () => void = () => undefined;
      const onGo = vi.fn(() => new Promise<void>((ok) => (done = ok)));
      draw({ onGo });
      drag(SLIDE.travel);
      expect(onGo).toHaveBeenCalledTimes(1);
      drag(SLIDE.travel);
      drag(SLIDE.travel);
      act(() => box.querySelector('button')?.click());
      act(() => box.querySelector('button')?.click());
      expect(onGo).toHaveBeenCalledTimes(1);
      // It failed and the screen is still here: the coin is back and it can be sent again.
      await act(async () => done());
      drag(SLIDE.travel);
      expect(onGo).toHaveBeenCalledTimes(2);
   });

   it('two presses of the real button in the same moment send once', () => {
      const onGo = vi.fn(() => new Promise<void>(() => undefined));
      draw({ onGo });
      act(() => {
         box.querySelector('button')?.click();
         box.querySelector('button')?.click();
      });
      expect(onGo).toHaveBeenCalledTimes(1);
   });

   it('let go early, tapped, pulled aside or interrupted: nothing is sent and the coin goes back', () => {
      const onGo = vi.fn();
      const onTry = vi.fn();
      draw({ onGo, onTry });
      drag(SLIDE.travel / 2);
      expect(coin().style.transform).toBe('');
      drag(0);
      draw({ onGo, onTry });
      fire('pointerdown', 0);
      fire('pointermove', SLIDE.travel, SLIDE.sideways + 5);
      fire('pointerup', SLIDE.travel, SLIDE.sideways + 5);
      fire('pointerdown', 0);
      fire('pointermove', SLIDE.travel);
      fire('pointercancel', SLIDE.travel);
      expect(onGo).not.toHaveBeenCalled();
      expect(onTry.mock.calls.map(([end]) => end)).toEqual(['early', 'tap', 'early', 'early']);
   });

   it('never a dead end: after three tries the plain button is there, with the same words', () => {
      const onGo = vi.fn();
      draw({ onGo });
      expect(shownButton()).toBeUndefined();
      for (let n = 0; n < SLIDE.triesBeforeButton; n += 1) drag(0);
      expect(shownButton()?.textContent).toBe('Send 20 USDC to GCash');
      act(() => shownButton()?.click());
      expect(onGo).toHaveBeenCalledTimes(1);
   });

   it('a tap on the words sends nothing and is answered: the coin shows the way, and after three the button is there', () => {
      const onGo = vi.fn();
      const onTry = vi.fn();
      draw({ onGo, onTry });
      const words = Array.from(box.querySelectorAll('p')).find((p) => p.textContent === 'Slide down to send') as HTMLElement;
      act(() => words.click());
      expect(coin().dataset.phase).toBe('dip');
      act(() => words.click());
      act(() => words.click());
      expect(onTry.mock.calls.map(([end]) => end)).toEqual(['tap', 'tap', 'tap']);
      expect(onGo).not.toHaveBeenCalled();
      expect(shownButton()).toBeDefined();
   });

   it('not allowed to send yet, or already sending: the coin does not move', () => {
      const onGo = vi.fn();
      draw({ disabled: true, onGo });
      drag(SLIDE.travel);
      act(() => box.querySelector('button')?.click());
      draw({ busy: true, onGo });
      drag(SLIDE.travel);
      act(() => box.querySelector('button')?.click());
      expect(onGo).not.toHaveBeenCalled();
      expect(box.textContent).not.toContain('Slide down');
   });

   it('the page said no at once (no wallet, not enough money): the coin is back and free', async () => {
      const onGo = vi.fn(async () => undefined);
      draw({ into: 'box', label: 'Pay ₱1,150', onGo });
      await act(async () => drag(SLIDE.travel));
      expect(coin().style.transform).toBe('');
      expect(coin().style.opacity).toBe('');
      await act(async () => drag(SLIDE.travel));
      expect(onGo).toHaveBeenCalledTimes(2);
   });

   it('not allowed any more while the thumb is still down: nothing is sent and the coin goes back', () => {
      const onGo = vi.fn();
      draw({ onGo });
      fire('pointerdown', 0);
      fire('pointermove', SLIDE.travel);
      draw({ disabled: true, onGo });
      fire('pointerup', SLIDE.travel);
      expect(onGo).not.toHaveBeenCalled();
      expect(coin().style.transform).toBe('');
   });

   it('a screen reader finds one button with the amount, and nothing of the drawing', () => {
      draw({ into: 'box', label: 'Pay ₱1,150', onGo: vi.fn() });
      const heard = Array.from(box.querySelectorAll('button, p, svg, img')).filter((el) => !el.closest('[aria-hidden="true"]'));
      expect(heard.map((el) => el.textContent)).toEqual(['Pay ₱1,150']);
      expect(box.textContent).toContain('Slide down to pay');
   });
});

describe('who gets the slide', () => {
   const phone = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
   const computer = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
   afterEach(() => vi.unstubAllGlobals());
   const on = (userAgent: string) => {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
      vi.stubGlobal('matchMedia', () => ({ matches: userAgent === computer }));
   };

   it('phones with the Moodeng wallet; other wallets and computers keep the button', () => {
      on(phone);
      expect(useMoneySlide(true)).toBe(true);
      expect(useMoneySlide(false)).toBe(false);
      on(computer);
      expect(useMoneySlide(true)).toBe(false);
      vi.restoreAllMocks();
   });
});
