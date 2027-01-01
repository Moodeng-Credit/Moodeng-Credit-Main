// How each question about a paper is shown and answered (@/lib/paperQuestionCard), and that every answer moves something they can see:
// the next question, the bar of that paper, the pill's line. The questions are the server's own words, names and amounts made up.
import { act, createElement as h } from 'react';

import posthog from 'posthog-js';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PaperQuestionBox } from '@/components/PaperQuestionBox';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { amountAnswer, inOrder, itemsAnswer, itemWordsMax, questionCard, questionWords, typedPesos } from '@/lib/paperQuestionCard';
import { papersPill } from '@/lib/papersPill';
import {
   type Paper,
   type PaperAsk,
   PAPERS_COPY,
   type PapersLanguage,
   parsePaperAsk,
   type QuestionItem,
   SKIPPED_ANSWER
} from '@/lib/papersStep';
import { QUESTION_NAMES, sampleQuestions } from '@/views/dashboard-v2/paperQuestionStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';

const ask = (names: string, lang: PapersLanguage = 'en', total?: number): PaperAsk => {
   const open = sampleQuestions(names, lang);
   return { doc: 'made-up', total: total ?? open.length, open };
};
const card = (name: string, lang: PapersLanguage = 'en') => questionCard(ask(name, lang), lang)!;
const taps = (name: string) => {
   const c = card(name);
   return 'taps' in c ? c.taps.map((t) => t.say) : [];
};

describe('the way to answer fits the question', () => {
   it.each([
      ['edited', 'yes_no'],
      ['source', 'photo'],
      ['name', 'choice'],
      ['agree', 'choice'],
      ['account', 'choice'],
      ['pay', 'amount'],
      ['left', 'amount'],
      ['helper', 'amount'],
      ['numbers', 'words'],
      ['deduction', 'words'],
      ['long', 'words'],
      ['loan', 'items'],
      ['loans', 'items'],
      ['deductions', 'items'],
      ['six', 'items'],
      ['other', 'words'],
      ['file', 'words']
   ])('%s: %s', (name, way) => {
      for (const lang of ['en', 'fil'] as const) expect(card(name, lang).way).toBe(way);
   });
   it('every sample is covered above', () => expect(QUESTION_NAMES).toHaveLength(17));
   it('the same thing asked in a later round is answered the same way; the AI’s own question is words, whatever it says', () => {
      const [q] = sampleQuestions('pay', 'en');
      expect(questionCard({ doc: 'd', total: 1, open: [{ ...q, id: 'r2_d_pay_amount' }] }, 'en')).toMatchObject({
         way: 'amount',
         about: 'd_pay_amount'
      });
      expect(questionCard({ doc: 'd', total: 1, open: [{ ...q, id: 'q1' }] }, 'en')?.way).toBe('words');
   });
   it('what is sent back is plain words', () => {
      expect(taps('edited')).toEqual(['Yes', 'No']);
      expect(taps('name')).toEqual(['It’s mine', 'Husband or wife', 'My parent', 'My employer']);
      expect(taps('account')).toContain('GCash');
   });
   it('Bahasa has its own answers, and no peso questions', () => {
      expect(questionCard(ask('edited'), 'id')).toMatchObject({
         way: 'yes_no',
         title: 'Apakah foto ini kamu ubah di aplikasi, seperti Remini?'
      });
      expect(questionCard(ask('pay'), 'id')?.way).toBe('words');
   });
});

