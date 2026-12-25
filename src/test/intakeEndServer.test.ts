import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeEnd from '@/app/screen/intake/IntakeEnd';
import { fetchIntakeEnd, HELD_VIEW } from '@/lib/intake/api';

// The income questions' end screen takes its result from the server (check-loan-input kind
// prescreen_intake_end): the phone only knows "Not yet". Anything missing, slow or odd is the neutral
// "a person will look" ending, never an amount the phone made up.
const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke } }) }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));

describe('fetchIntakeEnd', () => {
   beforeEach(() => invoke.mockReset());
   it('asks the server for the caller’s own link and keeps only the outcome, the first limit and the reason', async () => {
      invoke.mockResolvedValue({
         data: { ok: true, outcome: 'result', start: 10, notYetReason: null, group: 'g2', tier: 'b10' },
         error: null
      });
      expect(await fetchIntakeEnd('tok')).toEqual({ outcome: 'result', start: 10, notYetReason: null });
      expect(invoke).toHaveBeenCalledWith('check-loan-input', { body: { kind: 'prescreen_intake_end', token: 'tok' } });
   });
   it('a failed call, an error, an odd answer or a result without a real amount: the neutral ending', async () => {
      for (const reply of [
         Promise.reject(new Error('down')),
         Promise.resolve({ data: null, error: { message: 'x' } }),
         Promise.resolve({ data: { ok: false }, error: null }),
         Promise.resolve({ data: { ok: true, outcome: 'approved', start: 10 }, error: null }),
         Promise.resolve({ data: { ok: true, outcome: 'result', start: null }, error: null }),
         Promise.resolve({ data: { ok: true, outcome: 'result', start: 500 }, error: null })
      ]) {
         invoke.mockReturnValueOnce(reply);
         expect(await fetchIntakeEnd('tok')).toEqual(HELD_VIEW);
      }
      expect(await fetchIntakeEnd(null)).toEqual(HELD_VIEW);
   });
});

describe('IntakeEnd shows what the server says', () => {
   let host: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
      invoke.mockReset();
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   it('a result: the first limit from the server', async () => {
      invoke.mockResolvedValue({ data: { ok: true, outcome: 'result', start: 15, notYetReason: null }, error: null });
      await act(async () =>
         root.render(
            createElement(IntakeEnd, { finish: { notYet: false, notYetReason: null }, locale: 'en', onDone: vi.fn(), token: 'tok' })
         )
      );
      expect(host.textContent).toContain('$15');
   });
   it('the server is down: our team is looking, nothing to do, no amount and no time promised', async () => {
      invoke.mockRejectedValue(new Error('down'));
      await act(async () =>
         root.render(
            createElement(IntakeEnd, { finish: { notYet: false, notYetReason: null }, locale: 'en', onDone: vi.fn(), token: 'tok' })
         )
      );
      expect(host.textContent).toContain('Our team is looking at them');
      expect(host.textContent).toContain('Nothing to do now');
      expect(host.textContent).not.toContain('within a day');
      expect(host.textContent).not.toMatch(/\$\d/);
   });
   it('"Not yet" needs no server call', async () => {
      await act(async () =>
         root.render(
            createElement(IntakeEnd, { finish: { notYet: true, notYetReason: 'student' }, locale: 'en', onDone: vi.fn(), token: 'tok' })
         )
      );
      expect(invoke).not.toHaveBeenCalled();
      expect(host.textContent).toContain('Remind me later');
   });
});
