// The walk through the application (2027-01-01): taps that did nothing, waits without an end, files dropped without a word.
// Every phone and server answer here is made up.
import { act, type ComponentType, createElement as h, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BothPapers from '@/components/papersGuide/BothPapers';

import { DocumentsPreview } from '@/app/documents/page';
import ProofPreview from '@/app/proof/ProofPreview';
import Scene from '@/app/screen/intake/interviewCards/Scene';
import PreScreeningPage, { AnswerRecorder } from '@/app/screen/page';
import { SoundTest } from '@/app/screen/SoundTest';
import { checkSoundTest, SOUND_COPY } from '@/lib/soundTest';
import { ConnectHero, OptionCard } from '@/views/dashboard/components/connectKit';
import ContactsStep from '@/views/dashboard/components/ContactsStep';
import { ConfirmLaterNotice } from '@/views/dashboard/components/VideoCallStep';

const server = vi.hoisted(() => ({
   path: null as unknown,
   start: { data: { status: 'ready', videos: [], questions: [] }, error: null } as { data: unknown; error: unknown },
   user: { messenger_verified_at: null as string | null },
   upload: null as null | (() => Promise<{ error: null }>)
}));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => false,
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string) => (fn === 'pre_screening_start' ? server.start : { data: null, error: null }),
      functions: { invoke: async () => ({ data: null, error: null }) },
      storage: { from: () => ({ upload: () => (server.upload ? server.upload() : Promise.resolve({ error: null })) }) },
      auth: { getSession: async () => ({ data: { session: null } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...server.user } }) }) }) }),
      channel: () => ({
         on() {
            return this;
         },
         subscribe() {
            return this;
         }
      }),
      removeChannel: async () => 'ok'
   })
}));
vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useDispatch: () => () => undefined,
   useSelector: (pick: (s: unknown) => unknown) =>
      pick({ auth: { user: { id: 'u1', displayName: '', hasVerifiedContact: true }, isAuthChecked: true } })
}));
vi.mock('@/hooks/usePreKycGate', async (real) => ({ ...(await real<object>()), readPrescreenPath: async () => server.path }));
vi.mock('@/hooks/usePushNotifications', () => ({
   usePushNotifications: () => ({ isSupported: false, permission: 'unsupported', isSubscribed: false, isBusy: false })
}));
vi.mock('@/lib/privacyConsent', () => ({ usePrivacyConsent: () => ({ needed: false, on: false, version: '', done: () => undefined }) }));
vi.mock('@/lib/aboutYou', async (real) => ({
   ...(await real<object>()),
   aboutYouDoneOnAccount: async () => true
}));
vi.mock('@/lib/householdPledge', async (real) => ({
   ...(await real<object>()),
   householdPledgeDoneOnAccount: async () => true
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const button = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(t));
const settle = (ms = 0) => act(async () => new Promise((done) => setTimeout(done, ms)));
const show = async (el: ReactElement, url = '/') => {
   await act(async () =>
      root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: [url], key: url }, el)))
   );
   await settle(20);
};
const tap = async (t: string) => {
   const el = button(t);
   if (!el) throw new Error(`no "${t}" in: ${text()}`);
   await act(async () => el.click());
   await settle(20);
};
const pick = async (input: HTMLInputElement, files: File[]) => {
   Object.defineProperty(input, 'files', { configurable: true, value: files });
   await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
   await settle(20);
};
const photos = (n: number, from = 0) =>
   Array.from({ length: n }, (_, i) => new File(['x'], `page-${from + i}.pdf`, { type: 'application/pdf' }));
const phone = (getUserMedia: () => Promise<unknown>) =>
   Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
beforeEach(() => {
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
   window.localStorage.clear();
   window.sessionStorage.clear();
   Element.prototype.scrollIntoView = vi.fn();
   HTMLMediaElement.prototype.play = async () => undefined;
   vi.stubGlobal('MediaRecorder', class {});
   server.path = { on_path: true, status: 'open', decision: null };
   server.start = { data: { status: 'ready', videos: [], questions: [] }, error: null };
   server.user = { messenger_verified_at: null };
   server.upload = null;
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.unstubAllGlobals();
   vi.useRealTimers();
});

