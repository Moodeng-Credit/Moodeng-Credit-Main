// "Read this once": where they are when the phone drops the page, and that the same attempt still ends as finished (2027-01-02).
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { baseLessonsText, lastLeftText } from '@/app/admin/user/BaseLessonsRow';
import { onPageLeft } from '@/lib/keepaliveRpc';
import BaseLesson from '@/views/baseLessons/BaseLesson';
import type { BaseEventPayload } from '@/views/baseLessons/events';
import { readLessonSpot, saveLessonSpot } from '@/views/baseLessons/lessonSpot';
import { createRecorder } from '@/views/baseLessons/recorder';

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/views/baseLessons/sound', async (original) => ({ ...(await original<object>()), pop: () => {}, buzz: () => {} }));

const ID = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
let sent: BaseEventPayload[] = [];
let left: BaseEventPayload[] = [];
let root: Root | null = null;
let box: HTMLElement;
const show = (hidden: boolean) => {
   Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
   document.dispatchEvent(new Event('visibilitychange'));
};
const recorder = (answer: string | null = ID) =>
   createRecorder({
      kind: 'lesson',
      where: 'repay',
      app: 'GCrypto',
      lang: 'en',
      resume: readLessonSpot('repay', 'GCrypto', 2)?.attempt,
      send: async (p) => (sent.push(p), answer),
      sendLeaving: async (p) => (left.push(p), answer)
   });
type Rec = ReturnType<typeof recorder>;
const open = async (rec: Rec = recorder()) => {
   box = document.createElement('div');
   root = createRoot(box);
   await act(async () => root!.render(h(BaseLesson, { app: 'GCrypto', where: 'repay', rec, onDone: () => rec.finish() })));
   await act(async () => rec.start());
   return rec;
};
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const tap = (label: string) =>
   act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click());
/** The phone throws the page away: nothing of it runs any more, no unmount either. */
const drop = async () => {
   await act(async () => show(true));
   window.dispatchEvent(new Event('pagehide'));
   const n = left.length;
   await act(async () => root!.unmount());
   left.length = n;
   Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
};

beforeEach(() => {
   (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   Element.prototype.scrollTo = () => {};
   vi.useFakeTimers();
   window.localStorage.clear();
   sent = [];
   left = [];
});
afterEach(async () => {
   await act(async () => root?.unmount());
   root = null;
   show(false);
   vi.useRealTimers();
});

describe('the page is hidden in the middle', () => {
   it('one report, with the cards read and no question yet', async () => {
      await open();
      await wait(2600);
      await act(async () => show(true));
      window.dispatchEvent(new Event('pagehide'));
      expect(left).toHaveLength(1);
      expect(left[0]).toMatchObject({ action: 'abandon', attempt_id: ID, kind: 'lesson', where: 'repay', left_card: 1, left_question: null });
   });
   it('once per hide, and a flicker within 2 seconds is not another one', async () => {
      await open();
      await act(async () => show(true));
      await act(async () => show(false));
      await wait(500);
      await act(async () => show(true));
      expect(left).toHaveLength(1);
      await act(async () => show(false));
      await wait(2100);
      await act(async () => show(true));
      expect(left).toHaveLength(2);
   });
   it('on a question: which one, with the answers and wrong picks so far', async () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 2, question: 1 });
      await open();
      await tap('No, wrong network');
      await act(async () => show(true));
      expect(left[0]).toMatchObject({ left_card: 2, left_question: 1, answers: [{ q: 2, pick: 'wrong', ok: false }] });
      expect(left[0].wrong).toHaveLength(1);
   });
   it('back on the page and finished: the finish still goes out, for the same attempt', async () => {
      const rec = await open();
      await act(async () => show(true));
      await act(async () => show(false));
      await act(async () => rec.finish());
      expect(sent.map((p) => p.action)).toEqual(['start', 'finish']);
      expect(sent[1].attempt_id).toBe(ID);
      expect(sent[1].left_card).toBeUndefined();
      await wait(3000);
      await act(async () => show(true));
      expect(left).toHaveLength(1);
   });
   it('the phone dropped the page: the same attempt goes on with what was counted, no second start', async () => {
      await open();
      await wait(2600);
      await tap('Next');
      await drop();
      expect(left).toHaveLength(1);
      const rec = await open();
      expect(sent.map((p) => p.action)).toEqual(['start']);
      await act(async () => rec.finish());
      expect(sent[1]).toMatchObject({ action: 'finish', attempt_id: ID, panels: [{ i: 0 }] });
      expect(sent[1].seconds).toBeGreaterThanOrEqual(2.6);
   });
   it('leaving the page inside the app counts too', async () => {
      await open();
      await act(async () => root!.unmount());
      expect(left).toHaveLength(1);
   });
});

