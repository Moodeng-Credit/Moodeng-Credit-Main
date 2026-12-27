import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SortMove, SortResult } from '@/app/admin/applicantSorting';
import SortBoard from '@/app/admin/sortBoard/SortBoard';
import { appliedLine, type AskBoxes, boxOf, movesOf, settle } from '@/app/admin/sortBoard/sortBoardModel';

import type { AskDraft } from '../../supabase/functions/_shared/applicantAskWords';
import type { Applicant } from '../../supabase/functions/_shared/newApplicantsList';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));

// Made-up people.
const person = (n: number, more: Partial<Applicant> = {}): Applicant => ({
   userId: `u${n}`,
   screenId: `s${n}`,
   name: `Test ${n}`,
   username: `test.${n}`,
   group: 'ask',
   place: n,
   standing: { tone: 'warn', text: 'Waiting for your yes or no' },
   job: 'Cashier',
   earns: 'says ₱14–20k a month',
   loanFor: 'Bills',
   good: ['Payslip from Sample Corp'],
   bad: ['Only part of a month'],
   asked: null,
   code: null,
   messenger: true,
   signedUpAt: '2026-12-13T02:00:00Z',
   appliedAt: '2026-12-13T03:00:00Z',
   lastAt: '2026-12-13T03:00:00Z',
   ...more
});

describe('the words and sums', () => {
   it('sends only people who were moved and can be decided, with a reason only on a reject', () => {
      const moves = movesOf(
         [person(1), person(2), person(3, { screenId: null }), person(4)],
         { u1: 'no', u2: 'yes', u3: 'no' },
         { u1: 'Other', u2: 'Other' }
      );
      expect(moves.map((m) => [m.userId, m.side, m.reason])).toEqual([
         ['u2', 'yes', null],
         ['u1', 'no', 'Other']
      ]);
   });
   it('a yes is for a loan only for someone all clean, and never on another side', () => {
      const moves = movesOf([person(1), person(2), person(3)], { u1: 'yes', u2: 'yes', u3: 'no' }, {}, {}, new Set(['u1', 'u3']));
      expect(moves.map((m) => [m.userId, m.side, m.loan])).toEqual([
         ['u1', 'yes', true],
         ['u2', 'yes', undefined],
         ['u3', 'no', undefined]
      ]);
   });
   it('sends a question only when there is one, and never to someone who cannot be asked now', () => {
      const ask = { en: 'Who pays you each month?', local: null, kind: 'question' as const };
      const boxes: AskBoxes = {
         u1: boxOf({ ok: true, options: [ask], again: null }),
         u2: { state: 'writing' },
         u3: boxOf({ ok: false, why: 'Give them a day.' }),
         u4: boxOf({ ok: true, options: [], again: { asked: 'on Thu 17 Dec', items: ['Your payslip'] } }),
         u5: boxOf(null)
      };
      const list = [1, 2, 3, 4, 5].map((n) => person(n));
      const moves = movesOf(list, { u1: 'ask', u2: 'ask', u3: 'ask', u4: 'ask', u5: 'ask' }, {}, boxes);
      expect(moves.map((m) => [m.userId, m.side, m.ask])).toEqual([
         ['u1', 'ask', ask],
         ['u4', 'ask', null]
      ]);
   });
   it('counts the wait in Bangkok days and warns when it is long', () => {
      const now = new Date('2026-12-24T18:30:00Z'); // already 25 December in Bangkok
      expect(appliedLine({ appliedAt: '2026-12-24T16:00:00Z', signedUpAt: '' }, now).text).toBe('Applied yesterday');
      expect(appliedLine({ appliedAt: '2026-11-18T18:00:00Z', signedUpAt: '' }, now)).toEqual({
         text: 'Waiting 36 days, since Thu 19 Nov',
         long: true
      });
   });
   it('never shows a move without an answer as done', () => {
      const move: SortMove = { userId: 'u1', screenId: 's1', name: 'Test 1', side: 'no', reason: null };
      expect(settle([move], {}, 'No answer')).toEqual({ u1: { userId: 'u1', ok: false, text: 'No answer' } });
   });
});

