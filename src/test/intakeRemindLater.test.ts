import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeEnd from '@/app/screen/intake/IntakeEnd';

// "Remind me later" on the income questions' "Not yet" screen: the tap stores the reminder (one Messenger
// message in 30 days, migration 20261130140000) BEFORE the page moves on, and a failed save never keeps
// them on the screen.
const remind = vi.hoisted(() => vi.fn());
const fetchEnd = vi.hoisted(() => vi.fn(async () => ({ outcome: 'held', start: null, notYetReason: null })));
vi.mock('@/lib/intake/api', () => ({ requestIntakeReminder: remind, fetchIntakeEnd: fetchEnd }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));

describe('"Not yet" screen: Remind me later', () => {
   let host: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
      remind.mockReset();
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   const button = () => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Remind me later')) as HTMLButtonElement;
   const mount = (onDone: () => void, token: string | null = 'tok-1') =>
      act(() => root.render(createElement(IntakeEnd, { finish: { notYet: true, notYetReason: 'student' }, locale: 'en', onDone, token })));

   it('stores the reminder with their link first, then moves on', async () => {
      let finish: (saved: boolean) => void = () => undefined;
      remind.mockImplementation(() => new Promise<boolean>((resolve) => (finish = resolve)));
      const onDone = vi.fn();
      mount(onDone);
      await act(async () => button().click());
      expect(remind).toHaveBeenCalledTimes(1);
      expect(remind).toHaveBeenCalledWith('tok-1');
      // still saving: not moved on yet, and a second tap does nothing
      expect(onDone).not.toHaveBeenCalled();
      expect(button().disabled).toBe(true);
      await act(async () => button().click());
      expect(remind).toHaveBeenCalledTimes(1);
      await act(async () => finish(true));
      expect(onDone).toHaveBeenCalledTimes(1);
   });

   it('a save that fails still lets them go', async () => {
      remind.mockResolvedValue(false);
      const onDone = vi.fn();
      mount(onDone, null);
      await act(async () => button().click());
      expect(remind).toHaveBeenCalledWith(null);
      expect(onDone).toHaveBeenCalledTimes(1);
   });

   it('the other end screens do not ask for a reminder', async () => {
      const onDone = vi.fn();
      await act(async () =>
         root.render(createElement(IntakeEnd, { finish: { notYet: false, notYetReason: null }, locale: 'en', onDone, token: 'tok-1' }))
      );
      // The end comes from the server (here: "a person will look"); "Not yet" never asks it.
      expect(fetchEnd).toHaveBeenCalledWith('tok-1');
      await act(async () => (host.querySelector('button') as HTMLButtonElement).click());
      expect(remind).not.toHaveBeenCalled();
      expect(onDone).toHaveBeenCalledTimes(1);
   });
});
