// Aim the coin (stored kind: 'pinball'; it replaced the pinball on 2026-12-23). Owner: "aim it correctly like a golf
// ball" — the coin goes exactly where the line points, no luck. The only random thing is the order of the names.
// Pure rules and state, no DOM: the shell (AimGame.tsx) draws it and passes fingers, keys and time in.

import { type BaseApp, type Net, orderWithBaseMoved, type Rng, wrongNets } from '@/views/baseLessons/networks';

export const AIM = {
   PAD: 6,
   GAP: 5,
   TOP: 14,
   /** The lock zone is the card minus this on each side, so there is a gap between names that fires nothing. */
   LOCK_INSET: 5,
   /** Once locked, it stays locked until this far past the card edge (no flicker). */
   LOCK_KEEP: 3,
   /** A finger closer than this to the coin is not aiming yet (a thumb resting on it does nothing). */
   MIN_PULL: 28,
   /** cos 60°: flatter than that is not an aim. */
   MIN_COS: 0.5,
   /** An aim starts only when the touch begins this close to the coin. */
   GRAB: 48,
   /** A tap on a name counts only if the finger moved less than this. */
   TAP_MOVE: 12,
   FLY: 0.42,
   RIGHT_HOLD: 0.9,
   WRONG_HOLD: 1.1,
   ROUNDS: 2
};

export type Pt = { x: number; y: number };
export type AimCard = Pt & { w: number; h: number; cx: number; cy: number };
export type AimLayout = { w: number; h: number; cards: AimCard[]; ball: Pt & { r: number } };
/** Where the drawn line ends (and the coin goes). lock = the name it is locked on, -1 = between names. */
export type AimLine = { lock: number; ex: number; ey: number };

export function aimLayout(w: number, twoLine: boolean, short: boolean): AimLayout {
   const h = short ? 250 : Math.max(300, Math.min(400, Math.round(w * 1.06)));
   const cw = (w - 2 * AIM.PAD - 2 * AIM.GAP) / 3;
   const ch = twoLine ? 70 : 58;
   const cards = [0, 1, 2].map((i) => {
      const x = AIM.PAD + i * (cw + AIM.GAP);
      return { x, y: AIM.TOP, w: cw, h: ch, cx: x + cw / 2, cy: AIM.TOP + ch / 2 };
   });
   return { w, h, cards, ball: { x: w / 2, y: h - 58, r: 17 } };
}

export const cardAt = (p: Pt, L: AimLayout) => L.cards.findIndex((c) => p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h);

/** The line for a finger at p. null = no aim. Pulling back below the coin (golf habit) is the same line, mirrored. */
export function resolveAim(p: Pt, L: AimLayout, prevLock = -1): AimLine | null {
   const on = cardAt(p, L);
   if (on >= 0) return { lock: on, ex: L.cards[on].cx, ey: L.cards[on].cy };
   let vx = p.x - L.ball.x;
   let vy = p.y - L.ball.y;
   const d = Math.hypot(vx, vy);
   if (d < AIM.MIN_PULL) return null;
   if (vy > 0) {
      vx = -vx;
      vy = -vy;
   }
   if (-vy / d < AIM.MIN_COS) return null;
   const cy = L.cards[0].cy;
   const ex = L.ball.x + (vx * (L.ball.y - cy)) / -vy;
   const lock = L.cards.findIndex((c, i) => Math.abs(ex - c.cx) <= c.w / 2 + (i === prevLock ? AIM.LOCK_KEEP : -AIM.LOCK_INSET));
   if (lock >= 0) return { lock, ex: L.cards[lock].cx, ey: cy };
   return { lock: -1, ex: Math.max(4, Math.min(L.w - 4, ex)), ey: cy };
}

export type AimEvent =
   | { type: 'launch' }
   | { type: 'right'; score: number }
   | { type: 'won' }
   | { type: 'wrong'; net: Net }
   /** The names moved, or the wait after a wrong pick is over. */
   | { type: 'again' }
   /** Let go between names or too flat. Costs nothing. */
   | { type: 'nolock' }
   /** Touched empty space (often someone trying to scroll). Costs nothing. */
   | { type: 'stray' };
export type Aim = ReturnType<typeof createAim>;

