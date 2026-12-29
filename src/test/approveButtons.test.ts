import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const approveLoan = vi.fn();
const rpc = vi.fn();
let screen: object | null;
let user: object;
vi.mock('@/app/admin/adminSupabase', () => ({ approveAdminUser: (...a: unknown[]) => approveLoan(...a) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      from: (table: string) => {
         const answer = () => Promise.resolve({ data: table === 'users' ? [user] : screen ? [screen] : [], error: null });
         const chain = { select: () => chain, eq: () => chain, neq: () => chain, order: () => chain, limit: answer, in: answer };
         return chain;
      },
      rpc: (...a: unknown[]) => Promise.resolve(rpc(...a))
   })
}));
const workDone = vi.fn();
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: (...a: unknown[]) => workDone(...a) }));
const { callStepOf } = await import('@/app/admin/approveFor');
const { default: ApproveButtons } = await import('@/app/admin/ApproveButtons');

// Made-up people.
const NO_CALL = { loan_access_status: 'none', video_call_booking_uid: null, video_call_starts_at: null, video_call_outcome: null };
const OPEN = {
   id: 's1',
   status: 'graded',
   team_decision: null,
   team_decided_at: null,
   team_decided_by: null,
   user: { loan_access_status: 'none' }
};

const BOOKED = { ...NO_CALL, video_call_booking_uid: 'b', video_call_starts_at: '2026-01-05T20:00:00Z' };

describe('may this person be approved for a call now', () => {
   it('only while nobody decided and no call is booked or done', () => {
      expect(callStepOf(OPEN, NO_CALL)).toEqual({ kind: 'ask', screenId: 's1' });
      expect(callStepOf(null, NO_CALL)).toMatchObject({ kind: 'said', text: expect.stringContaining('not finished') });
      expect(callStepOf(null, { ...NO_CALL, video_call_outcome: 'no_show' })).toMatchObject({ text: expect.stringContaining('missed') });
      expect(callStepOf({ ...OPEN, team_decision: 'not_fit' }, NO_CALL)).toMatchObject({ text: expect.stringContaining('Turned down') });
      expect(callStepOf({ ...OPEN, team_decision: 'good', team_decided_at: '2026-01-05T20:00:00Z' }, NO_CALL)).toEqual({
         kind: 'said',
         text: 'Approved for call on 6 Jan. Not booked yet.'
      });
      expect(callStepOf({ ...OPEN, team_decision: 'good' }, { ...NO_CALL, video_call_outcome: 'no_show' })).toMatchObject({
         text: expect.stringContaining('can book again')
      });
      expect(callStepOf(OPEN, BOOKED, Date.parse('2026-01-05T19:00:00Z'))).toEqual({
         kind: 'said',
         text: 'Call booked: 6 Jan, 03:00 Bangkok'
      });
      expect(callStepOf(OPEN, { ...NO_CALL, loan_access_status: 'rejected' })).toEqual({
         kind: 'said',
         text: 'Rejected, so they cannot book a call.',
         called: false
      });
      // Turned down with a saved reason: it is said, in the words of the person's page.
      expect(callStepOf(OPEN, { ...NO_CALL, loan_access_status: 'rejected', loan_access_reject_reason: 'gambling' })).toMatchObject({
         text: expect.stringMatching(/^Reason: .*(gambl|bet).*They cannot book a call\.$/i)
      });
      expect(callStepOf(OPEN, { ...NO_CALL, video_call_outcome: 'attended' })).toEqual({ kind: 'none' });
   });
});

