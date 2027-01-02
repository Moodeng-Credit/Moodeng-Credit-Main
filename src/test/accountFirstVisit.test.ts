// The Account page on a phone that never showed it: the list under the wallet card comes once "Recent activity" is known (made-up wallet).
import { act, type ComponentType, createElement as h } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

import { writeSlotHeight } from '@/components/ReservedSlot';
import { FIRST_VISIT_WAIT_MS, useFirstVisitWait } from '@/views/account/useFirstVisitWait';
import WalletActivity from '@/views/account/WalletActivity';

const USER = { id: 'u1', walletAddress: '0x1111111111111111111111111111111111111111', walletProvider: 'openfort' };
const store = configureStore({ reducer: { auth: () => ({ user: USER }) } });
let host: HTMLDivElement;
let root: Root;
let answer: (rows: number | 'fails') => Promise<void>;

function Page({ card = true }: { card?: boolean }) {
   const { waits, onAnswered } = useFirstVisitWait(USER.id, card);
   return h('div', null, card ? h(WalletActivity as ComponentType<{ onAnswered: () => void }>, { onAnswered }) : null, h('p', { className: waits ? 'invisible' : '', id: 'list' }, 'Account Settings'));
}
const open = async (card = true) => {
   act(() => root?.unmount());
   root = createRoot(host);
   await act(async () => root.render(h(Provider, { store } as never, h(Page, { card }))));
};
const isSeen = () => !host.querySelector('#list')!.classList.contains('invisible');

beforeEach(() => {
   window.localStorage.clear();
   vi.useFakeTimers();
   const waiting: Array<{ done: (v: unknown) => void; no: (e: Error) => void; isIn: boolean }> = [];
   vi.stubGlobal('fetch', (_: string, o: { body: string }) => new Promise((done, no) => waiting.push({ done, no, isIn: o.body.includes('toAddress') })));
   answer = (rows) =>
      act(async () => {
         for (const w of waiting.splice(0)) {
            if (rows === 'fails') w.no(new Error('down'));
            else
               w.done({
                  ok: true,
                  json: async () => ({
                     result: { transfers: w.isIn ? Array.from({ length: rows }, (_x, i) => ({ value: 15, hash: `0x${i}`, metadata: { blockTimestamp: '2026-12-20T00:00:00Z' } })) : [] }
                  })
               });
         }
         await vi.advanceTimersByTimeAsync(0);
      });
   host = document.createElement('div');
   document.body.append(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
   vi.unstubAllGlobals();
});

describe('the first visit', () => {
   it('has its place from the start and is seen together with the activity', async () => {
      await open();
      expect([host.querySelector('#list') !== null, isSeen()]).toEqual([true, false]);
      await answer(3);
      expect([host.querySelectorAll('li').length, isSeen()]).toEqual([3, true]);
   });
   it.each([[0], ['fails' as const]])('nothing to list (%s): the list is there at once', async (rows) => {
      await open();
      await answer(rows);
      expect([host.querySelector('ul'), isSeen()]).toEqual([null, true]);
   });
   it('no answer: never longer than two seconds', async () => {
      await open();
      await act(async () => void (await vi.advanceTimersByTimeAsync(FIRST_VISIT_WAIT_MS - 1)));
      expect(isSeen()).toBe(false);
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
      expect(isSeen()).toBe(true);
   });
   it('no wallet card, nothing to wait for', async () => {
      await open(false);
      expect(isSeen()).toBe(true);
   });
});
describe('later visits never wait', () => {
   it('also for somebody without activity', async () => {
      await open();
      await answer(0);
      await open();
      expect(isSeen()).toBe(true);
   });
   it('a height is remembered from before this rule', async () => {
      writeSlotHeight(USER.id, 'account-1', 182);
      await open();
      expect(isSeen()).toBe(true);
   });
});
