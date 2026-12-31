// A cheap phone on a weak line (2026-12-31): what can be a rule. A call that never comes back is given up and what they typed stays;
// "Add a note" is on the tick's line and can never lie over it; one word is never cut at "I-"; the greens and purples are readable.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PaperQuestionBox } from '@/components/PaperQuestionBox';

import { uploadIncomeDocuments } from '@/app/documents/incomeDocUpload';
import { inTime, LIST_LIMIT_MS, SAVE_LIMIT_MS, SUBMIT_LIMIT_MS } from '@/lib/inTime';
import { answerQuestion } from '@/lib/paperQuestions';
import { answerPaperQuestion, fetchMyPapers, sayPaidInCash } from '@/lib/papersApi';
import { keepDates, PAPERS_COPY } from '@/lib/papersStep';
import { sampleQuestions } from '@/views/dashboard-v2/paperQuestionStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';

/** A line that is dead but not cut: no call ever comes back. */
const line = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: () => new Promise(() => undefined),
      auth: { getUser: () => (line.signedIn ? Promise.resolve({ data: { user: { id: 'u1' } } }) : new Promise(() => undefined)) },
      storage: { from: () => ({ upload: async () => ({ error: null }) }) }
   })
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('a line that never answers', () => {
   beforeEach(() => void vi.useFakeTimers());
   afterEach(() => {
      vi.useRealTimers();
      line.signedIn = true;
   });
   const after = async <T>(ms: number, call: Promise<T>) => {
      let answer: T | 'still waiting' = 'still waiting';
      void call.then((a) => (answer = a));
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(answer).toBe('still waiting');
      await vi.advanceTimersByTimeAsync(2);
      return answer;
   };
   it('an answer, a skip, "paid in cash": not saved, so they can try again', async () => {
      expect(await after(SAVE_LIMIT_MS, answerPaperQuestion('d', 'n1', 'My parent'))).toBe(false);
      expect(await after(SAVE_LIMIT_MS, answerQuestion({ doc: 'd', paper: null }, 'n1', 'My parent'))).toBe(false);
      expect(await after(SAVE_LIMIT_MS, answerQuestion({ doc: 'd', paper: null, link: 'token' }, 'n1', 'My parent'))).toBe(false);
      expect(await after(SAVE_LIMIT_MS, sayPaidInCash())).toBe(false);
   });
   it('the list: no answer, later than a save', async () => expect(await after(LIST_LIMIT_MS, fetchMyPapers('food', 20))).toBeNull());
   it('papers that went up, and no word back: failed, never "sent"', async () => {
      const file = () => new File(['x'], 'a.png', { type: 'image/png' });
      expect(await after(SUBMIT_LIMIT_MS, uploadIncomeDocuments([file()], { paper: 'papers_history' }))).toEqual({
         ok: false,
         error: 'failed'
      });
      expect(await after(SUBMIT_LIMIT_MS, uploadIncomeDocuments([file()]))).toEqual({ ok: false, error: 'failed' });
      line.signedIn = false;
      expect(await after(SAVE_LIMIT_MS, uploadIncomeDocuments([file()]))).toEqual({ ok: false, error: 'failed' });
   });
   it('an answer in time goes through, and its clock stops', async () => {
      expect(await inTime(Promise.resolve(3), 1000)).toBe(3);
      expect(vi.getTimerCount()).toBe(0);
   });
});

it('a line of Filipino never ends on "I-"; a dash between two dates or words stays as it is', () => {
   expect(keepDates('Bago mo i-send. Mag-add ng note')).toBe('Bago mo i-\u2060send. Mag-\u2060add ng note');
   for (const text of ['Araw-araw', '1–15 at 16–30', 'Multi-Purpose', 'e-mail']) expect(keepDates(text)).toBe(text);
});

