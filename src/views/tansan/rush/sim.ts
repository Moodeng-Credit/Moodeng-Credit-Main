// Morning Rush: the rules of one level, and nothing else. Pure: no DOM, no clock, no picture. It steps in whole ticks
// (60 a second) and every customer comes from the run's seed, so the same seed and the same taps always end the same.
// The picture reads `slots`, `trays` and the cues; it never changes anything here. Stars and Pandesal are the server's.
import { seededRng } from '@/views/tansan/sims/race';

export const TICKS = 60;
export const RUSH_DT = 1 / TICKS;
const ticks = (ms: number) => Math.round((ms * TICKS) / 1000);

/** The six breads in the order the levels bring them; a level's shelf is the first `breads` of them. */
export const BREADS = ['pandesal', 'ensaymada', 'spanish', 'ube', 'coco', 'monay'] as const;
export type Bread = (typeof BREADS)[number];

/** One row of the server's level table (rush_state / rush_start). Times in ms. */
export type RushLevel = {
   level: number;
   /** Trays on the shelf: the first n of BREADS. */
   breads: number;
   /** Places at the counter. */
   counter: number;
   /** Customers in the level. */
   n: number;
   /** From one customer to the next, moved by up to 15% either way. */
   gap: number;
   /** The sizes of the orders, drawn from this bag: "112" = one bread twice as often as two. */
   sizes: string;
   patience: number;
   /** Of 100 arrivals, how many bring a second customer along (the next gap is then double). */
   twos: number;
   /** Trays hold four breads and run out. */
   oven: boolean;
   /** The child (in a hurry, one bread) and the lola (takes her time) come too. */
   family: boolean;
   shark: boolean;
};

export const ADULTS = ['pio', 'kiko', 'tala', 'cat', 'maya', 'gecko'] as const;
export type Who = (typeof ADULTS)[number] | 'pup' | 'hen' | 'shark';

/** How much longer or shorter than the level's patience each of them waits. */
export const WAITS: Partial<Record<Who, number>> = { pup: 0.72, hen: 1.7, shark: 1.5 };

export const TRAY = 4;
/** The "Open!" banner, then the first customer. */
export const OPEN = ticks(1200);
/** Walking up to the counter: the ring starts when they stand there. */
export const WALK = ticks(450);
/** A served customer's thank-you, and how long someone who got nothing takes to go. */
export const THANKS = ticks(800);
export const GOES = ticks(600);
export const LOCK = ticks(600);
export const BAKE = ticks(3000);

export type Planned = { at: number; who: Who; want: Bread[]; patience: number };

/** Everyone who comes in this run, in order. */
export function planRush(l: RushLevel, seed: number): Planned[] {
   const rnd = seededRng(seed);
   const pick = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))];
   const out: Planned[] = [];
   const shelf = BREADS.slice(0, l.breads);
   let at = OPEN;
   let second = false;
   let special = 0;
   for (let i = 0; i < l.n; i++) {
      // nobody who may still be at the counter comes twice
      const last = out.slice(-4).map((c) => c.who);
      const roll = rnd();
      let who: Who | null = null;
      // the three with their own ways come now and then, never two in a row
      if (special <= 0) {
         if (l.shark && !last.includes('shark') && roll < 0.2) who = 'shark';
         else if (l.family && !last.includes('pup') && roll > 0.72) who = 'pup';
         else if (l.family && !last.includes('hen') && roll > 0.5 && roll <= 0.72) who = 'hen';
      }
      special = who ? 1 : special - 1;
      who = who ?? pick(ADULTS.filter((w) => !last.includes(w)));
      const size = who === 'shark' ? 3 : who === 'pup' ? 1 : Number(pick([...l.sizes]));
      const want = Array.from({ length: size }, () => pick(shelf));
      out.push({ at, who, want, patience: ticks(l.patience * (WAITS[who] ?? 1)) });
      const gap = ticks(l.gap * (0.85 + rnd() * 0.3));
      if (second) {
         at += gap * 2;
         second = false;
      } else if (i < l.n - 1 && rnd() * 100 < l.twos) second = true;
      else at += gap;
   }
   // on the first level of all, every bread is asked for early: the hand shows both
   if (l.counter === 1 && out.length > 1 && l.breads > 1) {
      out[0].want = [shelf[0]];
      out[1].want = [shelf[1]];
   }
   return out;
}

export type Guest = {
   id: number;
   who: Who;
   slot: number;
   want: Bread[];
   got: boolean[];
   state: 'walk' | 'wait' | 'served' | 'missed';
   /** Tick this state began. */
   since: number;
   patience: number;
   left: number;
};
export type Tray = { bread: Bread; n: number; /** baked when this tick comes; 0 = not in the oven */ bakeAt: number; lockUntil: number };
export type Cue =
   | { k: 'open' | 'closed' }
   | { k: 'come' | 'served' | 'missed'; guest: Guest }
   | { k: 'give'; guest: Guest; item: number; tray: number }
   | { k: 'oops' | 'bake' | 'baked'; tray: number };

