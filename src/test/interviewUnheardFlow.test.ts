// "I couldn't hear you, record again" on the interview screen, as a borrower goes through it (jsdom, reduced motion,
// a stand-in recorder, mocked API): the words, the one more recording with the other noise filter, then typing;
// never a card with nothing to tap (a retake used before, a reload, our AI down).
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import InterviewFlow from '@/app/screen/intake/InterviewFlow';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { __setMicFilterTest, micForRecording, swapMicFilter } from '@/lib/micFilterTest';
import { videoRead } from '@/test/interviewSim';

const api = vi.hoisted(() => ({
   startInterview: vi.fn(),
   saveStep: vi.fn(async () => true),
   classifySaved: vi.fn(async () => ({ failed: true })),
   readSavedVideo: vi.fn(),
   followWording: vi.fn(async () => null),
   finishInterview: vi.fn(async () => undefined),
   helpTurn: vi.fn(),
   uploadInterviewClip: vi.fn(async () => `${'a'.repeat(32)}/interview-x-1.mp4`)
}));
vi.mock('@/lib/intake/interviewApi', () => api);
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/components/support/MessengerChatButton', () => ({
   messengerSupportLinkProps: () => ({ href: '#m', onClick: () => undefined })
}));

const TOKEN = 'a'.repeat(32);
const file = (card: string) => ({ files: [{ path: `${TOKEN}/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
// A made-up applicant on ₱12,000 a month: the talking videos are asked first.
const ANSWERS = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band: 'b10',
   proof: file('proof'),
   gcash: file('gcash'),
   bill: file('bill'),
   debts: { has: 'no', who: [], monthly: null, late: null }
};
const READS = {
   proof: {
      path: `${TOKEN}/intake-proof-1.jpg`,
      status: 'read',
      readable: true,
      doc_type: 'payslip',
      monthly_php: 12_000,
      period_days: 30,
      currency: 'PHP',
      warnings: []
   }
};
const UNHEARD = videoRead({ answers: false, heard: false, transcript: '', english: '', seconds: 0 });
const HEARD = videoRead({ transcript: '', english: '', work: 'cashier', pattern: 'd1530' });
const MISSED = videoRead({ answers: false, transcript: '', english: '' });

class FakeRecorder {
   static isTypeSupported = (t: string) => t === 'video/mp4';
   state = 'inactive';
   ondataavailable: ((e: { data: Blob }) => void) | null = null;
   onstop: (() => void) | null = null;
   onerror: (() => void) | null = null;
   start() {
      this.state = 'recording';
   }
   stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['v'], { type: 'video/mp4' }) });
      this.onstop?.();
   }
}

let container: HTMLDivElement;
let root: Root;
let gum: ReturnType<typeof vi.fn>;
let now = 0;
const $ = (s: string) => container.querySelector(s) as HTMLElement | null;
const byText = (t: string) => (Array.from(container.querySelectorAll('button')) as HTMLElement[]).find((b) => b.textContent === t) ?? null;
const said = () =>
   Array.from(container.querySelectorAll('[data-testid=dialogue] .line')).map((l) => l.getAttribute('aria-label') ?? l.textContent);
const settle = async (ms = 60) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const click = async (el: HTMLElement | null) => {
   if (!el) throw new Error('nothing to click');
   await act(async () => el.click());
};
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
   await settle();
};
const take = async () => {
   await click($('.recb'));
   await settle();
   now += 20_000;
   await settle(260);
   await click($('.recb'));
   await settle();
};
/** Records and sends; waits for her reply and the next card. */
const recordAndSend = async () => {
   await take();
   await click(byText('Send'));
   await settle(900);
};
const recordOn = () => Boolean($('.recb')) && !($('.recb') as HTMLButtonElement).disabled;
const filterOf = (call: number) => (gum.mock.calls[call][0] as { audio: MediaTrackConstraints }).audio.noiseSuppression;
const events = (name: string) =>
   vi
      .mocked(trackPrescreenStep)
      .mock.calls.filter((c) => c[0] === name)
      .map((c) => c[1]);
const start = (steps: unknown[] = []) => {
   api.startInterview.mockResolvedValueOnce({ on: true, steps, answers: ANSWERS, reads: READS });
   return mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone: vi.fn() }));
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   __setMicFilterTest(false);
   now = 0;
   vi.spyOn(performance, 'now').mockImplementation(() => now);
   (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
   gum = vi.fn(async () => ({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [] }));
   Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true });
   vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
   Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => 4, configurable: true });
   URL.createObjectURL = (() => 'blob:clip') as typeof URL.createObjectURL;
   URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {}
   })) as unknown as typeof window.matchMedia;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
   vi.restoreAllMocks();
   __setMicFilterTest(false);
});

describe('"I couldn’t hear you" on the interview screen', () => {
   it('not heard → record again with the other noise filter → not heard → type it → the next video offers typing too', async () => {
      await start();
      expect(said().at(-1)).toMatch(/normal work day/);
      api.readSavedVideo.mockResolvedValueOnce(UNHEARD);
      await recordAndSend();
      expect(said()[0]).toMatch(
         /^I couldn’t hear you\. Turn off the TV, hold the phone close and record again\. Tell us about a normal work day/
      );
      expect([recordOn(), $('.reccap')?.textContent, byText('Type instead')]).toEqual([true, 'Record again', null]);
      expect(container.textContent).toContain('TV off. Phone close to your mouth.');
      api.readSavedVideo.mockResolvedValueOnce(UNHEARD);
      await take();
      // The last recording: sent as it is, no third one.
      expect(byText('Retake')).toBeNull();
      await click(byText('Send'));
      await settle(900);
      expect([filterOf(0), filterOf(1)]).toEqual([true, false]);
      expect(said()[0]).toMatch(/^I still can’t hear you\. No problem! Type your answer\./);
      expect($('.recb')).toBeNull();
      const field = $('input.field') as HTMLInputElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Cashier ako, sahod kinsenas');
         field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await click($('[data-main]'));
      await settle(900);
      expect(api.saveStep).toHaveBeenLastCalledWith(
         TOKEN,
         expect.objectContaining({ seq: 3, qid: 'video:v_work', raw: 'Cashier ako, sahod kinsenas', videoPath: null })
      );
      expect(said().at(-1)).toMatch(/get paid/);
      expect([recordOn(), Boolean(byText('Type instead'))]).toEqual([true, true]);
      expect(events('interview:video_unheard')).toEqual([
         { q: 'video:v_work', tries: 1, filter: 'filter_on' },
         { q: 'video:v_work', tries: 2, filter: 'filter_off' }
      ]);
      // Neither the swapped recordings nor (test off) the first one count in the 50/50 filter test.
      expect(events('mic_test')).toEqual([]);
   }, 20_000);
   it('heard on the second try: goes on, and we can see that the other filter helped', async () => {
      await start();
      api.readSavedVideo.mockResolvedValueOnce(UNHEARD).mockResolvedValueOnce(HEARD);
      await recordAndSend();
      await recordAndSend();
      expect(said().at(-1)).not.toMatch(/normal work day/);
      expect(events('interview:video_unheard_again')).toEqual([{ q: 'video:v_work', heard: true, filter: 'filter_off' }]);
   }, 20_000);
   it('she says she is listening while the answer is read, never "Got it"', async () => {
      await start();
      let done: (r: unknown) => void = () => undefined;
      api.readSavedVideo.mockImplementationOnce(() => new Promise((r) => (done = r)));
      await recordAndSend();
      expect(said()).toEqual(['Thank you! Let me listen…']);
      await act(async () => done(HEARD));
      await settle();
      expect(said()).not.toEqual(['Thank you! Let me listen…']);
   }, 20_000);
   it.each([
      ['not heard', UNHEARD],
      ['did not answer the question', MISSED]
   ])(
      'a retake used first, then %s: the record button is on (it used to be off, with nothing else to tap)',
      async (_name, read) => {
         await start();
         api.readSavedVideo.mockResolvedValueOnce(read);
         await take();
         await click(byText('Retake'));
         await recordAndSend();
         expect(said().at(-1)).toMatch(read === UNHEARD ? /normal work day/ : /In your own words/);
         expect(recordOn()).toBe(true);
         await take();
         expect(byText('Retake')).toBeNull();
         expect(byText('Send')).not.toBeNull();
      },
      20_000
   );
   it('a reload after "I couldn’t hear you": the same card, one recording, the other filter', async () => {
      await start([
         {
            seq: 1,
            qid: 'video:v_work',
            kind: 'video',
            fact: null,
            raw: null,
            option_id: null,
            ms: 1,
            video: true,
            retakes: 1,
            pub: { read: UNHEARD }
         }
      ]);
      expect(container.textContent).toContain('Welcome back!');
      await click($('[data-main]'));
      await settle();
      expect(said()[0]).toMatch(/^I couldn’t hear you/);
      expect(recordOn()).toBe(true);
      await take();
      expect(byText('Retake')).toBeNull();
      expect(filterOf(0)).toBe(false);
   }, 20_000);
   it('our AI down: as before, record again or type, and no "I couldn’t hear you"', async () => {
      await start();
      api.readSavedVideo.mockResolvedValueOnce(null);
      await recordAndSend();
      expect(said().join(' ')).not.toMatch(/hear you/);
      expect([recordOn(), Boolean(byText('Type instead'))]).toEqual([true, true]);
   }, 20_000);
});

describe('the other noise filter', () => {
   it('swapped once, for this page only, and out of the 50/50 test', () => {
      expect(micForRecording()).toMatchObject({ filter: 'filter_on', group: null });
      swapMicFilter();
      swapMicFilter();
      expect(micForRecording()).toMatchObject({
         filter: 'filter_off',
         group: null,
         audio: { noiseSuppression: false, echoCancellation: true }
      });
      // A phone in the filter-off half of the test swaps to on.
      __setMicFilterTest(true);
      window.localStorage.setItem('moodeng_mic_test_group', 'filter_off');
      expect(micForRecording()).toMatchObject({ filter: 'filter_off', group: 'filter_off' });
      swapMicFilter();
      expect(micForRecording()).toMatchObject({ filter: 'filter_on', group: null, audio: { noiseSuppression: true } });
      window.localStorage.removeItem('moodeng_mic_test_group');
   });
});

describe('no signal at the moment of sending', () => {
   it('the recording is kept and sent again; after three tries they may go on without it', async () => {
      await start();
      const saves = api.saveStep.mock.calls.length;
      api.uploadInterviewClip.mockResolvedValue(null as never);
      await recordAndSend();
      expect(said().join(' ')).toContain('Your answer did not reach me. Check your signal, then send it again.');
      expect(api.saveStep.mock.calls.length).toBe(saves);
      expect(byText('Go on without it')).toBeNull();
      api.uploadInterviewClip.mockResolvedValue(`${'a'.repeat(32)}/interview-x-1.mp4`);
      api.readSavedVideo.mockResolvedValue(HEARD);
      // Up now, but the answer itself is not saved yet.
      api.saveStep.mockResolvedValue(false);
      await click(byText('Send it again'));
      await settle(1200);
      expect(byText('Send it again')).not.toBeNull();
      await click(byText('Send it again'));
      await settle(1200);
      expect(byText('Go on without it')).not.toBeNull();
      api.saveStep.mockResolvedValue(true);
      await click(byText('Send it again'));
      await settle(1500);
      expect(byText('Send it again')).toBeNull();
      expect(said().join(' ')).not.toContain('did not reach me');
      expect(events('interview:not_sent').map((e) => (e as { tries: number }).tries)).toEqual([1, 2, 3]);
   }, 20_000);
});
