import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.fn();
const rpc = vi.fn();
const invoke = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      from: () => ({ select: () => ({ in: (_: string, ids: string[]) => Promise.resolve(rows(ids)) }) }),
      rpc: (...a: unknown[]) => Promise.resolve(rpc(...a)),
      functions: { invoke: (...a: unknown[]) => Promise.resolve(invoke(...a)) }
   })
}));
const { alreadyDecided, draftAsk, notClosedYet, runMoves } = await import('@/app/admin/applicantSorting');

// Made-up people.
const row = (id: string, more: object = {}) => ({
   id,
   status: 'graded',
   team_decision: null,
   team_decided_by: null,
   user: { loan_access_status: 'none' },
   ...more
});
const move = (n: string, side: 'yes' | 'no' | 'ask', reason: string | null = null) => ({
   userId: `u${n}`,
   screenId: `s${n}`,
   name: `Test ${n}`,
   side,
   reason
});

beforeEach(() => {
   rows.mockReset().mockImplementation((ids: string[]) => ({ data: ids.map((id) => row(id)), error: null }));
   rpc.mockReset().mockReturnValue({ error: null });
   invoke.mockReset();
});

describe('confirming the board', () => {
   it('sends each move as the same decision as the card, with the reason only on a no', async () => {
      const seen: string[] = [];
      const out = await runMoves([move('1', 'yes', 'Other'), move('2', 'no', 'Vague answers'), move('3', 'no')], (r) =>
         seen.push(r.userId)
      );
      expect(rpc.mock.calls).toEqual([
         ['decide_pre_screening', { p_id: 's1', p_decision: 'good', p_reason: null }],
         ['decide_pre_screening', { p_id: 's2', p_decision: 'not_fit', p_reason: 'Vague answers' }],
         ['decide_pre_screening', { p_id: 's3', p_decision: 'not_fit', p_reason: null }]
      ]);
      expect(out.every((r) => r.ok)).toBe(true);
      expect(seen).toEqual(['u1', 'u2', 'u3']);
   });

   it('a yes for a loan goes through its own door, never the yes for a call, and a refusal says why', async () => {
      const loan = (n: string) => ({ ...move(n, 'yes'), loan: true as const });
      invoke
         .mockReturnValueOnce({ data: { ok: true, summary: 'Approved for a loan, no call.' }, error: null })
         .mockReturnValueOnce({ data: { ok: false, summary: 'Not approved, nothing was sent: a paper is missing' }, error: null })
         .mockReturnValueOnce({ data: null, error: new Error('offline') });
      const out = await runMoves([loan('1'), loan('2'), loan('3')]);
      expect(rpc).not.toHaveBeenCalled();
      expect(invoke.mock.calls.map((c) => [c[0], (c[1] as { body: unknown }).body])).toEqual(
         ['s1', 's2', 's3'].map((screenId) => ['admin-call-approvals', { action: 'approve_loan_no_call', screenId }])
      );
      expect(out.map((r) => r.ok)).toEqual([true, false, false]);
      expect(out[1].text).toContain('a paper is missing');
      // The answer got lost: it must not say that nothing went out.
      expect(out[2].text).toContain('check before you try again');
   });

   it('leaves a person alone when someone else already decided', async () => {
      rows.mockReturnValue({
         data: [
            row('s1', { team_decision: 'not_fit', team_decided_by: 'Test host' }),
            row('s2', { user: { loan_access_status: 'rejected' } }),
            row('s4')
         ],
         error: null
      });
      const out = await runMoves([move('1', 'yes'), move('2', 'yes'), move('3', 'no'), move('4', 'no')]);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0][1]).toMatchObject({ p_id: 's4' });
      expect(out.map((r) => r.ok)).toEqual([false, false, false, true]);
      expect(out[0].text).toBe('Already turned down by Test host. Nothing changed.');
   });

   it('looks again right before each yes or no: someone may have decided while the ones before went out', async () => {
      rows
         .mockReturnValueOnce({ data: [row('s1'), row('s2'), row('s3')], error: null })
         .mockReturnValueOnce({ data: [row('s2', { team_decision: 'good', team_decided_by: 'Test host' })], error: null })
         .mockReturnValueOnce({ data: null, error: { message: 'offline' } });
      const out = await runMoves([move('1', 'yes'), move('2', 'no'), move('3', 'no')]);
      expect(rpc.mock.calls.map((c) => c[1].p_id)).toEqual(['s1']);
      expect(out.map((r) => r.ok)).toEqual([true, false, false]);
      expect(out[1].text).toBe('Already approved for call by Test host. Nothing changed.');
      expect(out[2].text).toContain('nothing was sent');
   });

   it('sends nothing when it could not look first', async () => {
      rows.mockReturnValue({ data: null, error: { message: 'offline' } });
      await expect(runMoves([move('1', 'no')])).rejects.toThrow('nothing was sent');
      expect(rpc).not.toHaveBeenCalled();
   });

   it('one that does not save does not stop the others', async () => {
      rpc.mockReturnValueOnce({ error: { message: 'x' } });
      const out = await runMoves([move('1', 'no'), move('2', 'yes')]);
      expect(out.map((r) => r.ok)).toEqual([false, true]);
   });

   it('names a no whose account is still open', async () => {
      rows.mockReturnValue({ data: [row('s1', { user: { loan_access_status: 'rejected' } }), row('s2')], error: null });
      expect(await notClosedYet([move('1', 'no'), move('2', 'no'), move('3', 'yes')])).toEqual(['Test 2']);
   });

   it('an approved borrower is never decided from here', () => {
      expect(alreadyDecided(row('s1', { user: { loan_access_status: 'approved' } }) as never)).toContain('Already approved');
      expect(alreadyDecided(row('s1') as never)).toBeNull();
   });

   it('a question goes through its own door, never the yes or no, and a decided person gets none', async () => {
      const ask = { en: 'Who pays you each month?', local: null, kind: 'question' as const };
      rows.mockReturnValue({ data: [row('s1'), row('s2', { team_decision: 'good' }), row('s3'), row('s4')], error: null });
      invoke
         .mockReturnValueOnce({ data: { ok: true, ways: ['email'], text: 'Asked by email' }, error: null })
         .mockReturnValueOnce({ data: { ok: true, ways: [], text: 'Saved' }, error: null })
         .mockReturnValueOnce({ data: null, error: { message: 'offline' } });
      const out = await runMoves(['1', '2', '3', '4'].map((n) => ({ ...move(n, 'ask'), ask })));
      expect(rpc).not.toHaveBeenCalled();
      expect(invoke.mock.calls.map((c) => c[1].body)).toEqual(
         ['s1', 's3', 's4'].map((id) => ({ event: 'new_applicants', view: true, ask: 'send', id, question: ask }))
      );
      expect(out.map((r) => [r.ok, r.warn ?? false])).toEqual([
         [true, false],
         [false, false],
         [true, true],
         [false, false]
      ]);
      expect(out[3].text).toContain('look before you ask again');
   });

   it('a draft that is not an answer counts as none', async () => {
      invoke.mockReturnValue({ data: { error: 'Admins only' }, error: null });
      await expect(draftAsk('s1')).rejects.toThrow();
   });
});
