// "We are reading your papers": the wait on the upload steps (src/components/waiting, src/lib/waiting). The first tap
// locks, the screen changes before any network answer, a reload shows the same wait without a new send, a read that fails
// unlocks with one next step, and the game over the page never touches the read. Made-up files only.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 30_000 });

const api = vi.hoisted(() => ({
   fetchStatementState: vi.fn(),
   openStatement: vi.fn(),
   markStatement: vi.fn(async () => true),
   submitStatement: vi.fn(),
   uploadStatementFiles: vi.fn(),
   readStatement: vi.fn(),
   hasOwnVideo: vi.fn(async () => false)
}));
const blank = vi.hoisted(() => ({ isBlankImageFile: vi.fn(), isBlankPixels: () => false }));
const load = vi.hoisted(() => ({ retry: vi.fn() }));
vi.mock('@/lib/statement/api', () => api);
vi.mock('@/lib/statement/blank', () => blank);
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: vi.fn(async () => ({ data: null, error: null })) }) }));
vi.mock('@/components/support/MessengerChatButton', () => ({ messengerSupportLinkProps: () => ({ href: '#m', onClick: () => undefined }) }));
vi.mock('@/lib/lazyPage', async (orig) => ({ ...(await orig<object>()), loadWithRetry: load.retry }));

import StatementStep from '@/components/statement/StatementStep';
import ReadingWait from '@/components/waiting/ReadingWait';
import WaitGameHost from '@/components/waiting/WaitGameHost';
import { filipinoByScreen } from '@/i18n/coverage/byScreen/fil';
import { indonesianByScreen } from '@/i18n/coverage/byScreen/id';
import { thaiByScreen } from '@/i18n/coverage/byScreen/th';
import { vietnameseByScreen } from '@/i18n/coverage/byScreen/vi';
import type { StatementState } from '@/lib/statement/machine';
import { keepRunningRead, RUNNING_READ_MS, runningReadOf } from '@/lib/statement/readResume';
import { STATEMENT_STRINGS } from '@/lib/statement/strings';
import { clockOf, sendingOf, WAIT_COPY } from '@/lib/waiting/copy';
import { closeWaitGame, openWaitGame, startWait, waitEnded, waitGameNow } from '@/lib/waiting/waitGame';

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
const settle = async (ms = 40) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const wait = () => container.querySelector('[data-testid=reading-wait]') as HTMLElement | null;
const title = () => wait()?.querySelector('[role=status]')?.textContent ?? null;
const buttons = (within: ParentNode = container) => Array.from(within.querySelectorAll('button')) as HTMLButtonElement[];
const button = (text: string, within: ParentNode = container) => buttons(within).find((b) => b.textContent?.trim() === text);
const line = () => Array.from(container.querySelectorAll('[data-testid=dialogue] .line')).map((l) => l.getAttribute('aria-label')).join(' ');
const input = () => (container.querySelector('[data-testid=statement-file-input]') ?? container.querySelector('[data-testid=file-input]')) as HTMLInputElement;
const png = (n: string) => new File(['x'], n, { type: 'image/png' });
/** A pick, exactly as the phone reports it; not waited for. */
const pick = (el: HTMLInputElement, files: File[]) => {
   Object.defineProperty(el, 'files', { value: files, configurable: true });
   el.dispatchEvent(new Event('change', { bubbles: true }));
};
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
const held = <T,>() => {
   let done!: (v: T) => void;
   return { promise: new Promise<T>((r) => (done = r)), done: (v: T) => done(v) };
};

const STATE: StatementState = { required: true, stale: true, last_at: null, reason: 'never', source_hint: null, min_days: 28, refresh_days: 30, open_id: null, test: false, proof_required: false };
const GOOD = {
   ok: true,
   files: [{ path: 'u/a.png', from: null, to: null, problem: null }],
   problem: null,
   doc_word: null,
   locked_path: null,
   coverage: { days: 30, complete: true, all: true, seen: [{ from: '2026-11-01', to: '2026-11-30' }], need: [], window: { from: '2026-11-01', to: '2026-11-30' } }
};
const step = (state: Partial<StatementState> = {}) =>
   h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, ...state }, token: 'a'.repeat(32), onDone: vi.fn() });
