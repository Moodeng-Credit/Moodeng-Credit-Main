import { act, createElement } from 'react';

import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const decide = vi.fn();
const approve = vi.fn();
vi.mock('@/app/admin/adminSupabase', () => ({ decideAdminCall: decide, approveAdminUser: approve, rejectAdminUser: vi.fn() }));
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: vi.fn() }));
const { useCallDecisions } = await import('@/app/admin/useCallDecisions');

// Made-up people.
const row = (over: Partial<AdminCallApprovalRow>) =>
   ({ userId: 'u1', name: 'Test 1', loanAccessStatus: 'none', outcome: null, request: null, ...over }) as AdminCallApprovalRow;
const REQUEST = { id: 'r1', kind: 'approval' } as AdminCallApprovalRow['request'];
const HELD = 'Account they spend from not seen: only 9 days of GCash seen';

const actionsOf = async (r: AdminCallApprovalRow, held: string | null, mayLend: boolean) => {
   let out: ReturnType<ReturnType<typeof useCallDecisions>['actionsFor']> = [];
   const Probe = () => {
      out = useCallDecisions(async () => undefined, () => held, mayLend).actionsFor(r);
      return null;
   };
   const root = createRoot(document.createElement('div'));
   await act(async () => root.render(createElement(Probe)));
   return out;
};

describe('Calls: no yes for a loan before the account they spend from is seen', () => {
   const confirm = vi.fn();
   beforeEach(() => {
      decide.mockReset().mockResolvedValue({ ok: true, summary: 'ok' });
      approve.mockReset().mockResolvedValue({ ok: true, summary: 'ok' });
      vi.stubGlobal('confirm', confirm.mockReset().mockReturnValue(true));
   });

   it('seen: as before', async () => {
      const [first] = await actionsOf(row({}), null, false);
      expect(first).toMatchObject({ key: 'came', label: '✅ Showed up' });
      expect(first.locked).toBeUndefined();
      await act(() => first.run());
      expect(confirm).not.toHaveBeenCalled();
   });

   it('not seen: "Showed up" still saves that they came, and says no more than that', async () => {
      const actions = await actionsOf(row({}), HELD, false);
      expect(actions.map((a) => a.label)).toEqual(['✅ Showed up', '❌ No-show', '🚫 Reject']);
      expect(actions.some((a) => a.locked)).toBe(false);
      expect((await actionsOf(row({ outcome: 'no_show' }), HELD, false))[0].label).toBe('Actually showed up');
      // Nothing to ask either: it is not a yes for a loan.
      await act(() => actions[0].run());
      expect(confirm).not.toHaveBeenCalled();
   });

   it('the yes itself is locked, a no never is', async () => {
      for (const r of [row({ outcome: 'attended' }), row({ request: REQUEST })]) {
         const [yes, no] = await actionsOf(r, HELD, false);
         expect(yes.locked).toBe(true);
         expect(no.locked).toBeUndefined();
      }
   });

   it('who may make the exception is asked first', async () => {
      for (const r of [row({ outcome: 'attended' }), row({ request: REQUEST })]) {
         confirm.mockClear();
         const [yes] = await actionsOf(r, HELD, true);
         expect(yes.locked).toBeUndefined();
         await act(() => yes.run());
         expect(confirm.mock.calls[0][0]).toContain('for a LOAN anyway?');
      }
      expect(decide).toHaveBeenCalledTimes(1);
      expect(approve).toHaveBeenCalledTimes(1);
   });

   it('somebody who can borrow already is not touched by it', async () => {
      const [first] = await actionsOf(row({ loanAccessStatus: 'approved' }), HELD, false);
      expect(first).toMatchObject({ label: '✅ Showed up' });
      expect(first.locked).toBeUndefined();
   });
});
