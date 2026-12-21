import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn(async () => ({ data: null, error: null }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ functions: { invoke } })
}));

const { recordSessionIp, resetSessionIpThrottle } = await import('@/lib/recordSessionIp');

// resetSessionIpThrottle() stands in for a page load: the in-memory copy is gone, the tab's storage stays.
describe('recordSessionIp throttle', () => {
   beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-11-28T10:00:00Z'));
      sessionStorage.clear();
      resetSessionIpThrottle();
      invoke.mockClear();
   });

   afterEach(() => {
      vi.useRealTimers();
   });

   it('records once, then stays quiet for ten minutes', () => {
      recordSessionIp('user-a');
      recordSessionIp('user-a');
      vi.advanceTimersByTime(9 * 60_000);
      recordSessionIp('user-a');
      expect(invoke).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(60_000);
      recordSessionIp('user-a');
      expect(invoke).toHaveBeenCalledTimes(2);
   });

   it('does not record again on every page load in the same tab', () => {
      recordSessionIp('user-a');
      for (let i = 0; i < 5; i++) {
         vi.advanceTimersByTime(30_000);
         resetSessionIpThrottle();
         recordSessionIp('user-a');
      }
      expect(invoke).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(10 * 60_000);
      resetSessionIpThrottle();
      recordSessionIp('user-a');
      expect(invoke).toHaveBeenCalledTimes(2);
   });

   it('always records a different account signing in on the same tab', () => {
      recordSessionIp('user-a');
      recordSessionIp('user-b');
      expect(invoke).toHaveBeenCalledTimes(2);
      resetSessionIpThrottle();
      recordSessionIp('user-a');
      expect(invoke).toHaveBeenCalledTimes(3);
   });

   it('records when the stored time is in the future or unreadable', () => {
      sessionStorage.setItem('md_session_ip_recorded', `user-a|${Date.now() + 60 * 60_000}`);
      recordSessionIp('user-a');
      expect(invoke).toHaveBeenCalledTimes(1);
      resetSessionIpThrottle();
      sessionStorage.setItem('md_session_ip_recorded', 'garbage');
      recordSessionIp('user-a');
      expect(invoke).toHaveBeenCalledTimes(2);
   });

   it('keeps working when storage is blocked', () => {
      const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
         throw new Error('blocked');
      });
      recordSessionIp('user-a');
      recordSessionIp('user-a');
      expect(invoke).toHaveBeenCalledTimes(1);
      blocked.mockRestore();
   });
});
