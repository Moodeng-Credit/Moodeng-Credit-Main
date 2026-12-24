import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SortMove, SortResult } from '@/app/admin/applicantSorting';
import SortBoard from '@/app/admin/sortBoard/SortBoard';
import { appliedLine, movesOf, settle } from '@/app/admin/sortBoard/sortBoardModel';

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
         root.render(createElement(SortBoard, { people: [1, 2, 3].map((n) => person(n)), faces: {}, onConfirm, onDone }))
      );
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
   });

   it('sends nothing while names are moved or when the summary is backed out of', async () => {
      await press(document.querySelector<HTMLElement>('[aria-label="Approve Test 1"]') ?? undefined);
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
      await press(document.querySelector<HTMLElement>('[aria-label="Approve Test 2"]') ?? undefined);
      await press(get('sort-review')[0]);
      readIt();
      await press(get('sort-confirm')[0]);
      expect(get('sort-summary')[0].textContent).toContain('nothing was sent');
      await press(get('sort-cancel')[0]);
      expect(sideOf('Test 2')).toBe('yes');
      expect(onDone).not.toHaveBeenCalled();
   });
});
