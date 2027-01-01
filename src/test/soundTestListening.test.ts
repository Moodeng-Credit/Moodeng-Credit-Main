// The sound test listens until she has said the line, and shows that it hears her. Made-up sound; no real microphone.
import { act, createElement as h } from 'react';

import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SoundTest } from '@/app/screen/SoundTest';
import { CLIP_SECONDS, LISTEN_MAX_MS, listenNow, loudness, meterWorks, SOUND_TEST_SECONDS } from '@/lib/soundTest';

const sent = vi.hoisted(() => vi.fn());
const answer = vi.hoisted(() => ({ heard: 'none' }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: sent }));
vi.mock('@/lib/wavAudio', async (real) => ({
   ...(await real<object>()),
   wavFromMediaFile: async () => ({ wav: new Blob(['s']), seconds: 3 })
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async () => ({ data: null, error: null }),
      storage: { from: () => ({ upload: async () => ({ error: null }) }) },
      functions: { invoke: async () => ({ data: answer }) }
   })
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A level every 100 ms up to `to`, loud inside the spans. */
const sound = (to: number, ...loud: [number, number][]) =>
   Array.from({ length: to / 100 }, (_, i) => (i + 1) * 100).map((at) => ({
      at,
      level: loud.some(([a, b]) => at > a && at <= b) ? 0.1 : 0.002
   }));

/** When it ends, tick by tick, as the screen does it. */
const ends = (levels: ReturnType<typeof sound>) => levels.find(({ at }, i) => listenNow(levels.slice(0, i + 1), at).over)?.at ?? null;
/** Word by word: when each begins and how long it lasts, from `start`, with `gap` between them. Lengths measured on a recorded voice. */
const WORDS = [400, 300, 300, 400, 700];
const wordByWord = (start: number, gap: number) => {
   let at = start;
   return WORDS.map((long): [number, number] => {
      const span: [number, number] = [at, at + long];
      at += long + gap;
      return span;
   });
};

describe('how long it listens', () => {
   it('ends soon after she has said it, not while she is still to start', () => {
      expect(listenNow(sound(2000), 2000)).toEqual({ over: false, spokeAfter: null, hint: false, left: 1 });
      expect(ends(sound(12_000, [1500, 4000]))).toBe(5600);
      expect(listenNow(sound(5600, [1500, 4000]), 5600)).toMatchObject({ over: true, spokeAfter: 1600, hint: false });
   });
   it('a pause before "I am ready" does not end it, and somebody slow gets a longer one', () => {
      const all = (gap: number) => wordByWord(1000, gap).at(-1)![1];
      for (const gap of [300, 800, 1000]) expect(ends(sound(14_000, ...wordByWord(1000, gap))), `${gap}`).toBeGreaterThan(all(gap));
      // "Hello, one, two, three" in one breath, a second and a half, "I am ready".
      expect(ends(sound(14_000, [1000, 2800], [4300, 5000]))).toBe(7200);
   });
   it('starting late costs nothing: 7 seconds from when she starts, and what is sent stays under 8', () => {
      const late = ends(sound(14_000, ...wordByWord(5500, 1000)))!;
      expect(late).toBeGreaterThan(5500 + WORDS.reduce((n, w) => n + w, 0) + 4000);
      expect(ends(sound(14_000, [5500, 14_000]))).toBe(5600 + LISTEN_MAX_MS);
      // The server calls a clip of 8 seconds with few words unclear. Her start, and a little before it, are in what is sent.
      expect(CLIP_SECONDS).toBeLessThan(8);
      expect(CLIP_SECONDS * 1000).toBeGreaterThan(LISTEN_MAX_MS + 500);
   });
   it('a short word is not the line: it waits on, 7 seconds at most', () => {
      expect(ends(sound(14_000, [1000, 1600]))).toBe(1100 + LISTEN_MAX_MS);
   });
   it('no voice: says so after 2.5 seconds, ends at 6; a click is not a voice', () => {
      expect(listenNow(sound(2500, [0, 100]), 2500)).toMatchObject({ over: false, spokeAfter: null, hint: true });
      expect(ends(sound(14_000))).toBe(6000);
      expect(listenNow(sound(3000, [2600, 3000]), 3000).hint).toBe(false);
   });
   it('the time line is full until she starts, and empty at the end', () => {
      expect(listenNow(sound(4000), 4000).left).toBe(1);
      expect(listenNow(sound(8000, [1000, 8000]), 8000).left).toBeCloseTo(0.014, 2);
   });
});

describe('a meter that does not work is known by what it says', () => {
   const old = (heard: Parameters<typeof listenNow>[0]) => {
      for (let ms = 100; ms < SOUND_TEST_SECONDS * 1000; ms += 100) {
         const upTo = heard && heard.filter((h) => h.at <= ms);
         expect(listenNow(upTo, ms), `${ms}`).toMatchObject({ over: false, spokeAfter: null, hint: false });
      }
      expect(listenNow(heard, SOUND_TEST_SECONDS * 1000).over).toBe(true);
   };
   it('none at all, only zeros, or next to nothing while she speaks: 5 seconds as before, and never "I can’t hear you"', () => {
      old(null);
      old(sound(5000).map((h) => ({ ...h, level: 0 })));
      old(sound(5000).map((h) => ({ ...h, level: 0.0001 })));
   });
   it('one that falls asleep on the way', () => {
      expect(listenNow(sound(1000, [500, 1000]), 3000)).toMatchObject({ over: false, spokeAfter: null, hint: false });
      expect(listenNow(sound(1000, [500, 1000]), 5000).over).toBe(true);
   });
   it('one that wakes up late is used from then on', () => {
      const woke = sound(12_000, [3000, 5500]).map((h) => (h.at < 2000 ? { ...h, level: 0 } : h));
      expect(meterWorks(woke.slice(0, 15), 1500)).toBe(false);
      expect(ends(woke)).toBe(7100);
   });
});

describe('the bars', () => {
   it('the bars: flat in a quiet room, high when she talks close by', () => {
      expect(loudness(0)).toBe(0);
      expect(loudness(0.003)).toBe(0);
      expect(loudness(0.05)).toBeGreaterThan(0.4);
      expect(loudness(0.3)).toBe(1);
   });
});

describe('the screen while it listens', () => {
   const host = document.createElement('div');
   const root = createRoot(host);
   afterEach(() => {
      act(() => root.render(null));
      vi.unstubAllGlobals();
      vi.useRealTimers();
   });
   it('has nothing to tap; then the same event as before, with the two new numbers', async () => {
      vi.useFakeTimers();
      vi.stubGlobal(
         'MediaRecorder',
         class {
            state = 'inactive';
            mimeType = 'audio/webm';
            ondataavailable: ((e: { data: Blob }) => void) | null = null;
            onstop: (() => void) | null = null;
            start() {
               this.state = 'recording';
            }
            stop() {
               this.state = 'inactive';
               this.ondataavailable?.({ data: new Blob(['s']) });
               this.onstop?.();
            }
         }
      );
      Object.defineProperty(navigator, 'mediaDevices', {
         configurable: true,
         value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) }
      });
      await act(async () => root.render(h(SoundTest, { token: 't', locale: 'en', onDone: () => undefined })));
      await act(async () => host.querySelector('button')?.click());
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(host.textContent).toContain('Say it now');
      expect(host.textContent).toContain('Hello, one, two, three, I am ready.');
      expect(host.querySelectorAll('button')).toHaveLength(0);
      await act(async () => vi.advanceTimersByTimeAsync(5500));
      expect(sent).toHaveBeenCalledWith(
         'sound_test',
         expect.objectContaining({
            result: 'none',
            tries: 1,
            next: 'again',
            filter: expect.any(String),
            spoke_after_ms: null,
            listened_ms: expect.any(Number)
         })
      );
      expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Try again', 'Go on to the video']);
   });
});
