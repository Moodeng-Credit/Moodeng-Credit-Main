// Fiesta sounds (prototype TONES). On by default and very quiet; they go through the Base lessons' shared
// limiter (bookVoice: overlapping sounds never add up past MAX_GAIN 0.12) and its speaker switch, so one
// toggle covers every game in the app. Rapid taps never stack: tick / bite / peel at most once per 120 ms.
// Since 2027-01-02 they are small wooden toys instead of beeps, all still made in code, none louder than before.

import { bookVoice, setSoundOn, soundChoice, subscribeSound } from '@/views/baseLessons/sound';

/** On until they tap the speaker (the Base games start silent). */
export const isSoundOn = () => soundChoice() ?? true;
export { setSoundOn, subscribeSound };

export const TICK_GAP_MS = 120;

/**
 * One struck or plucked part of a sound. `f` glides to `to` over its length; `a` = its share of the loudness; `at` = when it
 * starts; `d` = how long it rings. A part starts at once and dies away, like a thing that was hit, never like a beep.
 */
type Part = { f: number; to?: number; a: number; at?: number; d: number; w?: OscillatorType };
/** A wooden knock: a low body and a short, bright edge that is gone at once. */
const wood = (f: number, at = 0, a = 1): Part[] => [
   { f, to: f * 0.86, a: 0.74 * a, at, d: 0.075, w: 'triangle' },
   { f: f * 2.76, a: 0.26 * a, at, d: 0.022 }
];
/** A round pop: the pitch jumps up as a bubble closes. */
const bubble = (f: number, at = 0, a = 1): Part[] => [
   { f: f * 0.62, to: f * 1.25, a: 0.82 * a, at, d: 0.12 },
   { f: f * 1.24, to: f * 2.1, a: 0.18 * a, at, d: 0.07 }
];
/** One bar of a toy xylophone. */
const bar = (f: number, at = 0, a = 1, d = 0.26): Part[] => [
   { f, a: 0.78 * a, at, d },
   { f: f * 3.93, a: 0.12 * a, at, d: 0.05 },
   { f: f * 2, a: 0.1 * a, at, d: d * 0.5 }
];

/** g = the loudest a sound may be. It is what it was before the sounds got warmer, or less. */
const TONES = {
   tick: { g: 0.03, p: wood(430) },
   /** A bite of hers, or a bread handed over. */
   bite: { g: 0.03, p: bubble(520) },
   peel: { g: 0.04, p: [...wood(350), ...wood(430, 0.07)] },
   pop: { g: 0.08, p: bubble(620) },
   grab: { g: 0.09, p: [...bubble(560, 0, 0.8), ...bubble(760, 0.085, 0.96)] },
   win: { g: 0.11, p: [...bar(523, 0, 0.8), ...bar(659, 0.09, 0.85), ...bar(784, 0.18, 0.9), ...bar(1047, 0.27, 1, 0.36)] },
   gold: { g: 0.12, p: [...bar(523, 0, 0.8), ...bar(659, 0.1, 0.85), ...bar(784, 0.2, 0.9), ...bar(1047, 0.3, 0.9), ...bar(1319, 0.4, 1, 0.4)] },
   low: { g: 0.06, p: [...bar(294, 0, 0.9, 0.14), ...bar(233, 0.11, 1, 0.2)] },
   thud: {
      g: 0.08,
      p: [
         { f: 190, to: 100, a: 0.88, d: 0.17 },
         { f: 330, to: 170, a: 0.12, d: 0.05, w: 'triangle' }
      ]
   }
} as const satisfies Record<string, { g: number; p: readonly Part[] }>;

export type ToneKind = keyof typeof TONES;
const lengthOf = (p: readonly Part[]) => Math.max(...p.map((x) => (x.at ?? 0) + x.d)) + 0.02;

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

/** The sound itself, on any audio clock (the harness draws it to a file with the same code). */
export function playParts(ac: BaseAudioContext, kind: ToneKind, loud: number, t0: number) {
   // one soft edge for all of it: nothing above about 3 kHz, which is what made the old ones sound thin
   const soft = ac.createBiquadFilter();
   soft.type = 'lowpass';
   soft.frequency.value = 3000;
   soft.Q.value = 0.4;
   soft.connect(ac.destination);
   for (const x of TONES[kind].p as readonly Part[]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      const t = t0 + (x.at ?? 0);
      o.type = x.w ?? 'sine';
      o.frequency.setValueAtTime(x.f, t);
      if (x.to) o.frequency.exponentialRampToValueAtTime(x.to, t + x.d * 0.7);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(loud * x.a, t + 0.004);
      // it rings out to a twentieth, then is gone
      g.gain.exponentialRampToValueAtTime(loud * x.a * 0.05, t + x.d);
      g.gain.linearRampToValueAtTime(0, t + x.d + 0.012);
      o.connect(g);
      g.connect(soft);
      o.start(t);
      o.stop(t + x.d + 0.02);
   }
}

export function tone(kind: ToneKind, at: number = now()) {
   if (!isSoundOn()) return;
   if (kind === 'win' || kind === 'gold') buzz(WIN_BUZZ, at);
   try {
      if (kind === 'tick' || kind === 'bite' || kind === 'peel') {
         if (at - lastTick < TICK_GAP_MS) return;
         lastTick = at;
      }
      const P = TONES[kind];
      const len = lengthOf(P.p);
      const g0 = bookVoice(kind, P.g, len, at);
      if (!g0) return;
      SOUND_LOG.push({ kind, peak: g0, start: at, end: at + len * 1000 });
      if (SOUND_LOG.length > 500) SOUND_LOG.splice(0, 100);
      const ac = audio();
      if (ac) playParts(ac, kind, g0, ac.currentTime + 0.01);
   } catch {
      // no sound is fine
   }
}

// ── a small shake, where the phone can: only with the sound on, never twice within 40 ms ──

export const BUZZ_GAP_MS = 40;
const TAP_BUZZ = 10;
const WIN_BUZZ = [14, 60, 14, 60, 26];
let lastBuzz = -1e9;
function buzz(p: number | number[], at: number) {
   if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function' || at - lastBuzz < BUZZ_GAP_MS) return;
   lastBuzz = at;
   try {
      navigator.vibrate(p);
   } catch {
      // not allowed here
   }
}

/** A tap that counted: its sound (not more often than every 120 ms) and a very short shake in the finger. */
export function hit(kind: 'tick' | 'bite' | 'grab', at: number = now()) {
   if (isSoundOn()) buzz(TAP_BUZZ, at);
   tone(kind, at);
}

/** Tests only. */
export const resetTansanSound = () => {
   lastTick = -1e9;
   lastBuzz = -1e9;
   SOUND_LOG.splice(0, SOUND_LOG.length);
};
