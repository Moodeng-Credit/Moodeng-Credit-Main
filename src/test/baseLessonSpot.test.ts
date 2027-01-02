// The "Read this once" lesson carries on after a reload (Dec 2026: a borrower going back and forth to GCash started
// it 8 times). Nothing is skipped: every card and every question still counts once.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BaseLesson from '@/views/baseLessons/BaseLesson';
import { readLessonSpot, saveLessonSpot } from '@/views/baseLessons/lessonSpot';
import { createRecorder } from '@/views/baseLessons/recorder';

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/views/baseLessons/sound', async (original) => ({ ...(await original<object>()), pop: () => {}, buzz: () => {} }));

let root: Root | null = null;
let box: HTMLElement;
let done = 0;
const rec = () => createRecorder({ kind: 'lesson', where: 'repay', app: 'GCrypto', lang: 'en', send: async () => null });
const open = async (app: 'GCrypto' | 'PDAX' = 'GCrypto') => {
   box = document.createElement('div');
   root = createRoot(box);
   await act(async () => root!.render(h(BaseLesson, { app, where: 'repay', rec: rec(), onDone: () => void done++ })));
};
const reload = async (app?: 'GCrypto' | 'PDAX') => {
   await act(async () => root!.unmount());
   await open(app);
};
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const tap = async (label: string) => {
   const button = [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
   if (!button) throw new Error(`no button "${label}" in: ${box.textContent}`);
   expect(button.disabled, label).toBe(false);
   await act(async () => button.click());
};
const question = () => box.querySelector('[data-q]')?.getAttribute('data-q') ?? null;
const readAll = async () => {
   await wait(2600);
   await tap('Next');
   await wait(2600);
   await tap('Start the check');
};

beforeEach(() => {
   (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   // jsdom has no scrolling: the lesson then moves between cards without it.
   Element.prototype.scrollTo = () => {};
   vi.useFakeTimers();
   window.localStorage.clear();
   done = 0;
});
afterEach(async () => {
   await act(async () => root?.unmount());
   root = null;
   vi.useRealTimers();
});

describe('reload inside the lesson', () => {
   it('a card not held long enough is not counted: still card 1', async () => {
      await open();
      await wait(1000);
      await reload();
      expect(readLessonSpot('repay', 'GCrypto', 2)?.cards).toBe(0);
   });
   it('card 1 read, then a reload: card 2 still has to be held before the check opens', async () => {
      await open();
      await wait(2600);
      await reload();
      expect(box.textContent).not.toContain('Start the check');
      await wait(2600);
      await tap('Start the check');
      expect(question()).toBe('1');
   });
   it('question 2 comes back as question 2, and a wrong answer still does not pass it', async () => {
      await open();
      await readAll();
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 1 });
      await reload();
      expect(question()).toBe('2');
      await tap('No, wrong network');
      await wait(3000);
      expect(question()).toBe('2');
      await tap('Yes, OK to use');
      await wait(1200);
      expect(question()).toBe('3');
      await reload();
      expect(question()).toBe('3');
   });
   it('no arrow before an answer; after a wrong one it is inside the right button, and a tap on it counts as theirs', async () => {
      saveLessonSpot('repay', { app: 'PDAX', cards: 3, question: 1 });
      await open('PDAX');
      const arrow = () => box.querySelector<HTMLElement>('[data-testid="bl-arrow"]');
      expect(arrow()).toBeNull();
      await tap('Yes, OK to use');
      await wait(3000);
      expect(question()).toBe('2');
      expect(box.textContent).toContain('Now tap the one with the arrow.');
      expect(arrow()?.closest('button')?.textContent).toBe('No, wrong network');
      await act(async () => arrow()!.click());
      expect(arrow()).toBeNull();
      await wait(1200);
      expect(question()).toBe('3');
   });
   it('"Read again" is their own choice: the questions start from the first one, as before', async () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 1 });
      await open();
      expect(question()).toBe('2');
      await tap('Read again');
      await readAll();
      expect(question()).toBe('1');
   });
   it('typing "Base" is never saved: a reload there asks the last question again', async () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 2 });
      await open();
      await tap('$USDCBASE');
      await wait(1200);
      expect(box.querySelector('input')).not.toBeNull();
      await reload();
      expect(box.querySelector('input')).toBeNull();
      expect(question()).toBe('3');
      expect(done).toBe(0);
   });
});

