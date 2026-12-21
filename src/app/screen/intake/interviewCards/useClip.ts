// The interview's own recorder (VideoCard / ShowMeCard): the camera and microphone are asked for only when they
// tap the record button, never on load. ready → rec (the live camera shows so they can frame themselves; the ring
// fills to the limit; stop allowed from 15 s; at the limit it stops by itself) → preview (they can play it back),
// or → fail with a reason (6m: what failed, on which phone / browser). A live view that cannot start is a failure.
import { useCallback, useEffect, useRef, useState } from 'react';

import { rmsOf, VOICE_FRAME_MS, voicedSeconds } from '@/lib/intake/voice';
import { loadMicFilterTest, micForRecording, type MicGroup } from '@/lib/micFilterTest';
import { browserRecorder, RECORDER_TIMESLICE_MS } from '@/lib/videoRecorder';

export const MIN_SECONDS = 15;
export type ClipPhase = 'ready' | 'starting' | 'rec' | 'preview' | 'fail';
export type FailReason = 'no_recorder' | 'denied' | 'no_camera' | 'busy' | 'empty' | 'timeout' | 'preview' | 'error';
/** The camera did not start in this long (some in-app browsers hang): treated as a recording that did not work. */
export const START_TIMEOUT_MS = 10_000;
/** Can this page record by itself? (No: the phone's own camera app is opened instead.) */
export const canRecordHere = () => Boolean(clipType()) && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
/**
 * voiced: seconds of voice heard while recording (src/lib/intake/voice.ts); null/missing = not measured.
 * mic: its group in the choppy-audio test (null = not in it); filter: the noise filter setting it was recorded with.
 */
export type Clip = { blob: Blob; seconds: number; voiced?: number | null; mic?: MicGroup | null; filter?: MicGroup };

type AnyAudioContext = {
   state?: string;
   resume?: () => Promise<void>;
   close?: () => Promise<void>;
   createMediaStreamSource?: (s: MediaStream) => { connect: (n: unknown) => void };
   createAnalyser?: () => { fftSize: number; getFloatTimeDomainData: (b: Float32Array) => void };
};
/**
 * The microphone's level while recording (every VOICE_FRAME_MS), from the same stream the recorder uses. Never
 * throws; anything missing (no Web Audio, no audio track) = no measurement. stop() → seconds of voice or null.
 */
const voiceMeter = (stream: MediaStream) => {
   const levels: number[] = [];
   let ctx: AnyAudioContext | null = null;
   let timer: number | null = null;
   try {
      const AC =
         (window as unknown as { AudioContext?: new () => AnyAudioContext; webkitAudioContext?: new () => AnyAudioContext }).AudioContext ??
         (window as unknown as { webkitAudioContext?: new () => AnyAudioContext }).webkitAudioContext;
      if (AC && stream.getAudioTracks().length) {
         ctx = new AC();
         if (typeof ctx.createAnalyser === 'function' && typeof ctx.createMediaStreamSource === 'function') {
            const an = ctx.createAnalyser();
            an.fftSize = 1024;
            ctx.createMediaStreamSource(stream).connect(an);
            void ctx.resume?.()?.catch?.(() => undefined);
            const buf = new Float32Array(an.fftSize);
            timer = window.setInterval(() => {
               an.getFloatTimeDomainData(buf);
               levels.push(rmsOf(buf));
            }, VOICE_FRAME_MS);
         }
      }
   } catch {
      // no measurement
   }
   return {
      stop: (): number | null => {
         if (timer) window.clearInterval(timer);
         timer = null;
         const running = !ctx || ctx.state === undefined || ctx.state === 'running';
         try {
            void ctx?.close?.()?.catch?.(() => undefined);
         } catch {
            // closed already
         }
         ctx = null;
         // An audio graph that never ran (suspended) is "not measured", never "silent".
         return running ? voicedSeconds(levels) : null;
      }
   };
};

export const clipType = (): string | null => browserRecorder()?.mimeType ?? null;
/** Why getUserMedia failed, in a few words for the measurements. Pure. */
export const failReason = (err: unknown): FailReason => {
   const name = (err as { name?: string } | null)?.name ?? '';
   if (/NotAllowed|Security|Permission/i.test(name)) return 'denied';
   if (/NotFound|Overconstrained/i.test(name)) return 'no_camera';
   if (/NotReadable|Abort/i.test(name)) return 'busy';
   return 'error';
};
/** Phone / browser hint for the measurements (no identifiers). Pure. */
export const browserHint = (ua: string) =>
   [
      /Android/i.test(ua) ? 'android' : /iPhone|iPad/i.test(ua) ? 'ios' : 'other',
      /FBAN|FBAV|FB_IAB|FB4A/i.test(ua)
         ? /Messenger|Orca|FBOP\/80/i.test(ua)
            ? 'messenger'
            : 'facebook'
         : /Messenger|Orca/i.test(ua)
           ? 'messenger'
           : /; wv\)/.test(ua)
             ? 'webview'
             : /CriOS|Chrome/i.test(ua)
               ? 'chrome'
               : /Safari/i.test(ua)
                 ? 'safari'
                 : 'other'
   ].join('/');

