// "Keep my limit or go for a new one": what the server's answer means, when the choice comes before the loan form, and the two
// ways on behind "I can't get this" on the papers page. Made-up words only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NO_LIMIT_CHOICE, parseLimitChoice, takesOtherProof } from '@/lib/limitChoice';
import type { Paper } from '@/lib/papersStep';
import CantGetPaper from '@/views/dashboard/components/CantGetPaper';
import { CHOICE_WAIT_MS, useLimitChoice } from '@/views/dashboard/useLimitChoice';

const server = vi.hoisted(() => ({ answer: null as unknown, calls: 0 }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async () => {
         server.calls += 1;
         return server.answer === 'never' ? new Promise(() => {}) : { data: server.answer, error: null };
      }
   })
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s) as T;
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
const tap = async (b: HTMLElement) => {
   await act(async () => b.click());
   await flush();
};

beforeEach(() => {
   Object.assign(server, { answer: null, calls: 0 });
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('what the server says', () => {
   it('offers nothing on an answer it does not understand', () => {
      for (const raw of [null, undefined, [], 'x', { usd: 0 }, { usd: '40', kept: true }])
         expect(parseLimitChoice(raw)).toEqual(NO_LIMIT_CHOICE);
   });
   it('reads the amount, an earlier keep and "something else"', () => {
      expect(parseLimitChoice({ usd: 40, kept: true, other: true })).toEqual({ usd: 40, kept: true, other: true });
      expect(parseLimitChoice({ usd: null, kept: true, other: true })).toEqual({ usd: null, kept: false, other: true });
   });
   it('never lets something else stand in for the money history', () => {
      expect(takesOtherProof({ id: 'papers_history' })).toBe(false);
      expect(takesOtherProof({ id: 'papers_electric' })).toBe(false);
      expect(takesOtherProof({ id: 'papers_payslips' })).toBe(true);
   });
});

describe('before the loan form', () => {
   const Probe = (p: { on?: boolean; opened?: boolean; skip?: boolean }) => {
      const { step } = useLimitChoice({ on: p.on ?? true, opened: p.opened ?? true, skip: p.skip ?? false });
      return h('p', null, step);
   };
   const show = async (p = {}) => {
      await act(async () => root.render(h(Probe, p)));
      await flush();
      return host.textContent;
   };
   it('asks someone who may choose', async () => {
      server.answer = { usd: 40, kept: false, other: true };
      expect(await show()).toBe('ask');
   });
   it('goes straight to the form for everyone else', async () => {
      server.answer = { usd: null, kept: false, other: false };
      expect(await show()).toBe('form');
   });
   it('does not ask again inside a request they had started, or in the tours', async () => {
      server.answer = { usd: 40, kept: false, other: true };
      expect(await show({ skip: true })).toBe('form');
      expect(await show({ on: false })).toBe('form');
      expect(server.calls).toBe(0);
   });
   it('opens the form when no answer comes', async () => {
      server.answer = 'never';
      vi.useFakeTimers();
      await act(async () => root.render(h(Probe, {})));
      expect(host.textContent).toBe('wait');
      await act(async () => vi.advanceTimersByTime(CHOICE_WAIT_MS + 10));
      expect(host.textContent).toBe('form');
   });
});

describe('"I can\'t get this"', () => {
   const paper = (id: string) =>
      ({ id, label: `Label ${id}`, hint: '', state: 'missing', code: null, days: null, doc: null }) as unknown as Paper;
   const props = { language: 'en' as const, href: '#', onOpen: vi.fn(), onFacebook: vi.fn(), onSend: vi.fn(async () => true) };
   const show = async (papers: Paper[], more = {}) => {
      await act(async () => root.render(h(CantGetPaper, { ...props, papers, ...more })));
      await tap($('[data-testid="papers-cant-get"]'));
   };
   const pick = (files: File[]) =>
      act(async () => {
         const input = $<HTMLInputElement>('[data-testid="papers-other-input"]');
         Object.defineProperty(input, 'files', { value: files, configurable: true });
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
   const type = (text: string) =>
      act(async () => {
         const box = $<HTMLInputElement>('#other-what');
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, text);
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });

   it('is as before for everyone else', async () => {
      await show([paper('papers_payslips')]);
      expect($('[data-testid="papers-other"]')).toBeNull();
      expect($('[data-testid="papers-keep-limit"]')).toBeNull();
      expect($('#cant-get-why')).not.toBeNull();
   });
   it('sends something else with its name, and only with both', async () => {
      const onOther = vi.fn(async () => true);
      const p = paper('papers_payslips');
      await show([p], { onOther });
      expect(button('Send this instead').disabled).toBe(true);
      const file = new File(['x'], 'record.jpg', { type: 'image/jpeg' });
      await pick([file]);
      expect(button('Send this instead').disabled).toBe(true);
      await type('Service record');
      await tap(button('Send this instead'));
      expect(onOther).toHaveBeenCalledWith(p, [file], 'Service record');
      expect($('[data-testid="papers-cant-get-saved"]').textContent).toContain('Our team will look at it');
   });
   it('keeps the plain "why" for the money history, and for someone with nothing else', async () => {
      await show([paper('papers_history')], { onOther: vi.fn() });
      expect($('[data-testid="papers-other"]')).toBeNull();
      act(() => root.unmount());
      root = createRoot(host);
      await show([paper('papers_payslips')], { onOther: vi.fn() });
      await tap($('[data-testid="papers-other-nothing"]'));
      expect($('#cant-get-why')).not.toBeNull();
   });
   it('offers the limit they have, and says so when it was not saved', async () => {
      const onKeep = vi.fn(async () => false);
      await show([paper('papers_history')], { keepUsd: 40, onKeep });
      await tap(button('Keep my limit'));
      expect(onKeep).toHaveBeenCalledOnce();
      expect($('[role="alert"]')).not.toBeNull();
   });
});
