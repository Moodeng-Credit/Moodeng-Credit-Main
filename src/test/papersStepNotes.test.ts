// The note next to each paper on the loan form: what someone types is never lost quietly, and it never holds the
// request back. Made-up words only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MyPapers } from '@/lib/papersStep';
import PapersStep from '@/views/dashboard/components/PapersStep';

type Answer = (ok: boolean) => void;
const api = vi.hoisted(() => ({
   saves: [] as Array<{ id: string; note: string; answer: (ok: boolean) => void }>,
   notes: null as null | ((v: Record<string, string>) => void)
}));
vi.mock('@/lib/papersApi', () => ({
   fetchMyPapers: async () => null,
   sayPaidInCash: async () => true,
   sendPaper: async () => ({ ok: true }),
   fetchPaperNotes: () => new Promise((r) => (api.notes = r)),
   savePaperNote: (id: string, note: string) => new Promise<boolean>((answer) => api.saves.push({ id, note, answer: answer as Answer }))
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initial = {
   on: true,
   park: true,
   papers: ['papers_payslips', 'papers_bill'].map((id) => ({ id, label: id, hint: 'H', state: 'done', code: null, days: null, doc: null }))
} as unknown as Extract<MyPapers, { on: true }>;

let host: HTMLElement;
let root: Root;
const onSend = vi.fn();
const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s);
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const box = () => $<HTMLTextAreaElement>('textarea') as HTMLTextAreaElement;
const tap = (b: HTMLElement) => act(async () => b.click());
const type = (text: string) =>
   act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box(), text);
      box().dispatchEvent(new Event('input', { bubbles: true }));
   });
const answer = async (n: number, ok = true) => {
   await act(async () => api.saves[n].answer(ok));
   await flush();
};
const notesIn = async (v: Record<string, string> = {}) => {
   await act(async () => api.notes?.(v));
   await flush();
};
const open = async () => tap($('[data-testid="paper-add-note-papers_payslips"]') as HTMLElement);

beforeEach(async () => {
   api.saves = [];
   api.notes = null;
   onSend.mockClear();
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
   await act(async () =>
      root.render(h(PapersStep, { language: 'en', reason: 'food', amount: 15, repay: 16.5, initial, onSend, onBack: vi.fn() }))
   );
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('the note next to a paper', () => {
   it('is offered once the saved notes are in, so a saved one is never hidden under an empty box', async () => {
      expect($('[data-testid^="paper-add-note"]')).toBeNull();
      await notesIn({ papers_payslips: 'New company' });
      expect($('[data-testid="paper-note-papers_payslips"]')?.textContent).toContain('New company');
      expect($('[data-testid="paper-add-note-papers_bill"]')).not.toBeNull();
   });

   it('Save keeps it and closes the box', async () => {
      await notesIn();
      await open();
      await type('  My pay was late ');
      await tap(button('Save'));
      expect(api.saves).toMatchObject([{ id: 'papers_payslips', note: 'My pay was late' }]);
      await answer(0);
      expect(box()).toBeNull();
      expect(host.textContent).toContain('“My pay was late”');
   });

   it('what is typed while it saves stays, and is saved after it', async () => {
      await notesIn();
      await open();
      await type('My pay was late');
      await tap(button('Save'));
      await type('My pay was late, the bank was closed');
      await answer(0);
      expect(box().value).toBe('My pay was late, the bank was closed');
      await tap(button('Save'));
      await flush();
      expect(api.saves[1].note).toBe('My pay was late, the bank was closed');
      await answer(1);
      expect(host.textContent).toContain('“My pay was late, the bank was closed”');
   });

   it('a save that failed says so and keeps every word, also those typed since', async () => {
      await notesIn();
      await open();
      await type('One');
      await tap(button('Save'));
      await type('One two');
      await answer(0, false);
      expect(box().value).toBe('One two');
      expect(host.textContent).toContain('That didn’t send');
      expect(button('Save').disabled).toBe(false);
   });

   it('Send request goes at once, and the step closing in any way saves what is typed', async () => {
      await notesIn();
      await open();
      await type('Two payslips');
      await tap(button('Send request'));
      expect(onSend).toHaveBeenCalledTimes(1);
      await act(async () => root.render(null));
      await flush();
      expect(api.saves.map((s) => s.note)).toEqual(['Two payslips']);
   });

   it('leaving mid-save: the newer words go after the older ones, never before', async () => {
      await notesIn();
      await open();
      await type('Old');
      await tap(button('Save'));
      await type('Old and new');
      await act(async () => root.render(null));
      expect(api.saves.map((s) => s.note)).toEqual(['Old']);
      await answer(0);
      expect(api.saves.map((s) => s.note)).toEqual(['Old', 'Old and new']);
   });

   it('the page going out of view saves it (picking a photo can reload the page), once', async () => {
      await notesIn();
      await open();
      await type('Photo next');
      const see = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      await flush();
      see.mockRestore();
      expect(api.saves).toHaveLength(1);
      await answer(0);
      // still open, still theirs to finish
      expect(box().value).toBe('Photo next');
      await tap(button('Save'));
      await flush();
      expect(api.saves).toHaveLength(1);
      expect(box()).toBeNull();
   });

   it('taking a note back saves the empty one; an untouched box saves nothing', async () => {
      await notesIn({ papers_payslips: 'New company' });
      await tap(button('Change'));
      expect(box().value).toBe('New company');
      await tap(button('Save'));
      expect(api.saves).toHaveLength(0);
      await tap(button('Change'));
      await type('');
      await tap(button('Save'));
      await flush();
      expect(api.saves).toMatchObject([{ note: '' }]);
      await answer(0);
      expect($('[data-testid="paper-add-note-papers_payslips"]')).not.toBeNull();
   });

   it('never in a recording', async () => {
      await notesIn({ papers_payslips: 'New company' });
      expect($('[data-testid="paper-note-papers_payslips"]')?.classList.contains('ph-no-capture')).toBe(true);
      await tap(button('Change'));
      expect(box().closest('.ph-no-capture')).not.toBeNull();
   });
});

describe('the saved notes are slow', () => {
   it('the link shows after a while; a late answer fills an empty box and never replaces typed words', async () => {
      act(() => root.unmount());
      vi.useFakeTimers();
      root = createRoot(host);
      const show = () =>
         root.render(h(PapersStep, { language: 'en', reason: 'food', amount: 15, repay: 16.5, initial, onSend, onBack: vi.fn() }));
      await act(async () => show());
      await act(async () => vi.advanceTimersByTime(6100));
      vi.useRealTimers();
      await open();
      await notesIn({ papers_payslips: 'From before', papers_bill: 'Due Friday' });
      expect(box().value).toBe('From before');
      expect(host.textContent).toContain('“Due Friday”');
   });
});
