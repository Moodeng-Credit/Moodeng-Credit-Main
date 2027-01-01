// The pre-screening page on a weak line: a video that did not go up was left out without a word when its sound did, and
// one failed paper sent them all again. jsdom, a stand-in camera, the server's answers made up (src/app/screen/page.tsx).
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PreScreeningPage from '@/app/screen/page';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { __setMicFilterTest } from '@/lib/micFilterTest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = 'a'.repeat(32);
const server = vi.hoisted(() => ({
   invoke: vi.fn(),
   rpc: vi.fn(async (_fn: string, _args?: unknown) => ({ data: null, error: null })),
   upload: vi.fn(async (_path: string, _file: Blob): Promise<{ error: { message: string } | null }> => ({ error: null }))
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      functions: { invoke: server.invoke },
      rpc: server.rpc,
      storage: { from: () => ({ upload: server.upload }) }
   })
}));
vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useSelector: (pick: (s: unknown) => unknown) =>
      pick({ auth: { user: { id: 'u1', displayName: 'Test Person', hasVerifiedContact: true, hasReferral: true }, isAuthChecked: true } })
}));
vi.mock('@/hooks/usePreKycGate', async (real) => ({
   ...(await real<object>()),
   fetchPrescreenPath: async () => ({ on_path: true, status: 'open', decision: null }),
   readPrescreenPath: async () => ({ on_path: true, status: 'open', decision: null })
}));
vi.mock('@/lib/privacyConsent', () => ({ usePrivacyConsent: () => ({ needed: false, on: false, version: '', done: () => undefined }) }));
vi.mock('@/lib/aboutYou', async (real) => ({
   ...(await real<object>()),
   aboutYouDoneHere: () => true,
   aboutYouDoneOnAccount: async () => true
}));
vi.mock('@/lib/householdPledge', async (real) => ({
   ...(await real<object>()),
   householdPledgeDoneHere: () => true,
   householdPledgeDoneOnAccount: async () => true
}));
vi.mock('@/lib/wavAudio', async (real) => ({
   ...(await real<object>()),
   audioContextCtor: () => FakeAudio,
   wavFromMediaFile: async () => ({ wav: new Blob(['s'], { type: 'audio/wav' }), seconds: 12 })
}));

class FakeAudio {
   sampleRate = 16_000;
   destination = {};
   resume = async () => undefined;
   close = async () => undefined;
   createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
   createScriptProcessor = () => ({ connect() {}, disconnect() {}, onaudioprocess: null });
   createGain = () => ({ gain: { value: 1 }, connect() {} });
}
class FakeRecorder {
   static isTypeSupported = (t: string) => t === 'video/mp4';
   state = 'inactive';
   ondataavailable: ((e: { data: Blob }) => void) | null = null;
   onstop: (() => void) | null = null;
   start() {
      this.state = 'recording';
   }
   stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['v'], { type: 'video/mp4' }) });
      this.onstop?.();
   }
}

const FAILED = 'Could not send. Check your connection and try again.';
const FAILED_PAPERS = 'Could not send your files. Check your connection and tap Send again.';
let container: HTMLDivElement;
let root: Root;
let late = 0;
const text = () => container.textContent ?? '';
const button = (t: string) => (Array.from(container.querySelectorAll('button')) as HTMLElement[]).find((b) => b.textContent === t) ?? null;
const settle = async (ms = 40) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
/** Longer than the wait before the second try. */
const TRIES = 1600;
const click = async (t: string, ms?: number) => {
   const el = button(t);
   if (!el) throw new Error(`no "${t}" button in: ${text()}`);
   await act(async () => el.click());
   await settle(ms);
};
const start = async (over: Record<string, unknown> = {}) => {
   window.localStorage.setItem('md_prescreen', JSON.stringify({ token: TOKEN, done: false }));
   const saved = {
      token: TOKEN,
      at: Date.now(),
      stage: 'question',
      index: 0,
      questions: [
         { id: 'intro', text: 'Introduce yourself in English.', hint: 'Your full name, age and job.' },
         { id: 'purpose', text: 'What is this loan for?', kind: 'text' }
      ],
      askProof: false,
      typed: {},
      uploaded: [],
      uploadedDocs: null,
      v2: true,
      ...over
   };
   window.localStorage.setItem('md_prescreen_progress', JSON.stringify(saved));
   window.sessionStorage.setItem('moodeng_record_ready', '1');
   await act(async () =>
      root.render(
         h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ['/screen'] }, h(PreScreeningPage)))
      )
   );
   await settle(80);
};
const record = async () => {
   await click('Record my answer');
   late += 12_000;
   await click('Stop');
};
const savedAnswers = () =>
   server.rpc.mock.calls
      .filter((c) => c[0] === 'pre_screening_save')
      .map((c) => (c[1] as { p_answer: Record<string, unknown> | null }).p_answer)
      .filter(Boolean);
const events = (name: string) =>
   vi
      .mocked(trackPrescreenStep)
      .mock.calls.filter((c) => c[0] === name)
      .map((c) => c[1]);