const RUNNING = { statementId: 'st-1', paths: ['u/a.png', 'u/b.png'], tryId: 'try-1', pages: 2, counted: [] as string[] };

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.localStorage.clear();
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
   for (const f of Object.values(api)) f.mockReset();
   api.openStatement.mockImplementation(async () => 'st-1');
   api.markStatement.mockImplementation(async () => true);
   api.hasOwnVideo.mockImplementation(async () => false);
   api.uploadStatementFiles.mockImplementation(async (_w: unknown, f: File[]) => f.map((_x, i) => `u/${i}.png`));
   blank.isBlankImageFile.mockReset();
   blank.isBlankImageFile.mockImplementation(async () => false);
   load.retry.mockReset();
   load.retry.mockImplementation(async () => ({ default: () => h('button', { type: 'button' }, 'Chomp') }));
});
afterEach(async () => {
   vi.useRealTimers();
   await act(async () => {
      closeWaitGame();
      root.unmount();
   });
   await settle(30);
   container.remove();
});

describe('what the wait says', () => {
   it('being read: that we are reading, how long, no need to send again, and how long it has been; never a percentage', async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      await mount(h(ReadingWait, { lang: 'en' }));
      expect(title()).toBe('Reading your papers…');
      expect(wait()!.textContent).toContain('This can take a minute or two.');
      expect(wait()!.textContent).toContain('No need to send again.');
      const clock = () => container.querySelector('[data-testid=wait-clock]');
      expect(clock()!.textContent).toBe('0:00');
      expect(clock()!.getAttribute('aria-hidden')).toBe('true');
      await act(async () => vi.advanceTimersByTime(7000));
      expect(clock()!.textContent).toBe('0:07');
      await act(async () => vi.advanceTimersByTime(55_000));
      expect(title()).toBe('Still reading your papers…');
      expect(wait()!.textContent).not.toContain('%');
   });
   it('being sent: which file is on its way, only while the phone is counting files', async () => {
      await mount(h(ReadingWait, { lang: 'en', stage: 'sending', progress: { done: 1, total: 6 } }));
      expect(title()).toBe('Sending 2 of 6…');
      await mount(h(ReadingWait, { lang: 'en', stage: 'sending', progress: { done: 6, total: 6 } }));
      expect(title()).toBe('Sending your papers…');
      await mount(h(ReadingWait, { lang: 'en', stage: 'sending', progress: { done: 0, total: 1 } }));
      expect(title()).toBe('Sending your papers…');
   });
   it('after a reload it keeps counting from when they sent it; a page left open for hours has no clock', async () => {
      await mount(h(ReadingWait, { lang: 'en', since: Date.now() - 20_500 }));
      expect(container.querySelector('[data-testid=wait-clock]')!.textContent).toBe('0:20');
      await mount(h(ReadingWait, { lang: 'en', since: Date.now() - 5 * 3_600_000 }));
      expect(container.querySelector('[data-testid=wait-clock]')).toBeNull();
      expect(clockOf(92_000)).toBe('1:32');
      expect(sendingOf(9, 3, 'en')).toBe('Sending 3 of 3…');
   });
   it('every line is there in Filipino, Bahasa, Thai and Vietnamese', () => {
      const lists = { fil: filipinoByScreen, id: indonesianByScreen, th: thaiByScreen, vi: vietnameseByScreen };
      const lines = [...Object.values(WAIT_COPY).filter((l) => l !== WAIT_COPY.close).map((l) => l.en), STATEMENT_STRINGS.u_wait.en, 'Sending 1 of 3…'];
      for (const [name, list] of Object.entries(lists)) for (const en of lines) expect(list[en], `${name}: ${en}`).toBeTruthy();
      for (const l of Object.values(WAIT_COPY)) expect(l.fil).not.toBe(l.en);
   });
});

