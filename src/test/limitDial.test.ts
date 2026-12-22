import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import LimitDial from '@/components/limitDial/LimitDial';
import {
   DIAL,
   DIAL_MOVE_MS,
   dialBead,
   dialDash,
   dialFraction,
   dialUsd,
   GROW_BACK_MS,
   GROW_END_MS,
   growFrame,
   growStart,
   moveFrame,
   movingUsd
} from '@/components/limitDial/limitDialMath';

// The limit dial (home, the claim card, a won spin): the line ends at the limit they hold today and never past it.

const RIGHT = DIAL.cx + DIAL.r;

describe('dial geometry', () => {
   it.each([
      ['nothing free', 0, 15, 0],
      ['part', 8.32, 15, 0.5547],
      ['all of it', 15, 15, 1],
      ['more free than the limit (a stale answer)', 40, 15, 1],
      ['a negative rest', -3, 15, 0],
      ['no limit', 5, 0, 0],
      ['unreadable', Number.NaN, 15, 0]
   ])('%s', (_name, available, limit, expected) => {
      expect(dialFraction(available, limit)).toBeCloseTo(expected, 3);
   });
   it('the end dot sits at the left end, the top and the right end, and never past the right end', () => {
      expect(dialBead(0)).toEqual({ x: DIAL.cx - DIAL.r, y: DIAL.cy });
      expect(dialBead(0.5).x).toBeCloseTo(DIAL.cx);
      expect(dialBead(0.5).y).toBeCloseTo(DIAL.cy - DIAL.r);
      for (const fraction of [1, 1.4, 99, Number.NaN]) expect(dialBead(fraction).x).toBeLessThanOrEqual(RIGHT);
      expect(dialBead(1.4)).toEqual(dialBead(1));
      expect(dialDash(1.4)).toBe('100.00 200');
      expect(dialDash(-1)).toBe('0.00 200');
   });
   const dial = (props: Partial<Parameters<typeof LimitDial>[0]>) => {
      const box = document.createElement('div');
      box.innerHTML = renderToStaticMarkup(createElement(LimitDial, { fraction: 0, ...props }));
      return box;
   };
   it('drawn: one track, one line, one dot; nothing stands after the right end', () => {
      for (const fraction of [0, 0.55, 1, 3]) {
         const box = dial({ fraction });
         // The track and the line share one path that stops at the right end; there is no third mark.
         const paths = [...box.querySelectorAll('path')];
         expect(paths).toHaveLength(2);
         for (const path of paths) expect(path.getAttribute('d')).toBe(`M20 140A120 120 0 0 1 ${RIGHT} 140`);
         expect(box.querySelectorAll('line, rect, text, polygon')).toHaveLength(0);
         const dots = [...box.querySelectorAll('circle')];
         expect(dots).toHaveLength(1);
         expect(Number(dots[0].getAttribute('cx'))).toBeLessThanOrEqual(RIGHT);
         expect(
            Number.parseFloat(box.querySelector('[data-testid="limit-dial-fill"]')!.getAttribute('stroke-dasharray')!)
         ).toBeLessThanOrEqual(100);
      }
   });
   it('empty: the line is hidden (a round end would leave a blob); no limit yet: dots only', () => {
      expect(dial({ fraction: 0 }).querySelector('[data-testid="limit-dial-fill"]')?.getAttribute('visibility')).toBe('hidden');
      expect(dial({ fraction: 0.1 }).querySelector('[data-testid="limit-dial-fill"]')?.getAttribute('visibility')).toBeNull();
      const none = dial({ tone: 'none', fraction: 1 });
      expect(none.querySelector('[data-testid="limit-dial-fill"]')).toBeNull();
      expect(none.querySelector('circle')).toBeNull();
   });
   it('read out as a meter, with the words beside it and not inside it', () => {
      const box = dial({
         fraction: 0.5,
         meter: { label: 'Available', max: 20, now: 10, text: '$10 available of your $20 limit' },
         children: 'words'
      });
      const meter = box.querySelector('[role="meter"]')!;
      expect(meter.getAttribute('aria-label')).toBe('Available');
      expect([meter.getAttribute('aria-valuemin'), meter.getAttribute('aria-valuenow'), meter.getAttribute('aria-valuemax')]).toEqual([
         '0',
         '10',
         '20'
      ]);
      expect(meter.getAttribute('aria-valuetext')).toBe('$10 available of your $20 limit');
      expect(meter.textContent).toBe('');
   });
});

describe('the claim moment, frame by frame', () => {
   it('the old limit sits between half and four fifths of the new line', () => {
      expect(growStart(15, 20)).toBe(0.75);
      expect(growStart(19, 20)).toBe(0.8);
      expect(growStart(5, 60)).toBe(0.5);
      expect(growStart(5, 0)).toBe(0.8);
   });
   it('back to the old limit, then forward only, and it ends exactly full on the new number', () => {
      expect(growFrame(0, 15, 20)).toEqual({ fraction: 1, amount: 15, done: false });
      const turn = growFrame(GROW_BACK_MS, 15, 20);
      expect(turn.fraction).toBeCloseTo(0.75);
      expect(turn.amount).toBe(15);
      let last = turn;
      let between = 0;
      for (let t = GROW_BACK_MS + 16; t < GROW_END_MS; t += 16) {
         const frame = growFrame(t, 15, 20);
         expect(frame.fraction).toBeGreaterThanOrEqual(last.fraction);
         expect(frame.fraction).toBeLessThanOrEqual(1);
         expect(frame.amount).toBeGreaterThanOrEqual(last.amount);
         expect(frame.amount).toBeLessThanOrEqual(20);
         if (frame.fraction > 0.76 && frame.fraction < 0.99) between += 1;
         last = frame;
      }
      expect(between).toBeGreaterThan(5);
      expect(growFrame(GROW_END_MS, 15, 20)).toEqual({ fraction: 1, amount: 20, done: true });
      expect(growFrame(60_000, 15, 20)).toEqual({ fraction: 1, amount: 20, done: true });
   });
   it('a plain change moves from the old value to the new one and stops there', () => {
      expect(moveFrame(0, 5, 15)).toBe(5);
      const middle = moveFrame(80, 5, 15);
      expect(middle).toBeGreaterThan(5);
      expect(middle).toBeLessThan(15);
      expect(moveFrame(DIAL_MOVE_MS, 5, 15)).toBe(15);
   });
   it('money: whole dollars stay whole while they move', () => {
      expect([dialUsd(15), dialUsd(8.32), dialUsd(8.5)]).toEqual(['$15', '$8.32', '$8.50']);
      expect(movingUsd(16.71, 15, 20)).toBe('$17');
      expect(movingUsd(9.876, 8.32, 15)).toBe('$9.88');
   });
});