describe('the title is the question', () => {
   it('what we saw goes before it, no word changes', () => {
      expect(card('numbers')).toMatchObject({
         title: 'Why are they different?',
         fact: 'On your payslip for Dec 1–15, your pay minus the deductions is ₱8,100, but the take-home pay says ₱9,300.'
      });
      expect(card('deduction')).toMatchObject({
         title: 'What is it for?',
         fact: 'Your payslip shows ₱1,200 taken for “Coop”.'
      });
      expect(card('name', 'fil').fact).toBe('JUAN DELA CRUZ ang pangalan sa papel na ito, hindi ang pangalan sa ID mo.');
   });
   it('a name with a full stop in it stays whole', () => {
      const q = 'This paper has the name JUAN CRUZ JR. SANTOS, not the name on your ID. Whose name is it?';
      expect(questionWords(q)).toEqual({
         fact: 'This paper has the name JUAN CRUZ JR. SANTOS, not the name on your ID.',
         title: 'Whose name is it?',
         help: null
      });
   });
   it('no question mark: all of it', () =>
      expect(questionWords('Tell us who paid.')).toEqual({ fact: null, title: 'Tell us who paid.', help: null }));
   it('"type “only me”" goes where a button says it', () => {
      for (const lang of ['en', 'fil'] as const) expect(card('other', lang).help).not.toMatch(/type/);
      expect(card('pay').help).toBeNull();
      expect(card('other').help).toBe('Tell us where it comes from and about how much a month.');
   });
   it('the two fixed ones are short; in the other languages the server’s words stay', () => {
      expect(card('source').title).toBe('Where did you get this payslip?');
      expect(questionCard(ask('edited'), 'en', false)?.title).toContain('Did you edit or enhance this photo');
   });
});

describe('order, count and skip', () => {
   it('the ones that need an answer first, the others last', () => {
      expect(inOrder(sampleQuestions('edited+source+pay+name', 'en')).map((q) => q.id)).toEqual(['d_pay_amount', 'n1', 'p1', 'p2']);
   });
   it('"2 of 3" after one answer', () => {
      expect(questionCard(ask('pay+edited', 'en', 3), 'en')).toMatchObject({ n: 2, of: 3, skip: false });
      expect(card('edited')).toMatchObject({ n: 1, of: 1, skip: true });
   });
   it('a payslip question can be left on every screen, also where the server does not say so', () => {
      const [q] = sampleQuestions('edited', 'en');
      expect(questionCard({ doc: 'd', total: 1, open: [{ id: q.id, q: q.q, kind: q.kind }] }, 'en')?.skip).toBe(true);
   });
});

describe('amounts', () => {
   const way = (name: string) => card(name) as Extract<ReturnType<typeof card>, { way: 'amount' }>;
   it('only pesos can be typed', () => {
      expect(['9300', '₱9,300', '9300.50', '0012', 'abc', '123456789012'].map(typedPesos)).toEqual([
         '9,300',
         '9,300',
         '9,300',
         '12',
         '',
         '12,345,678'
      ]);
   });
   it('one number, or the lowest and the highest in any order', () => {
      expect(amountAnswer(way('pay'), {}, null, 'en')).toBeNull();
      expect(amountAnswer(way('pay'), { high: '9,300' }, null, 'en')).toBeNull();
      expect(amountAnswer(way('pay'), { low: '9,300' }, null, 'en')).toBe('₱9,300 each payday');
      expect(amountAnswer(way('pay'), { low: '9,300', high: '8,100' }, null, 'en')).toBe('₱8,100 to ₱9,300 each payday');
      expect(amountAnswer(way('pay'), { low: '8,100', high: '9,300' }, null, 'fil')).toBe('₱8,100 hanggang ₱9,300 kada payday');
      expect(amountAnswer(way('left'), { low: '4,500' }, null, 'en')).toBe('₱4,500 is left');
   });
   it('how much and how often: both', () => {
      expect(amountAnswer(way('helper'), { low: '9,300' }, null, 'en')).toBeNull();
      expect(amountAnswer(way('helper'), { low: '9,300' }, 'week', 'en')).toBe('₱9,300, weekly');
   });
});

