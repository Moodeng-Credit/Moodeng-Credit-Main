import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const state = {
      usersRow: { video_call_scheduled_at: null as string | null, video_call_starts_at: null as string | null },
      slots: [] as string[],
      recommended: [] as string[],
      onHold: null as string | null,
      bookResult: { ok: true, start: '' } as { ok: boolean; start?: string; error?: string }
   };
   return {
      state,
      maybeSingle: vi.fn(async () => ({ data: state.usersRow })),
      invoke: vi.fn(async (_fn: string, opts: { body?: { action?: string; start?: string } }) => {
         const action = opts?.body?.action;
         if (action === 'slots' && state.onHold)
            return { data: { ok: false, error: 'on_hold', hold: state.onHold, slots: [] }, error: null };
         if (action === 'slots') return { data: { slots: state.slots, recommended: state.recommended }, error: null };
         if (action === 'book') return { data: state.bookResult, error: null };
         return { data: null, error: null };
      })
   };
});

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: supa.maybeSingle }) }) }),
      functions: { invoke: supa.invoke }
   })
}));

const { default: VideoCallStep } = await import('@/views/dashboard/components/VideoCallStep');

const allButtons = (c: HTMLElement) => Array.from(c.querySelectorAll('button'));
const continueButton = (c: HTMLElement) =>
   allButtons(c).find((b) => /^(Continue|Book a time|Pick a time)/.test(b.textContent?.trim() ?? '')) as HTMLButtonElement;
const timeButtons = (c: HTMLElement) =>
   allButtons(c).filter((b) => !/^(Continue|Book a time|Pick a time|Booking paused|Back|Try again)/.test(b.textContent?.trim() ?? ''));