describe('the recorder', () => {
   it('the start has not been answered yet: the report waits for it, and the finish comes after both', async () => {
      const order: string[] = [];
      let answer: (v: string) => void = () => {};
      const rec = createRecorder({
         kind: 'lesson',
         where: 'repay',
         app: null,
         lang: 'en',
         send: (p) => (order.push(`${p.action} ${p.attempt_id ?? '-'}`), p.action === 'start' ? new Promise((r) => (answer = r)) : Promise.resolve(ID)),
         sendLeaving: async (p) => (order.push(`${p.action} ${p.attempt_id ?? '-'}`), ID)
      });
      rec.start();
      expect(rec.leave({ card: 0, question: null })).toBe(true);
      rec.finish();
      answer(ID);
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(order).toEqual(['start -', `abandon ${ID}`, `finish ${ID}`]);
      expect(rec.leave({ card: 0, question: null })).toBe(false);
   });
   it('a remembered attempt of another account: the finish is sent once more on its own', async () => {
      const out: BaseEventPayload[] = [];
      const rec = createRecorder({
         kind: 'lesson',
         where: 'repay',
         app: null,
         lang: 'en',
         resume: { id: ID, seconds: 5, log: { wrong: [], answers: [], panels: [], checkTries: 1, readAgain: 0, tapVersion: false } },
         send: async (p) => (out.push(p), p.attempt_id ? null : 'x')
      });
      rec.start();
      rec.finish();
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(out.map((p) => [p.action, p.attempt_id])).toEqual([
         ['finish', ID],
         ['finish', undefined]
      ]);
   });
   it('an odd saved attempt is ignored, the spot is kept', () => {
      saveLessonSpot('repay', { app: 'GCrypto', cards: 1, question: null, attempt: { id: 5 } as never });
      expect(readLessonSpot('repay', 'GCrypto', 2)).toEqual({ app: 'GCrypto', cards: 1, question: null });
   });
});

it('onPageLeft: the way out of the screen after a hide is not a second report', () => {
   let n = 0;
   const stop = onPageLeft(() => n++);
   show(true);
   stop(true);
   show(false);
   show(true);
   expect(n).toBe(1);
});

describe('what the team reads', () => {
   it('the card or the question, in plain words', () => {
      expect(lastLeftText({ card: 1, question: null, app: 'PDAX' })).toBe('Last left at card 2 of 3');
      expect(lastLeftText({ card: 2, question: null, app: 'GCrypto' })).toBe('Last left at card 2 of 2');
      expect(lastLeftText({ card: 3, question: 1, app: 'PDAX' })).toBe('Last left at question 2 of 3');
      expect(lastLeftText(null)).toBeNull();
   });
   it('a lesson that was left is never called skipped', () => {
      const text = baseLessonsText({ attempts: 2, abandoned: { lesson: 1, basket: 1 }, last_left: { card: 0, question: null, app: 'GCrypto' } });
      expect(text).toContain('skipped: basket ×1');
      expect(text).toContain('left a lesson, game or reminder mid-way ×1 · Last left at card 1 of 2');
   });
});
