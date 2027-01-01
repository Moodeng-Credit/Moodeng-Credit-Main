// A page that reloads itself in the middle (staleChunkReload.ts) costs nothing: what was typed or picked is there again, and a
// file or recording that could not survive is said. And a payment that went through and is not written down yet.
// Every name, id and amount here is made up.
import { existsSync } from 'node:fs';

import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sentAmount, waitingRepayments } from '@/components/PendingPaymentLine';
import { PendingPaymentLine } from '@/components/PendingPaymentLine';
import { TOAST_CONFIGS } from '@/components/ToastSystem/config/toastConfig';
import { isToastActionAvailable } from '@/components/ToastSystem/config/utils';

import { HistoryCard, TypeBox } from '@/app/screen/intake/interviewCards/cards';
import { AnswerRecorder } from '@/app/screen/page';
import GuideCards, { type GuideCard } from '@/components/guide/GuideCards';
import { clearPendingBasePayment, markPendingBasePaymentHeld, registerPendingBasePayment } from '@/lib/basePayReconciliation';
import { dropKept, readKept, useKept, useLostFile, writeKept } from '@/lib/keptField';
import { reloadOnceForStaleChunk } from '@/lib/staleChunkReload';
import { PAPER_PICTURE } from '@/views/account/SentPapers';
import JobStep from '@/views/dashboard/components/JobStep';
import SickStep from '@/views/dashboard/components/SickStep';
import WhyNowStep from '@/views/dashboard/components/WhyNowStep';

vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useSelector: (pick: (s: unknown) => unknown) =>
      pick({ auth: { user: { id: 'u1' } }, loans: { loans: { gloans: [{ id: 'l1', repaidAmount: 4 }] } } })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const show = (el: ReactElement) => act(async () => root.render(h(MemoryRouter, null, el)));
/** The page is gone at once: no React clean-up runs, only what the tab stored is left. */
const reload = async (el: ReactElement) => {
   const left = { ...window.sessionStorage };
   await act(async () => root.unmount());
   window.sessionStorage.clear();
   for (const [key, value] of Object.entries(left)) window.sessionStorage.setItem(key, value as string);
   root = createRoot(host);
   await show(el);
};
const tap = async (t: string) => {
   const el = [...host.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes(t));
   if (!el) throw new Error(`no "${t}" in: ${text()}`);
   await act(async () => el.click());
};
const type = (sel: string, value: string) =>
   act(async () => {
      const el = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel)!;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
   });
const valueOf = (sel: string) => host.querySelector<HTMLInputElement>(sel)?.value;

beforeEach(() => {
   window.sessionStorage.clear();
   window.localStorage.clear();
   window.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   document.getElementById('page-needs-reload')?.remove();
   vi.useRealTimers();
});

describe('kept for this tab', () => {
   const Field = () => {
      const [v, set] = useKept('t:a', 'start');
      return h('input', { value: v, onChange: (e: { target: { value: string } }) => set(e.target.value) });
   };
   it('a field comes back with what was typed, and only after something was', async () => {
      await show(h(Field));
      expect(window.sessionStorage).toHaveLength(0);
      await type('input', 'market vendor');
      await reload(h(Field));
      expect(valueOf('input')).toBe('market vendor');
      dropKept('t:');
      expect(readKept('t:a')).toBeNull();
   });
   it('is not kept for more than a day', () => {
      vi.useFakeTimers();
      writeKept('t:a', 'x');
      vi.setSystemTime(Date.now() + 25 * 3_600_000);
      expect(readKept('t:a')).toBeNull();
   });
   it('a chosen file is said to be gone only after a reload, never after it was sent', async () => {
      const Pick = ({ held }: { held: boolean }) => h('p', null, useLostFile('t:f', held).lost ? 'gone' : 'fine');
      await show(h(Pick, { held: true }));
      expect(text()).toBe('fine');
      await reload(h(Pick, { held: false }));
      expect(text()).toBe('gone');
      await show(h(Pick, { held: true }));
      await show(h(Pick, { held: false }));
      await reload(h(Pick, { held: false }));
      expect(text()).toBe('fine');
   });
});

describe('the loan form', () => {
   it('the job, the "why now" words and the sickness answers are there again', async () => {
      const job = h(JobStep, { onBack: () => undefined, onSave: async () => undefined });
      await show(job);
      await type('input', 'Fish vendor');
      await reload(job);
      expect(valueOf('input')).toBe('Fish vendor');

      const sick = h(SickStep, { onBack: () => undefined, onDone: () => undefined });
      await show(sick);
      const first = host.querySelector('h3')?.textContent;
      await act(async () => host.querySelectorAll<HTMLElement>('[role=radio]')[0].click());
      const second = host.querySelector('h3')?.textContent;
      expect(second).not.toBe(first);
      await reload(sick);
      expect(host.querySelector('h3')?.textContent).toBe(second);
   });
   it('"Why now?" keeps the pick, and forgets it once it is sent', async () => {
      const onNext = vi.fn();
      const step = h(WhyNowStep, { onNext });
      await show(step);
      const pick = () => host.querySelector<HTMLElement>('[role=radio][aria-checked=true],button[aria-pressed=true]');
      await act(async () => host.querySelector<HTMLElement>('[role=radio],button[aria-pressed]')?.click());
      const words = pick()?.textContent;
      expect(words).toBeTruthy();
      await reload(step);
      expect(pick()?.textContent).toBe(words);
      await tap('Next');
      expect(onNext).toHaveBeenCalledTimes(1);
      expect(readKept('loan:why')).toBeNull();
   });
});

