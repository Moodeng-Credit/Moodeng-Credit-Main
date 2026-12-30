import { beforeEach, describe, expect, it, vi } from 'vitest';

import { notSeenWarning } from '@/app/admin/sortBoard/sortBoardModel';
import { isSpendingLocked, loadNotSeen, maySkipSpending, notSeenLine } from '@/app/admin/spendingSeen';

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: (...a: unknown[]) => Promise.resolve().then(() => rpc(...a)) })
}));

describe('the account they spend from, on the admin', () => {
   beforeEach(() => rpc.mockReset());

   it('says what is missing, and nothing when it was seen', () => {
      expect(notSeenLine({ state: 'seen', words: 'a month of GCash seen' })).toBeNull();
      expect(notSeenLine({ state: 'missing', words: 'only 9 days of GCash seen' })).toBe(
         'Account they spend from not seen: only 9 days of GCash seen'
      );
      expect(notSeenLine({ state: 'checking', words: null })).toBe('Account they spend from: still checking');
   });
   it('only people it is open for; nobody while the rule is off or cannot be read', async () => {
      rpc.mockReturnValueOnce({
         data: [
            { user_id: 'a', state: 'seen', words: '' },
            { user_id: 'b', state: 'missing', words: 'x' }
         ]
      });
      expect([...(await loadNotSeen(['a', 'b', 'b'])).keys()]).toEqual(['b']);
      expect(rpc.mock.calls[0]).toEqual(['spending_states', { p_users: ['a', 'b'] }]);
      rpc.mockReturnValueOnce({ data: [] });
      expect((await loadNotSeen(['a'])).size).toBe(0);
      rpc.mockImplementationOnce(() => {
         throw new Error('down');
      });
      expect((await loadNotSeen(['a'])).size).toBe(0);
   });
   it('the yes for a call is locked, but not for who may make the exception', async () => {
      rpc.mockReturnValueOnce({ data: true, error: null });
      expect(await maySkipSpending()).toBe(true);
      rpc.mockReturnValueOnce({ data: null, error: { message: 'no such function' } });
      expect(await maySkipSpending()).toBe(false);
      expect(isSpendingLocked({ message: 'spending account not seen' })).toBe(true);
      expect(isSpendingLocked({ message: 'not found' })).toBe(false);
      expect(notSeenWarning(['Test 1'])).toContain('Only George can make an exception');
      expect(notSeenWarning(['Test 1'], true)).toContain('You can still confirm');
   });
   it('one name, or how many', () => {
      expect(notSeenWarning(['Test 1'])).toMatch(/^Test 1: we have not seen the account they spend from/);
      expect(notSeenWarning(['Test 1', 'Test 2'])).toMatch(/^2 people: .*these people spend from/);
   });
});