describe('several loans or deductions in one question', () => {
   const items = (name: string) => (card(name) as { items: QuestionItem[] }).items;
   it('the list is not said twice: above the boxes only what it is about', () => {
      expect(card('loans')).toMatchObject({ fact: 'Your payslip shows money taken for 3 loans.', title: 'How much is left on each?' });
      expect(card('loans', 'fil').fact).toBe('May kaltas sa payslip mo para sa 3 utang.');
      expect(card('loan').fact).toBe('Your payslip shows ₱905 taken for “SSS Loan”.');
   });
   it('sent back in words, each with its printed name and amount; nothing goes while one is open', () => {
      const loans = items('loans');
      expect(itemsAnswer(loans, [{ left: '4,500' }, { paid: true }], 'en')).toBeNull();
      expect(itemsAnswer(loans, [{ left: '4,500' }, { paid: true }, { left: '900' }], 'en')).toBe(
         'Pag-IBIG MP Loan (₱1,200): ₱4,500 is left; SSS Loan (₱905): all paid; Coop Loan (₱462): ₱900 is left'
      );
      expect(itemsAnswer(items('loan'), [{ paid: true }], 'fil')).toBe('SSS Loan (₱905): bayad na lahat');
      const what = items('deductions');
      expect(itemsAnswer(what, [{ is: 'loan' }, { is: 'other', what: 'savings' }], 'en')).toBeNull();
      expect(
         itemsAnswer(
            what,
            [
               { is: 'loan', left: '4,500' },
               { is: 'other', what: ' ' }
            ],
            'en'
         )
      ).toBeNull();
      expect(
         itemsAnswer(
            what,
            [
               { is: 'loan', left: '4,500' },
               { is: 'other', what: 'My savings' }
            ],
            'en'
         )
      ).toBe('SUNNYBANK (₱1,440): a loan, ₱4,500 is left; Coop (₱600): My savings');
   });
   it('six long ones still fit in one answer', () => {
      const long = Array.from({ length: 6 }, () => ({ label: 'x'.repeat(36), amount: 12_345, want: 'what' as const }));
      const said = itemsAnswer(long, Array(6).fill({ is: 'other', what: 'y'.repeat(itemWordsMax(6)) }), 'en')!;
      const owed = itemsAnswer(long, Array(6).fill({ is: 'loan', left: '99,999' }), 'fil')!;
      expect(Math.max(said.length, owed.length)).toBeLessThanOrEqual(500);
   });
   it('a list we can not read whole is no list: words, as before', () => {
      const q = (raw: unknown) => parsePaperAsk({ doc: 'd', total: 1, open: [{ id: 'd_debts_payslip', q: 'How much?', items: raw }] })!;
      const good = { label: 'A', amount: 5, want: 'left' };
      expect(questionCard(q([good]), 'en')?.way).toBe('items');
      for (const bad of [
         undefined,
         [],
         'x',
         [good, { ...good, want: 'why' }],
         [{ ...good, amount: '5' }],
         [{ ...good, label: ' ' }],
         Array(7).fill(good)
      ])
         expect(questionCard(q(bad), 'en')?.way).toBe('words');
      // The other places that show a question have no pesos.
      expect(questionCard(q([good]), 'id')?.way).toBe('words');
   });
});

it('the new words are there in Indonesian, Thai and Vietnamese', async () => {
   for (const locale of ['id', 'th', 'vi'] as const) {
      const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
      const words = [
         'Skip',
         'Skip for now',
         'Answer in words',
         'All paid',
         'Nobody helps me',
         'Only me',
         'Daily',
         'Weekly',
         'Monthly',
         'Lowest',
         'Highest, if it changes',
         'A loan',
         'What is it for?',
         'How much is left?',
         'Who is it, and why this paper?',
         'No need to send it again. One question about it:',
         'No need to send it again. A few questions about it:',
         '1 of 2'
      ];
      for (const text of [...words, ...['edited', 'name', 'agree'].flatMap(taps), 'Someone else', 'Something else', 'Another one'])
         expect(getTranslation(map, text), `${locale}: ${text}`).toBeTruthy();
   }
});

