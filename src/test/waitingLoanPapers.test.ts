// The wait on the loan form's papers list and on the "Help Moodeng say yes" sheet: one send per tap, the list says it is
// being read (after a reload too: the server knows), and a send that fails gives the button back. Made-up papers only.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ sendPaper: vi.fn(), fetchMyPapers: vi.fn() }));
const card = vi.hoisted(() => ({ uploadSendFile: vi.fn(), readSendFile: vi.fn() }));
vi.mock('@/lib/papersApi', async (orig) => ({
   ...(await orig<object>()),
   sendPaper: api.sendPaper,
   fetchMyPapers: api.fetchMyPapers,
   sessionUserId: async () => null,
   fetchPaperNotes: async () => ({})
}));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/evidence/cardSend', async (orig) => ({ ...(await orig<object>()), ...card }));

import SharkChompPage from '@/app/chomp/page';
import type { MyPapers } from '@/lib/papersStep';
import HelpSendSheet from '@/views/dashboard-v2/components/HelpSendSheet';
import PapersStep from '@/views/dashboard/components/PapersStep';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type On = Extract<MyPapers, { on: true }>;
const list = (state: string) =>
   ({ on: true, park: true, papers: [{ id: 'papers_payslips', label: 'Payslips', hint: 'H', state, code: null, days: null, doc: null }] }) as unknown as On;

let host: HTMLElement;
let root: Root;
const mount = (el: ReactElement) => act(async () => root.render(el));
const flush = (ms = 20) => act(async () => new Promise((r) => setTimeout(r, ms)));
const title = () => host.querySelector('[data-testid=reading-wait] [role=status]')?.textContent ?? null;
/** Two picks before React has drawn anything in between: both reach the very same handler. */
const pickTwiceAtOnce = (el: HTMLInputElement, files: File[]) => {
   const key = Object.keys(el).find((k) => k.startsWith('__reactProps$')) as keyof HTMLInputElement;
   const { onChange } = el[key] as unknown as { onChange: (e: unknown) => void };
   Object.defineProperty(el, 'files', { value: files, configurable: true });
   const event = { target: el, currentTarget: el };
   onChange(event);
   Object.defineProperty(el, 'files', { value: files, configurable: true });
   onChange(event);
};
const pickTwice = (el: HTMLInputElement, n = 1) =>
   act(async () => pickTwiceAtOnce(el, Array.from({ length: n }, (_, k) => new File(['x'], `${k}.png`, { type: 'image/png' }))));
const held = <T,>() => {
   let done!: (v: T) => void;
   return { promise: new Promise<T>((r) => (done = r)), done: (v: T) => done(v) };
};
const papers = (initial: On) => h(PapersStep, { language: 'en', reason: 'food', amount: 15, repay: 16.5, initial, onSend: vi.fn(), onBack: vi.fn() });

beforeEach(() => {
   for (const f of [...Object.values(api), ...Object.values(card)]) f.mockReset();
   api.fetchMyPapers.mockResolvedValue(null);
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

describe('the loan form’s papers', () => {
   const input = () => host.querySelector('input[type=file]:not([capture])') as HTMLInputElement;
   it('one send however often they pick; it says which file is on its way, then that it is being read', async () => {
      const sent = held<{ ok: true }>();
      api.sendPaper.mockReturnValue(sent.promise);
      await mount(papers(list('missing')));
      await flush();
      expect(title()).toBeNull();
      await pickTwice(input(), 2);
      expect(api.sendPaper).toHaveBeenCalledTimes(1);
      expect(title()).toBe('Sending 1 of 2…');
      expect((host.querySelector('[data-testid=papers-send]') as HTMLButtonElement).disabled).toBe(true);
      await act(async () => (api.sendPaper.mock.calls[0][2] as { onFileDone: () => void }).onFileDone());
      expect(title()).toBe('Sending 2 of 2…');
      api.fetchMyPapers.mockResolvedValue(list('reading'));
      await act(async () => sent.done({ ok: true }));
      await flush();
      expect(title()).toBe('Reading your papers…');
   });
   it('opened again while it is being read: the same wait, and no place to send that paper again', async () => {
      await mount(papers(list('reading')));
      expect(title()).toBe('Reading your papers…');
      expect(input()).toBeNull();
   });
   it('another paper is still open: the one being read says so on its own row, and the open one can be sent', async () => {
      const two = list('reading');
      two.papers.push({ ...two.papers[0], id: 'papers_bill', label: 'The bill', state: 'missing' });
      await mount(papers(two));
      expect(title()).toBeNull();
      expect(host.textContent).toContain('No need to send again.');
      expect(input()).toBeTruthy();
   });
   it('the send fails: the wait goes, the paper can be added again', async () => {
      api.sendPaper.mockResolvedValue({ ok: false, error: 'failed' });
      await mount(papers(list('missing')));
      await flush();
      await pickTwice(input());
      await flush();
      expect(title()).toBeNull();
      expect(host.querySelector('[role=alert]')?.textContent).toBeTruthy();
      expect(input()).toBeTruthy();
      await pickTwice(input());
      expect(api.sendPaper).toHaveBeenCalledTimes(2);
   });
});

describe('the "Help Moodeng say yes" sheet', () => {
   it('one send, the wait, then their button again when it could not be read', async () => {
      const read = held<unknown>();
      card.uploadSendFile.mockResolvedValue('u/bill.png');
      card.readSendFile.mockReturnValue(read.promise);
      const onClose = vi.fn();
      await mount(
         h(HelpSendSheet, {
            card: 'bill',
            title: 'Your bill',
            hippo: '/x.webp',
            button: 'Add my bill',
            language: 'en',
            onClose,
            onDone: vi.fn(),
            onNotNow: vi.fn(),
            onCall: vi.fn()
         } as unknown as Parameters<typeof HelpSendSheet>[0])
      );
      await pickTwice(host.querySelector('input[type=file]') as HTMLInputElement);
      await flush();
      expect(card.uploadSendFile).toHaveBeenCalledTimes(1);
      expect(title()).toBe('Reading your papers…');
      await act(async () => (host.querySelector('[data-testid=help-send-sheet]') as HTMLElement).click());
      expect(onClose).not.toHaveBeenCalled();
      await act(async () => read.done({ ok: true, readable: false, reason: 'unreadable' }));
      expect(title()).toBeNull();
      expect(host.querySelector('button')).toBeTruthy();
   });
});

describe('Shark Chomp inside the wait', () => {
   beforeEach(() => {
      vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
   });
   afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
   });
   it('fills its box, and takes no call bar from the address of the page below', async () => {
      const at = `/chomp?at=${new Date(Date.now() + 10 * 60_000).toISOString()}&join=https://zoom.us/j/1`;
      const game = (embedded: boolean) => h(MemoryRouter, { initialEntries: [at], key: String(embedded) }, h(SharkChompPage, { embedded }));
      const joins = () => host.querySelectorAll('a[href*="zoom.us"]').length;
      await mount(game(false));
      await flush();
      expect(joins()).toBeGreaterThan(0);
      await mount(game(true));
      await flush();
      expect(joins()).toBe(0);
      expect(host.querySelector('main')).toBeNull();
      expect(host.firstElementChild?.className).toContain('absolute');
   });
});
