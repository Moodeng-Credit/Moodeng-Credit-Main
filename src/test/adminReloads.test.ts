import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createChangedReader, homeWorkDone, OTHERS_GAP_MS, OWN_GAP_MS, OWN_PRESS_MS } from '@/app/admin/home/homeWorkStore';
import { forgetStuckPeople, loadStuckPeople, OLD_LIST_OK_MS } from '@/app/admin/stuck/stuckApi';

const rpc = vi.hoisted(() =>
   vi.fn(async (): Promise<{ data: unknown; error: unknown }> => ({ data: { age_s: 0, people: [] }, error: null }))
);
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

beforeEach(() => {
   vi.useFakeTimers({ now: new Date('2026-12-27T03:00:00Z') });
   rpc.mockClear();
   forgetStuckPeople();
});
afterEach(() => vi.useRealTimers());

describe('the stuck list is read less often', () => {
   it('the paper queues and the person page take a copy of up to 10 minutes; the list’s own page does not', async () => {
      await loadStuckPeople(false, OLD_LIST_OK_MS);
      vi.advanceTimersByTime(9 * 60_000);
      await loadStuckPeople(false, OLD_LIST_OK_MS);
      expect(rpc).toHaveBeenCalledTimes(1);
      await loadStuckPeople();
      expect(rpc).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(OLD_LIST_OK_MS);
      await loadStuckPeople(false, OLD_LIST_OK_MS);
      expect(rpc).toHaveBeenCalledTimes(3);
   });

   it('Refresh, and a decision made here, read it again at once', async () => {
      await loadStuckPeople(false, OLD_LIST_OK_MS);
      await loadStuckPeople(true, OLD_LIST_OK_MS);
      expect(rpc).toHaveBeenCalledTimes(2);
      homeWorkDone('bills');
      await loadStuckPeople(false, OLD_LIST_OK_MS);
      expect(rpc).toHaveBeenCalledTimes(2);
      homeWorkDone('pre-screening');
      await loadStuckPeople(false, OLD_LIST_OK_MS);
      expect(rpc).toHaveBeenCalledTimes(3);
   });

   it('a failed read is not kept', async () => {
      rpc.mockResolvedValueOnce({ data: null, error: new Error('down') });
      await expect(loadStuckPeople(false, OLD_LIST_OK_MS)).rejects.toThrow('down');
      await loadStuckPeople(false, OLD_LIST_OK_MS);
      expect(rpc).toHaveBeenCalledTimes(2);
   });
});

describe('Home reads again after a live change', () => {
   it('the first change at once, then at most every 2 minutes, and never loses the last one', () => {
      const read = vi.fn();
      const reader = createChangedReader(read);
      reader.changed();
      expect(read).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 11; i += 1) {
         vi.advanceTimersByTime(10_000);
         reader.changed();
      }
      expect(read).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(10_000);
      expect(read).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(10 * OTHERS_GAP_MS);
      expect(read).toHaveBeenCalledTimes(2);
   });

   it('after a button was pressed here it is 20 seconds, also when a later read was already planned', () => {
      const read = vi.fn();
      const reader = createChangedReader(read);
      reader.changed();
      vi.advanceTimersByTime(5_000);
      reader.changed();
      reader.pressed();
      reader.changed();
      vi.advanceTimersByTime(OWN_GAP_MS - 5_000 - 1);
      expect(read).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(read).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(10 * OTHERS_GAP_MS);
      expect(read).toHaveBeenCalledTimes(2);
   });

   it('somebody else’s change never pushes back a read that is already planned', () => {
      const read = vi.fn();
      const reader = createChangedReader(read);
      reader.pressed();
      vi.advanceTimersByTime(OWN_PRESS_MS - 5_000);
      reader.changed();
      reader.changed();
      vi.advanceTimersByTime(10_000);
      reader.changed();
      vi.advanceTimersByTime(OWN_GAP_MS - 10_000);
      expect(read).toHaveBeenCalledTimes(2);
   });
});
