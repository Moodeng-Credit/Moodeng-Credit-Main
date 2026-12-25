import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadLenderReport } from '@/lib/creditLineReport';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke } }) }));

describe('opening the lender report', () => {
   beforeEach(() => invoke.mockReset());

   it('asks the edge function, never the database check directly', async () => {
      invoke.mockResolvedValue({ data: { error: 'wrong_password' }, error: null });
      expect(await loadLenderReport('nope')).toEqual({ error: 'wrong_password' });
      expect(invoke).toHaveBeenCalledWith('lender-report', { body: { password: 'nope' } });
      expect(readFileSync('src/lib/creditLineReport.ts', 'utf8')).not.toContain('credit_line_lender_report');
   });

   it('says locked, and says failed when the function does not answer', async () => {
      invoke.mockResolvedValueOnce({ data: { error: 'locked' }, error: null });
      expect(await loadLenderReport('nope')).toEqual({ error: 'locked' });
      invoke.mockResolvedValueOnce({ data: null, error: new Error('500') });
      expect(await loadLenderReport('nope')).toEqual({ error: 'failed' });
      invoke.mockRejectedValueOnce(new Error('offline'));
      expect(await loadLenderReport('nope')).toEqual({ error: 'failed' });
   });

   it('reads the report', async () => {
      const facility = { id: 'f1', name: 'Made-up line', commitment_usd: '1000', annual_rate: '0.1' };
      invoke.mockResolvedValue({ data: { facility, loans: [], ledger: [] }, error: null });
      expect(await loadLenderReport('made-up-pass')).toMatchObject({ data: { facility: { commitment_usd: 1000, annual_rate: 0.1 }, loans: [], ledger: [] } });
   });
});
