// moodeng.app/proof/<token> after Send: our AI's questions about what they sent, answered right there without a sign-in
// (George, 2026-12-17: "Yes, add both"), and the same ones on the home screen. Made-up people only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PaperQuestionsCard from '@/components/PaperQuestionsCard';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const TOKEN = 'tok-aaaaaaaaaaaaaaaaaaaaaaaa';
const supa = vi.hoisted(() => ({
   stage: 'submitted',
   link: {} as Record<string, unknown>,
   questions: null as unknown,
   home: null as unknown,
   left: 1 as number | null,
   uploadFails: false,
   addFails: false,
   uploads: [] as string[],
   calls: [] as Array<[string, Record<string, unknown>]>
}));
const seen = vi.hoisted(() => [] as Array<[string, Record<string, unknown>]>);
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => seen.push([e, p]) } }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args: Record<string, unknown>) => {
         supa.calls.push([fn, args]);
         if (fn === 'get_proof_request')
            return {
               data: {
                  first_name: 'Ana',
                  message: null,
                  stage: supa.stage,
                  ask_again: null,
                  answers: {},
                  file_counts: { visa: 1 },
                  items: [{ id: 'visa', kind: 'proof', label: 'Your visa', hint: null }],
                  ...supa.link
               },
               error: null
            };
         if (fn === 'proof_link_questions') return { data: supa.questions, error: null };
         if (fn === 'add_more_proof') return { data: null, error: supa.addFails ? { message: 'link closed' } : null };
         if (fn === 'my_paper_questions') return { data: supa.home, error: null };
         if (fn === 'answer_proof_question')
            return supa.left === null ? { data: null, error: { message: 'x' } } : { data: supa.left, error: null };
         return { data: null, error: null };
      },
      storage: {
         from: () => ({
            upload: async (path: string) => {
               supa.uploads.push(path);
               return { error: supa.uploadFails ? { message: 'x' } : null };
            }
         })
      }
   })
}));
vi.mock('@/lib/infoNeeded', async (original) => ({
   ...(await original<object>()),
   fetchLockedLink: () => Promise.resolve({ locked: null, checking: false })
}));
vi.mock('@/components/InfoNeeded', () => ({
   LockedPdfBox: () => null,
   PdfOpenedLine: () => null,
   useInfoNeeded: () => ({ info: null, user: null, refresh: () => undefined, pdfOpened: false, onOpened: () => undefined })
}));
const { default: ProofRequestPage } = await import('@/app/proof/page');

const ASK = {
   doc: 'r1',
   total: 2,
   open: [
      { id: 'q1', q: 'Can you send the first payslip too?', kind: 'file' },
      { id: 'q2', q: 'Who is Maria Cruz?', kind: 'text' }
   ]
};
let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
   Object.assign(supa, {
      stage: 'submitted',
      link: {},
      questions: { ask: ASK, reading: false },
      home: null,
      left: 1,
      uploadFails: false,
      addFails: false,
      uploads: [],
      calls: []
   });
   seen.length = 0;
   el = document.createElement('div');
   document.body.append(el);
   root = createRoot(el);
});
afterEach(() => {
   act(() => root.unmount());
   el.remove();
   vi.useRealTimers();
});
const open = () =>
   act(async () =>
      root.render(
         h(
            MemoryRouter,
            { initialEntries: [`/proof/${TOKEN}`] },
            h(Routes, null, h(Route, { path: '/proof/:token', element: h(ProofRequestPage) }))
         )
      )
   );
const tap = (label: string) => act(async () => [...el.querySelectorAll('button')].find((b) => b.textContent === label)!.click());
const type = (text: string) => {
   const box = el.querySelector('textarea')!;
   act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const pick = async (files: File[], box = 'proof-question-files') => {
   const input = el.querySelector(`[data-testid=${box}]`) as HTMLInputElement;
   Object.defineProperty(input, 'files', { value: files, configurable: true });
   await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
   });
};
const answers = () => supa.calls.filter(([fn]) => fn === 'answer_proof_question').map(([, a]) => a);

