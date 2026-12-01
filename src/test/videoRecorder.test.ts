import { afterEach, describe, expect, it, vi } from 'vitest';

import {
   AUDIO_BITS_PER_SECOND,
   browserRecorder,
   MIC_CONSTRAINTS,
   pickRecorder,
   RECORDER_TIMESLICE_MS,
   RECORDER_TYPES,
   VIDEO_BITS_PER_SECOND
} from '@/lib/videoRecorder';

const supports =
   (...types: string[]) =>
   (t: string) =>
      types.includes(t);

describe('pickRecorder', () => {
   it('iPhone Safari (mp4 only) → mp4', () => {
      expect(pickRecorder(supports('video/mp4'))?.mimeType).toBe('video/mp4');
   });

   it('a browser that records both mp4 and webm (Android Chrome 126+, newer Safari) → mp4', () => {
      expect(pickRecorder(supports('video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'))?.mimeType).toBe('video/mp4');
   });

   it('Chrome / webview without mp4 recording → webm with Opus', () => {
      expect(pickRecorder(supports('video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'))?.mimeType).toBe(
         'video/webm;codecs=vp8,opus'
      );
      expect(pickRecorder(supports('video/webm;codecs=vp9,opus', 'video/webm'))?.mimeType).toBe('video/webm;codecs=vp9,opus');
      expect(pickRecorder(supports('video/webm'))?.mimeType).toBe('video/webm');
   });

   it('nothing recordable, no isTypeSupported, or it throws → null (the phone camera app instead)', () => {
      expect(pickRecorder(supports())).toBeNull();
      expect(pickRecorder(undefined)).toBeNull();
      expect(pickRecorder(null)).toBeNull();
      expect(
         pickRecorder(() => {
            throw new Error('boom');
         })
      ).toBeNull();
   });

   it('voice at 64 kbps or more, a moderate picture, one-second chunks', () => {
      const pick = pickRecorder(supports('video/webm;codecs=vp8,opus'));
      expect(pick?.options).toEqual({
         mimeType: 'video/webm;codecs=vp8,opus',
         audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
         videoBitsPerSecond: VIDEO_BITS_PER_SECOND
      });
      expect(AUDIO_BITS_PER_SECOND).toBeGreaterThanOrEqual(64_000);
      expect(VIDEO_BITS_PER_SECOND).toBeGreaterThanOrEqual(300_000);
      expect(VIDEO_BITS_PER_SECOND).toBeLessThanOrEqual(1_500_000);
      expect(RECORDER_TIMESLICE_MS).toBeGreaterThanOrEqual(1000);
   });

   it('every container records Opus or is mp4 (no codec without sound)', () => {
      for (const t of RECORDER_TYPES) expect(t === 'video/mp4' || t === 'video/webm' || t.endsWith(',opus')).toBe(true);
   });

   it('the microphone keeps echo + noise processing on and asks for gain control', () => {
      expect(MIC_CONSTRAINTS).toEqual({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
   });
});

describe('browserRecorder', () => {
   afterEach(() => vi.unstubAllGlobals());

   it('null without MediaRecorder', () => {
      vi.stubGlobal('MediaRecorder', undefined);
      expect(browserRecorder()).toBeNull();
   });

   it('asks this browser’s MediaRecorder', () => {
      vi.stubGlobal('MediaRecorder', { isTypeSupported: (t: string) => t === 'video/webm' });
      expect(browserRecorder()?.mimeType).toBe('video/webm');
   });
});