describe('the first tap locks', () => {
   it('the wait is on screen before any answer, and a second pick that slips in does nothing', async () => {
      const check = held<boolean>();
      const opened = held<string>();
      blank.isBlankImageFile.mockReturnValue(check.promise);
      api.openStatement.mockReturnValue(opened.promise);
      const sent = held<string[]>();
      api.uploadStatementFiles.mockReturnValue(sent.promise);
      api.readStatement.mockReturnValue(new Promise(() => undefined));
      await mount(step());
      await settle();
      const el = input();
      await act(async () => pickTwiceAtOnce(el, [png('1.png'), png('2.png')]));
      // Nothing has answered yet: not the picture check, not the database, not the upload.
      expect(title()).toBe('Sending 1 of 2…');
      expect(line()).toBe('Thank you! You can wait here while I read.');
      expect(button('Play while you wait')).toBeTruthy();
      expect(container.querySelector('[data-main]:not([disabled])')).toBeNull();
      await act(async () => (check.done(false), opened.done('st-1')));
      await settle();
      expect(api.uploadStatementFiles).toHaveBeenCalledTimes(1);
      const oneMore = api.uploadStatementFiles.mock.calls[0][2] as () => void;
      await act(async () => oneMore());
      expect(title()).toBe('Sending 2 of 2…');
      await act(async () => sent.done(['u/a.png', 'u/b.png']));
      await settle();
      expect(title()).toBe('Reading your papers…');
      expect(api.readStatement).toHaveBeenCalledTimes(1);
   });
   it('the upload fails: the wait goes away and there is one main button', async () => {
      api.uploadStatementFiles.mockResolvedValue(null);
      await mount(step());
      await settle();
      await act(async () => pick(input(), [png('1.png')]));
      await settle(60);
      expect(wait()).toBeNull();
      expect(container.querySelectorAll('[data-main]').length).toBe(1);
      expect(api.readStatement).not.toHaveBeenCalled();
   });
   it('the read fails: one next step; "Try again" tapped twice reads once more, with nothing uploaded again', async () => {
      api.readStatement.mockResolvedValueOnce(null);
      await mount(step());
      await settle();
      await act(async () => pick(input(), [png('1.png')]));
      await settle(60);
      expect(wait()).toBeNull();
      // Continue is the gold button at once; Try again is the quiet link (nothing reads while they wait).
      const again = button('Try again')!;
      expect(again.hasAttribute('data-main')).toBe(false);
      expect(button('Continue')!.hasAttribute('data-main')).toBe(true);
      api.readStatement.mockReturnValue(new Promise(() => undefined));
      await act(async () => (again.click(), again.click()));
      expect(title()).toBe('Reading your papers…');
      expect(api.readStatement).toHaveBeenCalledTimes(2);
      expect(api.uploadStatementFiles).toHaveBeenCalledTimes(1);
   });
});

describe('a reload while it is being read', () => {
   it('the same wait from the first moment, the same read picked up, nothing sent', async () => {
      keepRunningRead({ ...RUNNING, startedAt: Date.now() - 30_000 });
      const answer = held<unknown>();
      api.readStatement.mockReturnValue(answer.promise);
      await mount(step({ open_id: 'st-1' }));
      expect(title()).toBe('Reading your papers…');
      expect(container.querySelector('[data-testid=wait-clock]')!.textContent).toMatch(/^0:3\d$/);
      await settle();
      expect(api.readStatement).toHaveBeenCalledTimes(1);
      expect(api.readStatement).toHaveBeenCalledWith('st-1', RUNNING.paths, { tryId: 'try-1', resume: true });
      expect(api.uploadStatementFiles).not.toHaveBeenCalled();
      await act(async () => answer.done(GOOD));
      await settle(60);
      expect(wait()).toBeNull();
      expect(line()).toContain('I can see all 30 days.');
      expect(runningReadOf('st-1')).toBeNull();
   });
   it('leaving while it is read keeps it; the answer seen here does not', async () => {
      const answer = held<unknown>();
      api.readStatement.mockReturnValue(answer.promise);
      await mount(step());
      await settle();
      await act(async () => pick(input(), [png('1.png')]));
      await settle(60);
      expect(runningReadOf('st-1')?.paths).toEqual(['u/0.png']);
      await mount(h('div'));
      await act(async () => answer.done(GOOD));
      await settle();
      expect(runningReadOf('st-1')?.paths).toEqual(['u/0.png']);
   });
   it('another statement, too old, or unreadable: they start from the card', () => {
      const now = Date.now();
      keepRunningRead({ ...RUNNING, startedAt: now });
      expect(runningReadOf('st-2')).toBeNull();
      keepRunningRead({ ...RUNNING, startedAt: now - RUNNING_READ_MS - 1 });
      expect(runningReadOf('st-1')).toBeNull();
      window.localStorage.setItem('moodeng_statement_read', '{oops');
      expect(runningReadOf('st-1')).toBeNull();
      expect(runningReadOf(null)).toBeNull();
   });
});

