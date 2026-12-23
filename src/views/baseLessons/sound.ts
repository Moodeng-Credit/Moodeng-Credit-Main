// Sound for the Base lessons (owner's final spec, prototype section (b)1): very quiet, and OFF until they tap the
// speaker (owner 2026-12-23).
// Sine/triangle only, smooth fade in and out, nothing above ~800 Hz, wrong = two soft falling notes (no buzzer).
// Only on a catch / right / wrong / win (+ soft game ticks and bumps), never on a plain tap.
// One shared limiter: every sound books its loudness for its length and overlapping sounds never add up
// to more than MAX_GAIN (a later sound is made quieter or skipped). The speaker toggle is kept in memory only.

export const MAX_GAIN = 0.12;

type Voice = { kind: string; peak: number; end: number };
const VOICES: Voice[] = [];
let ctx: AudioContext | null = null;
/** What they chose with the speaker button; null = not touched. Shared with the bottle-cap game, whose own start is ON. */
let choice: boolean | null = null;
const listeners = new Set<() => void>();
let lastBump = 0;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const soundChoice = () => choice;
export const isSoundOn = () => choice ?? false;
export function setSoundOn(on: boolean) {
   choice = on;
   listeners.forEach((l) => l());
}
export function subscribeSound(l: () => void) {
   listeners.add(l);
   return () => listeners.delete(l);
}

/** Book `peak` for `dur` seconds under the shared limit; returns the gain actually allowed (0 = skip). */
export function bookVoice(kind: string, peak: number, dur: number, at: number = now()): number {
   for (let i = VOICES.length - 1; i >= 0; i--) if (VOICES[i].end <= at) VOICES.splice(i, 1);
   const used = VOICES.reduce((a, v) => a + v.peak, 0);
   const p = Math.min(peak, MAX_GAIN - used);
   if (p < 0.02) return 0;
   VOICES.push({ kind, peak: p, end: at + dur * 1000 });
   return p;
}
export const bookedGain = (at: number = now()) => VOICES.filter((v) => v.end > at).reduce((a, v) => a + v.peak, 0);
export const resetVoices = () => VOICES.splice(0, VOICES.length);

function audio(): AudioContext | null {
   if (typeof window === 'undefined') return null;
   const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
   if (!Ctor) return null;
   ctx = ctx ?? new Ctor();
   if (ctx.state === 'suspended') void ctx.resume();
   return ctx;
}

function play(notes: number[], peak: number, gap: number, wave: OscillatorType, attack: number, hold: number | null, len: number) {
   const ac = audio();
   if (!ac) return;
   const t0 = ac.currentTime + 0.01;
   notes.forEach((f, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      const t = t0 + i * gap;
      o.type = wave;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + attack);
      if (hold != null) g.gain.linearRampToValueAtTime(peak * 0.6, t + hold);
      g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t);
      o.stop(t + len + 0.02);
   });
}

/** Right answer / catch ('right'), wrong pick ('bad'), lesson or game won ('win'). */
export function pop(kind: 'right' | 'bad' | 'win' = 'right') {
   if (!isSoundOn()) return;
   try {
      const bad = kind === 'bad';
      const notes = kind === 'win' ? [523, 659, 784] : bad ? [330, 262] : [587];
      const peak = bookVoice(kind, bad ? 0.08 : MAX_GAIN, 0.2 + (notes.length - 1) * 0.09);
      if (!peak) return;
      play(notes, peak, 0.09, bad ? 'triangle' : 'sine', 0.025, 0.07, 0.16);
   } catch {
      // no sound is fine
   }
}

const TONES = {
   tick: { n: [392], g: 0.035, d: 0.05, w: 'triangle' as OscillatorType },
   bump: { n: [494], g: 0.05, d: 0.08, w: 'sine' as OscillatorType },
   lane: { n: [587, 784], g: 0.1, d: 0.16, w: 'sine' as OscillatorType },
   low: { n: [220], g: 0.07, d: 0.22, w: 'triangle' as OscillatorType }
};

/** Soft game sounds, same rules as pop(). */
export function tone(kind: keyof typeof TONES) {
   if (!isSoundOn()) return;
   try {
      const t = now();
      if (kind === 'bump') {
         if (t - lastBump < 140) return;
         lastBump = t;
      }
      const P = TONES[kind];
      const g = bookVoice(kind, P.g, P.d + 0.04 + (P.n.length - 1) * 0.12, t);
      if (!g) return;
      play(P.n, g, 0.12, P.w, 0.015, null, P.d);
   } catch {
      // no sound is fine
   }
}

export const buzz = (p: number | number[]) => {
   try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(p);
   } catch {
      // not supported
   }
};
