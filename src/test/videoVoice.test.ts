// A silent video answer is not taken (2026-12-01: an applicant's work video was 0 s spoken and nothing told her).
//   - the on-phone voice detector (src/lib/intake/voice.ts) on fake microphone levels;
//   - VideoCard reacts on the same card, firmer each silent try (sad → disappointed → serious), "Record again",
//     the typed answer on the 3rd; a silent try does not use up a recording;
//   - a microphone that is refused still offers the typed answer; no measurement (no Web Audio) is never "silent".
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoCard, type VideoOut } from '@/app/screen/intake/interviewCards/cards';
import { isSilent, MIN_VOICE_SECONDS, rmsOf, shortQuestion, silentStepOf, voicedSeconds, voiceThreshold } from '@/lib/intake/voice';

vi.mock('@/components/support/MessengerChatButton', () => ({
   messengerSupportLinkProps: () => ({ href: '#m', onClick: () => undefined })
}));
vi.setConfig({ testTimeout: 30_000 });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── the detector ────────────────────────────────────────────────────────────────────────────────────────
const frames = (secs: number, level: number) => Array.from({ length: Math.round(secs * 10) }, () => level);
describe('the voice detector (levels every 100 ms)', () => {
   it('a quiet room (noise suppression on): 0 s of voice → silent', () => {
      expect(voicedSeconds(frames(20, 0.002))).toBe(0);
      expect(isSilent(voicedSeconds(frames(20, 0.002)))).toBe(true);
   });
   it('a noisy room (a fan, traffic) without talking is still not voice', () => {
      expect(voicedSeconds([...frames(10, 0.008), ...frames(10, 0.011)])).toBe(0);
   });
   it('5 s of talking in 20 s: 5 s of voice → taken', () => {
      const levels = [...frames(8, 0.003), ...frames(5, 0.06), ...frames(7, 0.003)];
      expect(voicedSeconds(levels)).toBe(5);
      expect(isSilent(voicedSeconds(levels))).toBe(false);
   });
   it('talking the whole time is never measured against her own voice', () => {
      const levels = frames(20, 0.05).map((l, i) => (i % 3 ? l : 0.03));
      expect(voiceThreshold(levels)).toBeLessThanOrEqual(0.024);
      expect(voicedSeconds(levels)).toBe(20);
   });
   it('a whisper-quiet 2 s mumble is under the line (3 s)', () => {
      expect(MIN_VOICE_SECONDS).toBe(3);
      expect(isSilent(voicedSeconds([...frames(15, 0.002), ...frames(2, 0.05)]))).toBe(true);
   });
   it('no measurement (nothing, or an audio graph that never ran = exact zeros) is never silent', () => {
      expect(voicedSeconds([])).toBeNull();
      expect(voicedSeconds(frames(20, 0))).toBeNull();
      expect(isSilent(null)).toBe(false);
      expect(isSilent(undefined)).toBe(false);
   });
   it('rms of a frame', () => {
      expect(rmsOf([0.1, -0.1, 0.1, -0.1])).toBeCloseTo(0.1);
      expect(rmsOf([])).toBe(0);
   });
   it("firmer each try, the proof flow's order", () => {
      expect(silentStepOf(1)).toEqual({ level: 1, pose: 'h-sad', line: 'vSilent1' });
      expect(silentStepOf(2)).toEqual({ level: 2, pose: 'h-disappointed', line: 'vSilent2' });
      expect(silentStepOf(3)).toEqual({ level: 3, pose: 'h-serious', line: 'vSilent3' });
      expect(silentStepOf(5).level).toBe(3);
   });
   it('the question, short, for her bubble', () => {
      expect(shortQuestion('Tell me about a **normal** work day. What do you do first?')).toBe('Tell me about a normal work day.');
      expect(shortQuestion('x '.repeat(80)).length).toBeLessThanOrEqual(90);
   });
});

// ── the card ───────────────────────────────────────────────────────────────────────────────────────────────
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
/** The microphone's level the fake Web Audio reports (a ±level square wave: its RMS is the level). */
const mic = { level: 0.002 };
class FakeAudioContext {
   state = 'running';
   resume = async () => undefined;
   close = async () => undefined;
   createMediaStreamSource() {
      return { connect: () => undefined };
   }
   createAnalyser() {
      return {
         fftSize: 1024,
         getFloatTimeDomainData: (b: Float32Array) => {
            for (let i = 0; i < b.length; i++) b[i] = i % 2 ? mic.level : -mic.level;
         }
      };
   }
}

let container: HTMLDivElement;
let root: Root;
let now = 0;
let gum: ReturnType<typeof vi.fn>;
const mount = async (el: ReactElement) => act(async () => root.render(el));
const settle = async (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const $ = (s: string) => container.querySelector(s) as HTMLElement | null;
const byText = (t: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent === t) ?? null;
const click = async (el: HTMLElement | null) => {
   if (!el) throw new Error(`nothing to click: ${container.textContent}`);
   await act(async () => el.click());
};
beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   now = 0;
   mic.level = 0.002;
   vi.spyOn(performance, 'now').mockImplementation(() => now);
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {}
   })) as unknown as typeof window.matchMedia;
   (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
   (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
   gum = vi.fn(async () => ({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{}] }));
   Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true });
   vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
   Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => 4, configurable: true });
   URL.createObjectURL = (() => 'blob:clip') as typeof URL.createObjectURL;
   URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.restoreAllMocks();
   delete (window as unknown as { AudioContext?: unknown }).AudioContext;
});

