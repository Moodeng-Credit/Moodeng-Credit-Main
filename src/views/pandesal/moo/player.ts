// Plays Moodeng's steps one after another and decides what comes next (hungry, calm, something of hers, asleep). It knows
// nothing of the page: `show` draws a step. Stops dead on pause() and goes on where it was on resume().
import {
   type Act,
   actPause,
   actScript,
   calmPart,
   CHEER,
   F,
   feedScript,
   GIGGLE,
   HOME,
   hops,
   hungryScript,
   isNight,
   nextAct,
   NIGHT_UP_MS,
   type Rng,
   SLEEP,
   SLEEPY,
   type Spot,
   type Step,
   stillFrame,
   YAWN
} from '@/views/pandesal/moo/model';
import type { MooSheet } from '@/views/pandesal/moo/sheets';
import type { RoomId } from '@/views/pandesal/types';

export type MooState = { hungry: boolean; owned: readonly RoomId[]; sheet: MooSheet };
export type Tapped = 'giggle' | 'sleepy' | null;
type Options = {
   show: (step: Step, from: Spot) => void;
   onAsleep?: (asleep: boolean) => void;
   /** Motion off: single frames, nothing moves by itself. */
   still?: boolean;
   /** How she is on the picture that stood there before: the first frame goes on from it. */
   first?: Step[];
   rng?: Rng;
   now?: () => number;
};

const TAP_GAP_MS = 1000;

export class MooPlayer {
   private queue: Step[] = [];
   private cur: Step | null = null;
   private endsAt = 0;
   private left = 0;
   private timer: ReturnType<typeof setTimeout> | null = null;
   private running = false;
   private gone = false;
   private at: Spot = HOME;
   private part = 0;
   /** Awake time since she last did something with a thing of hers, and how long that pause is. */
   private idle = 0;
   private pause0: number;
   private lastAct: Act | null = null;
   private upAtNight = 0;
   private lastTap = -Infinity;
   private asleep = false;
   /** A meal or a thank-you is played to its end. */
   private busy = false;
   private waiting: (() => void)[] = [];
   private readonly rng: Rng;
   private readonly now: () => number;

   constructor(
      private s: MooState,
      private readonly o: Options
   ) {
      this.rng = o.rng ?? Math.random;
      this.now = o.now ?? Date.now;
      this.pause0 = actPause(this.rng);
      this.queue = o.still ? [] : [...(o.first ?? [])];
   }

   set(s: MooState) {
      const changed = s.hungry !== this.s.hungry;
      this.s = s;
      if (changed && !this.busy && !this.asleep && this.cur) this.replace(hops(this.at, HOME));
   }
   resume() {
      if (this.running || this.gone) return;
      this.running = true;
      if (!this.cur) this.advance();
      else this.wait(this.left);
   }
   pause() {
      if (!this.running) return;
      this.running = false;
      this.left = Math.max(0, this.endsAt - this.now());
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
   }
   stop() {
      this.pause();
      this.gone = true;
      this.waiting.splice(0).forEach((f) => f());
   }

   tap(): Tapped {
      const t = this.now();
      if (this.gone || this.busy || !this.cur || t - this.lastTap < TAP_GAP_MS) return null;
      this.lastTap = t;
      if (this.o.still) {
         if (this.asleep) return null;
         this.replace([{ f: F.giggle, ms: 900 }]);
         return 'giggle';
      }
      const rest: Step = { ...this.cur, ms: Math.max(200, this.endsAt - t), drops: false, then: undefined };
      const what = this.asleep ? SLEEPY : GIGGLE;
      // In the air she lands first.
      if (this.cur.go) this.queue.unshift(...what);
      else this.replace([...what.map((x) => ({ ...x, can: false })), rest, ...this.queue]);
      return this.asleep ? 'sleepy' : 'giggle';
   }
   /** Resolves when she is full: then the result may show. */
   feed(): Promise<void> {
      return new Promise((ok) => {
         if (this.gone) return ok();
         this.waiting.push(ok);
         const full = () => this.waiting.splice(0).forEach((f) => f());
         this.wake();
         this.busy = true;
         const night = isNight(this.now());
         // After a meal at night: a yawn, and to bed.
         if (night) this.upAtNight = NIGHT_UP_MS;
         if (this.o.still) this.replace([{ f: F.full, ms: 1600, then: full }]);
         else this.replace([...feedScript(full), ...(night ? YAWN : [])], true);
      });
   }
   /** Something new for her room. */
   cheer() {
      if (this.gone || this.busy || this.o.still) return;
      this.wake();
      this.busy = true;
      this.replace([...hops(this.at, HOME), ...CHEER]);
   }

   private wake() {
      if (!this.asleep) return;
      this.asleep = false;
      this.o.onAsleep?.(false);
   }
   /** `home`: she is on her spot at once when the plate has to be there for the roll. */
   private replace(steps: Step[], home = false) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      const back = home ? hops(this.at, HOME) : [];
      if (home && back.length) {
         // the way back is taken while the roll flies: the meal keeps its length
         const [plate, ...meal] = steps;
         const way = back.reduce((n, s) => n + s.ms, 0);
         this.queue = [...back, { ...plate, ms: Math.max(60, plate.ms - way) }, ...meal];
      } else this.queue = steps;
      this.advance();
   }
   private wait(ms: number) {
      this.endsAt = this.now() + ms;
      if (this.running) this.timer = setTimeout(() => this.advance(), ms);
      else this.left = ms;
   }
   private advance() {
      if (this.gone) return;
      if (this.cur && !this.asleep && !this.busy) this.idle += this.cur.ms;
      if (!this.queue.length) {
         this.busy = false;
         this.queue = this.next();
      }
      const step = this.queue.shift() as Step;
      const from = this.at;
      this.cur = step;
      if (step.go) this.at = step.go;
      this.o.show(step, from);
      this.wait(step.ms);
      step.then?.();
   }
   private next(): Step[] {
      if (this.at !== HOME && !this.o.still) return hops(this.at, HOME);
      const night = isNight(this.now());
      if (this.o.still) {
         this.sleep(night);
         return [{ f: stillFrame({ hungry: this.s.hungry, night }), ms: 30_000 }];
      }
      if (night) {
         if (this.asleep || this.upAtNight >= NIGHT_UP_MS) {
            this.sleep(true);
            return [...SLEEP];
         }
         const part = [...(this.s.hungry ? hungryScript(this.rng) : calmPart(this.part++, this.rng)), ...YAWN];
         this.upAtNight += part.reduce((n, s) => n + s.ms, 0);
         return part;
      }
      this.upAtNight = 0;
      if (this.asleep) {
         this.sleep(false);
         return [...YAWN];
      }
      if (this.s.hungry) return hungryScript(this.rng);
      if (this.idle >= this.pause0) {
         this.idle = 0;
         this.pause0 = actPause(this.rng);
         this.lastAct = nextAct(this.s.owned, this.lastAct);
         return actScript(this.lastAct, this.s.owned, this.s.sheet);
      }
      return calmPart(this.part++, this.rng);
   }
   private sleep(on: boolean) {
      if (this.asleep === on) return;
      this.asleep = on;
      this.o.onAsleep?.(on);
   }
}
