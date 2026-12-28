// @vitest-environment jsdom
import { act, createElement, type FunctionComponent, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ProofRequestPage, { type ProofPagePreview } from '@/app/proof/page';
import { PROOF_PAGE_BETTING_SAMPLE, PROOF_PAGE_PROMISE_SAMPLE } from '@/app/proof/sample';
import { SignPromise, type SignResult } from '@/components/SignPromise';
import { missingItems, signProblem } from '@/lib/proofRequests';

// The promise someone signs after we accept their proof that betting payments were for customers (George 2026-12-23).
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement;
const show = async (el: ReactElement) => {
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
   await act(async () => root?.render(el));
};
const page = (preview: ProofPagePreview) =>
   show(createElement(MemoryRouter, null, createElement(ProofRequestPage as FunctionComponent<{ preview?: ProofPagePreview }>, { preview })));
const press = async (name: string) => {
   const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(name));
   if (!button) throw new Error(`no button "${name}"`);
   await act(async () => button.click());
};
const type = async (value: string) => {
   const input = host.querySelector('input:not([type="file"])') as HTMLInputElement;
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
afterEach(async () => {
   await act(async () => root?.unmount());
   host.remove();
});

describe('the signed promise', () => {
   it('is the only thing on its page: one card, one button that sends', async () => {
      await page(PROOF_PAGE_PROMISE_SAMPLE);
      expect(host.textContent).toContain('I do not gamble.');
      expect(host.textContent).not.toContain('Send to the team');
      expect(host.textContent).not.toContain('Original photos only');
      await type('Ana Cruz');
      await press('I promise and sign');
      expect(host.textContent).not.toContain('I do not gamble.');
      expect(host.querySelector('[data-testid="sign-promise"]')).toBeNull();
   });
   it('the proof before it: what to send, and no promise yet', async () => {
      await page(PROOF_PAGE_BETTING_SAMPLE);
      expect(host.textContent).toContain('One more thing');
      expect(host.textContent).toContain('Where the money for these payments came from');
      expect(host.querySelector('[data-testid="sign-promise"]')).toBeNull();
   });
   it('sends the name and the language they read; a refusal is said in plain words', async () => {
      const answers: SignResult[] = [{ ok: false, problem: signProblem('not the name on the ID') }, { ok: true }];
      const onSign = vi.fn(async () => answers.shift() as SignResult);
      const onSigned = vi.fn();
      await show(createElement(SignPromise, { text: { en: 'English words', fil: 'Salitang Filipino' }, onSign, onSigned }));
      await press('Filipino');
      expect(host.textContent).toContain('Salitang Filipino');
      await type('Ana');
      await press('pumipirma');
      expect(onSign).not.toHaveBeenCalled();
      await type(' Ana Santos ');
      await press('pumipirma');
      expect(host.querySelector('[role="alert"]')?.textContent).toBe('Please type your name the same as on your ID.');
      expect(onSign).toHaveBeenCalledWith('Ana Santos', 'fil');
      await press('pumipirma');
      expect(onSigned).toHaveBeenCalledWith(false);
   });
   it('never counts as a paper that is missing', () => {
      expect(missingItems([{ id: 'bet_promise', kind: 'promise', label: 'Sign your promise' }], {}, {})).toEqual([]);
      expect(signProblem('something else')).toBeNull();
   });
});