describe('VideoCallStep — free round-robin anonymous booking', () => {
   let container: HTMLDivElement;
   let root: Root;
   let onContinue: ReturnType<typeof vi.fn>;

   beforeEach(() => {
      supa.state.usersRow = { video_call_scheduled_at: null, video_call_starts_at: null };
      supa.state.slots = ['2026-10-01T09:00:00.000Z', '2026-10-01T09:30:00.000Z'];
      supa.state.recommended = [];
      supa.state.onHold = null;
      supa.state.bookResult = { ok: true, start: '2026-10-01T09:00:00.000Z' };
      supa.invoke.mockClear();
      onContinue = vi.fn();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   // Renders, then taps "I'll be ready ✓" on the "Before your call" checklist (when shown) so the
   // times appear — pass skipReady to stay on the checklist.
   const render = async ({ skipReady = false } = {}) => {
      await act(async () => {
         root.render(createElement(VideoCallStep, { userId: 'user-1', onBack: vi.fn(), onContinue }));
      });
      await act(async () => {
         await new Promise((r) => setTimeout(r, 0));
      });
      const ready = allButtons(container).find((b) => b.textContent?.trim().startsWith("I'll be ready"));
      if (ready && !skipReady) {
         await act(async () => {
            ready.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         });
      }
   };

   it('on hold: the words match why (someone in their home already applied, or a borrower who is still new)', async () => {
      supa.state.onHold = 'home';
      await render();
      expect(container.textContent).toContain('someone in your home already applied. Our team will check and message you.');
      expect(container.textContent).not.toContain('repaid on time');
      expect(timeButtons(container).filter((b) => b.textContent !== 'Not yet').length).toBe(0);
   });

   it('on hold behind a new borrower: the same words as before', async () => {
      supa.state.onHold = 'new';
      await render();
      expect(container.textContent).toContain("Once the first one has repaid on time, we'll message you to book your call.");
   });

   it('shows the "Before your call" checklist first, times only after "I\'ll be ready"', async () => {
      await render({ skipReady: true });
      expect(container.textContent).toContain('Before your call');
      expect(container.textContent).toContain('Be inside');
      expect(container.textContent).not.toContain('Your time zone');
      await act(async () => {
         allButtons(container)
            .find((b) => b.textContent?.trim().startsWith("I'll be ready"))
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(container.textContent).not.toContain('Before your call');
      expect(timeButtons(container).length).toBe(2);
   });

   it('shows anonymous team time slots (no host name) and books server-side on pick', async () => {
      await render();
      expect(continueButton(container).disabled).toBe(true);
      // No individual host is ever named.
      expect(container.textContent).not.toContain('George');
      expect(container.textContent).not.toContain('Emma');

      const slotButtons = timeButtons(container);
      expect(slotButtons.length).toBe(2);

      await act(async () => {
         slotButtons[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
         await new Promise((r) => setTimeout(r, 0));
      });

      // Booked via the edge function, and the gate unlocks.
      const bookCall = supa.invoke.mock.calls.find((c) => (c[1] as { body?: { action?: string } })?.body?.action === 'book');
      expect(bookCall).toBeTruthy();
      expect((bookCall?.[1] as { body?: { start?: string } })?.body?.start).toBe('2026-10-01T09:00:00.000Z');
      expect(continueButton(container).disabled).toBe(false);
      expect(container.textContent).toContain('booked with George or Emma');
   });

   it('enables Continue on load for a borrower already booked', async () => {
      supa.state.usersRow = { video_call_scheduled_at: '2026-09-01T09:00:00Z', video_call_starts_at: '2026-09-01T09:00:00Z' };
      await render();
      expect(continueButton(container).disabled).toBe(false);
      expect(container.textContent).toContain('booked with George or Emma');
   });

   it('explains the one-week pause (and offers no times) after two missed calls', async () => {
      supa.invoke.mockImplementationOnce(async () => ({
         data: { ok: false, error: 'cooldown', until: '2026-10-02T00:00:00.000Z', slots: [] },
         error: null
      }));
      await render();
      expect(container.textContent).toContain('missed two calls');
      expect(container.textContent).toContain('You can pick a new time from');
      expect(timeButtons(container)).toHaveLength(0);
      const paused = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Booking paused');
      expect(paused?.disabled).toBe(true);
   });

   it('keeps the gate closed and warns when the slot was just taken', async () => {
      supa.state.bookResult = { ok: false, error: 'slot_taken' };
      await render();
      await act(async () => {
         timeButtons(container)[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
         await new Promise((r) => setTimeout(r, 0));
      });
      expect(continueButton(container).disabled).toBe(true);
      expect(container.textContent).toContain('just taken');
   });

   it('leads with the ⭐ recommended times and stars them in the day list', async () => {
      const day = Date.now() + 2 * 86400000;
      const iso = (min: number) => new Date(day + min * 60000).toISOString();
      supa.state.slots = [iso(0), iso(15), iso(240)];
      supa.state.recommended = [iso(15)];
      supa.state.bookResult = { ok: true, start: iso(15) };
      await render();
      expect(container.textContent).toContain('Recommended times');
      const starred = timeButtons(container).filter((b) => b.textContent?.startsWith('⭐'));
      expect(starred).toHaveLength(1);
      // The first time button is the recommended pick at the top, and it books that time.
      await act(async () => {
         timeButtons(container)[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
         await new Promise((r) => setTimeout(r, 0));
      });
      const bookCall = supa.invoke.mock.calls.find((c) => (c[1] as { body?: { action?: string } })?.body?.action === 'book');
      expect((bookCall?.[1] as { body?: { start?: string } })?.body?.start).toBe(iso(15));
   });

   it('asks for another day when that day just filled up', async () => {
      supa.state.bookResult = { ok: false, error: 'day_full' };
      await render();
      await act(async () => {
         timeButtons(container)[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
         await new Promise((r) => setTimeout(r, 0));
      });
      expect(continueButton(container).disabled).toBe(true);
      expect(container.textContent).toContain('That day just filled up');
   });

   it('calls onContinue once the call is booked', async () => {
      supa.state.usersRow = { video_call_scheduled_at: '2026-09-01T09:00:00Z', video_call_starts_at: null };
      await render();
      await act(async () => {
         continueButton(container).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(onContinue).toHaveBeenCalledTimes(1);
   });
});
