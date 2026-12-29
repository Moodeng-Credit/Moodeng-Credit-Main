import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const send = vi.fn();
let decision: string | null;
let failed = false;
vi.mock('@/app/admin/adminSupabase', () => ({ overrideRejectUser: (...a: unknown[]) => send(...a) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      from: () => {
         const chain = {
            select: () => chain,
            eq: () => chain,
            neq: () => chain,
            order: () => chain,
            limit: () =>
               Promise.resolve(failed ? { data: null, error: { message: 'x' } } : { data: [{ team_decision: decision }], error: null })
         };
         return chain;
      }
   })
}));
const workDone = vi.fn();
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: (...a: unknown[]) => workDone(...a) }));
const { default: OverrideReject } = await import('@/app/admin/OverrideReject');

let host: HTMLDivElement;
let root: Root;
const run = vi.fn(async (work: () => Promise<unknown>) => void (await work()));
const show = async (status: string | null) => {
   await act(async () =>
      root.render(
         h(OverrideReject, { userId: 'u1', name: 'Test Person', status, size: 'sm', busy: false, run, otherwise: h('i', null, 'plain') })
      )
   );
   return host.textContent;
};

beforeEach(() => {
   host = document.createElement('div');
   root = createRoot(host);
   decision = null;
   failed = false;
   send.mockReset().mockResolvedValue({ ok: true, summary: 'Done' });
   workDone.mockReset();
   run.mockClear();
});
afterEach(() => {
   act(() => root.unmount());
   vi.restoreAllMocks();
});

describe('Override reject says which yes it takes back', () => {
   it('loan for someone who can borrow, call for someone whose call was approved', async () => {
      expect(await show('approved')).toBe('Override reject: loan');
      decision = 'good';
      expect(await show('none')).toBe('Override reject: call');
   });

   it('no yes yet, or not readable: the plain Reject stays; rejected: nothing', async () => {
      expect(await show('none')).toBe('plain');
      expect(await show('rejected')).toBe('');
      failed = true;
      expect(await show('pending')).toBe('plain');
   });

   it('asks first, and sends the yes that was on the screen', async () => {
      await show('approved');
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await act(async () => host.querySelector('button')!.click());
      expect(confirm.mock.calls[0][0]).toContain('for a LOAN');
      expect(send).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      await act(async () => host.querySelector('button')!.click());
      expect(send).toHaveBeenCalledWith('u1', 'loan');
      expect(workDone).toHaveBeenCalledWith('requests');
   });
});