describe('the saved spot', () => {
   it('is for one app only, and gone after two hours', async () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 2 });
      expect(readLessonSpot('repay', 'PDAX', 3)).toBeNull();
      expect(readLessonSpot('cashout', 'GCrypto', 2)).toBeNull();
      expect(readLessonSpot('repay', 'GCrypto', 2)?.question).toBe(2);
      vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000 + 1000);
      expect(readLessonSpot('repay', 'GCrypto', 2)).toBeNull();
   });
   it('never opens a question with a card unread, and ignores odd values', () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 1, question: 2 });
      expect(readLessonSpot('repay', 'GCrypto', 2)).toEqual({ app: 'GCrypto', cards: 1, question: null });
      saveLessonSpot('repay', { app: 'GCrypto', cards: 9, question: 2 });
      expect(readLessonSpot('repay', 'GCrypto', 2)).toBeNull();
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 7 });
      expect(readLessonSpot('repay', 'GCrypto', 2)?.question).toBeNull();
   });
   it('is forgotten once the lesson is finished, so the next repayment starts at card 1', async () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 2 });
      await open();
      await tap('$USDCBASE');
      await wait(1200);
      const input = box.querySelector('input')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Base');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      // it moves on by itself, straight to the picture of the app they already chose
      await wait(1000);
      expect(box.querySelector('input')).toBeNull();
      expect(box.textContent).toContain('Change app');
      await tap('Read this first…');
      expect(done).toBe(0);
      await wait(2600);
      await tap('Continue');
      expect(done).toBe(1);
      await reload();
      expect(question()).toBeNull();
      expect(readLessonSpot('repay', 'GCrypto', 2)?.cards).toBe(0);
   });
});

describe('typing "Base"', () => {
   const input = () => box.querySelector('input');
   const type = (v: string) =>
      act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), v);
         input()!.dispatchEvent(new Event('input', { bubbles: true }));
      });
   const atTyping = async () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 2 });
      await open();
      await tap('$USDCBASE');
      await wait(1200);
   };
   it('another word never moves on, and stuck people see what to type', async () => {
      await atTyping();
      expect(box.textContent).not.toContain('4 letters');
      await type('Polygon');
      await wait(20000);
      expect(input()).not.toBeNull();
      expect(box.textContent).toContain('Type these 4 letters');
      expect(box.querySelectorAll('.bl-main')).toHaveLength(0);
   });
   it('works without a phone keyboard: they still spell it themselves', async () => {
      await atTyping();
      await wait(6100);
      for (const k of ['B', 'O', '⌫', 'A', 'S']) await tap(k);
      await wait(3000);
      expect(input()?.value).toBe('Bas');
      await tap('E');
      await wait(1000);
      expect(input()).toBeNull();
      expect(done).toBe(0);
   });
});

// Dec 2026: a borrower with a loan due that day sat on question 1 three times. The only big button was a grey "Continue".
describe('the way forward is always the big button', () => {
   const big = () => [...box.querySelectorAll<HTMLButtonElement>('.bl-main')];
   it('while reading it is Next, then Start the check, and it still waits until the card is read', async () => {
      await open();
      // not grey while they read: it says what it is waiting for, and tapping it early does nothing
      const held = ['Read this first…', 'true'];
      const state = () => big().map((b) => [b.textContent, b.getAttribute('aria-disabled')]);
      expect(state()).toEqual([held]);
      await tap('Read this first…');
      expect(state()).toEqual([held]);
      await wait(2600);
      expect(state()).toEqual([['Next', 'false']]);
      await tap('Next');
      expect(state()).toEqual([held]);
      await tap('Read this first…');
      expect(question()).toBeNull();
      await wait(2600);
      expect(state()).toEqual([['Start the check', 'false']]);
   });
   it('no app known yet (replay): no button that looks stuck, only the two apps to pick from', async () => {
      box = document.createElement('div');
      root = createRoot(box);
      await act(async () => root!.render(h(BaseLesson, { app: null, rec: rec(), onDone: () => void done++ })));
      await wait(3000);
      expect(big()).toEqual([]);
      await act(async () => box.querySelector<HTMLButtonElement>('.bl-apps button')!.click());
      await wait(10);
      expect(big()).toHaveLength(1);
   });
   it('keeps the keyboard focus when the hold ends', async () => {
      await open();
      document.body.appendChild(box);
      big()[0].focus();
      await wait(2600);
      expect(document.activeElement).toBe(big()[0]);
      box.remove();
   });
   it('a question shows no grey button, says to tap an answer, and still needs the right one', async () => {
      await open();
      await readAll();
      expect(big()).toEqual([]);
      expect([...box.querySelectorAll('button')].filter((b) => b.disabled)).toEqual([]);
      expect(box.textContent).toContain('Tap one to answer');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-id="Polygon"]')!.click());
      await wait(3000);
      expect(question()).toBe('1');
      expect(box.textContent).not.toContain('Tap one to answer');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-id="Base"]')!.click());
      await wait(3000);
      expect(question()).toBe('2');
      expect(done).toBe(0);
   });
});