describe('the game over the page', () => {
   const dialog = () => document.querySelector('[data-testid=wait-game]') as HTMLElement | null;
   const open = async () => {
      await mount(h('div', null, h(ReadingWait, { lang: 'en' }), h(WaitGameHost)));
      await act(async () => button('Play while you wait')!.click());
      await settle();
   };
   it('opens on a tap only, over the page, and the page below cannot be tapped', async () => {
      await mount(h('div', null, h(ReadingWait, { lang: 'en' }), h(WaitGameHost)));
      expect(load.retry).not.toHaveBeenCalled();
      await act(async () => button('Play while you wait')!.click());
      await settle();
      expect(dialog()!.getAttribute('aria-modal')).toBe('true');
      expect(button('Chomp', dialog()!)).toBeTruthy();
      expect(container.hasAttribute('inert')).toBe(true);
      await act(async () => button('Back', dialog()!)!.click());
      await settle();
      expect(dialog()).toBeNull();
      expect(container.hasAttribute('inert')).toBe(false);
   });
   it('the read ends: the round stays, a button says so, and only that button closes it', async () => {
      await open();
      await act(async () => waitEnded(true));
      await mount(h('div', null, h('p', null, 'What I read'), h(WaitGameHost)));
      expect(button('Chomp', dialog()!)).toBeTruthy();
      expect(dialog()!.querySelector('[role=status]')!.textContent).toBe('Your papers are ready');
      await act(async () => button('Your papers are ready', dialog()!)!.click());
      expect(dialog()).toBeNull();
      expect(container.textContent).toBe('What I read');
   });
   it('it could not be read, or nobody said how it ended: never "ready"', async () => {
      const over = startWait();
      expect(waitGameNow().stage).toBe('reading');
      waitEnded(false);
      expect(waitGameNow().stage).toBe('back');
      over();
      startWait()();
      expect(waitGameNow().stage).toBe('back');
      const next = startWait();
      expect(waitGameNow().stage).toBe('reading');
      next();
   });
   it('Escape and the phone’s Back close the game and nothing else', async () => {
      const onKey = vi.fn();
      const onPop = vi.fn();
      document.addEventListener('keydown', onKey);
      window.addEventListener('popstate', onPop);
      await open();
      await act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
      await settle(60);
      expect(dialog()).toBeNull();
      expect(onKey).not.toHaveBeenCalled();
      await act(async () => openWaitGame('en'));
      await settle();
      await act(async () => window.history.back());
      await settle(60);
      expect(dialog()).toBeNull();
      expect(onPop).not.toHaveBeenCalled();
      expect(wait()).toBeTruthy();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPop);
   });
   it('the game does not load: a plain line and the way back; the wait below goes on', async () => {
      load.retry.mockRejectedValue(new Error('offline'));
      vi.resetModules();
      const { default: FreshHost } = await import('@/components/waiting/WaitGameHost');
      const store = await import('@/lib/waiting/waitGame');
      await mount(h('div', null, h(ReadingWait, { lang: 'en' }), h(FreshHost)));
      await act(async () => store.openWaitGame('en'));
      await settle();
      expect(dialog()!.textContent).toContain('The game did not open.');
      await act(async () => store.closeWaitGame());
      await settle();
      expect(dialog()).toBeNull();
      expect(title()).toBe('Reading your papers…');
   });
});
