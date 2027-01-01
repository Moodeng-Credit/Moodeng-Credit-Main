// Home at each stage, the last cards with a silent Next, and what Repay says when part of the money is there (2027-01-01).
// Every name and amount here is made up.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BizAskCard } from '@/app/screen/intake/BusinessBits';
import { FollowupCard } from '@/app/screen/intake/EvidenceBits';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import { AskCard } from '@/app/screen/intake/interviewCards/cards';
import PayBlock from '@/views/dashboard-v2/components/PayBlock';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import { moneyGoesFirst } from '@/views/dashboard-v2/homeRules';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';
import { WalletSoFar } from '@/views/repay/RepayStory';

vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const show = (el: ReactElement, key = 'a') => act(async () => root.render(h(MemoryRouter, { key }, el)));
const tap = async (t: string) => {
   const el = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(t));
   if (!el) throw new Error(`no "${t}" in: ${text()}`);
   await act(async () => el.click());
};
const type = (el: HTMLInputElement | null, value: string) =>
   act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el?.dispatchEvent(new Event('input', { bubbles: true }));
   });
beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('the last cards with a silent Next', () => {
   it('a business number, a business answer in words, and a follow-up in words or pesos', async () => {
      const onAnswer = vi.fn();
      const base = { lang: 'en', value: null, onAnswer };
      await show(h(BizAskCard, { ...base, ask: { id: 'x', kind: 'number' } } as never), '1');
      await tap('Next');
      expect(text()).toContain('Still needed:');
      await show(h(BizAskCard, { ...base, startOther: true, ask: { id: 'y', kind: 'tap', options: [] } } as never), '2');
      await tap('Next');
      expect(text()).toContain('Still needed:');
      for (const startStep of ['other', 'amount'] as const) {
         await show(
            h(FollowupCard, { lang: 'en', onAnswer, startStep, ask: { id: 'z', kind: 'sender', options: [], other: true } } as never),
            startStep
         );
         await tap('Next');
         expect(text(), startStep).toContain('Still needed:');
      }
      expect(onAnswer).not.toHaveBeenCalled();
   });
});

describe('nothing typed is lost by Back', () => {
   it('an amount on an income card is there again', async () => {
      const drafts = new Map();
      const card = (id: string) =>
         h(IntakeCard, {
            card: id,
            answers: {},
            lang: 'en',
            drafts,
            onCommit: () => undefined,
            onUpload: () => undefined,
            onSkipUpload: () => undefined,
            uploadState: 'idle',
            uploadError: null
         } as never);
      await show(card('sales'), 'sales');
      await type(host.querySelector('#intake-sales'), '9300');
      await show(card('work'), 'work');
      await show(card('sales'), 'sales again');
      expect(host.querySelector<HTMLInputElement>('#intake-sales')?.value.replace(/\D/g, '')).toBe('9300');
   });
   it('a picked interview answer is there again', async () => {
      const draft = { current: null };
      const ask = () =>
         h(AskCard, {
            lang: 'en',
            said: true,
            busy: false,
            options: [{ id: 'a', label: 'Yes' }],
            allowType: true,
            onNext: () => undefined,
            draft
         } as never);
      await show(ask(), '1');
      await tap('Yes');
      await show(ask(), '2');
      expect(host.querySelector('.opt')?.getAttribute('aria-pressed')).toBe('true');
   });
});

describe('Home', () => {
   const due = (days: number, more: Partial<DashboardV2Due> = {}): DashboardV2Due => ({
      id: 'd',
      amount: 10,
      daysRemaining: days,
      deadline: '2026-12-29T15:59:59Z',
      zone: 'Asia/Manila',
      lenderName: 'Maria Santos',
      isOverdue: days < 0,
      ...more
   });
   it('paying comes first from 3 days before, money before that', () => {
      expect([14, 4, 3, 0].map((d) => moneyGoesFirst([due(d)]))).toEqual([true, true, false, false]);
   });
   it('a late loan says which day it was due', async () => {
      await show(h(PayBlock, { dues: [due(-3)], copy: homeCopy('en') }));
      expect(host.querySelector('[data-testid="pay-by"]')?.textContent).toBe('Was dueDec 29');
      await show(h(PayBlock, { dues: [due(3)], copy: homeCopy('en') }));
      expect(host.querySelector('[data-testid="pay-by"]')?.textContent).toBe('Pay byDec 29');
   });
   it('the big number says what it is', () => {
      expect(homeCopy('en').available).toBe('You can borrow');
   });
});

it('Repay says what is there already and what is still to add', async () => {
   await show(h(WalletSoFar, { usd: 18.4, rest: 102.6 }));
   expect(text()).toBe('In your wallet: $18.40Still to add: $102.60');
   await show(h(WalletSoFar, { usd: 0 }));
   expect(text()).toBe('In your wallet: $0.00');
});
