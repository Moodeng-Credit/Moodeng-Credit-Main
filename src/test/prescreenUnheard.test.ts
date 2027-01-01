// "I couldn't hear you" on the pre-screening page itself (the intro and the other recorded answers), as a borrower goes
// through it: jsdom, a stand-in camera, the server's answers made up (src/app/screen/page.tsx, lib/prescreenV2.clipHint).
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PreScreeningPage from '@/app/screen/page';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { __setMicFilterTest } from '@/lib/micFilterTest';
import { clipHint, unheardText } from '@/lib/prescreenV2';

const TOKEN = 'a'.repeat(32);
const server = vi.hoisted(() => ({
   invoke: vi.fn(),
   rpc: vi.fn(async (_fn: string, _args?: unknown) => ({ data: null, error: null })),
   upload: vi.fn(async (_path: string, _file: Blob) => ({ error: null }))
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
   wavFromMediaFile: async () => null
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

const UNHEARD = { data: { ok: false, hint: 'It’s a bit hard to hear you.', heard: false } };
const FINE = { data: { ok: true, hint: '' } };
const TIP = { data: { ok: false, hint: 'We can’t quite see your face yet.' } };
const QUESTIONS = [
   { id: 'intro', text: 'Introduce yourself in English.', hint: 'Your full name, age and job.' },
   { id: 'purpose', text: 'What is this loan for?', kind: 'text' }
];
let container: HTMLDivElement;
let root: Root;
let gum: ReturnType<typeof vi.fn>;
let late = 0;
const text = () => container.textContent ?? '';
const button = (t: string) => (Array.from(container.querySelectorAll('button')) as HTMLElement[]).find((b) => b.textContent === t) ?? null;
const settle = async (ms = 40) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const click = async (t: string) => {
   const el = button(t);
   if (!el) throw new Error(`no "${t}" button in: ${text()}`);
   await act(async () => el.click());
   await settle();
};
const record = async (label = 'Record my answer') => {
   await click(label);
   late += 12_000;
   await click('Stop');
};
const start = async () => {
   window.localStorage.setItem('md_prescreen', JSON.stringify({ token: TOKEN, done: false }));
   const saved = {
      token: TOKEN,
      at: Date.now(),
      stage: 'question',
      index: 0,
      questions: QUESTIONS,
      askProof: false,
      typed: {},
      uploaded: [],
      uploadedDocs: null,
      v2: true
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
const filters = () => gum.mock.calls.map((c) => (c[0] as { audio: MediaTrackConstraints }).audio.noiseSuppression);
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
const type = async (value: string) => {
   const box = container.querySelector('textarea') as HTMLTextAreaElement;
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, value);
      box.dispatchEvent(new Event('input', { bubbles: true }));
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
   gum = vi.fn(async () => ({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [] }));
   Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true });
   vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
   vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
   URL.createObjectURL = (() => 'blob:clip') as typeof URL.createObjectURL;
   URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   window.localStorage.clear();
   window.sessionStorage.clear();
   vi.clearAllMocks();
   vi.restoreAllMocks();
   __setMicFilterTest(false);
});

describe('"I couldn’t hear you" on the pre-screening page', () => {
   it('not heard → record again with the other filter → not heard → type it; the video stays with the answer, no selfie', async () => {
      await start();
      server.invoke.mockResolvedValue(UNHEARD);
      await record();
      await click('Send my video');
      expect(text()).toContain('I couldn’t hear you. Turn off the TV, hold the phone close and record again.');
      // Ready to record again: the silent clip is gone and can't be used.
      expect([Boolean(button('Record again')), button('Use this one'), button('Send my video')]).toEqual([true, null, null]);
      expect(savedAnswers()).toEqual([]);
      await record('Record again');
      // Watching the new one back: the old message is gone.
      expect(text()).not.toContain('hear you');
      await click('Send my video');
      expect(filters()).toEqual([true, false]);
      expect(text()).toContain('I still can’t hear you. No problem! Type your answer.');
      expect([button('Record again'), button('Try the camera again')]).toEqual([null, null]);
      await type('I am Test Person, 30 years old, a cashier in a grocery.');
      await click('Next');
      expect(savedAnswers().at(-1)).toMatchObject({
         q: 'intro',
         text: 'I am Test Person, 30 years old, a cashier in a grocery.',
         video: expect.stringMatching(/^a{32}\/intro-.*\.mp4$/)
      });
      expect(text()).toContain('What is this loan for?');
      expect(text()).not.toContain('selfie');
      expect(events('clip_unheard')).toEqual([
         { q: 'intro', times: 1, filter: 'filter_on' },
         { q: 'intro', times: 2, filter: 'filter_off' }
      ]);
   });
   it('heard on the second try: goes on, and we can see that the other filter helped', async () => {
      await start();
      server.invoke.mockResolvedValueOnce(UNHEARD).mockResolvedValueOnce(FINE);
      await record();
      await click('Send my video');
      await record('Record again');
      await click('Send my video');
      expect(text()).toContain('What is this loan for?');
      expect(events('clip_unheard_again')).toEqual([{ q: 'intro', heard: true, filter: 'filter_off' }]);
      expect(savedAnswers().at(-1)).toMatchObject({ q: 'intro', video: expect.any(String) });
      expect(savedAnswers().at(-1)).not.toHaveProperty('text');
   });
   it('heard but another tip (face not visible): as before, the tip with "Use this one"', async () => {
      await start();
      server.invoke.mockResolvedValueOnce(UNHEARD).mockResolvedValueOnce(TIP);
      await record();
      await click('Send my video');
      await record('Record again');
      await click('Send my video');
      expect(text()).toContain('We can’t quite see your face yet.');
      expect(text()).not.toContain('hear you');
      await click('Use this one');
      expect(text()).toContain('What is this loan for?');
      expect(server.invoke).toHaveBeenCalledTimes(2);
   });
   it('our AI down, or the switch off (no mark): they go on at once', async () => {
      await start();
      server.invoke.mockRejectedValueOnce(new Error('down'));
      await record();
      await click('Send my video');
      expect(text()).toContain('What is this loan for?');
   });
   it('the page says it can ask again; only a clear "heard: false" counts', async () => {
      server.invoke.mockResolvedValueOnce(UNHEARD).mockResolvedValueOnce(TIP).mockResolvedValueOnce({ data: null });
      expect(await clipHint(TOKEN, 'intro', 'p.mp4', 'en')).toEqual({ hint: 'It’s a bit hard to hear you.', unheard: true });
      expect(server.invoke.mock.calls[0][1]).toMatchObject({ body: { kind: 'prescreen_clip', hears: true } });
      expect(await clipHint(TOKEN, 'intro', 'p.mp4', 'en')).toEqual({ hint: 'We can’t quite see your face yet.', unheard: false });
      expect(await clipHint(TOKEN, 'intro', 'p.mp4', 'en')).toEqual({ hint: '', unheard: false });
   });
   it('only the intro: a quiet "show us your work" video never ends in typing', async () => {
      server.invoke.mockResolvedValue(UNHEARD);
      expect(await clipHint(TOKEN, 'job_video', 'p.mp4', 'en')).toEqual({ hint: 'It’s a bit hard to hear you.', unheard: false });
      expect((server.invoke.mock.calls[0][1] as { body: object }).body).not.toHaveProperty('hears');
   });
   it('the same words in their language', () => {
      for (const l of ['en', 'fil', 'id']) expect(unheardText(1, l)).not.toBe(unheardText(2, l));
      expect(unheardText(1, 'fil')).toBe('Hindi kita narinig. Patayin ang TV, ilapit ang phone at mag-record ulit.');
      expect(unheardText(2, 'xx')).toBe(unheardText(2, 'en'));
   });
});
