import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MOODENG_TIERS } from '@/views/dashboard-v2/dashboardV2Model';
import DashboardV2Hero from '@/views/dashboard-v2/components/DashboardV2Hero';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import LockedFormTap, { lockedTapTop } from '@/views/dashboard/components/LockedFormTap';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement;
let root: Root;
beforeEach(() => {
   box = document.createElement('div');
   document.body.appendChild(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

describe('a tap on the locked loan form', () => {
   it('the answer stays whole on the part of the form they see', () => {
      expect(lockedTapTop(300, 0, 600)).toBe(264);
      expect(lockedTapTop(0, 0, 600)).toBe(8);
      expect(lockedTapTop(590, 0, 600)).toBe(460);
      // Scrolled down: never above what they see.
      expect(lockedTapTop(210, 200, 700)).toBe(208);
   });

   it('says why and shows the button to the next step; every tap after it is answered too', () => {
      const go = vi.fn();
      const onTap = vi.fn();
      const child = createElement('button', { onClick: go, type: 'button' }, 'Set up your wallet');
      act(() => root.render(createElement(LockedFormTap, { why: 'Finish setting up first', onTap, children: child })));
      const answer = () => box.querySelector('[data-testid="locked-form-answer"]');
      const lid = () => box.querySelector('button[aria-label="Finish setting up first to request a loan"]') as HTMLButtonElement;
      expect(answer()).toBeNull();
      act(() => lid().click());
      expect(answer()?.textContent).toContain('Finish setting up first');
      expect(answer()?.querySelector('.blocked-tap-shake')).toBeNull();
      act(() => (answer()?.querySelector('span') as HTMLElement).click());
      expect(answer()?.querySelector('.blocked-tap-shake')).not.toBeNull();
      expect(go).not.toHaveBeenCalled();
      act(() => (answer()?.querySelector('button') as HTMLButtonElement).click());
      expect(go).toHaveBeenCalledTimes(1);
      expect(onTap).toHaveBeenCalledTimes(1);
   });
});

describe('the arrows beside Moodeng on Home', () => {
   it('at the end they say why nothing moves, instead of being dead', () => {
      const model = SAMPLE_STATES.demo;
      const at = MOODENG_TIERS.findIndex((t) => t.id === model.tier);
      act(() =>
         root.render(
            createElement(
               MemoryRouter,
               null,
               createElement(DashboardV2Hero, { model, copy: homeCopy('en'), showRealAvatar: false, tiersOpen: true, onTiersOpenChange: () => undefined })
            )
         )
      );
      const back = box.querySelector('button[aria-label="Previous Moodeng tier"]') as HTMLButtonElement;
      const next = box.querySelector('button[aria-label="Next Moodeng tier"]') as HTMLButtonElement;
      const line = () => box.querySelector('[data-testid="tier-end"]')?.textContent;
      for (let n = 0; n < at; n += 1) act(() => back.click());
      expect(line()).toBeUndefined();
      expect(back.disabled).toBe(false);
      act(() => back.click());
      expect(line()).toBe('Rookie is the first one.');
      act(() => next.click());
      expect(line()).toBeUndefined();
      for (let n = 0; n < MOODENG_TIERS.length - 1; n += 1) act(() => next.click());
      expect(line()).toBe('Apex is the last one.');
   });
});