const card = (over: Record<string, unknown> = {}) => {
   const out: VideoOut[] = [];
   const stages: Array<{ lines?: Array<{ text: string }>; hip?: string }> = [];
   const el = h(VideoCard, {
      lang: 'en',
      said: true,
      question: 'Tell me about a normal work day. What do you do first?',
      show: false,
      maxSeconds: 45,
      used: 0,
      typeAllowed: false,
      messenger: true,
      voiceGate: true,
      stage: (s) => stages.push(s as never),
      onOut: (o) => out.push(o),
      ...over
   });
   return { el, out, stages };
};
const last = (stages: Array<{ lines?: Array<{ text: string }>; hip?: string }>) => stages.filter((s) => s.lines).at(-1);
/** Record ~real ms of mic samples, then 16 s on the clock, then stop. */
const recordFor = async (realMs: number) => {
   await click($('.recb'));
   await settle(realMs);
   now += 16_000;
   await settle(260);
   await click($('.recb'));
   await settle();
};

describe('VideoCard: a silent recording is not taken', () => {
   it('silent × 3: same card, sad → disappointed → serious, "Record again" (gold main) each time, the typed answer on the 3rd; never sent', async () => {
      const c = card();
      await mount(c.el);
      await recordFor(400);
      expect(last(c.stages)?.lines?.[0].text).toBe('I couldn’t hear you. Please answer out loud: Tell me about a normal work day.');
      expect(last(c.stages)?.hip).toBe('h-sad');
      expect(byText('Record again')?.getAttribute('data-main')).toBe('1');
      expect(byText('Send')).toBeNull();
      expect(byText('Type instead')).toBeNull();
      expect(c.out.find((o) => o.kind === 'event' && o.name === 'interview:video_silent')).toMatchObject({ data: { tries: 1, voiced: 0 } });

      await click(byText('Record again'));
      await settle();
      await recordFor(400);
      expect(last(c.stages)?.lines?.[0].text).toBe(
         'Still no voice. This is not good: I need to hear your answer. Tell me about a normal work day.'
      );
      expect(last(c.stages)?.hip).toBe('h-disappointed');

      await click(byText('Record again'));
      await settle();
      await recordFor(400);
      expect(last(c.stages)?.lines?.[0].text).toBe(
         'I can’t send your application without your answer. Hold the phone close and talk for 10 seconds.'
      );
      expect(last(c.stages)?.hip).toBe('h-serious');
      expect(byText('Record again')).not.toBeNull();
      expect(byText('Type instead')).not.toBeNull();
      expect(c.out.some((o) => o.kind === 'clip')).toBe(false);
      // Silent tries did not use up the limited recordings: a 4th is still a real recording.
      expect(gum).toHaveBeenCalledTimes(3);
   });

   it('then she talks: the preview and Send, as before', async () => {
      const c = card();
      await mount(c.el);
      await recordFor(400);
      expect(byText('Record again')).not.toBeNull();
      mic.level = 0.06;
      await click(byText('Record again'));
      await settle();
      await recordFor(3600);
      expect(last(c.stages)?.lines?.[0].text).toBe('Nice! Want to send this one?');
      // The parent is told she was heard (the meter goes back up).
      expect(c.out.some((o) => o.kind === 'event' && o.name === 'interview:video_heard')).toBe(true);
      await click(byText('Send'));
      expect(c.out.at(-1)).toMatchObject({ kind: 'clip' });
   });

   it('the microphone refused: the typed answer is offered (nobody stuck)', async () => {
      gum.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
      await mount(card().el);
      await click($('.recb'));
      await settle();
      expect(byText('Type instead')).not.toBeNull();
   });

   it('no Web Audio on this phone: not measured, never "silent" (the clip is taken as before)', async () => {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
      const c = card();
      await mount(c.el);
      await recordFor(300);
      expect(byText('Record again')).toBeNull();
      expect(byText('Send')).not.toBeNull();
   });
});

describe('VideoCard: the gate only where it applies', () => {
   it('switch off (no voiceGate): a silent clip is taken as today', async () => {
      const c = card({ voiceGate: false });
      await mount(c.el);
      await recordFor(300);
      expect(byText('Record again')).toBeNull();
      expect(byText('Send')).not.toBeNull();
   });
   it('the show-me video (one short sentence) is never gated', async () => {
      const c = card({ show: true, maxSeconds: 30 });
      await mount(c.el);
      await recordFor(300);
      expect(byText('Record again')).toBeNull();
      expect(byText('Send')).not.toBeNull();
   });
});