describe('the board', () => {
   let box: HTMLDivElement;
   let root: Root;
   const onConfirm = vi.fn<(moves: SortMove[], onResult: (r: SortResult) => void) => Promise<SortResult[]>>();
   const onDone = vi.fn();
   const onDraft = vi.fn<(screenId: string) => Promise<AskDraft>>();
   const tap = (label: string) => press(document.querySelector<HTMLElement>(`[aria-label="${label}"]`) ?? undefined);
   const type = (el: HTMLElement | undefined, text: string) =>
      act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el, text);
         el?.dispatchEvent(new Event('input', { bubbles: true }));
      });
   const drafts = (...en: string[]): AskDraft => ({
      ok: true,
      again: null,
      options: en.map((text) => ({ en: text, local: 'Sa Filipino', kind: 'question' }))
   });
   const get = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
   const press = (el: HTMLElement | undefined) => act(async () => el?.click());
   /** Long enough after the summary opened: a tap that comes sooner is a double tap. */
   const readIt = () => {
      const later = Date.now() + 1000;
      vi.spyOn(Date, 'now').mockReturnValue(later);
   };
   const sideOf = (name: string) => get('sort-person').find((el) => el.textContent?.includes(name))?.dataset.side;

   beforeEach(async () => {
      // jsdom has none of these.
      vi.stubGlobal('CSS', { escape: (id: string) => id });
      vi.stubGlobal(
         'ResizeObserver',
         class {
            observe() {}
            disconnect() {}
         }
      );
      HTMLDialogElement.prototype.showModal = function () {
         this.open = true;
      };
      HTMLDialogElement.prototype.close = function () {
         this.open = false;
      };
      onDone.mockReset();
      onDraft.mockReset().mockResolvedValue(drafts('Who pays you each month?', 'What is the loan for?'));
      onConfirm.mockReset().mockImplementation((moves, onResult) => {
         const all = moves.map((m) => ({
            userId: m.userId,
            ok: m.userId !== 'u3',
            text: m.userId === 'u3' ? 'Already approved. Nothing changed.' : 'Done'
         }));
         all.forEach(onResult);
         return Promise.resolve(all);
      });
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      await act(async () =>
         root.render(createElement(SortBoard, { people: [1, 2, 3].map((n) => person(n)), faces: {}, onConfirm, onDone, onDraft }))
      );
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
   });

   it('sends nothing while names are moved or when the summary is backed out of', async () => {
      await press(document.querySelector<HTMLElement>('[aria-label="Approve for call: Test 1"]') ?? undefined);
      await press(document.querySelector<HTMLElement>('[aria-label="Reject Test 2"]') ?? undefined);
      expect([sideOf('Test 1'), sideOf('Test 2'), sideOf('Test 3')]).toEqual(['yes', 'no', 'wait']);
      await press(get('sort-review')[0]);
      expect(get('sort-summary')[0].textContent).toContain('does not let them borrow yet');
      expect(get('sort-summary')[0].textContent).toContain('This is final');
      await press(get('sort-cancel')[0]);
      await press(document.querySelector<HTMLElement>('[aria-label="Put back to waiting: Test 2"]') ?? undefined);
      expect(sideOf('Test 2')).toBe('wait');
      expect(onConfirm).not.toHaveBeenCalled();
   });

   it('someone all clean is approved for a loan, apart from those for a call, and never by a plain "Approve"', async () => {
      const board = (clean: ReadonlySet<string>) =>
         act(async () =>
            root.render(createElement(SortBoard, { people: [1, 2, 3].map((n) => person(n)), faces: {}, clean, onConfirm, onDone, onDraft }))
         );
      expect(get('sort-tab-yes')[0].textContent).toContain('Approve for call');
      await board(new Set(['u1']));
      expect(get('sort-tab-yes')[0].textContent).toContain('Approve for call or loan');
      expect(get('sort-person')[0].textContent).toContain('no call needed');
      expect(get('sort-person')[1].textContent).not.toContain('no call needed');
      await tap('Approve for loan: Test 1');
      await tap('Approve for call: Test 2');
      await press(get('sort-review')[0]);
      const summary = get('sort-summary')[0];
      expect(summary.textContent).toContain('They are told now that they can borrow');
      expect(get('sort-confirm')[0].textContent).toBe('Confirm: approve 1 for loan, 1 for call');
      readIt();
      await press(get('sort-confirm')[0]);
      expect(onConfirm.mock.calls[0][0].map((m) => [m.userId, m.loan])).toEqual([
         ['u1', true],
         ['u2', undefined]
      ]);
      for (const el of document.querySelectorAll('button')) expect(el.textContent?.trim()).not.toBe('Approve');
   });

   it('a yes that turns into one for a loan while the summary is open gets its moment to be read', async () => {
      await tap('Approve for call: Test 1');
      await press(get('sort-review')[0]);
      readIt();
      await act(async () =>
         root.render(
            createElement(SortBoard, {
               people: [1, 2, 3].map((n) => person(n)),
               faces: {},
               clean: new Set(['u1']),
               onConfirm,
               onDone,
               onDraft
            })
         )
      );
      await press(get('sort-confirm')[0]);
      expect(onConfirm).not.toHaveBeenCalled();
      expect(get('sort-confirm')[0].textContent).toBe('Confirm: approve 1 for loan');
   });

   it('confirms once on a double tap, and keeps the side of someone who did not go through', async () => {
      await press(document.querySelector<HTMLElement>('[aria-label="Reject Test 1"]') ?? undefined);
      await press(document.querySelector<HTMLElement>('[aria-label="Reject Test 3"]') ?? undefined);
      await press(get('sort-review')[0]);
      const confirm = get('sort-confirm')[0];
      readIt();
      await act(async () => {
         confirm.click();
         confirm.click();
      });
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm.mock.calls[0][0].map((m) => [m.userId, m.side])).toEqual([
         ['u1', 'no'],
         ['u3', 'no']
      ]);
      expect(get('sort-summary')[0].textContent).toContain('1 done, 1 not done');
      expect(get('sort-summary')[0].textContent).toContain('Already approved. Nothing changed.');
      await press(get('sort-close')[0]);
      expect(onDone).toHaveBeenCalledTimes(1);
      expect([sideOf('Test 1'), sideOf('Test 3')]).toEqual(['wait', 'no']);
   });

   it('does not send on a double tap on the button that opens the summary', async () => {
      await press(document.querySelector<HTMLElement>('[aria-label="Reject Test 1"]') ?? undefined);
      await press(get('sort-review')[0]);
      await press(get('sort-confirm')[0]);
      expect(onConfirm).not.toHaveBeenCalled();
      expect(get('sort-confirm')).toHaveLength(1);
      readIt();
      await press(get('sort-confirm')[0]);
      expect(onConfirm).toHaveBeenCalledTimes(1);
   });

   it('says so and leaves the lists alone when nothing could be sent', async () => {
      onConfirm.mockRejectedValue(new Error('Could not check them first, so nothing was sent. Try again.'));
      await press(document.querySelector<HTMLElement>('[aria-label="Approve for call: Test 2"]') ?? undefined);
      await press(get('sort-review')[0]);
      readIt();
      await press(get('sort-confirm')[0]);
      expect(get('sort-summary')[0].textContent).toContain('nothing was sent');
      await press(get('sort-cancel')[0]);
      expect(sideOf('Test 2')).toBe('yes');
      expect(onDone).not.toHaveBeenCalled();
   });

   it('shows the question before Confirm, lets it be changed, and keeps the person on the board', async () => {
      await tap('Ask them: Test 1');
      await tap('Ask them: Test 2');
      expect(onDraft.mock.calls).toEqual([['s1'], ['s2']]);
      expect(sideOf('Test 1')).toBe('ask');
      await tap('Another question for Test 2');
      expect(onConfirm).not.toHaveBeenCalled();
      await press(get('sort-review')[0]);
      const summary = get('sort-summary')[0];
      expect(summary.textContent).toContain('Who pays you each month?');
      expect(summary.textContent).toContain('What is the loan for?');
      expect(summary.textContent).toContain('stay waiting until you say yes or no');
      await press(summary.querySelector<HTMLElement>('[aria-label="Change the question for Test 1"]') ?? undefined);
      await type(summary.querySelector<HTMLElement>('textarea') ?? undefined, 'Who else lives with you?');
      expect(get('sort-confirm')[0].textContent).toBe('Confirm: ask 2');
      // Leaving the box must not close it: the tap on the way to a button would be lost.
      await act(async () => summary.querySelector<HTMLElement>('textarea')?.blur());
      await press(
         [...summary.querySelectorAll<HTMLElement>('.sb-ask-kinds button')].find((el) => el.textContent?.includes('Photo or file'))
      );
      await press(summary.querySelector<HTMLElement>('[aria-label="Done with the question for Test 1"]') ?? undefined);
      expect(summary.querySelector('textarea')).toBeNull();
      readIt();
      await press(get('sort-confirm')[0]);
      // The Filipino line belonged to the AI's words, so it does not go out under changed ones.
      expect(onConfirm.mock.calls[0][0].map((m) => [m.userId, m.side, m.ask])).toEqual([
         ['u1', 'ask', { en: 'Who else lives with you?', local: null, kind: 'proof' }],
         ['u2', 'ask', { en: 'What is the loan for?', local: 'Sa Filipino', kind: 'question' }]
      ]);
      await press(get('sort-close')[0]);
      expect([sideOf('Test 1'), sideOf('Test 2')]).toEqual(['wait', 'wait']);
   });

   it('cannot confirm while a question is still being written', async () => {
      let answer: (draft: AskDraft) => void = () => undefined;
      onDraft.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await tap('Approve for call: Test 2');
      await tap('Ask them: Test 1');
      await press(get('sort-review')[0]);
      const confirm = () => get('sort-confirm')[0] as HTMLButtonElement;
      expect([confirm().disabled, confirm().textContent]).toEqual([true, 'Writing the question…']);
      await act(async () => answer(drafts('Who pays you each month?')));
      expect([confirm().disabled, confirm().textContent]).toEqual([false, 'Confirm: approve 1 for call, ask 1']);
      // It only just appeared: a tap meant for something else must not send it.
      await press(confirm());
      expect(onConfirm).not.toHaveBeenCalled();
   });

   it('someone who cannot be asked now is left out and says why; no AI question means typing one', async () => {
      onDraft.mockResolvedValueOnce({ ok: false, why: 'They were asked today at 14:00. Give them a day to answer.' });
      onDraft.mockRejectedValueOnce(new Error('offline'));
      await tap('Ask them: Test 1');
      await tap('Ask them: Test 2');
      expect(get('sort-ask')[0].textContent).toContain('Give them a day to answer');
      await press(get('sort-review')[0]);
      expect(get('sort-summary')[0].textContent).toContain('2 people in Ask them will not be asked now');
      expect((get('sort-confirm')[0] as HTMLButtonElement).disabled).toBe(true);
      await type(get('sort-summary')[0].querySelector<HTMLElement>('textarea') ?? undefined, 'Where do you work now?');
      readIt();
      await press(get('sort-confirm')[0]);
      expect(onConfirm.mock.calls[0][0].map((m) => m.userId)).toEqual(['u2']);
   });

   it('typed words that ask for a photo get the photo button, until one is picked by hand', async () => {
      onDraft.mockResolvedValue(drafts());
      await tap('Ask them: Test 1');
      const card = () => get('sort-ask')[0];
      const picked = () => card().querySelector('.sb-ask-kinds [aria-pressed="true"]')?.textContent?.trim();
      const field = () => card().querySelector<HTMLElement>('textarea') ?? undefined;
      await act(async () => field()?.focus());
      await type(field(), 'What is your job?');
      expect(picked()).toBe('Typed answer');
      await type(field(), 'Please send a photo of your ID.');
      expect(picked()).toBe('Photo or file');
      await press([...card().querySelectorAll<HTMLElement>('.sb-ask-kinds button')].find((el) => el.textContent?.includes('Typed')));
      await type(field(), 'Please send a photo of your work ID.');
      expect(picked()).toBe('Typed answer');
   });

   it('typing before the draft arrives does not hide that a question of ours is still open', async () => {
      let answer: (draft: AskDraft) => void = () => undefined;
      onDraft.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await tap('Ask them: Test 1');
      await tap('Write the question for Test 1 yourself');
      await type(get('sort-ask')[0].querySelector<HTMLElement>('textarea') ?? undefined, 'Where do you work now?');
      await act(async () => answer({ ok: true, options: [], again: { asked: 'on Thu 17 Dec', items: ['Your payslip'] } }));
      expect(get('sort-ask')[0].textContent).toContain('no answer yet. Confirm sends it again');
   });

   it('a question that did not go out is looked at again, and typed words are kept', async () => {
      onDraft.mockResolvedValueOnce(drafts('Who pays you each month?'));
      await tap('Ask them: Test 3');
      onDraft.mockResolvedValueOnce({ ...drafts('What is the loan for?'), answered: '“My cousin”' } as AskDraft);
      await press(get('sort-review')[0]);
      readIt();
      await press(get('sort-confirm')[0]);
      await press(get('sort-close')[0]);
      expect(onDraft.mock.calls).toEqual([['s3'], ['s3']]);
      expect(sideOf('Test 3')).toBe('ask');
      expect(get('sort-ask')[0].textContent).toContain('Who pays you each month?');
      expect(get('sort-ask')[0].textContent).toContain('They answered your last question: “My cousin”');
   });
});
