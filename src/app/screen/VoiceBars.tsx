import { type RefObject, useEffect, useRef } from 'react';

import { rmsOf, VOICE_FRAME_MS } from '@/lib/intake/voice';
import { type Heard, loudness, METER_WORKS } from '@/lib/soundTest';

// The microphone's own level, drawn while the sound test listens: she sees that the phone hears her, or that it does not.
// Measured on the phone, from the same microphone the test records. Nothing here is saved or sent.

export type MicLevel = {
   /** Start measuring this microphone. */
   listen: (stream: MediaStream) => void;
   /** The levels so far, with one for `ms` (since the start) added. null = this phone can't measure it. */
   heard: (ms: number) => Heard[] | null;
   /** The level at this moment, and how it is spread from low to high tones (0 to 1 each). null = can't measure, or it has only said zero so far. */
   now: () => { level: number; tones: number[] } | null;
   stop: () => void;
};

/** Seven bars, taller in the middle. */
const SHAPE = [0.5, 0.72, 0.9, 1, 0.88, 0.7, 0.48];

/** Never throws: no Web Audio, or one that stays asleep = null readings, and the test runs on its plain clock. */
export const micLevel = (): MicLevel => {
   let ctx: AudioContext | null = null;
   let node: AnalyserNode | null = null;
   const heard: Heard[] = [];
   let works = false;
   try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
         ctx = new Ctx();
         void ctx.resume?.()?.catch?.(() => undefined);
      }
   } catch {
      ctx = null;
   }
   const wave = new Float32Array(1024);
   const tones = new Uint8Array(512);
   const level = () => {
      if (!node || ctx?.state !== 'running') return null;
      node.getFloatTimeDomainData(wave);
      const now = rmsOf(wave);
      works ||= now > METER_WORKS;
      return now;
   };
   return {
      listen: (stream) => {
         try {
            if (!ctx) return;
            void ctx.resume?.()?.catch?.(() => undefined);
            const made = ctx.createAnalyser();
            made.fftSize = 1024;
            made.smoothingTimeConstant = 0.5;
            ctx.createMediaStreamSource(stream).connect(made);
            node = made;
         } catch {
            node = null;
         }
      },
      heard: (ms) => {
         const at = level();
         if (at !== null) heard.push({ at: ms, level: at });
         return heard.length ? heard : null;
      },
      now: () => {
         const at = level();
         if (at === null || !node || !works) return null;
         node.getByteFrequencyData(tones);
         // A voice sits in the first 70 steps (about 3,000 Hz).
         return { level: at, tones: SHAPE.map((_, i) => Math.max(...tones.subarray(1 + i * 10, 11 + i * 10)) / 255) };
      },
      stop: () => {
         node = null;
         void ctx?.close?.()?.catch?.(() => undefined);
         ctx = null;
      }
   };
};

const LOW = 12;
const HIGH = 76;

/** Seven bars that follow her voice, and a thin line that empties as the time runs (`left`, 1 to 0). Nothing to tap. */
export function VoiceBars({ meter, left }: { meter: MicLevel | null; left: RefObject<number> }) {
   const bars = useRef<HTMLDivElement>(null);
   const time = useRef<HTMLSpanElement>(null);
   useEffect(() => {
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      let frame = 0;
      let next = 0;
      const draw = (t: number) => {
         frame = window.requestAnimationFrame(draw);
         if (t < next) return;
         // Less motion: five heights, about three times a second, no gliding.
         next = t + (calm ? VOICE_FRAME_MS * 3 : 40);
         if (time.current) time.current.style.transform = `scaleX(${left.current ?? 1})`;
         const now = meter?.now();
         if (!bars.current) return;
         bars.current.style.visibility = now ? 'visible' : 'hidden';
         const loud = now ? loudness(now.level) : 0;
         [...bars.current.children].forEach((bar, i) => {
            const full = loud * SHAPE[i] * (0.55 + 0.45 * (now?.tones[i] ?? 0));
            const part = calm ? Math.round(full * 4) / 4 : full;
            (bar as HTMLElement).style.height = `${Math.round(LOW + part * (HIGH - LOW))}px`;
            (bar as HTMLElement).dataset.on = part > 0.04 ? '1' : '';
         });
      };
      frame = window.requestAnimationFrame(draw);
      return () => window.cancelAnimationFrame(frame);
   }, [meter, left]);
   return (
      <div aria-hidden="true" className="flex w-full flex-col items-center gap-3" data-testid="voice-bars">
         <div className="flex h-[76px] items-center justify-center gap-2" ref={bars}>
            {SHAPE.map((size) => (
               <span
                  className="w-3 rounded-full bg-[#cdc3f4] transition-[height,background-color] duration-100 ease-out data-[on='1']:bg-[#6b55f7] motion-reduce:transition-none dark:bg-[#4b3d70] dark:data-[on='1']:bg-[#a594ff]"
                  key={size}
                  style={{ height: LOW }}
               />
            ))}
         </div>
         <span className="block h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-[#ebe5f7] dark:bg-[#33274a]">
            <span
               className="block h-full origin-left rounded-full bg-[#8f7df9] transition-transform duration-150 ease-linear motion-reduce:transition-none dark:bg-[#8472d8]"
               ref={time}
            />
         </span>
      </div>
   );
}