describe('"Start sound test" answers the first tap', () => {
   const test = (onDone = vi.fn()) => h(SoundTest, { token: 't', locale: 'en', onDone });

   it('says it is turning on the microphone while the phone still asks; more taps do not ask again', async () => {
      const ask = vi.fn(() => new Promise(() => undefined));
      phone(ask);
      await show(test());
      await tap('Start sound test');
      expect(text()).toContain(SOUND_COPY.asking.en);
      expect(text()).toContain('Tap Allow if your phone asks.');
      expect(button('Turning on')?.disabled).toBe(true);
      expect(button('Start sound test')).toBeUndefined();
      expect(ask).toHaveBeenCalledTimes(1);
   });
   it('a phone that never asks: on to the video after 12 seconds, and a late yes frees the microphone', async () => {
      const stop = vi.fn();
      let allow: (v: unknown) => void = () => undefined;
      phone(() => new Promise((done) => (allow = done)));
      const onDone = vi.fn();
      await show(test(onDone));
      vi.useFakeTimers();
      await act(async () => button('Start sound test')!.click());
      await act(async () => vi.advanceTimersByTime(11_900));
      expect(onDone).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(200));
      expect(onDone).toHaveBeenCalledTimes(1);
      await act(async () => allow({ getTracks: () => [{ stop }] }));
      expect(stop).toHaveBeenCalled();
      expect(onDone).toHaveBeenCalledTimes(1);
   });
   it('refused, or a phone that cannot record: straight on to the video, which has its own ways', async () => {
      phone(() => Promise.reject(new Error('NotAllowedError')));
      const refused = vi.fn();
      await show(test(refused));
      await tap('Start sound test');
      expect(refused).toHaveBeenCalledTimes(1);
      phone(async () => ({ getTracks: () => [{ stop: () => undefined }] }));
      vi.stubGlobal(
         'MediaRecorder',
         class {
            start() {
               throw new Error('NotSupportedError');
            }
         }
      );
      const broken = vi.fn();
      await show(test(broken), '/2');
      await tap('Start sound test');
      expect(broken).toHaveBeenCalledTimes(1);
   });
   it('after the first miss: "Try again" is the main button, and "Go on to the video" is offered too', async () => {
      const onDone = vi.fn();
      await show(h(SoundTest, { token: 't', locale: 'en', onDone, previewResult: 'none' }));
      expect(text()).toContain(SOUND_COPY.none.en);
      expect(button('Try again')).toBeDefined();
      await tap('Go on to the video');
      expect(onDone).toHaveBeenCalledTimes(1);
   });
   it('no signal while the sound goes up: "Checking your sound…" ends', async () => {
      vi.useFakeTimers();
      server.upload = () => new Promise(() => undefined);
      const result = checkSoundTest('t', new Blob(['s']), 1);
      await vi.advanceTimersByTimeAsync(15_100);
      expect(await result).toBe('skip');
   });
});