export type Rush = ReturnType<typeof createRush>;

export function createRush(l: RushLevel, seed: number) {
   const plan = planRush(l, seed);
   const slots: (Guest | null)[] = new Array(l.counter).fill(null);
   const trays: Tray[] = BREADS.slice(0, l.breads).map((bread) => ({ bread, n: TRAY, bakeAt: 0, lockUntil: 0 }));
   const S = { tick: 0, next: 0, served: 0, missed: 0, taps: 0, oops: 0, bakes: 0, done: false };
   const inputs: [number, number][] = [];
   let cues: Cue[] = [];

   /** Who gets this bread: of those who still want it, the one with the least patience left. */
   const taker = (bread: Bread): { guest: Guest; item: number } | null => {
      let best: { guest: Guest; item: number } | null = null;
      for (const g of slots) {
         if (!g || g.state !== 'wait') continue;
         const item = g.want.findIndex((w, i) => w === bread && !g.got[i]);
         if (item >= 0 && (!best || g.left < best.guest.left)) best = { guest: g, item };
      }
      return best;
   };

   return {
      level: l,
      plan,
      slots,
      trays,
      S,
      inputs,
      taker,
      drain: () => {
         const c = cues;
         cues = [];
         return c;
      },
      /** One tap on tray i, at the tick it is on. */
      tap(i: number): 'give' | 'oops' | 'bake' | null {
         const t = trays[i];
         if (!t || S.done || S.tick < OPEN / 2) return null;
         S.taps++;
         inputs.push([S.tick, i]);
         if (S.tick < t.lockUntil || t.bakeAt) return null;
         if (l.oven && t.n <= 0) {
            t.bakeAt = S.tick + BAKE;
            S.bakes++;
            cues.push({ k: 'bake', tray: i });
            return 'bake';
         }
         const to = taker(t.bread);
         if (!to) {
            t.lockUntil = S.tick + LOCK;
            S.oops++;
            cues.push({ k: 'oops', tray: i });
            return 'oops';
         }
         const { guest: g, item } = to;
         g.got[item] = true;
         if (l.oven) t.n--;
         cues.push({ k: 'give', guest: g, item, tray: i });
         if (g.got.every(Boolean)) {
            g.state = 'served';
            g.since = S.tick;
            S.served++;
            cues.push({ k: 'served', guest: g });
         }
         return 'give';
      },
      step() {
         if (S.done) return;
         S.tick++;
         if (S.tick === 1) cues.push({ k: 'open' });
         trays.forEach((t, i) => {
            if (!t.bakeAt || S.tick < t.bakeAt) return;
            t.bakeAt = 0;
            t.n = TRAY;
            cues.push({ k: 'baked', tray: i });
         });
         for (let i = 0; i < slots.length; i++) {
            const g = slots[i];
            if (!g) continue;
            const age = S.tick - g.since;
            if (g.state === 'walk' && age >= WALK) {
               g.state = 'wait';
               g.since = S.tick;
            } else if (g.state === 'wait') {
               g.left--;
               if (g.left <= 0) {
                  g.state = 'missed';
                  g.since = S.tick;
                  S.missed++;
                  cues.push({ k: 'missed', guest: g });
               }
            } else if ((g.state === 'served' && age >= THANKS) || (g.state === 'missed' && age >= GOES)) slots[i] = null;
         }
         // whoever is due takes a free place; with none free they wait outside, and their ring has not started
         while (S.next < plan.length && plan[S.next].at <= S.tick) {
            const free = freeSlot(slots);
            if (free < 0) break;
            const p = plan[S.next];
            const guest: Guest = {
               id: S.next,
               who: p.who,
               slot: free,
               want: p.want,
               got: p.want.map(() => false),
               state: 'walk',
               since: S.tick,
               patience: p.patience,
               left: p.patience
            };
            slots[free] = guest;
            S.next++;
            cues.push({ k: 'come', guest });
         }
         if (S.next >= plan.length && slots.every((g) => !g)) {
            S.done = true;
            cues.push({ k: 'closed' });
         }
      }
   };
}

/** The middle first, then left, then right. */
function freeSlot(slots: (Guest | null)[]): number {
   const order = slots.length === 3 ? [1, 0, 2] : slots.map((_, i) => i);
   return order.find((i) => !slots[i]) ?? -1;
}

/** How many of N make 1, 2 and 3 stars: shown on the progress line. The server decides the real ones the same way. */
export const starMarks = (n: number): [number, number, number] => [Math.ceil((60 * n) / 100), Math.ceil((85 * n) / 100), n];
export const starsFor = (served: number, n: number): number => starMarks(n).filter((m) => served >= m).length;
