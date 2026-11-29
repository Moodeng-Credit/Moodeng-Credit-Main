// Coin toss (play only, from the Play list): hold the coin to charge, let go to toss it through the BASE
// jeep's window as the jeeps drive past. Pure simulation ported from the prototype's init.lr.

import { type BaseApp, type Net, type Rng, shuffle, wrongNets } from '@/views/baseLessons/networks';

export const SPEED = 62;
export const TOL = 0.14;
export const FLY = 0.5;

export type TossCoin = { p: number; t: number; checked?: boolean; inJeep?: number; fall?: boolean };
export type TossEvent = { type: 'won' } | { type: 'wrong'; net: Net } | { type: 'miss'; why: 'gap' | 'high' | 'low' } | { type: 'toss' };
export type Toss = ReturnType<typeof createToss>;

export function createToss(opts: { app?: BaseApp | null; rng?: Rng; w?: number; h?: number } = {}) {
   const rng = opts.rng ?? Math.random;
   const S = {
      w: opts.w ?? 320,
      h: opts.h ?? 214,
      t: 0,
      off: rng() * 450,
      jeeps: shuffle(['Base', ...wrongNets(opts.app)] as Net[], rng),
      p: 0,
      charging: false,
      chT: 0,
      coin: null as TossCoin | null,
      done: false,
      log: [] as string[],
      wrongPicks: [] as Net[],
      win: null as { t: number } | null,
      events: [] as TossEvent[]
   };
   const emit = (e: TossEvent) => S.events.push(e);

   const geo = () => {
      const { w, h } = S;
      const jw = Math.max(104, Math.min(150, h * 0.42));
      const jh = jw * 0.75;
      const roadY = h * 0.58;
      const jy = roadY - jh;
      const cs = Math.max(40, Math.min(58, h * 0.15));
      return { w, h, jw, jh, jy, winY: jy + jh * 0.57, cx: w / 2, cy: h - cs * 0.5 - 12, cs, gap: jw * 1.45 };
   };
   // left edge of jeep i
   const jx = (i: number) => {
      const g = geo();
      const span = Math.max(g.gap * 3, g.w + g.jw + 20);
      return (((S.off + i * g.gap) % span) + span) % span - g.jw - 10;
   };
   // the power that reaches the window line
   const want = () => {
      const g = geo();
      return (g.cy - g.winY) / (g.cy - 12);
   };

   function judge(c: TossCoin) {
      const g = geo();
      const onWin = Math.abs(c.p - want()) <= TOL;
      let hit = null as Net | null;
      if (onWin)
         for (let i = 0; i < S.jeeps.length; i++) {
            const x = jx(i);
            if (g.cx > x + g.jw * 0.12 && g.cx < x + g.jw * 0.86) hit = S.jeeps[i];
         }
      const why = onWin ? 'gap' : c.p > want() ? 'high' : 'low';
      S.log.push(hit ?? why);
      if (hit === 'Base') {
         c.inJeep = S.jeeps.indexOf('Base');
         S.done = true;
         S.win = { t: 0 };
         emit({ type: 'won' });
      } else if (hit) {
         c.fall = true;
         S.wrongPicks.push(hit);
         emit({ type: 'wrong', net: hit });
      } else {
         c.fall = true;
         emit({ type: 'miss', why });
      }
   }

   function step(dt: number) {
      S.t += dt;
      if (!(S.win && S.win.t > 1.2)) S.off += SPEED * dt * (S.win ? 1.6 : 1);
      if (S.charging) {
         S.chT += dt;
         const k = (S.chT / 1.5) % 1;
         S.p = k < 0.5 ? k * 2 : 2 - k * 2;
      }
      const c = S.coin;
      if (c) {
         c.t += dt;
         if (c.t >= FLY && !c.checked) {
            c.checked = true;
            judge(c);
         }
         if (c.t > FLY + 0.55 && c.inJeep == null) S.coin = null;
      }
      if (S.win) S.win.t += dt;
   }

   const startCharge = () => {
      if (S.done || S.coin) return false;
      S.charging = true;
      S.chT = 0;
      S.p = 0;
      return true;
   };
   const toss = () => {
      if (!S.charging) return;
      S.charging = false;
      S.coin = { p: S.p, t: 0 };
      emit({ type: 'toss' });
   };
   const cancel = () => {
      S.charging = false;
   };
   function setSize(w: number, h: number) {
      S.w = w || 320;
      S.h = h || 214;
   }
   const drain = () => S.events.splice(0, S.events.length);

   return Object.assign(S, { geo, jx, want, step, startCharge, toss, cancel, setSize, drain });
}