describe('the first screen of the interview', () => {
   const page = () => h(PreScreeningPage);

   it('no signal: "Try again", never "nothing to do here" or "closed"; and Try again opens it', async () => {
      server.path = null;
      await show(page(), '/screen');
      expect(text()).toContain('I can’t open this page');
      expect(text()).not.toContain('There’s nothing to do on this page');
      server.path = { on_path: true, status: 'open', decision: null };
      server.start = { data: null, error: { message: 'Failed to fetch' } };
      await tap('Try again');
      expect(text()).toContain('I can’t open this page');
      expect(text()).not.toContain('This link is closed');
      server.start = { data: { status: 'ready', videos: [], questions: [] }, error: null };
      await tap('Try again');
      expect(text()).toContain('Say hi to Moodeng!');
   });
   it('opens with one small step: Emma, what is done already, the name; the time is said lower, not first', async () => {
      await show(page(), '/screen');
      expect(text()).toContain('Start with your name. We go one small step at a time.');
      expect(text()).toContain('Hi, I’m Emma from Moodeng.');
      expect(host.querySelector('img[alt="Emma, co-founder of Moodeng Credit"]')).not.toBeNull();
      expect(text()).toContain('Account made');
      expect(text()).toContain('We can message you');
      expect(text()).toContain('Stop any time: we keep your answers for 20 hours.');
      // The old opening: the time first, then a list of jobs.
      expect(text()).not.toContain('It helps the team get to know you before you apply.');
      expect(text()).not.toContain('Record a short video of yourself');
      expect(host.querySelector('#screen-name')).not.toBeNull();
      expect(button('Start')?.disabled).toBe(false);
   });
   it('Start without a name says what is missing; a start that fails says what to do', async () => {
      await show(page(), '/screen');
      expect(button('Start')?.disabled).toBe(false);
      await tap('Start');
      expect(text()).toContain('Please type your name.');
      expect(document.activeElement?.id).toBe('screen-name');
      const box = host.querySelector<HTMLInputElement>('#screen-name')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'Maria Santos');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(text()).not.toContain('Please type your name.');
      server.start = { data: null, error: { message: 'Failed to fetch' } };
      await tap('Start');
      expect(text()).toContain('Could not start. Check your connection and tap Start again.');
   });
   it('closed or full for today: a signed-in person gets a way on, never "Sign up" or no button', async () => {
      server.start = { data: { status: 'off' }, error: null };
      await show(page(), '/screen');
      expect(text()).toContain('This link is closed');
      expect(host.querySelector('a')?.getAttribute('href')).toBe('/dashboard');
      await show(h(PreScreeningPage, { preview: { stage: 'busy' } }), '/busy');
      expect(host.querySelector('a')?.getAttribute('href')).toBe('/dashboard');
   });
});

describe('recording an answer', () => {
   const recorder = () => h(AnswerRecorder, { busy: false, onUse: vi.fn(), onTypeInstead: vi.fn() });
   const camera = () => host.querySelector<HTMLInputElement>('input[type=file]')!;

   it('a browser that opens the camera and cannot record: not a spinner for ever', async () => {
      const stop = vi.fn();
      phone(async () => ({ getTracks: () => [{ stop }] }));
      vi.stubGlobal(
         'AudioContext',
         class {
            resume = async () => undefined;
            close = async () => undefined;
            createMediaStreamSource() {
               throw new Error('no audio track');
            }
         }
      );
      vi.stubGlobal(
         'MediaRecorder',
         class {
            static isTypeSupported = () => true;
         }
      );
      await show(recorder());
      await tap('Record my answer');
      expect(text()).toContain('This browser can’t record. Use your phone’s camera, or type your answer.');
      expect(button('Use my phone’s camera')?.disabled).toBe(false);
      expect(button('Camera won’t open?')).toBeDefined();
      expect(stop).toHaveBeenCalled();
   });
   it('a tap on the dark camera strip does what the button under it does', async () => {
      const ask = vi.fn(async () => {
         throw new Error('NotAllowedError');
      });
      phone(ask);
      vi.stubGlobal(
         'AudioContext',
         class {
            resume = async () => undefined;
            close = async () => undefined;
         }
      );
      vi.stubGlobal(
         'MediaRecorder',
         class {
            static isTypeSupported = () => true;
         }
      );
      await show(recorder());
      await act(async () => host.querySelector<HTMLButtonElement>('[data-testid=camera-strip]')!.click());
      expect(ask).toHaveBeenCalledOnce();
   });
   it('an empty file, or a picture: the reason, not "too big"', async () => {
      await show(recorder());
      await pick(camera(), [new File([], 'clip.mp4', { type: 'video/mp4' })]);
      expect(text()).toContain('That video is empty. Please record it again.');
      await pick(camera(), [new File(['x'], 'me.jpg', { type: 'image/jpeg' })]);
      expect(text()).toContain('That is not a video. Please record one.');
      expect(button('Record my answer')?.disabled).toBe(false);
   });
});

