// What a tap does, and that the picture holds still while Moodeng speaks (2027-01-03). Made-up words and papers.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AskCard } from '@/app/screen/intake/interviewCards/cards';
import Scene from '@/app/screen/intake/interviewCards/Scene';
import BigPicture from '@/components/BigPicture';
import ListNotReceipt from '@/components/statement/ListNotReceipt';
import { afterPaint } from '@/lib/afterPaint';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const calm = (yes: boolean) => {
   window.matchMedia = ((q: string) => ({ matches: yes && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as never;
};
beforeEach(() => {
   calm(false);
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});
const show = (el: ReactElement) => act(async () => root.render(el));
const $ = (q: string) => document.querySelector<HTMLElement>(q);
const tap = (el: Element | null) =>
   act(async () => {
      for (const name of ['pointerdown', 'pointerup', 'click'])
         el!.dispatchEvent(new MouseEvent(name, { bubbles: true, cancelable: true }));
   });

describe('Moodeng’s words', () => {
   const LINE = 'Tell me where you work, who pays you, and on which day your pay comes in every month.';
   const options = [
      { id: 'a', label: 'On the 15th and 30th' },
      { id: 'b', label: 'Every week' }
   ];
   const scene = (onSaid = vi.fn(), onNext = vi.fn(), said = false, lines = [{ text: LINE }]) =>
      h(
         Scene,
         { name: 'Moodeng', bg: 'home' as never, hip: 'app-hello', view: 'talk', lines, onSaid },
         h(AskCard, { lang: 'en', said, options, allowType: false, onNext })
      );
   const written = () => $('.line > * > span:first-child')?.textContent ?? '';

   it.each([['.line'], ['.dlg'], ['.scene'], ['.low']])('a tap on %s finishes the typing at once, and never answers', async (where) => {
      const onSaid = vi.fn();
      const onNext = vi.fn();
      await show(scene(onSaid, onNext));
      expect(written().length).toBeLessThan(LINE.length);
      await tap($(where));
      expect(written()).toBe(LINE);
      expect(onSaid).toHaveBeenCalledOnce();
      expect(onNext).not.toHaveBeenCalled();
   });
   it('nothing in the box looks like a "next" button', async () => {
      await show(scene());
      expect($('.cur')).toBeNull();
      expect(host.textContent).not.toContain('▸');
   });
   it('the answers take their room from the start, hidden and out of reach; then they show', async () => {
      await show(scene());
      const room = () => $('.keep');
      expect(document.querySelectorAll('.opt')).toHaveLength(2);
      expect([room()?.dataset.wait, room()?.hasAttribute('inert')]).toEqual(['1', true]);
      await show(scene(vi.fn(), vi.fn(), true));
      expect([room()?.dataset.wait, room()?.hasAttribute('inert')]).toEqual([undefined, false]);
   });
   it('a turn of two lines has the room of both from the first', async () => {
      await show(scene(vi.fn(), vi.fn(), false, [{ text: 'Thank you.' }, { text: LINE }]));
      expect([...document.querySelectorAll('.room')].map((e) => e.textContent)).toEqual(['Thank you.', LINE]);
      expect($('.room')?.getAttribute('aria-hidden')).toBe('true');
   });
   it('a tap on words between the buttons points at what to do, and does not do it', async () => {
      calm(true);
      const onNext = vi.fn();
      await show(
         h(
            Scene,
            { name: 'Moodeng', bg: 'home' as never, hip: 'app-hello', view: 'talk', lines: [{ text: LINE }], onSaid: vi.fn() },
            h('p', { className: 'say' }, 'Say this'),
            h('button', { className: 'go', 'data-main': '1', 'data-picks': '1', onClick: onNext, type: 'button' }, 'Add pages')
         )
      );
      await tap($('.say'));
      expect($('.go')?.classList.contains('nudge')).toBe(true);
      expect(onNext).not.toHaveBeenCalled();
   });
});

describe('a picture of a paper', () => {
   it('opens large on a tap; a tap anywhere, the cross or Escape closes it, and the page under it never hears that', async () => {
      const under = vi.fn();
      const sheet = vi.fn();
      window.addEventListener('keydown', sheet);
      await show(h('div', { onClick: under, onPointerDown: under }, h(BigPicture, { src: '/a.webp', label: 'The list', own: true, children: 'small' })));
      const big = () => $('[data-testid="big-picture"]');
      const open = async () => {
         await tap($('button[aria-haspopup="dialog"]'));
         under.mockClear();
      };
      await open();
      expect(big()?.querySelector('img')?.getAttribute('src')).toBe('/a.webp');
      expect([big()?.classList.contains('ph-no-capture'), big()?.dataset.clarityMask]).toEqual([true, 'true']);
      expect(document.activeElement).toBe(big()?.querySelector('button'));
      await tap(big());
      expect(big()).toBeNull();
      await open();
      await tap(big()!.querySelector('button'));
      expect(big()).toBeNull();
      await open();
      await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      expect(big()).toBeNull();
      expect([under.mock.calls.length, sheet.mock.calls.length]).toEqual([0, 0]);
      expect(document.activeElement).toBe($('button[aria-haspopup="dialog"]'));
      window.removeEventListener('keydown', sheet);
   });
   it('"the whole list, not one receipt": both pictures open', async () => {
      await show(h(ListNotReceipt, { lang: 'en' }));
      const pictures = [...host.querySelectorAll('button')];
      expect(pictures).toHaveLength(2);
      await tap(pictures[0]);
      expect($('[data-testid="big-picture"] img')?.getAttribute('src')).toBe('/papers-guide/history-list.webp');
   });
});

it('afterPaint goes on also when the page draws nothing', async () => {
   const raf = window.requestAnimationFrame;
   window.requestAnimationFrame = (() => 0) as never;
   await expect(afterPaint()).resolves.toBeUndefined();
   window.requestAnimationFrame = raf;
});