describe('on the page', () => {
   let host: HTMLDivElement;
   let root: Root;
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
   beforeEach(() => {
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   const step = (query: string) => act(async () => root.render(h(MemoryRouter, { initialEntries: [`/x?${query}`] }, h(PapersStepPreview))));
   const ask = (names: string, onAnswer = async () => true) => {
      const open = sampleQuestions(names, 'en');
      return act(async () =>
         root.render(
            h(PaperQuestionBox, {
               ask: { doc: 'd', total: open.length, open },
               copy: PAPERS_COPY.en,
               language: 'en',
               place: 't',
               silent: true,
               onAnswer
            })
         )
      );
   };

   it('"Add a note" shares the tick’s line and wraps under it; tapped, the box opens with the keyboard', async () => {
      await step('state=done');
      const link = at('paper-add-note-papers_history')!;
      expect(link.parentElement?.className).toContain('flex-wrap');
      expect(link.parentElement?.textContent).toContain('We have this');
      await act(async () => link.click());
      expect(document.activeElement?.tagName).toBe('TEXTAREA');
      expect(at('paper-add-note-papers_history')).toBeNull();
   });
   it('no signal: it says so, their number stays, and the next try works', async () => {
      const onAnswer = vi.fn(async () => false);
      await ask('pay', onAnswer);
      const box = at('paper-amount-low') as HTMLInputElement;
      const enter = () => act(async () => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
      await enter();
      expect(onAnswer).not.toHaveBeenCalled();
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, '9300');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      // The keyboard's own key: "Send answer" may be under it.
      await enter();
      expect(host.querySelector('[role=alert]')?.textContent).toBe('That didn’t send. Try again.');
      expect(box.value).toBe('9,300');
      onAnswer.mockResolvedValue(true);
      await enter();
      expect(onAnswer).toHaveBeenCalledTimes(2);
      expect(host.querySelector('[role=alert]')).toBeNull();
   });
   it('several loans: the keyboard’s key goes to the next box, and with all of them filled it sends', async () => {
      const onAnswer = vi.fn(async (_id: string, _said: string | File) => true);
      const [q] = sampleQuestions('loans', 'en');
      await act(async () =>
         root.render(
            h(PaperQuestionBox, {
               ask: { doc: 'd', total: 1, open: [q] },
               copy: PAPERS_COPY.en,
               language: 'en',
               place: 't',
               silent: true,
               onAnswer
            })
         )
      );
      const boxes = [...host.querySelectorAll('input')];
      expect(boxes).toHaveLength(3);
      for (const [i, box] of boxes.entries()) {
         box.focus();
         await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, String(1000 + i));
            box.dispatchEvent(new Event('input', { bubbles: true }));
         });
         expect(box.getAttribute('enterkeyhint')).toBe(i < 2 ? 'next' : 'send');
         await act(async () => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
         if (i < 2) expect(document.activeElement).toBe(boxes[i + 1]);
      }
      expect(onAnswer).toHaveBeenCalledTimes(1);
      expect(onAnswer.mock.calls[0][1]).toContain('1,002');
   });
   it('a screen reader: what we saw is read with the question, the answers are one group with its name, in the order on the screen', async () => {
      await ask('name');
      const title = host.querySelector('h3')!;
      expect(document.getElementById(title.getAttribute('aria-describedby')!)?.textContent).toContain('JUAN DELA CRUZ');
      const group = host.querySelector('[role=group]')!;
      expect(group.getAttribute('aria-label')).toBe('Whose name is it?');
      expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
         'It’s mine',
         'Husband or wife',
         'My parent',
         'My employer',
         'Someone else'
      ]);
   });
});

describe('readable: 4.5 to 1 or more', () => {
   const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
         .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
         .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
   };
   const ratio = (a: string, b: string) => {
      const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
   };
   it.each([
      ['"We have this"', '#22693a', '#f4fcf6'],
      ['"We have this", dark', '#7ee2a0', '#10241a'],
      ['"Add photo or PDF", "Reading…", dark', '#b4a6ff', '#1b1525'],
      ['"That didn’t send"', '#c0392b', '#ffffff'],
      ['"That didn’t send", dark', '#ff9b8f', '#1b1525'],
      ['an answer to tap', '#4b36d6', '#ffffff'],
      ['an answer to tap, dark', '#b4a6ff', '#171024']
   ])('%s', (_what, text, behind) => expect(ratio(text, behind)).toBeGreaterThanOrEqual(4.5));
});
