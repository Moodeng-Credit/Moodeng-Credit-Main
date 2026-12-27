// Papers go through the website, never the Messenger chat (George, 2026-12-16):
//   - blocked photos inside Facebook's browser → "Open in Chrome" with the no-sign-in send link, copied on the tap;
//     when nothing opened, the ⋮ menu guide, with the send link as the page's address meanwhile (that menu opens it),
//   - an iPhone gets the Safari guide at once; a real browser gets the send page and its link,
//   - no send link (switch off / signed out): this very page, and no "no sign-in" promise,
//   - the send page: choose → Send → "I'm reading it" → the answer by itself; unknown / old link; password; blocked photos.
import { act, type FunctionComponent, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SendInBrowser } from '@/components/SendInBrowser';

import ProofRequestPage, { type ProofPagePreview } from '@/app/proof/page';
import { PROOF_PAGE_SAMPLE } from '@/app/proof/sample';
import { PickerHelp } from '@/app/screen/PickerHelp';
import SendPage from '@/app/send/page';
import { parseSendLink } from '@/lib/sendLink';
import { closeWaitGame, openWaitGame, waitGameNow } from '@/lib/waiting/waitGame';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = 'ab12'.repeat(6);
const LINK = `${window.location.origin}/send/${TOKEN}`;
const env = vi.hoisted(() => ({
   info: {} as Record<string, unknown>,
   chrome: [] as string[],
   failed: null as null | (() => void),
   copied: [] as string[]
}));
const api = vi.hoisted(() => ({ fetchMySendLink: vi.fn(), fetchSendLink: vi.fn(), sendThroughLink: vi.fn() }));
vi.mock('@/lib/inAppBrowser', async (real) => ({
   ...(await real<object>()),
   detectInAppBrowser: () => env.info,
   openInChrome: (url: string) => (env.chrome.push(url), true),
   watchForFailedHandOff: (cb: () => void) => ((env.failed = cb), () => undefined)
}));
vi.mock('@/lib/inAppHandoff', async (real) => ({
   ...(await real<object>()),
   copyTextFromTap: async (text: string) => (env.copied.push(text), { ok: true })
}));
vi.mock('@/lib/sendLink', async (real) => ({ ...(await real<object>()), ...api }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));

const ANDROID = { isInApp: true, os: 'android', appName: 'Facebook', canBreakOut: true };
const IPHONE = { isInApp: true, os: 'ios', appName: 'Messenger', canBreakOut: false };
const CHROME = { isInApp: false, os: 'android', appName: null, canBreakOut: false };

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 0) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
   await settle();
};
const text = () => document.body.textContent ?? '';
const button = (t: string | RegExp) =>
   Array.from(document.body.querySelectorAll('button')).find((b) =>
      typeof t === 'string' ? b.textContent?.trim() === t : t.test(b.textContent ?? '')
   );
