// The coin name as drawn in the games. Every name looks the same (white, same size, same icon, same font size), so
// the name is the only clue: until 2026-12-23 Base was blue and bigger, which gave the answer away.

import { type BaseApp, coinLabel, type Net, wrongNets } from '@/views/baseLessons/networks';

export const CANVAS_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

/** One font size for all names of this app, the same every round: the biggest (16 to 11 px) at which the longest fits. */
export function fitCoinFont(ctx: CanvasRenderingContext2D, app: BaseApp | null, width: number): number {
   const names = [coinLabel(app, 'Base', 0), coinLabel(app, 'Base', 1), ...wrongNets(app).map((n) => coinLabel(app, n))].map((l) => l.name);
   for (let fs = 16; fs > 11; fs--) {
      ctx.font = `800 ${fs}px ${CANVAS_FONT}`;
      if (Math.max(...names.map((n) => ctx.measureText(n).width)) <= width - 8) return fs;
   }
   return 11;
}

export type CoinMark = 'yes' | 'no' | undefined;

/** A white card centred on 0,0. `icon` adds the USDC circle above the name (aim game). */
export function drawCoinCard(
   ctx: CanvasRenderingContext2D,
   o: { app: BaseApp | null; net: Net; round: number; w: number; h: number; fs: number; r: number; mark?: CoinMark; lit?: boolean; icon?: boolean }
) {
   const { w, h, r, mark } = o;
   const label = coinLabel(o.app, o.net, o.round);
   const box = (dy: number) => {
      ctx.beginPath();
      // older Android browsers have no roundRect
      if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2 + dy, w, h, r);
      else ctx.rect(-w / 2, -h / 2 + dy, w, h);
   };
   ctx.fillStyle = 'rgba(12,6,30,.3)';
   box(3);
   ctx.fill();
   ctx.fillStyle = mark === 'yes' ? '#eefbf2' : mark === 'no' ? '#fdeaea' : '#ffffff';
   box(0);
   ctx.fill();
   ctx.lineWidth = o.lit && !mark ? 4 : 2.5;
   ctx.strokeStyle = mark === 'yes' ? '#2f7a3a' : mark === 'no' ? '#c0312b' : o.lit ? '#ffce1b' : '#e5ddf0';
   ctx.stroke();
   ctx.textAlign = 'center';
   ctx.textBaseline = 'middle';
   let y = label.sub ? -7 : 1;
   if (o.icon) {
      const iy = -h / 2 + 19;
      ctx.fillStyle = '#2775ca';
      ctx.beginPath();
      ctx.arc(0, iy, 11, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `900 14px ${CANVAS_FONT}`;
      ctx.fillText('$', 0, iy + 1);
      y = -h / 2 + 43;
   }
   ctx.fillStyle = '#3b2f4a';
   ctx.font = `800 ${o.fs}px ${CANVAS_FONT}`;
   ctx.fillText(label.name, 0, y);
   if (label.sub) {
      ctx.fillStyle = '#6b5b7c';
      ctx.font = `600 11px ${CANVAS_FONT}`;
      ctx.fillText(label.sub, 0, y + 16);
   }
   if (mark) {
      ctx.fillStyle = mark === 'yes' ? '#2f7a3a' : '#c0312b';
      ctx.beginPath();
      ctx.arc(w / 2 - 6, -h / 2 + 6, 10, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `900 13px ${CANVAS_FONT}`;
      ctx.fillText(mark === 'yes' ? '✓' : '✕', w / 2 - 6, -h / 2 + 7);
   }
}