describe('the interview', () => {
   it('words typed instead of a video', async () => {
      const box = h(TypeBox, { lang: 'en', keep: 'iv-typed:x', onSend: () => undefined });
      await show(box);
      await type('input', 'I sell fish');
      await reload(box);
      expect(valueOf('input')).toBe('I sell fish');
   });
   it('pages that were picked and not sent are said', async () => {
      writeKept('iv-pages', true);
      await show(h(HistoryCard, { lang: 'en', said: true, busy: false, max: 8, stage: () => undefined, onSend: () => undefined }));
      expect(at('lost-pages')?.textContent).toBe('The page was loaded again. Please pick your pictures again.');
   });
   it('a recording that was not sent is said, with no blame', async () => {
      const recorder = h(AnswerRecorder, { busy: false, keepKey: 'x:intro', onUse: () => undefined } as never);
      writeKept('rec-clip:x:intro', true);
      await show(recorder);
      expect(at('lost-recording')?.textContent).toBe('The page was loaded again. Please record this answer again.');
   });
});

describe('a reload that did not help', () => {
   it('one plain screen with one button, in their language', () => {
      window.localStorage.setItem('md_locale', 'fil');
      window.sessionStorage.setItem('moodeng_stale_chunk_reload', String(Date.now() - 5000));
      reloadOnceForStaleChunk();
      reloadOnceForStaleChunk();
      const box = document.getElementById('page-needs-reload')!;
      expect(document.querySelectorAll('#page-needs-reload')).toHaveLength(1);
      expect(box.querySelectorAll('button')).toHaveLength(1);
      expect(box.textContent).toContain('Subukan ulit');
   });
   it('something missing in the background never covers a page that works', async () => {
      window.sessionStorage.setItem('moodeng_stale_chunk_reload', String(Date.now() - 5000));
      reloadOnceForStaleChunk('page');
      await new Promise((done) => setTimeout(done, 20));
      expect(document.getElementById('page-needs-reload')).toBeNull();
   });
});

describe('a payment that is not written down yet', () => {
   const pay = (more = {}) =>
      registerPendingBasePayment({ kind: 'repay', id: 'p1', loanId: 'l1', userId: 'u1', repaidAmount: 11, repaymentStatus: 'Paid', ...more } as never);
   const age = (ms: number) => {
      const key = 'moodeng.pendingBasePayments.v1';
      const all = JSON.parse(window.localStorage.getItem(key)!);
      window.localStorage.setItem(key, JSON.stringify(all.map((e: object) => ({ ...e, createdAt: Date.now() - ms }))));
   };
   it('one quiet line with the amount of this payment, and it goes when the entry goes', async () => {
      vi.useFakeTimers();
      pay();
      age(120_000);
      await show(h(PendingPaymentLine));
      expect(at('pending-payment')?.textContent).toBe('Your payment was sent. $7.00 We are writing it down. Do not pay again.Message us');
      markPendingBasePaymentHeld('p1');
      await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
      expect(text()).toContain('Our team is checking it. Do not pay again.');
      clearPendingBasePayment('p1');
      await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
      expect(at('pending-payment')).toBeNull();
   });
   it('says nothing for someone else, for a payment Base called failed, or in its first minute', () => {
      const now = Date.now();
      const entry = { kind: 'repay', id: 'p', loanId: 'l1', userId: 'u1', repaidAmount: 11, repaymentStatus: 'Paid', createdAt: now - 120_000 } as never;
      expect(waitingRepayments([entry], 'u1', now)).toHaveLength(1);
      expect(waitingRepayments([entry], 'u2', now)).toHaveLength(0);
      expect(waitingRepayments([{ ...(entry as object), failedSince: now } as never], 'u1', now)).toHaveLength(0);
      expect(waitingRepayments([{ ...(entry as object), createdAt: now - 1000 } as never], 'u1', now)).toHaveLength(0);
      expect(sentAmount(entry, [])).toBeNull();
   });
   it('the message has a person to write to', () => {
      const config = TOAST_CONFIGS.payment_recording;
      expect(config.title).toBe('Payment sent');
      expect(isToastActionAvailable(config.buttonAction)).toBe(true);
   });
});

describe('the guide cards', () => {
   const cards = (ready: boolean, more: Partial<GuideCard> = {}): GuideCard[] => [
      { key: 'paste', title: 'Paste', canContinue: ready, waitsFor: 'Paste your address first', doneLabel: 'Next', ...more },
      { key: 'last', title: 'Last', doneLabel: 'I got my pesos' }
   ];
   const guide = (list: GuideCard[]) => h(GuideCards, { appName: 'App', cards: list, onOpenApp: () => undefined, onFinish: () => undefined });
   it('a tap too early says what comes first, and does not go on', async () => {
      await show(guide(cards(false)));
      await tap('Next');
      expect(text()).toContain('Paste your address first');
      expect(host.querySelector('[data-guide-card] h3')?.textContent).toBe('Paste');
   });
   it('"Not yet" is a plain second way, and does not finish the card', async () => {
      const onTap = vi.fn();
      await show(guide(cards(true, { second: { label: 'Not yet', onTap } })));
      await tap('Not yet');
      expect(onTap).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-guide-card] h3')?.textContent).toBe('Paste');
   });
});

describe('My papers', () => {
   it('every kind has a picture that is in the app', () => {
      for (const file of Object.values(PAPER_PICTURE)) expect(existsSync(`public${file}`), file).toBe(true);
   });
});
