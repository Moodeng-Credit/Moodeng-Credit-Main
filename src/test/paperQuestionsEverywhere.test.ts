// The AI's questions wherever the paper was sent from: the home screen card, and the /send link page, which has no
// sign-in and may say only that there is a question (George, 2026-12-17). Made-up people only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PaperQuestionsCard from '@/components/PaperQuestionsCard';

import SendPage from '@/app/send/page';
import { parsePaperQuestions } from '@/lib/paperQuestions';
import { parseSendLink } from '@/lib/sendLink';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => ({ ask: null as unknown, left: 0 as number | null, calls: [] as Array<[string, unknown]> }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args: unknown) => {
         supa.calls.push([fn, args]);
         if (fn === 'my_paper_questions') return { data: supa.ask, error: null };
         return supa.left === null ? { data: null, error: { message: 'x' } } : { data: supa.left, error: null };
      }
   })
}));

const ASK = {
   doc: 'd1',
   sent_at: '2026-12-16T04:00:00Z',
   paper: null,
   total: 2,
   open: [
      { id: 'q1', q: 'Can you add the other payslip?', kind: 'file' },
      { id: 'q2', q: 'One client?', kind: 'text' }
   ]
};

let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
   supa.calls.length = 0;
   supa.ask = ASK;
   supa.left = 1;
   el = document.createElement('div');
   document.body.append(el);
   root = createRoot(el);
});
afterEach(() => {
   act(() => root.unmount());
   el.remove();
});
const type = (text: string) => {
   const box = el.querySelector('textarea')!;
   act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const send = () => act(async () => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Send answer')!.click());

describe('home screen card', () => {
   const show = () => act(async () => root.render(h(PaperQuestionsCard, {})));
   it('nothing asked, or an older database: nothing shows', async () => {
      supa.ask = null;
      await show();
      expect(el.textContent).toBe('');
      expect(parsePaperQuestions({ doc: 'd1', open: [] })).toBeNull();
   });
   it('asks one by one, saves each the /documents way, then says thanks', async () => {
      await show();
      expect(el.textContent).toContain('Your papers aren’t complete yet');
      expect(el.textContent).toContain('About the paper you sent Dec 16.');
      expect(el.textContent).toContain('Add files');
      type('I only have one');
      await send();
      expect(supa.calls).toContainEqual(['answer_my_income_doc_question', { p_doc: 'd1', p_qid: 'q1', p_answer: 'I only have one' }]);
      expect(el.textContent).toContain('One client?');
      supa.ask = null;
      type('Yes');
      await send();
      expect(el.textContent).toContain('Got it, thank you!');
   });
   it('a paper from the loan form closes with its own rule', async () => {
      supa.ask = { ...ASK, paper: 'papers_payslips' };
      await show();
      type('No');
      await send();
      expect(supa.calls.map((c) => c[0])).toContain('answer_my_paper_question');
   });
   it('not saved: the question stays', async () => {
      supa.left = null;
      await show();
      type('No');
      await send();
      expect(el.textContent).toContain('Can you add the other payslip?');
      expect(el.querySelector('[role="alert"]')).not.toBeNull();
   });
});

describe('/send link page (no sign-in)', () => {
   const link = (questions?: unknown) =>
      parseSendLink({ stage: 'open', folder: 'f', paper: null, last: { stage: 'got', files: 1, sent_at: '', questions, open: ASK.open } })!;
   it('keeps the number only, never the question', () => {
      expect(link(2).last).toEqual({ stage: 'got', files: 1, sent_at: '', questions: 2 });
      expect(link(0).last).toEqual({ stage: 'got', files: 1, sent_at: '' });
   });
   it('keeps why a paper was refused as a code only; an older server gives none', () => {
      const refused = (reason?: unknown) =>
         parseSendLink({ stage: 'open', folder: 'f', paper: null, last: { stage: 'unclear', files: 1, sent_at: '', reason } })!.last;
      expect(refused('not_financial')).toEqual({ stage: 'unclear', files: 1, sent_at: '', reason: 'not_financial' });
      for (const not of [undefined, null, 7, '', 'Juan Dela Cruz sent a loan app screen'])
         expect(refused(not)).toEqual({ stage: 'unclear', files: 1, sent_at: '' });
   });
   const page = (l: ReturnType<typeof link>) => act(() => root.render(h(MemoryRouter, null, h(SendPage, { preview: { link: l } }))));
   it('sends them to Moodeng to answer', () => {
      page(link(2));
      expect(el.textContent).toContain('answer 2 quick questions');
      expect(el.textContent).toContain('Open Moodeng');
   });
   it('nothing asked: it may still wait to be read, so we say when we write to them', () => {
      page(link());
      expect(el.textContent).toContain(
         'We read new papers a few times a day. If we need anything else, we will message you on Messenger. You can close this page.'
      );
      expect(el.textContent).not.toContain('Open Moodeng');
   });
});