describe('/documents never drops a file without a word', () => {
   const TOO_MANY = 'That’s 10, the most at one time. Send these first, then add the rest.';
   const kept = () => host.querySelectorAll('button[aria-label*="page-"]').length;
   const input = () => host.querySelector<HTMLInputElement>('input[type=file][multiple]')!;

   it('14 in one go', async () => {
      await show(h(DocumentsPreview), '/documents-preview?earn=job&kind=payslip');
      await pick(input(), photos(14));
      expect(kept()).toBe(10);
      expect(text()).toContain(TOO_MANY);
      // One taken out: there is room again, and the line is gone.
      await act(async () => host.querySelector<HTMLElement>('button[aria-label*="page-3"]')!.click());
      expect(text()).not.toContain(TOO_MANY);
   });
   it('8, then 4 more; and ten is fine', async () => {
      await show(h(DocumentsPreview), '/documents-preview?earn=job&kind=payslip');
      await pick(input(), photos(8));
      expect(text()).not.toContain(TOO_MANY);
      await pick(input(), photos(4, 8));
      expect(kept()).toBe(10);
      expect(text()).toContain(TOO_MANY);
      await show(h(DocumentsPreview), '/documents-preview?earn=job&kind=payslip&again=1');
      await pick(input(), photos(10));
      expect(kept()).toBe(10);
      expect(text()).not.toContain(TOO_MANY);
   });
});

describe('Connect Messenger: one thing to tap', () => {
   const step = () => h(ContactsStep, { userId: 'u1', source: 'connect', onBack: vi.fn(), onContinue: vi.fn() });

   it('the filled button, and no grey Continue under it; Continue comes when they are connected', async () => {
      await show(step());
      expect(button('Connect Messenger')?.className).toContain('bg-[#6b55f7]');
      expect(button('Continue')).toBeUndefined();
      server.user = { messenger_verified_at: '2027-01-01T00:00:00Z' };
      await show(step(), '/2');
      expect(button('Continue')?.disabled).toBe(false);
   });
   it('as one of a few choices the card looks as before', async () => {
      await show(h(OptionCard, { icon: null, title: 'WhatsApp' }));
      expect(button('WhatsApp')?.className).toContain('bg-[#f8f1ff]');
   });
   it('her words and the notes are not drawn like keys', async () => {
      await show(h('div', null, h(ConnectHero, { title: 'Hi', image: '/x.webp' }), h(ConfirmLaterNotice)));
      expect(host.querySelector('h3')!.parentElement!.className).not.toContain('shadow-[0_3px_0');
      expect(host.innerHTML).toContain('We’ll message you 1 hour before'.replace('’', "'"));
      expect(host.innerHTML).not.toContain('border-[#f5b83d]');
   });
});

describe('Moodeng’s words in the interview', () => {
   const css = readFileSync('src/app/screen/intake/interviewCards/iv.css', 'utf8');
   it('a tap on them, once said, points at what to do; no blinking arrow that looks like "next"', async () => {
      vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
      await show(
         h(
            Scene,
            { name: 'Moodeng', bg: 'earn', hip: 'h-phone', view: 'talk', lines: [{ text: 'Add your pages.' }] },
            h('button', { 'data-main': '1', type: 'button' }, 'Add')
         )
      );
      const words = at('dialogue')!;
      expect(words.dataset.s).toBe('done');
      await act(async () => {
         words.dispatchEvent(new Event('pointerdown', { bubbles: true }));
         words.click();
      });
      expect(button('Add')?.className).toContain('nudge');
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
      expect(css).not.toMatch(/data-s=done\] \.cur/);
   });
   it('the example pictures have no tile behind them', () => {
      expect(css).toMatch(/\.icons \.im\{[^}]*background:center/);
   });
});

describe('the other taps that did nothing', () => {
   it('a proof link: "Send (1 left)" names what is left and moves it, on every tap', async () => {
      const Page = ProofPreview as ComponentType;
      await show(h(Routes, null, h(Route, { path: '/proof-preview/:name?', element: h(Page) })), '/proof-preview/two-months');
      expect(at('proof-left')).toBeNull();
      await tap('Send (1 left)');
      expect(at('proof-left')?.textContent).toBe('Still needed: Two months of GCash or bank history');
      const row = host.querySelector('[id^="item-"]')!;
      expect(row.className).toContain('connect-shake');
      row.classList.remove('connect-shake');
      await tap('Send (1 left)');
      expect(row.className).toContain('connect-shake');
   });
   it('"We need both of these": words, not two filled boxes', async () => {
      await show(h(BothPapers, { language: 'en', pair: { left: 'payslip' } as never }));
      expect(text()).toContain('Says your pay');
      expect(host.innerHTML).not.toMatch(/rounded-\[12px\]|bg-\[#f3ecff\]/);
   });
});
