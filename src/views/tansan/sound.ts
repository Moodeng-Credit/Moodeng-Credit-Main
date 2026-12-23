// Fiesta sounds (prototype TONES). On by default and very quiet; they go through the Base lessons' shared
// limiter (bookVoice: overlapping sounds never add up past MAX_GAIN 0.12) and its speaker switch, so one
// toggle covers every game in the app. Rapid taps never stack: tick / peel at most once per 120 ms.

import { bookVoice, setSoundOn, soundChoice, subscribeSound } from '@/views/baseLessons/sound';

/** On until they tap the speaker (the Base games start silent). */
export const isSoundOn = () => soundChoice() ?? true;
export { setSoundOn, subscribeSound };

export const TICK_GAP_MS = 120;

const TONES = {
   tick: { n: [392], g: 0.03, d: 0.05, w: 'triangle' },
   peel: { n: [330, 392], g: 0.04, d: 0.07, w: 'triangle' },
   pop: { n: [587], g: 0.08, d: 0.12, w: 'sine' },
   grab: { n: [523, 659], g: 0.09, d: 0.13, w: 'sine' },
   win: { n: [523, 659, 784], g: 0.11, d: 0.16, w: 'sine' },
   gold: { n: [523, 659, 784, 659, 784], g: 0.12, d: 0.17, w: 'sine' },
   low: { n: [294, 247], g: 0.06, d: 0.18, w: 'triangle' },
   thud: { n: [196], g: 0.08, d: 0.14, w: 'triangle' }
} as const satisfies Record<string, { n: readonly number[]; g: number; d: number; w: OscillatorType }>;

export type ToneKind = keyof typeof TONES;

/** What was actually played (kind, gain allowed, start ms): read by the tests and the harness. */
export const SOUND_LOG: { kind: ToneKind; peak: number; start: number; end: number }[] = [];

let ctx: AudioContext | null = null;
let lastTick = -1e9;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function audio(): AudioContext | null {
   if (typeof window === 'undefined') return null;
   const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
   if (!Ctor) return null;
   ctx = ctx ?? new Ctor();
   if (ctx.state === 'suspended') void ctx.resume();
   return ctx;
}

export function tone(kind: ToneKind, at: number = now()) {
   if (!isSoundOn()) return;
   try {
      if (kind === 'tick' || kind === 'peel') {
         if (at - lastTick < TICK_GAP_MS) return;
         lastTick = at;
      }
      const P = TONES[kind];
      const step = 0.1;
      const len = P.d + 0.04 + (P.n.length - 1) * step;
      const g0 = bookVoice(kind, P.g, len, at);
      if (!g0) return;
      SOUND_LOG.push({ kind, peak: g0, start: at, end: at + len * 1000 });
      if (SOUND_LOG.length > 500) SOUND_LOG.splice(0, 100);
      const ac = audio();
      if (!ac) return;
      const t0 = ac.currentTime + 0.01;
      P.n.forEach((f, i) => {
         const o = ac.createOscillator();
         const g = ac.createGain();
         const tt = t0 + i * step;
         o.type = P.w;
         o.frequency.setValueAtTime(f, tt);
         g.gain.setValueAtTime(0, tt);
         g.gain.linearRampToValueAtTime(g0, tt + 0.02);
         g.gain.linearRampToValueAtTime(0, tt + P.d);
         o.connect(g);
         g.connect(ac.destination);
         o.start(tt);
         o.stop(tt + P.d + 0.02);
      });
   } catch {
      // no sound is fine
   }
}

/** Tests only. */
export const resetTansanSound = () => {
   lastTick = -1e9;
   SOUND_LOG.splice(0, SOUND_LOG.length);
};