export function createAim(opts: { app?: BaseApp | null; rng?: Rng } = {}) {
   const rng = opts.rng ?? Math.random;
   const nets: Net[] = ['Base', ...wrongNets(opts.app)];
   const S = {
      order: [] as Net[],
      lastBase: -1,
      /** Right picks when these names were laid out (which of GCrypto's two Base names to show). */
      round: 0,
      score: 0,
      won: false,
      state: 'ready' as 'ready' | 'fly' | 'hold' | 'won',
      line: null as AimLine | null,
      /** The name picked with the arrow keys, -1 = none. */
      kb: -1,
      fly: null as null | { i: number; p: number },
      hold: 0,
      marks: {} as Partial<Record<Net, 'yes' | 'no'>>,
      /** Seconds since the last wrong pick (for the shake), and on which name. */
      shake: null as null | { net: Net; t: number },
      mood: 'hope' as 'hope' | 'cheer' | 'oops',
      touched: false,
      t: 0,
      wrongPicks: [] as Net[],
      events: [] as AimEvent[]
   };
   let down: null | { kind: 'aim' | 'name' | 'none'; at: Pt; moved: number } = null;
   let nextRound = false;
   const emit = (e: AimEvent) => S.events.push(e);

   function lay() {
      S.order = orderWithBaseMoved(nets, S.lastBase, rng);
      S.lastBase = S.order.indexOf('Base');
      S.round = S.score;
      S.marks = {};
   }
   lay();

   function fire(i: number) {
      if (S.state !== 'ready' || !S.order[i]) return;
      S.state = 'fly';
      S.fly = { i, p: 0 };
      S.line = null;
      S.kb = -1;
      emit({ type: 'launch' });
   }

   function land(net: Net) {
      if (net === 'Base') {
         S.score++;
         S.marks[net] = 'yes';
         S.mood = 'cheer';
         if (S.score >= AIM.ROUNDS) {
            S.won = true;
            S.state = 'won';
            emit({ type: 'won' });
            return;
         }
         nextRound = true;
         S.hold = AIM.RIGHT_HOLD;
         emit({ type: 'right', score: S.score });
      } else {
         S.marks[net] = 'no';
         S.mood = 'oops';
         S.shake = { net, t: 0 };
         S.wrongPicks.push(net);
         S.hold = AIM.WRONG_HOLD;
         emit({ type: 'wrong', net });
      }
      S.state = 'hold';
   }

   function step(dt: number) {
      S.t += dt;
      if (S.shake) S.shake.t += dt;
      if (S.fly) {
         S.fly.p = Math.min(1, S.fly.p + dt / AIM.FLY);
         if (S.fly.p >= 1) {
            const net = S.order[S.fly.i];
            S.fly = null;
            land(net);
         }
      } else if (S.state === 'hold') {
         S.hold -= dt;
         if (S.hold > 0) return;
         S.state = 'ready';
         S.mood = 'hope';
         if (nextRound) lay();
         nextRound = false;
         emit({ type: 'again' });
      }
   }

   /** Where the touch begins decides what it is: on the coin = aim, on a name = maybe a tap on it, else nothing. */
   function press(p: Pt, L: AimLayout) {
      if (S.state !== 'ready') return false;
      S.touched = true;
      S.kb = -1;
      const kind = Math.hypot(p.x - L.ball.x, p.y - L.ball.y) <= AIM.GRAB ? 'aim' : cardAt(p, L) >= 0 ? 'name' : 'none';
      down = { kind, at: p, moved: 0 };
      return true;
   }
   function drag(p: Pt, L: AimLayout) {
      if (!down) return;
      down.moved = Math.max(down.moved, Math.hypot(p.x - down.at.x, p.y - down.at.y));
      if (down.kind === 'aim') S.line = resolveAim(p, L, S.line?.lock);
   }
   function release(p: Pt, L: AimLayout) {
      if (!down) return;
      drag(p, L);
      const { kind, at, moved } = down;
      const line = S.line;
      cancel();
      if (kind === 'aim') {
         if (line && line.lock >= 0) fire(line.lock);
         else emit({ type: 'nolock' });
      } else if (kind === 'name') {
         const i = cardAt(at, L);
         if (moved < AIM.TAP_MOVE && i === cardAt(p, L)) fire(i);
      } else emit({ type: 'stray' });
   }
   function cancel() {
      down = null;
      S.line = null;
   }
   /** Arrow keys walk over the names. The first press starts at an end, so no name is the default. */
   function arrow(dir: 1 | -1) {
      if (S.state !== 'ready') return;
      S.touched = true;
      S.kb = S.kb < 0 ? (dir > 0 ? 0 : 2) : (S.kb + dir + 3) % 3;
   }

   const drain = () => S.events.splice(0, S.events.length);
   return Object.assign(S, { lay, fire, step, press, drag, release, cancel, arrow, drain });
}
