// The two questions on every payslip show and never hold a request up (George, 2026-11-20: "dont block them just give us a flag"). Sent
// past them = skipped, saved, so the next payslip does not ask again. How a history was sent comes from the server. Made-up papers only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { paperLine } from '@/app/admin/unsentWhy';
import { papersPill } from '@/lib/papersPill';
import { type MyPapers, paperMaySkip, papersCanSend, papersStepNeeded, parseMyPapers, SKIPPED_ANSWER } from '@/lib/papersStep';
import { paperSentAs } from '@/lib/pdfFirst';
import { paperNeedsBorrower } from '@/lib/requestStatus';
import PapersStep from '@/views/dashboard/components/PapersStep';

const db = vi.hoisted(() => ({ calls: [] as Array<{ fn: string; args: Record<string, unknown> }> }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { getSession: async () => ({ data: { session: null } }) },
      rpc: async (fn: string, args: Record<string, unknown>) => {
         db.calls.push({ fn, args });
         return fn === 'answer_my_paper_question' ? { data: 0, error: null } : { data: null, error: { message: 'none' } };
      }
   })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const P1 = { id: 'p1', q: 'Did you edit this photo?', kind: 'text', optional: true };
const P2 = { id: 'p2', q: 'Where is it from?', kind: 'photo', optional: true };
const Q1 = { id: 'q1', q: 'Who is Ana to you?', kind: 'text' };
const row = (open: unknown[], more: Record<string, unknown> = {}) =>
   parseMyPapers({
      on: true,
      park: true,
      papers: [
         {
            id: 'papers_payslips',
            label: 'Payslips',
            hint: '',
            state: 'done',
            ask: open.length ? { doc: 'send-1', total: 3, open } : undefined,
            ...more
         }
      ]
   }) as Extract<MyPapers, { on: true }>;

describe('a question they may leave', () => {
   it('alone, the request can go and nothing is said to be missing', () => {
      const p = row([P1, P2]);
      expect([papersCanSend(p), papersStepNeeded(p), paperNeedsBorrower(p.papers[0], true)]).toEqual([true, false, false]);
      expect(paperLine(p.papers[0] as never).words).toBe('OK');
      expect(paperMaySkip(p.papers)).toEqual([
         { doc: 'send-1', id: 'p1' },
         { doc: 'send-1', id: 'p2' }
      ]);
   });
   it('next to one that needs an answer, only that one holds it', () => {
      const p = row([Q1, P1]);
      expect([papersCanSend(p), papersStepNeeded(p), paperNeedsBorrower(p.papers[0], true)]).toEqual([false, true, true]);
      expect(paperLine(p.papers[0] as never).words).toBe('Our AI asked 1 question, not answered');
   });
   it('the progress pill goes on to "send", and stops only for a question that needs an answer', () => {
      const pill = (open: unknown[]) => papersPill(row(open).papers, { lang: 'en', park: true })!;
      expect([pill([P1, P2]).ready, pill([P1, P2]).jump]).toEqual([true, { to: 'send' }]);
      expect([pill([Q1, P1]).ready, pill([Q1, P1]).jump]).toEqual([false, { to: 'paper', id: 'papers_payslips' }]);
   });
   it('an older database does not say so: every question holds it, as before', () => {
      expect(papersCanSend(row([{ ...P1, optional: undefined }]))).toBe(false);
      expect(papersCanSend(row([{ ...P1, optional: 'yes' }]))).toBe(false);
   });
});

describe('on the loan form', () => {
   let host: HTMLElement;
   let root: Root;
   beforeEach(() => {
      db.calls = [];
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   it('it shows, the button works, and what they left is saved as skipped', async () => {
      const onSend = vi.fn();
      await act(async () =>
         root.render(h(PapersStep, { language: 'en', reason: 'food', amount: 15, repay: 16.5, initial: row([P1, P2]), onSend }))
      );
      expect(host.querySelector('[data-testid="paper-question"]')?.textContent).toContain(
         'Did you change this photo in an app, like Remini?'
      );
      await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="papers-send"]')!.click());
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      expect(onSend).toHaveBeenCalledTimes(1);
      expect(db.calls.filter((c) => c.fn === 'answer_my_paper_question').map((c) => c.args)).toEqual(
         ['p1', 'p2'].map((id) => ({ p_doc: 'send-1', p_qid: id, p_answer: SKIPPED_ANSWER }))
      );
   });
});

describe('how a history was sent', () => {
   const history = (more: Record<string, unknown>) => row([], { id: 'papers_history', ...more }).papers[0];
   it('the server’s word first, from any door; else what this phone kept', () => {
      const short = (as?: string) =>
         history({ state: 'not_enough', code: 'short_history', saw: { from: '2026-12-03', to: '2026-12-14', as } });
      expect(paperSentAs(short('photos'), null)).toBe('photos');
      expect(paperSentAs(short('pdf'), 'photos')).toBe('pdf');
      expect(paperSentAs(short('fax'), null)).toBeNull();
      expect(paperSentAs(short(), 'photos')).toBe('photos');
   });
   it('a month held in part: the window says it, not a fault that is not there', () => {
      const held = history({
         state: 'missing',
         window: { from: '2026-12-02', to: '2026-12-31', seen: [{ from: '2026-12-03', to: '2026-12-14' }], app: 'gcash', as: 'photos' }
      });
      expect(held.window).toMatchObject({ app: 'gcash', as: 'photos' });
      expect(paperSentAs({ ...held, late: true }, null)).toBe('photos');
      expect(paperSentAs(held, null)).toBeNull();
   });
});