export function useClip(maxSeconds: number, facing: 'user' | 'environment' = 'user') {
   // The choppy-audio test's switch, asked once per page (it only changes anything while it is on).
   useEffect(() => loadMicFilterTest(), []);
   const [phase, setPhase] = useState<ClipPhase>('ready');
   const [seconds, setSeconds] = useState(0);
   const [reason, setReason] = useState<FailReason | null>(null);
   const [clip, setClip] = useState<Clip | null>(null);
   const rec = useRef<MediaRecorder | null>(null);
   const stream = useRef<MediaStream | null>(null);
   const timer = useRef<number | null>(null);
   const began = useRef(0);
   // The live camera while recording (shown on the stage); dropped when recording ends.
   const [live, setLive] = useState<MediaStream | null>(null);
   const aborted = useRef(false);
   const voice = useRef<ReturnType<typeof voiceMeter> | null>(null);

   const release = useCallback(() => {
      voice.current?.stop();
      voice.current = null;
      if (timer.current) window.clearInterval(timer.current);
      timer.current = null;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      setLive(null);
   }, []);
   useEffect(() => release, [release]);

   const fail = useCallback(
      (r: FailReason) => {
         // A failure while recording: the recorder's own stop must not turn it into a preview.
         aborted.current = true;
         const mr = rec.current;
         if (mr && mr.state !== 'inactive') mr.stop();
         release();
         setReason(r);
         setPhase('fail');
      },
      [release]
   );

   const stop = useCallback(() => {
      const r = rec.current;
      if (r && r.state !== 'inactive') r.stop();
   }, []);

   const start = useCallback(async () => {
      const pick = browserRecorder();
      if (!pick || !navigator.mediaDevices?.getUserMedia) return fail('no_recorder');
      const type = pick.mimeType;
      aborted.current = false;
      setPhase('starting');
      setClip(null);
      setSeconds(0);
      let late = false;
      // The choppy-audio test's group, or the other setting after a recording we heard no words in (src/lib/micFilterTest.ts).
      const mic = micForRecording();
      const stall = window.setTimeout(() => {
         late = true;
         fail('timeout');
      }, START_TIMEOUT_MS);
      try {
         // The front camera for a talking answer (as the pre-screening's recorder); the back one to show the workplace.
         const got = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: facing, width: { ideal: 480 }, height: { ideal: 640 } },
            audio: mic.audio
         });
         window.clearTimeout(stall);
         if (late) {
            got.getTracks().forEach((t) => t.stop());
            return undefined;
         }
         stream.current = got;
      } catch (err) {
         window.clearTimeout(stall);
         if (late) return undefined;
         return fail(failReason(err));
      }
      const chunks: Blob[] = [];
      let r: MediaRecorder;
      try {
         r = new MediaRecorder(stream.current, pick.options);
      } catch {
         return fail('no_recorder');
      }
      rec.current = r;
      r.ondataavailable = (e) => {
         if (e.data && e.data.size) chunks.push(e.data);
      };
      r.onstop = () => {
         if (aborted.current) return;
         const secs = Math.round((performance.now() - began.current) / 1000);
         const voiced = voice.current?.stop() ?? null;
         voice.current = null;
         release();
         const blob = new Blob(chunks, { type: type.split(';')[0] });
         if (!blob.size) return fail('empty');
         setClip({ blob, seconds: secs, voiced, mic: mic.group, filter: mic.filter });
         setPhase('preview');
      };
      r.onerror = () => fail('error');
      began.current = performance.now();
      voice.current = voiceMeter(stream.current);
      r.start(RECORDER_TIMESLICE_MS);
      setLive(stream.current);
      setPhase('rec');
      timer.current = window.setInterval(() => {
         const s = (performance.now() - began.current) / 1000;
         setSeconds(s);
         if (s >= maxSeconds) stop();
      }, 200);
      return undefined;
   }, [fail, facing, maxSeconds, release, stop]);

   /** A video from the phone's own camera app (the file input), when the page cannot record. */
   const fromFile = useCallback((file: File) => {
      setClip({ blob: file, seconds: 0 });
      setPhase('preview');
   }, []);
   const reset = useCallback(() => {
      release();
      setClip(null);
      setSeconds(0);
      setReason(null);
      setPhase('ready');
   }, [release]);

   return { phase, seconds, reason, clip, live, start, stop, reset, fromFile, fail };
}
