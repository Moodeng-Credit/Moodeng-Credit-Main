// @vitest-environment jsdom
import { act, createElement, useState } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MedicalBodyMap from '@/app/screen/MedicalBodyMap';
import { EMPTY_MEDICAL, type MedicalPick } from '@/lib/medicalPick';

let host: HTMLDivElement;
let root: Root;
let calm = false;
let saved: MedicalPick;
const scrolled = vi.fn();
const moved = vi.fn();

const Card = ({ start }: { start: MedicalPick }) => {
   const [value, setValue] = useState(start);
   saved = value;
   return createElement(MedicalBodyMap, { value, onChange: setValue });
};
const open = (start: Partial<MedicalPick> = {}) => act(() => root.render(createElement(Card, { start: { ...EMPTY_MEDICAL, ...start } })));
const buttons = () => [...host.querySelectorAll('button')];
const byText = (text: string) => buttons().find((b) => b.textContent === text)!;
const tap = (b: HTMLElement) => act(() => b.click());
const spot = (name: string) => host.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!;
/** The line at the bottom: the only button with an icon. */
const missingLine = () => buttons().find((b) => b.querySelector('svg'));
/** The heading of the block that was scrolled to last, and how. */
const lastScroll = () => {
   const [el, how] = scrolled.mock.lastCall as [HTMLElement, ScrollIntoViewOptions];
   return [el.querySelector('p')!.textContent, how];
};

beforeEach(() => {
   (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
   calm = false;
   scrolled.mockClear();
   moved.mockClear();
   window.matchMedia = ((query: string) => ({ matches: calm && query.includes('reduce') })) as unknown as typeof window.matchMedia;
   Element.prototype.scrollIntoView = function (how) {
      scrolled(this, how);
   };
   Element.prototype.animate = function (this: Element, frames: unknown, how: unknown) {
      moved(this, frames, how);
      return {} as Animation;
   } as typeof Element.prototype.animate;
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('medical card', () => {
   it('brings each new part up once, and names the first part without an answer', () => {
      open();
      expect(missingLine()).toBeUndefined();
      tap(byText('Yes, someone in my family'));
      expect(lastScroll()).toEqual(['Who is it?', { block: 'start', behavior: 'smooth' }]);
      expect(missingLine()?.textContent).toBe('Who is it?');

      tap(byText('Mother'));
      expect(lastScroll()[0]).toContain('Where is the problem?');
      expect(missingLine()?.textContent).toBe('Where is the problem?');
      tap(byText('Father'));
      expect(scrolled).toHaveBeenCalledTimes(2);

      tap(byText('The back'));
      expect(saved.parts).toEqual(['Back']);
      expect(lastScroll()[0]).toContain('The back: what is it?');
      expect(missingLine()?.textContent).toBe('The back: what is it?');
      tap(byText('Back pain'));
      expect(scrolled).toHaveBeenCalledTimes(3);
      expect(missingLine()?.textContent).toBe('Since when?');

      tap(byText('This week'));
      expect(lastScroll()[0]).toBe('Will there be more costs for this?');
      tap(byText('Yes, one more cost coming'));
      expect(lastScroll()[0]).toBe('About how much?');
      tap(byText('Yes, a cost every month'));
      expect(scrolled).toHaveBeenCalledTimes(5);
      expect(missingLine()?.textContent).toBe('About how much a month?');
      tap(byText('₱1,000–3,000'));
      expect(missingLine()?.textContent).toBe('Who will pay for it?');
      tap(byText('Me'));
      expect(lastScroll()[0]).toBe('So you’re telling us:');
      expect(missingLine()?.textContent).toBe('Is that right?');

      tap(byText('Yes, that’s right'));
      expect(missingLine()).toBeUndefined();
      expect(host.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
   });

   it('the line at the bottom goes to the part it names', () => {
      open({ who: 'me', parts: ['Head'], since: 'This week' });
      expect(scrolled).not.toHaveBeenCalled();
      expect(missingLine()?.textContent).toBe('Head: what is it?');
      tap(missingLine()!);
      expect(lastScroll()[0]).toContain('Head: what is it?');
   });

   it('stays where it is while they type, and when a confirmed answer is changed', () => {
      const all = { who: 'me' as const, parts: ['Head'], since: 'This week', future: 'done' as const };
      open(all);
      const box = host.querySelector('textarea')!;
      act(() => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'fell at work');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(missingLine()?.textContent).toBe('Is that right?');
      expect(scrolled).not.toHaveBeenCalled();
      tap(byText('Yes, that’s right'));
      scrolled.mockClear();
      tap(byText('This month'));
      expect(missingLine()?.textContent).toBe('Is that right?');
      expect(scrolled).not.toHaveBeenCalled();
   });

   it('a chosen spot pulses once, a let-go spot does not', () => {
      open({ who: 'me' });
      const pulses = () => moved.mock.calls.filter(([, frames]) => (frames as { scale?: unknown }).scale);
      tap(spot('Head'));
      expect(pulses()).toHaveLength(1);
      expect(pulses()[0][2]).toMatchObject({ duration: 240 });
      tap(spot('Head'));
      expect(pulses()).toHaveLength(1);
   });

   it('nothing moves for people who asked for less motion', () => {
      calm = true;
      open({ who: 'me' });
      tap(spot('Head'));
      expect(moved).not.toHaveBeenCalled();
      expect(lastScroll()[1]).toEqual({ block: 'start', behavior: 'auto' });
   });
});