describe('the link page after Send', () => {
   it('asks both, files then words, then says the answer is with the team', async () => {
      await open();
      expect(el.textContent).toContain('A few questions about what you sent');
      expect(el.textContent).toContain('Can you send the first payslip too?');
      expect(el.textContent).not.toContain('You don’t need to do anything else');
      await pick([new File(['x'], 'slip 1.jpg', { type: 'image/jpeg' })]);
      expect(supa.uploads[0]).toMatch(new RegExp(`^${TOKEN}/answers/.+-slip_1\\.jpg$`));
      expect(answers()[0]).toMatchObject({
         p_token: TOKEN,
         p_question: 'q1',
         p_answer: null,
         p_files: [{ path: supa.uploads[0], mime: 'image/jpeg' }]
      });
      expect(el.textContent).toContain('Who is Maria Cruz?');
      supa.left = 0;
      type('My mother');
      await tap('Send answer');
      expect(answers()[1]).toMatchObject({ p_question: 'q2', p_answer: 'My mother', p_files: null });
      expect(el.querySelector('[data-testid=proof-questions]')).toBeNull();
      expect(el.textContent).toContain('Your answer is with the team');
   });
   it('can’t send a file: words are fine too', async () => {
      await open();
      type('I lost it');
      await tap('Send answer');
      expect(answers()[0]).toMatchObject({ p_question: 'q1', p_answer: 'I lost it' });
   });
   it('a file that did not go, or the wrong kind: says so, and the question stays', async () => {
      supa.uploadFails = true;
      await open();
      await pick([new File(['x'], 'a.jpg', { type: 'image/jpeg' })]);
      // Tried once more by itself, a second later.
      await act(async () => void (await new Promise((r) => setTimeout(r, 1600))));
      expect(el.textContent).toContain('That didn’t send');
      await pick([new File(['x'], 'a.mov', { type: 'video/quicktime' })]);
      expect(answers()).toEqual([]);
      expect(el.textContent).toContain('Can you send the first payslip too?');
   });
   it('while our AI reads it: asks them to stay, keeps looking, and stops when it is done', async () => {
      vi.useFakeTimers();
      supa.questions = { ask: null, reading: true };
      await open();
      expect(el.textContent).toContain('We’re reading it now');
      supa.questions = { ask: ASK, reading: false };
      await act(async () => void (await vi.advanceTimersByTimeAsync(8100)));
      expect(el.textContent).toContain('Can you send the first payslip too?');
      const looked = supa.calls.filter(([fn]) => fn === 'proof_link_questions').length;
      await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
      expect(supa.calls.filter(([fn]) => fn === 'proof_link_questions').length).toBe(looked);
   });
   it('nothing to ask, or an older database: today’s words', async () => {
      supa.questions = null;
      await open();
      expect(el.textContent).toContain('You don’t need to do anything else');
   });
   it('not sent yet, or checked by the team: not asked', async () => {
      for (const stage of ['open', 'done']) {
         supa.stage = stage;
         await open();
         expect(el.querySelector('[data-testid=proof-questions]')).toBeNull();
         await act(async () => root.unmount());
         root = createRoot(el);
      }
      expect(supa.calls.some(([fn]) => fn === 'proof_link_questions')).toBe(false);
   });
});

// 2026-12-26: "submit it to the same link", and the link they had sent had no button any more.
describe('one more paper on a link that was sent', () => {
   const more = () => el.querySelector('[data-testid=proof-more]');
   const added = () => supa.calls.filter(([fn]) => fn === 'add_more_proof').map(([, a]) => a);
   const pdf = () => new File(['x'], 'GCash Nov.pdf', { type: 'application/pdf' });
   it('closed until they tap it, and "Close" closes it: a send never looks like we ask again', async () => {
      supa.questions = { ask: null, reading: false, can_add: true };
      await open();
      expect(more()).toBeNull();
      expect(el.querySelector('input[type=file]')).toBeNull();
      expect(el.textContent).not.toContain('Add photo or PDF');
      await tap('Add another paper');
      expect(more()?.textContent).toContain('Only if the team asked you for one more.');
      expect(el.querySelector('[data-testid=proof-more-visa]')).not.toBeNull();
      expect(seen.filter(([e]) => e === 'proof_link_more_opened')).toEqual([
         ['proof_link_more_opened', { place: 'proof_link', items: ['visa'] }]
      ]);
      await tap('Close');
      expect(more()).toBeNull();
   });
   it('takes the file for what was asked, then waits for the read like after Send', async () => {
      supa.questions = { ask: null, reading: false, can_add: true };
      await open();
      expect(el.textContent).not.toContain('Added ✓');
      await tap('Add another paper');
      supa.questions = { ask: null, reading: true, can_add: true };
      supa.link = { file_counts: { visa: 2 } };
      await pick([pdf()], 'proof-more-visa');
      expect(supa.uploads[0]).toMatch(new RegExp(`^${TOKEN}/more/.+-GCash_Nov\\.pdf$`));
      expect(added()).toMatchObject([{ p_token: TOKEN, p_item: 'visa', p_files: [{ path: supa.uploads[0], mime: 'application/pdf' }] }]);
      expect(el.textContent).toContain('We’re reading it now');
      expect(more()).toBeNull();
      expect(el.textContent).toContain('Added ✓');
      expect(got()).toContain('2 files');
      // Read, nothing to ask: the way to add one more is back, closed.
      supa.questions = { ask: null, reading: false, can_add: true };
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(el.querySelector('[data-testid=proof-more-open]')).not.toBeNull();
      expect(more()).toBeNull();
   });
   it('did not go: says so, and the button stays', async () => {
      supa.questions = { ask: null, reading: false, can_add: true };
      supa.addFails = true;
      await open();
      await tap('Add another paper');
      await pick([pdf()], 'proof-more-visa');
      expect(more()?.textContent).toContain('That didn’t send');
      expect(more()?.textContent).toContain('Add photo or PDF');
   });
   it('not there when the server does not take more, or our AI has a question open', async () => {
      for (const questions of [
         { ask: null, reading: false },
         { ask: ASK, reading: false, can_add: true }
      ]) {
         supa.questions = questions;
         await open();
         expect(more()).toBeNull();
         expect(el.querySelector('[data-testid=proof-more-open]')).toBeNull();
         await act(async () => root.unmount());
         root = createRoot(el);
      }
   });
});