describe('the two buttons', () => {
   let box: HTMLDivElement;
   let root: Root;
   const confirm = vi.fn();
   const run = vi.fn(async (_: string, work: () => Promise<unknown>) => void (await work()));
   const draw = () => act(async () => root.render(h(ApproveButtons, { userId: 'u1', name: 'Test 1', size: 'sm', busy: false, run })));
   const button = (words: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === words);
   const press = (words: string) => act(async () => button(words)!.click());

   beforeEach(() => {
      screen = OPEN;
      user = NO_CALL;
      approveLoan.mockReset().mockResolvedValue({ ok: true, summary: 'ok' });
      rpc.mockReset().mockReturnValue({ error: null });
      workDone.mockReset();
      confirm.mockReset().mockReturnValue(true);
      run.mockClear();
      vi.stubGlobal('confirm', confirm);
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
      vi.unstubAllGlobals();
   });

   // One look at "the account they spend from" when the buttons are drawn; the yes is what matters here.
   const saved = () => rpc.mock.calls.filter(([name]) => name !== 'spending_states' && name !== 'may_skip_spending');

   const notSeenYet = (name: string, may: boolean) =>
      name === 'spending_states'
         ? { data: [{ user_id: 'u1', state: 'missing', words: 'only 9 days of GCash seen' }] }
         : name === 'may_skip_spending'
           ? { data: may, error: null }
           : { error: null };

   it('for call: the pre-screening yes, never loan access', async () => {
      await draw();
      await press('Approve for call');
      expect(confirm.mock.calls[0][0]).toContain("can't borrow yet");
      expect(saved()).toEqual([['decide_pre_screening', { p_id: 's1', p_decision: 'good', p_reason: null }]]);
      expect(confirm.mock.calls[0][0]).not.toContain('spend from');
      expect(run.mock.calls[0][0]).toBe('call');
      expect(workDone).toHaveBeenCalledWith('pre-screening');
      expect(approveLoan).not.toHaveBeenCalled();
   });

   it('for loan: loan access, and the question says it is a loan without a call', async () => {
      await draw();
      await press('Approve for loan');
      expect(confirm.mock.calls[0][0]).toContain('for a LOAN without a call');
      expect(approveLoan).toHaveBeenCalledWith('u1');
      expect(saved()).toEqual([]);
   });

   it('the account they spend from not seen: said beside the button and in the question, and who may make the exception can say yes', async () => {
      rpc.mockImplementation((name: string) => notSeenYet(name, true));
      await draw();
      expect(box.textContent).toContain('Account they spend from not seen: only 9 days of GCash seen');
      await press('Approve for call');
      expect(confirm.mock.calls[0][0]).toContain('not seen: only 9 days of GCash seen');
      expect(confirm.mock.calls[0][0]).toContain('for a CALL anyway?');
      expect(saved()).toHaveLength(1);
   });

   it('and for everybody else the yes for a call is locked', async () => {
      rpc.mockImplementation((name: string) => notSeenYet(name, false));
      await draw();
      expect(box.textContent).toContain('Only George can make an exception');
      expect(button('Approve for call')?.disabled).toBe(true);
      expect(button('Approve for loan')?.disabled).toBe(true);
      expect(saved()).toEqual([]);
   });

   it('after the call too: the loan waits for the account they spend from, and George can go on', async () => {
      user = { ...NO_CALL, video_call_outcome: 'attended' };
      rpc.mockImplementation((name: string) => notSeenYet(name, false));
      await draw();
      expect(box.textContent).toContain('No yes for a loan until it is here');
      expect(button('Approve for loan')?.disabled).toBe(true);
      await act(async () => root.unmount());
      root = createRoot(box);
      rpc.mockImplementation((name: string) => notSeenYet(name, true));
      await draw();
      await press('Approve for loan');
      expect(confirm.mock.calls[0][0]).toContain('for a LOAN anyway?');
      expect(approveLoan).toHaveBeenCalledWith('u1');
   });

   it('Indonesia has its own papers: a loan there is not held for this', async () => {
      user = { ...NO_CALL, market: 'ID', video_call_outcome: 'attended' };
      rpc.mockImplementation((name: string) => notSeenYet(name, false));
      await draw();
      expect(button('Approve for loan')?.disabled).toBe(false);
      expect(box.textContent).not.toContain('not seen');
   });

   it('nothing happens when the question is answered with no', async () => {
      confirm.mockReturnValue(false);
      await draw();
      await press('Approve for call');
      await press('Approve for loan');
      expect(run).not.toHaveBeenCalled();
   });

   it('a call whose time passed is not "without a call", although nobody marked it', async () => {
      user = BOOKED;
      await draw();
      expect(box.textContent).toContain('Nobody marked if they came');
      await press('Approve for loan');
      expect(confirm.mock.calls[0][0]).not.toContain('without a call');
   });

   it('after their call only the loan is left to approve', async () => {
      user = { ...NO_CALL, video_call_outcome: 'attended' };
      await draw();
      expect(button('Approve for call')).toBeUndefined();
      await press('Approve for loan');
      expect(confirm.mock.calls[0][0]).not.toContain('without a call');
   });
});
