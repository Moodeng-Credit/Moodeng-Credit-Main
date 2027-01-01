// The sound test listens until she has said the line, and shows that it hears her. Made-up sound; no real microphone.
import { act, createElement as h } from 'react';

import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SoundTest } from '@/app/screen/SoundTest';
import { LISTEN_MAX_MS, listenNow, loudness, SOUND_TEST_SECONDS } from '@/lib/soundTest';

const sent = vi.hoisted(() => vi.fn());
const answer = vi.hoisted(() => ({ heard: 'none' }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: sent }));
vi.mock('@/lib/wavAudio', async (real) => ({ ...(await real<object>()), wavFromMediaFile: async () => ({ wav: new Blob(['s']), seconds: 3 }) }));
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
   Array.from({ length: to / 100 }, (_, i) => (i + 1) * 100).map((at) => ({ at, level: loud.some(([a, b]) => at > a && at <= b) ? 0.1 : 0.002 }));

describe('how long it listens', () => {
   it('ends one second after she has said it, not while she is still to start', () => {
      expect(listenNow(sound(2000), 2000)).toEqual({ over: false, spokeAfter: null, hint: false });
      expect(listenNow(sound(4800, [1500, 4000]), 4800).over).toBe(false);
      expect(listenNow(sound(5000, [1500, 4000]), 5000)).toEqual({ over: true, spokeAfter: 1600, hint: false });
   });
   it('a short word is not the line: it waits on, and never past 7 seconds', () => {
      expect(listenNow(sound(4000, [1000, 1600]), 4000).over).toBe(false);
      expect(listenNow(sound(7000, [1000, 1600]), LISTEN_MAX_MS).over).toBe(true);
      // The server calls a clip of 8 seconds with few words unclear.
      expect(LISTEN_MAX_MS).toBeLessThan(8000);
   });
   it('no voice: says so after 2.5 seconds, ends at 6; a click is not a voice', () => {
      expect(listenNow(sound(2500, [0, 100]), 2500)).toEqual({ over: false, spokeAfter: null, hint: true });
      expect(listenNow(sound(5900), 5900).over).toBe(false);
      expect(listenNow(sound(6000), 6000).over).toBe(true);
      expect(listenNow(sound(3000, [2600, 3000]), 3000).hint).toBe(false);
   });
   it('a phone that cannot measure it: 5 seconds as before, and never "I can’t hear you"', () => {
      expect(listenNow(null, 4900)).toEqual({ over: false, spokeAfter: null, hint: false });
      expect(listenNow(null, SOUND_TEST_SECONDS * 1000).over).toBe(true);
   });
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
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
      await act(async () => root.render(h(SoundTest, { token: 't', locale: 'en', onDone: () => undefined })));
      await act(async () => host.querySelector('button')?.click());
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(host.textContent).toContain('Say it now');
      expect(host.textContent).toContain('Hello, one, two, three, I am ready.');
      expect(host.querySelectorAll('button')).toHaveLength(0);
      await act(async () => vi.advanceTimersByTimeAsync(5500));
      expect(sent).toHaveBeenCalledWith(
         'sound_test',
         expect.objectContaining({ result: 'none', tries: 1, next: 'again', filter: expect.any(String), spoke_after_ms: null, listened_ms: expect.any(Number) })
      );
      expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Try again', 'Go on to the video']);
   });
});