describe('every answer moves something', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
   const click = (id: string) => act(async () => at(id)!.click());
   const type = (id: string, text: string) =>
      act(async () => {
         const el = at(id) as HTMLInputElement;
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
         el.dispatchEvent(new Event('input', { bubbles: true }));
      });
   const look = () => ({
      title: host.querySelector('[data-testid=paper-question] h3')?.textContent ?? null,
      pill: at('papers-pill-words')?.textContent,
      bar: host.querySelector<HTMLElement>('[data-segment=papers_payslips] .ppl-fill')?.style.transform
   });
   beforeEach(() => {
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.restoreAllMocks();
   });

   it('the pill: a bar that fills with each answer, and one question less', () => {
      const pill = (names: string, total: number) => {
         const row = { id: 'papers_payslips', label: 'Payslips', hint: '', state: 'done', code: null, days: null, doc: null } as Paper;
         const p = papersPill([names ? { ...row, ask: ask(names, 'en', total) } : row], { lang: 'en', park: true })!;
         return [p.words, Math.round(p.segments[0].fill * 100) / 100, p.ready];
      };
      expect(pill('pay+name', 2)).toEqual(['1 of 1 in. Next: 2 questions', 0.33, false]);
      expect(pill('name', 2)).toEqual(['1 of 1 in. Next: one question', 0.67, false]);
      expect(pill('', 2)).toEqual(['All in. Send your request', 1, true]);
      expect(pill('edited', 1)).toEqual(['All in. Send your request', 1, true]);
   });

   it('on the loan form: a number, a tap, a skip; the last one leaves "We have this"', async () => {
      await act(async () =>
         root.render(h(MemoryRouter, { initialEntries: ['/x?state=question-edited%2Bpay%2Bname&form=1'] }, h(PapersStepPreview)))
      );
      const seen = [look()];
      expect(seen[0].title).toContain('How much of your pay arrives');
      expect(at('paper-question-count')?.textContent).toBe('1 of 3');
      expect(at('paper-question-skip')).toBeNull();
      await type('paper-amount-low', '9300');
      const send = [...host.querySelectorAll('[data-testid=paper-question] button')].find(
         (b) => b.textContent === 'Send answer'
      ) as HTMLElement;
      await act(async () => send.click());
      seen.push(look());
      expect(seen[1].title).toContain('Whose name is it');
      expect(document.activeElement?.textContent).toBe(seen[1].title);
      await click('paper-answer-parent');
      seen.push(look());
      expect(seen[2]).toMatchObject({ title: 'Did you change this photo in an app, like Remini?', pill: 'All in. Send your request' });
      expect(at('paper-question-count')?.textContent).toBe('3 of 3');
      await click('paper-question-skip');
      seen.push(look());
      expect(seen[3].title).toBeNull();
      expect(at('paper-papers_payslips')?.textContent).toContain('We have this');
      for (let i = 1; i < seen.length; i++) expect(seen[i], String(i)).not.toEqual(seen[i - 1]);
      expect(new Set(seen.slice(0, 3).map((s) => s.bar)).size).toBe(3);
   });

   it('"Someone else" and "Answer in words" open the box; a skip is saved as one; the events carry no words of theirs', async () => {
      const capture = vi.spyOn(posthog, 'capture').mockImplementation(() => undefined as never);
      const onAnswer = vi.fn(async (_id: string, _said: string | File) => true);
      const show = (names: string, total?: number) =>
         act(async () =>
            root.render(
               h(PaperQuestionBox, { ask: ask(names, 'en', total), copy: PAPERS_COPY.en, language: 'en', place: 'test', onAnswer })
            )
         );
      await show('name+edited');
      expect(host.querySelector('textarea')).toBeNull();
      await click('paper-answer-other');
      const box = host.querySelector('textarea')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'My aunt Ana');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => ([...host.querySelectorAll('button')].find((b) => b.textContent === 'Send answer') as HTMLElement).click());
      await show('edited', 2);
      await click('paper-question-skip');
      expect(onAnswer.mock.calls).toEqual([
         ['n1', 'My aunt Ana'],
         ['p1', SKIPPED_ANSWER]
      ]);
      await show('left');
      await click('paper-answer-words');
      expect(host.querySelector('textarea')).not.toBeNull();
      const answers = capture.mock.calls.filter(([e]) => e === 'paper_questions_answer').map(([, p]) => p);
      expect(answers).toEqual([
         { place: 'test', about: 'n1', how: 'words', photo: false, n: 1, of: 2, ok: true },
         { place: 'test', about: 'p1', how: 'skip', photo: false, n: 2, of: 2, ok: true }
      ]);
      // Once for a paper, not once for each question.
      expect(capture.mock.calls.filter(([e]) => e === 'paper_questions_shown')).toHaveLength(1);
      expect(JSON.stringify(capture.mock.calls)).not.toContain('Ana');
   });

   it('one small box for each loan, and one answer', async () => {
      const onAnswer = vi.fn(async (_id: string, _said: string | File) => true);
      await act(async () =>
         root.render(h(PaperQuestionBox, { ask: ask('loans'), copy: PAPERS_COPY.en, language: 'en', place: 't', onAnswer, silent: true }))
      );
      const send = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Send answer') as HTMLButtonElement;
      await type('paper-item-0-left', '4500');
      await click('paper-item-1-paid');
      expect(send().disabled).toBe(true);
      await click('paper-item-2-paid');
      // A number after all: no longer "all paid".
      await type('paper-item-2-left', '900');
      expect(at('paper-item-2-paid')?.getAttribute('aria-pressed')).toBe('false');
      await act(async () => send().click());
      expect(onAnswer.mock.calls).toEqual([
         ['d_debts_payslip', 'Pag-IBIG MP Loan (₱1,200): ₱4,500 is left; SSS Loan (₱905): all paid; Coop Loan (₱462): ₱900 is left']
      ]);
   });

   it('sent twice: "no need to send it again" once, above the first question, and never over one they may leave', async () => {
      const show = (names: string, again?: true) =>
         act(async () =>
            root.render(
               h(PaperQuestionBox, {
                  ask: { ...ask(names), ...(again ? { again } : {}) },
                  copy: PAPERS_COPY.en,
                  language: 'en',
                  place: 't',
                  onAnswer: async () => true,
                  silent: true
               })
            )
         );
      const line = () => at('paper-question-again')?.textContent ?? null;
      await show('pay+edited', true);
      expect(line()).toBe('No need to send it again. One question about it:');
      await show('edited', true);
      expect(line()).toBeNull();
      act(() => root.unmount());
      root = createRoot(host);
      await show('pay+name', true);
      expect(line()).toBe('No need to send it again. A few questions about it:');
      await show('name', true);
      expect(line()).toBeNull();
      act(() => root.unmount());
      root = createRoot(host);
      await show('pay');
      expect(line()).toBeNull();
   });

   it('"Someone else" asks who, and why this paper', async () => {
      await act(async () =>
         root.render(
            h(PaperQuestionBox, {
               ask: ask('name'),
               copy: PAPERS_COPY.fil,
               language: 'fil',
               place: 't',
               onAnswer: async () => true,
               silent: true
            })
         )
      );
      await click('paper-answer-other');
      expect(host.querySelector('textarea')?.placeholder).toBe('Sino ito, at bakit ang papel na ito?');
   });

   it('not saved: the question stays and says so', async () => {
      const onAnswer = async () => false;
      await act(async () =>
         root.render(h(PaperQuestionBox, { ask: ask('edited'), copy: PAPERS_COPY.en, language: 'en', place: 't', onAnswer, silent: true }))
      );
      await click('paper-answer-no');
      expect(host.querySelector('[role=alert]')?.textContent).toBe('That didn’t send. Try again.');
      expect(at('paper-answer-no')).not.toBeNull();
   });
});