const click = async (el: HTMLElement | undefined) => {
   if (!el) throw new Error(`nothing to click in: ${text()}`);
   await act(async () => el.click());
   await settle();
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   env.info = ANDROID;
   env.chrome = [];
   env.copied = [];
   env.failed = null;
   api.fetchMySendLink.mockReset().mockResolvedValue(LINK);
   api.fetchSendLink.mockReset();
   api.sendThroughLink.mockReset();
   window.history.replaceState(null, '', '/loans?x=1');
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

describe('the card where photos don’t open', () => {
   it('Android, Facebook: Open in Chrome copies the send link; nothing opened → the menu guide, the address armed, then put back', async () => {
      const onOpened = vi.fn();
      await mount(h(SendInBrowser, { place: 't', paper: 'papers_history', onCamera: () => undefined, onOpened, waiting: true }));
      expect(api.fetchMySendLink).toHaveBeenCalledWith('papers_history');
      expect(text()).toContain('Add them in Chrome. No sign-in needed.');
      expect(text()).toContain('Or let Facebook use your photos');
      expect(text()).not.toMatch(/Messenger/);
      await click(button('Open in Chrome'));
      expect(env.chrome).toEqual([LINK]);
      expect(env.copied).toEqual([LINK]);
      expect(onOpened).toHaveBeenCalledTimes(1);
      expect(text()).toContain('Waiting for your file');
      expect(window.location.pathname).toBe('/loans');
      await act(async () => env.failed?.());
      expect(window.location.pathname).toBe(`/send/${TOKEN}`);
      await act(async () => root.unmount());
      expect(window.location.pathname + window.location.search).toBe('/loans?x=1');
      root = createRoot(container);
   });
   it('an iPhone: the Safari guide at once, no Chrome link, no Android settings', async () => {
      env.info = IPHONE;
      await mount(h(SendInBrowser, { place: 't' }));
      expect(text()).not.toContain('use your photos');
      await click(button('Open in Safari'));
      expect(env.chrome).toEqual([]);
      expect(window.location.pathname).toBe(`/send/${TOKEN}`);
   });
   it('a real browser: their send page in a new tab, and its link to use on another phone', async () => {
      env.info = CHROME;
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      await mount(h(SendInBrowser, { place: 't' }));
      await click(button('Open my send page'));
      expect(open).toHaveBeenCalledWith(LINK, '_blank', 'noopener');
      expect(env.copied).toEqual([]);
      await click(button('Copy my link'));
      expect(env.copied).toEqual([LINK]);
      open.mockRestore();
   });
   it('no send link (switched off): this very page, and no promise about signing in', async () => {
      api.fetchMySendLink.mockResolvedValue(null);
      await mount(h(SendInBrowser, { place: 't' }));
      expect(text()).toContain('Open this page in Chrome.');
      expect(text()).not.toContain('No sign-in needed');
      await click(button('Open in Chrome'));
      expect(env.chrome[0]).toMatch(/\/loans\?x=1/);
   });
   it('the other photos (a job photo, an answer): the camera, the right app in the phone settings, this page in Chrome', async () => {
      const ua = navigator.userAgent;
      Object.defineProperty(navigator, 'userAgent', {
         value: 'Mozilla/5.0 (Linux; Android 13; wv) [FB_IAB/FB4A;FBAV/470.0]',
         configurable: true
      });
      await mount(h(PickerHelp, { onCamera: () => undefined }));
      expect(text()).toContain('Or let Facebook use your photos:');
      expect(text()).not.toMatch(/Messenger/);
      await click(button(/^Or open this page in Chrome/));
      expect(env.chrome[0]).toMatch(/\/loans\?x=1/);
      expect(api.fetchMySendLink).not.toHaveBeenCalled();
      Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
   });
});

describe('moodeng.app/send/<token>', () => {
   const page = () =>
      h(MemoryRouter, { initialEntries: [`/send/${TOKEN}`] }, h(Routes, null, h(Route, { path: '/send/:token', element: h(SendPage) })));
   const open = (last: unknown = null) => parseSendLink({ stage: 'open', folder: 'u/link-x', paper: null, last });
   const addFile = async (...files: File[]) => {
      const input = container.querySelector('input[multiple]') as HTMLInputElement;
      await act(async () => {
         Object.defineProperty(input, 'files', { value: files, configurable: true });
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle();
   };
   const pdf = () => new File(['x'], 'payslip.pdf', { type: 'application/pdf' });

   it('choose, send, "I’m reading it", then the answer', async () => {
      api.fetchSendLink.mockResolvedValue(open());
      api.sendThroughLink.mockResolvedValue('ok');
      await mount(page());
      expect(text()).toContain('Add your papers here');
      expect(button('Send')).toBeUndefined();
      await addFile(pdf());
      await click(button('Send'));
      expect(api.sendThroughLink).toHaveBeenCalledWith(TOKEN, 'u/link-x', [expect.any(File)], expect.any(Function));
      expect(text()).toContain('I’m reading it now');
      expect(button('Choose photos or files')).toBeUndefined();
      await click(button('Add another paper'));
      expect(button('Choose photos or files')).toBeTruthy();
   });
   it('a month of screenshots: 10 go in one send, and more than that is said, never dropped quietly', async () => {
      api.fetchSendLink.mockResolvedValue(open());
      api.sendThroughLink.mockResolvedValue('ok');
      await mount(page());
      await addFile(...Array.from({ length: 10 }, pdf));
      expect(text()).not.toContain('the most at one time');
      expect(button('Add another one')).toBeUndefined();
      await act(async () => root.unmount());
      root = createRoot(container);
      await mount(page());
      await addFile(...Array.from({ length: 12 }, pdf));
      expect(text()).toContain('That’s 10, the most at one time.');
      await click(button('Send'));
      expect(api.sendThroughLink.mock.calls.at(-1)?.[2]).toHaveLength(10);
   });
   it('a wrong kind of file is not sent', async () => {
      api.fetchSendLink.mockResolvedValue(open());
      await mount(page());
      await addFile(new File(['x'], 'notes.txt', { type: 'text/plain' }));
      expect(text()).toContain('Use a photo or PDF');
      expect(button('Send')).toBeUndefined();
   });
   it('a send that failed keeps the files', async () => {
      api.fetchSendLink.mockResolvedValue(open());
      api.sendThroughLink.mockResolvedValue('failed');
      await mount(page());
      await addFile(pdf());
      await click(button('Send'));
      expect(text()).toContain('That didn’t go through.');
      expect(text()).toContain('payslip.pdf');
   });
   it('a paper I can’t read / one with a password: what to do, and the adding button right there', async () => {
      api.fetchSendLink.mockResolvedValue(open({ stage: 'unclear', files: 1, sent_at: '' }));
      await mount(page());
      expect(text()).toContain('I can’t read this one');
      expect(button('Choose photos or files')).toBeTruthy();
      await act(async () => root.unmount());
      root = createRoot(container);
      api.fetchSendLink.mockResolvedValue(open({ stage: 'locked', files: 1, sent_at: '' }));
      await mount(page());
      expect(text()).toContain('add screenshots of the pages');
   });
   it('a clear photo of the wrong thing: the real reason, never "a clearer photo"', async () => {
      api.fetchSendLink.mockResolvedValue(open({ stage: 'unclear', files: 1, sent_at: '', reason: 'not_financial' }));
      await mount(page());
      expect(text()).toContain('I need a different paper');
      expect(text()).toContain('This isn’t a money paper. Send your payslip, or your GCash or bank history.');
      expect(text()).not.toContain('clearer photo');
      expect(button('Choose photos or files')).toBeTruthy();
      // A reason the page has no words for, or a blurry photo: as before.
      for (const reason of ['unreadable', 'something_new', 'DROP TABLE']) {
         await act(async () => root.unmount());
         root = createRoot(container);
         api.fetchSendLink.mockResolvedValue(open({ stage: 'unclear', files: 1, sent_at: '', reason }));
         await mount(page());
         expect(text()).toContain('I can’t read this one');
         expect(text()).toContain('Add a clearer photo, or a different paper.');
      }
   });
   it('while it is read: "stay about 1 minute" (our questions come after); no answer after 2.5 minutes: the waiting words', async () => {
      api.fetchSendLink.mockResolvedValue(open({ stage: 'checking', files: 1, sent_at: new Date().toISOString() }));
      await mount(page());
      await settle(20);
      expect(text()).toContain('Stay here about 1 minute. I may have a question for you.');
      expect(text()).toContain('I’m reading it now');
      expect(text()).not.toContain('You can close this page');
      expect(text()).not.toContain('a few times a day');
      await act(async () => root.unmount());
      root = createRoot(container);
      api.fetchSendLink.mockResolvedValue(open({ stage: 'checking', files: 1, sent_at: new Date(Date.now() - 151_000).toISOString() }));
      await mount(page());
      await settle(20);
      expect(text()).toContain('Got it, thank you! 💜');
      expect(text()).toContain(
         'We read new papers a few times a day. If we need anything else, we will message you on Messenger. You can close this page.'
      );
      expect(text()).not.toMatch(/Stay here|reading it now/);
   });
   it('a paper that waits to be read ("got", nothing asked): the waiting words, and the game never says it is ready', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      try {
         api.fetchSendLink.mockResolvedValue(open({ stage: 'checking', files: 1, sent_at: new Date().toISOString() }));
         await mount(page());
         openWaitGame('en');
         expect(waitGameNow().stage).toBe('reading');
         api.fetchSendLink.mockResolvedValue(open({ stage: 'got', files: 1, sent_at: '' }));
         await act(async () => vi.advanceTimersByTime(6000));
         await settle();
         expect(text()).toContain('Got it, thank you! 💜');
         expect(text()).toContain(
            'We read new papers a few times a day. If we need anything else, we will message you on Messenger. You can close this page.'
         );
         expect(text()).not.toMatch(/Stay here|reading it now|Claude/);
         expect(waitGameNow().stage).toBe('back');
      } finally {
         closeWaitGame();
         vi.useRealTimers();
      }
   });
   it('an unknown link, an old link, and no internet are three different things', async () => {
      for (const [answer, says] of [
         [null, 'This link doesn’t work'],
         [parseSendLink({ stage: 'expired', folder: null, paper: null, last: null }), 'This link is closed'],
         // Turned down after a read we couldn't use: no "add it again" for a link that takes nothing.
         [
            parseSendLink({
               stage: 'expired',
               folder: null,
               paper: null,
               last: { sent_at: '2026-12-16T00:00:00Z', files: 1, stage: 'unclear' }
            }),
            'This link is closed'
         ],
         ['error', 'I can’t open this page']
      ] as const) {
         api.fetchSendLink.mockResolvedValue(answer);
         await mount(page());
         expect(text()).toContain(says);
         await act(async () => root.unmount());
         root = createRoot(container);
      }
   });
});

describe('moodeng.app/proof/<token> in Facebook’s browser', () => {
   it('photos blocked on one card: this same link in Chrome, under that card only', async () => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      env.info = ANDROID;
      const proof = h(ProofRequestPage as FunctionComponent<{ preview: ProofPagePreview }>, { preview: PROOF_PAGE_SAMPLE });
      await mount(
         h(MemoryRouter, { initialEntries: ['/proof/tok'] }, h(Routes, null, h(Route, { path: '/proof/:token', element: proof })))
      );
      const adds = Array.from(container.querySelectorAll('button')).filter((b) => /Add photo or PDF|Add more/.test(b.textContent ?? ''));
      expect(adds.length).toBeGreaterThan(0);
      expect(container.querySelector('[data-testid=send-in-browser]')).toBeNull();
      await click(adds[0]);
      await settle(1700);
      const cards = container.querySelectorAll('[data-testid=send-in-browser]');
      expect(cards).toHaveLength(1);
      expect(cards[0].textContent).toContain('Add them in Chrome. No sign-in needed.');
      expect(text()).not.toContain('Messenger');
      await click(button('Open in Chrome'));
      expect(env.chrome).toEqual([window.location.href]);
      expect(env.copied).toEqual([window.location.href]);
   });
});