const got = () => el.querySelector('[data-testid=proof-got]')?.textContent ?? '';
const title = () => el.querySelector('h1')?.textContent;
describe('what we got from you', () => {
   it('files, a written answer, "can’t get this", in the link’s order; nothing sent is left out', async () => {
      supa.questions = null;
      supa.link = {
         items: [
            { id: 'visa', kind: 'proof', label: 'Your visa' },
            { id: 'wallet', kind: 'proof', label: 'Sample history' },
            { id: 'q_company', kind: 'question', label: 'Which company?' },
            { id: 'bill', kind: 'proof', label: 'Sample bill' },
            { id: 'extra', kind: 'proof', label: 'Never sent' }
         ],
         file_counts: { visa: 1, wallet: 3 },
         answers: { q_company: { text: 'Sample Trading' }, bill: { text: 'My aunt has it', missing: true } }
      };
      await open();
      expect(title()).toBe('Sent ✓');
      expect([...el.querySelectorAll('[data-testid=proof-got] li')].map((li) => li.textContent)).toEqual([
         'Your visa1 file',
         'Sample history3 files',
         'Which company?Answered',
         'Sample billYou told us you can’t get this'
      ]);
      expect(got()).toContain('No need to send again.');
   });
   it('a question open: "One more thing", and never "no need to send"; its files are counted after', async () => {
      await open();
      expect(title()).toBe('One more thing');
      expect(got()).toContain('1 file');
      expect(got()).not.toContain('No need to send');
      supa.link = { file_counts: { visa: 2 } };
      await pick([new File(['x'], 'slip.jpg', { type: 'image/jpeg' })]);
      expect(got()).toContain('2 files');
   });
   it('checked by the team: "Sent ✓", but not on a link closed before anything was sent', async () => {
      supa.stage = 'done';
      await open();
      expect(title()).toBe('Sent ✓');
      await act(async () => root.unmount());
      root = createRoot(el);
      supa.link = { submitted_at: null };
      await open();
      expect(title()).toBe('Finish your application');
   });
   it('every new word has its translation', async () => {
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const text of [
            'Sent ✓',
            'What we got from you',
            '1 file',
            '7 files',
            'Answered',
            'You told us you can’t get this',
            'No need to send again.',
            'Add another paper',
            'Only if the team asked you for one more.',
            'Close',
            'Added ✓'
         ])
            expect(getTranslation(map, text), `${locale}: ${text}`).toBeTruthy();
      }
   });
});

it('home screen: answered with the link’s own call', async () => {
   supa.home = { ...ASK, sent_at: '2026-12-17T04:00:00Z', paper: null, link: TOKEN, total: 1, open: [ASK.open[1]] };
   supa.left = 0;
   await act(async () => root.render(h(PaperQuestionsCard, {})));
   expect(el.textContent).toContain('Who is Maria Cruz?');
   supa.home = null;
   type('My mother');
   await tap('Send answer');
   expect(answers()).toEqual([{ p_token: TOKEN, p_question: 'q2', p_answer: 'My mother', p_files: null }]);
});