const paths = (end: RegExp) => server.upload.mock.calls.map((c) => c[0]).filter((p) => end.test(p));
/** Uploads whose path matches fail this many times. */
const failing = (which: RegExp, times: number) => {
   let left = times;
   server.upload.mockImplementation(async (path: string) => {
      if (!which.test(path) || left <= 0) return { error: null };
      left -= 1;
      return { error: { message: 'Failed to fetch' } };
   });
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   __setMicFilterTest(false);
   late = 0;
   const real = Date.now.bind(Date);
   vi.spyOn(Date, 'now').mockImplementation(() => real() + late);
   (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
   const gum = async () => ({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [] });
   Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true });
   vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
   vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
   URL.createObjectURL = (() => 'blob:clip') as typeof URL.createObjectURL;
   URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   server.upload.mockReset().mockResolvedValue({ error: null });
   server.invoke.mockReset().mockResolvedValue({ data: { ok: true, hint: '' } });
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   window.localStorage.clear();
   window.sessionStorage.clear();
   vi.clearAllMocks();
   vi.restoreAllMocks();
});

describe('a video that does not go up', () => {
   it('one bad moment: the video is tried again by itself and both are with the answer', async () => {
      await start();
      failing(/\.mp4$/, 1);
      await record();
      await click('Send my video', TRIES);
      expect(text()).toContain('What is this loan for?');
      expect([paths(/\.wav$/).length, paths(/\.mp4$/).length]).toEqual([1, 2]);
      expect(savedAnswers().at(-1)).toMatchObject({ q: 'intro', video: paths(/\.mp4$/)[1], audio: paths(/\.wav$/)[0] });
      expect(events('video_not_sent')).toEqual([]);
   });
   it('it is said, they stay on the video, and Next sends only the video', async () => {
      await start();
      failing(/\.mp4$/, 2);
      await record();
      await click('Send my video', TRIES);
      expect(text()).toContain(FAILED);
      expect([text().includes('What is this loan for?'), savedAnswers().length, server.invoke.mock.calls.length]).toEqual([false, 0, 0]);
      await click('Send my video');
      expect(text()).toContain('What is this loan for?');
      expect([paths(/\.wav$/).length, paths(/\.mp4$/).length]).toEqual([1, 3]);
      expect(savedAnswers().at(-1)).toMatchObject({ q: 'intro', video: paths(/\.mp4$/)[2], audio: paths(/\.wav$/)[0] });
      expect(events('video_not_sent')).toEqual([{ q: 'intro', sound: true, went_on: false }]);
   });
   it('it will not go up at all: the second tap goes on with the sound, nobody is held here for ever', async () => {
      await start();
      failing(/\.mp4$/, 99);
      await record();
      await click('Send my video', TRIES);
      expect(text()).toContain(FAILED);
      await click('Send my video', TRIES);
      expect(text()).toContain('What is this loan for?');
      expect(savedAnswers().at(-1)).toMatchObject({ q: 'intro', video: null, audio: paths(/\.wav$/)[0] });
      expect(events('video_not_sent').at(-1)).toEqual({ q: 'intro', sound: true, went_on: true });
   });
   it('first nothing goes up, then only the sound: that the video is missing is still said before it goes on', async () => {
      await start();
      failing(/./, 99);
      await record();
      await click('Send my video', 2 * TRIES);
      expect(text()).toContain(FAILED);
      failing(/\.mp4$/, 99);
      await click('Send my video', TRIES);
      expect(text()).toContain(FAILED);
      expect(savedAnswers()).toEqual([]);
      await click('Send my video', TRIES);
      expect(text()).toContain('What is this loan for?');
      expect(savedAnswers().at(-1)).toMatchObject({ q: 'intro', video: null, audio: paths(/\.wav$/).at(-1) });
   }, 15_000);
   it('nothing goes up: as before, they are told every time and never go on', async () => {
      await start();
      failing(/./, 99);
      await record();
      for (let tap = 0; tap < 2; tap += 1) {
         await click('Send my video', 2 * TRIES);
         expect(text()).toContain(FAILED);
      }
      expect(savedAnswers()).toEqual([]);
   }, 15_000);
});

describe('proof of income that does not go up', () => {
   const pick = async (files: File[]) => {
      if (!container.querySelector('input[type=file]')) throw new Error(text());
      const input = container.querySelector('input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', { configurable: true, value: files });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
   };
   const sendButton = () =>
      (Array.from(container.querySelectorAll('button')) as HTMLElement[]).find((b) => /^Send/.test(b.textContent ?? ''))!;
   it('Send again uploads only the one that failed; all of them are in the send, in order', async () => {
      await start({
         stage: 'proof',
         index: 1,
         askProof: true,
         uploaded: [
            { q: 'intro', video: 'v', audio: null, seconds: 9 },
            { q: 'purpose', video: null, audio: null, seconds: 0, text: 'For bills' }
         ]
      });
      const files = ['a', 'b', 'c'].map((n) => new File([n], `${n}.png`, { type: 'image/png' }));
      const triesOf = (f: File) => server.upload.mock.calls.filter((c) => c[1] === f);
      let left = 2;
      server.upload.mockImplementation(async (_path: string, file: Blob) =>
         file === files[1] && left-- > 0 ? { error: { message: 'x' } } : { error: null }
      );
      await pick(files);
      await act(async () => sendButton().click());
      await settle(TRIES);
      expect(text()).toContain(FAILED_PAPERS);
      await act(async () => sendButton().click());
      await settle(TRIES);
      expect(files.map((f) => triesOf(f).length)).toEqual([1, 3, 1]);
      const sent = server.rpc.mock.calls.find((c) => c[0] === 'pre_screening_submit')?.[1] as {
         p_docs: Array<{ name: string; path: string }>;
      };
      expect(sent.p_docs.map((d) => d.name)).toEqual(['a.png', 'b.png', 'c.png']);
      expect(sent.p_docs.map((d) => d.path)).toEqual(files.map((f) => triesOf(f).at(-1)?.[0]));
   });
});
