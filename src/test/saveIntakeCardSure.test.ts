// SIGN-UP PAYROLL PATH (review P9): the waited save never hangs: no answer in 8 s counts as failed, a refusal is not
// tried twice, a failure is tried once more. The database client is a stub.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { saveIntakeCardSure, SURE_SAVE_MS } from '@/lib/intake/api';

const rpc = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: rpc.fn }), isSupabaseBrowserConfigured: () => false }));

afterEach(() => {
   vi.useRealTimers();
   rpc.fn.mockReset();
});

describe('saveIntakeCardSure', () => {
   it('saved → true; refused (bad_value) → false at once, one call', async () => {
      rpc.fn.mockResolvedValueOnce({ error: null });
      expect(await saveIntakeCardSure('t', 'jobkind' as never, { v: 'bpo', company: 'Northwind Contact Co.' })).toBe(true);
      rpc.fn.mockResolvedValueOnce({ error: { message: 'bad_value' } });
      expect(await saveIntakeCardSure('t', 'jobkind' as never, { v: 'bpo', company: 'x' })).toBe(false);
      expect(rpc.fn).toHaveBeenCalledTimes(2);
   });

   it('no answer at all: false after two tries of 8 s each (never stuck)', async () => {
      vi.useFakeTimers();
      rpc.fn.mockImplementation(() => new Promise(() => {}));
      const p = saveIntakeCardSure('t', 'jobkind' as never, { v: 'bpo', company: 'Northwind Contact Co.' });
      await vi.advanceTimersByTimeAsync(SURE_SAVE_MS + 1_500 + SURE_SAVE_MS + 10);
      expect(await p).toBe(false);
      expect(rpc.fn).toHaveBeenCalledTimes(2);
   });

   it('a failure then a save: true', async () => {
      vi.useFakeTimers();
      rpc.fn.mockResolvedValueOnce({ error: { message: 'network' } }).mockResolvedValueOnce({ error: null });
      const p = saveIntakeCardSure('t', 'jobkind' as never, { v: 'bpo', company: 'Northwind Contact Co.' });
      await vi.advanceTimersByTimeAsync(1_600);
      expect(await p).toBe(true);
   });
});
