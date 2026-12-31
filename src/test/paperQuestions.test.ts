// The AI's questions about a paper, asked on the loan form (George, 2026-12-17), and earnings papers (Deel, Upwork) from
// people with a job. Made-up people only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PaperQuestionBox } from '@/components/PaperQuestionBox';

import {
   type MyPapers,
   paperFixLine,
   PAPERS_COPY,
   papersCanSend,
   papersStepNeeded,
   papersStillReading,
   paperTakesPlatformPay,
   parseMyPapers,
   parsePaperAsk
} from '@/lib/papersStep';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Q1 = { id: 'q1', q: 'Can you send 2-3 months?', kind: 'file' };
const Q2 = { id: 'q2', q: 'One client?', kind: 'text' };
const ask = (...open: unknown[]) => ({ doc: 'd1', total: 2, open });
const slips = (state: string, extra: Record<string, unknown> = {}) =>
   parseMyPapers({
      on: true,
      park: true,
      papers: [{ id: 'papers_payslips', label: 'Payslips for the whole month', hint: 'H', state, ...extra }]
   }) as MyPapers;
const first = (p: MyPapers) => (p.on ? p.papers[0] : undefined)!;

describe('questions on the papers step', () => {
   it('a ticked paper with an open question stops the form, and the request waits', () => {
      const p = slips('done', { ask: ask(Q1, Q2) });
      expect(first(p).ask).toEqual({ doc: 'd1', total: 2, open: [Q1, Q2] });
      expect(papersStepNeeded(p)).toBe(true);
      expect(papersCanSend(p)).toBe(false);
      expect(papersCanSend(slips('waiting_team', { ask: ask(Q2) }))).toBe(false);
   });
   it('answered, or nothing asked = as before', () => {
      expect(papersStepNeeded(slips('done'))).toBe(false);
      expect(papersCanSend(slips('done'))).toBe(true);
      expect(papersCanSend(slips('waiting_team'))).toBe(true);
   });
   it('a newer send still being read is waited for', () => {
      const p = slips('done', { checking: true });
      expect(papersStepNeeded(p)).toBe(true);
      expect(papersCanSend(p)).toBe(false);
      expect(papersStillReading(p)).toBe(true);
   });
   it('a question we cannot show never blocks them', () => {
      for (const bad of [null, 'x', {}, { doc: 'd1', open: [] }, { doc: 'd1', open: [{ id: 'q1' }] }, { open: [Q1] }]) {
         expect(parsePaperAsk(bad)).toBeNull();
         expect(papersCanSend(slips('done', { ask: bad }))).toBe(true);
      }
      expect(parsePaperAsk({ doc: 'd1', open: [{ ...Q1, kind: 'weird' }] })?.open[0].kind).toBe('text');
   });
});

describe('Deel, Upwork and the like from people with a job', () => {
   it('too few payments: says what to send, not "this is not a payslip"', () => {
      const p = first(slips('not_enough', { code: 'short_earnings' }));
      expect(p.code).toBe('short_earnings');
      expect(paperFixLine(p, 'en')).toBe('We need 2–3 months of payments. Send the older ones too.');
      expect(paperFixLine(p, 'fil')).toContain('2–3 buwan');
   });
   it('the payslip row says it before they send anything', () => {
      expect(paperTakesPlatformPay(first(slips('missing')))).toBe(true);
      expect(paperTakesPlatformPay(first(slips('not_enough', { code: 'wrong_paper' })))).toBe(true);
      expect(paperTakesPlatformPay(first(slips('not_enough', { code: 'half_month' })))).toBe(false);
      expect(paperTakesPlatformPay(first(slips('done')))).toBe(false);
      expect(paperTakesPlatformPay({ ...first(slips('missing')), label: 'Proof of what you earn' })).toBe(false);
   });
});

describe('PaperQuestionBox', () => {
   let root: Root;
   let el: HTMLDivElement;
   beforeEach(() => {
      el = document.createElement('div');
      document.body.append(el);
      root = createRoot(el);
   });
   afterEach(() => {
      act(() => root.unmount());
      el.remove();
   });
   const show = (open: Array<{ id: string; q: string; kind: 'text' | 'file' | 'photo' }>, onAnswer = vi.fn(async () => true)) => {
      act(() =>
         root.render(
            h(PaperQuestionBox, { ask: { doc: 'd1', total: 2, open }, copy: PAPERS_COPY.en, language: 'en', place: 't', onAnswer })
         )
      );
      return onAnswer;
   };
   const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
   const type = (text: string) => {
      const box = el.querySelector('textarea')!;
      act(() => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
   };
   it('one question at a time; an empty answer cannot be sent; the words go out trimmed', async () => {
      const onAnswer = show([Q2 as never]);
      expect(el.textContent).toContain('2 of 2');
      expect(button('Send answer').disabled).toBe(true);
      type('  One client ');
      await act(async () => button('Send answer').click());
      expect(onAnswer).toHaveBeenCalledWith('q2', 'One client');
   });
   it('a screenshot question always has a way out', async () => {
      const onAnswer = show([{ id: 'd_debts_answer', q: 'Screenshot?', kind: 'photo' }]);
      await act(async () => button('I don’t have this').click());
      expect(onAnswer).toHaveBeenCalledWith('d_debts_answer', 'I don’t have this');
   });
   it('not saved: says so and keeps their words', async () => {
      show(
         [Q2 as never],
         vi.fn(async () => false)
      );
      type('One client');
      await act(async () => button('Send answer').click());
      expect(el.querySelector('[role="alert"]')).not.toBeNull();
      expect(el.querySelector('textarea')!.value).toBe('One client');
   });
   it('is kept out of recordings', () => {
      show([Q2 as never]);
      expect(el.querySelector('.ph-no-capture [data-ph-mask="true"]')).not.toBeNull();
      expect(el.querySelector('[data-clarity-mask="true"]')).not.toBeNull();
   });
});
