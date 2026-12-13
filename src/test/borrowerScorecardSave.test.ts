// The borrower scorecard saves the numbers it worked out (public.borrower_scorecards) so the Users tab can sort by
// them: once, 1.5 seconds after the numbers stop changing, only when all four reads worked, never the same row twice,
// and a failed save is silent. When the risk check fails, the card asks once more 3 seconds later ("Update numbers"
// never does). Mocked client; invented data only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DossierModel from '@/app/admin/user/userDossierModel';
import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import { SCORECARD_RULES_VERSION } from '@/app/admin/scorecard/scorecardModel';
import { computeScorecardFor, RISK_RETRY_MS } from '@/app/admin/scorecard/scorecardStore';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const spy = vi.hoisted(() => ({
   upserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
   upsert: 'ok' as 'ok' | 'error' | 'throw',
   riskFails: false,
   /** The next this-many risk checks fail, then they work again. */
   riskFailsNext: 0,
   reads: [] as string[],
   /** While set, the risk check for this person does not answer until `release()` is called. */
   hold: null as { userId: string; release: () => void; wait: Promise<void> } | null,
   dossierFor: (userId: string) => ({
      user: {
         id: userId,
         username: 'test_borrower',
         display_name: 'Test Borrower',
         created_at: '2026-11-20T00:00:00.000Z',
         profession: 'Test rider',
         market: 'ph',
         is_didit: 'ACTIVE',
         is_world_id: false,
         messenger_verified_at: '2026-11-21T00:00:00.000Z',
         current_risk_score: 20,
         current_risk_band: 'Low'
      },
      loans: [],
      access_requests: [],
      kyc: [],
      kyc_declines: [],
      call_screenings: [],
      call_transcripts: [],
      no_shows: [],
      prescreens: [],
      income_docs: [],
      linked_alert: null
   })
}));

vi.mock('@/app/admin/adminSupabase', () => ({
   getRiskChecks: vi.fn(async (userId: string) => {
      spy.reads.push('risk');
      if (spy.hold?.userId === userId) await spy.hold.wait;
      if (spy.riskFails) throw new Error('risk check down');
      if (spy.riskFailsNext > 0) {
         spy.riskFailsNext -= 1;
         throw new Error('statement timeout');
      }
      return { checks: [{ key: 'shared', title: 'Shared', status: 'ok', lines: [] }], rule_verdict: 'go', last: null };
   }),
   listProofRequests: vi.fn(async () => []),
   listIncomeDocumentsForUser: vi.fn(async () => []),
   incomeDocumentUrl: vi.fn(),
   proofFileUrl: vi.fn()
}));
vi.mock('@/app/admin/incomeCheck/incomeCheckApi', () => ({ intakeFileUrl: vi.fn() }));
vi.mock('@/app/admin/user/userDossierModel', async (importOriginal) => ({
   ...(await importOriginal<typeof DossierModel>()),
   loadDossier: vi.fn(async (userId: string) => {
      spy.reads.push('dossier');
      return spy.dossierFor(userId);
   })
}));
vi.mock('@/lib/supabase/client', () => {
   const from = (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'in', 'is']) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      q.upsert = (row: Record<string, unknown>) => {
         spy.upserts.push({ table, row });
         if (spy.upsert === 'throw') throw new Error('offline');
         return Promise.resolve({ error: spy.upsert === 'error' ? { message: 'permission denied' } : null });
      };
      return q;
   };
   const client = { from, rpc: () => Promise.resolve({ data: [], error: null }) };
   return { getSupabaseBrowserClient: () => client };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
   spy.upserts.length = 0;
   spy.upsert = 'ok';
   spy.riskFails = false;
   spy.riskFailsNext = 0;
   spy.reads.length = 0;
   spy.hold = null;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});

afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

/** Let the reads finish (no time passes for the save timer). */
const settle = async () => {
   for (let i = 0; i < 6; i += 1)
      await act(async () => {
         await vi.advanceTimersByTimeAsync(0);
      });
};
const wait = async (ms: number) =>
   act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
   });
const render = (props: Record<string, unknown>) => act(() => root.render(h(BorrowerScorecard, props as never)));

describe('scorecard save', () => {
   it('saves once, 1.5 seconds after the numbers settle, when all four reads worked', async () => {
      render({ userId: A });
      await settle();
      expect(host.querySelector('[data-cell="gambling"]')).not.toBeNull();
      await wait(1499);
      expect(spy.upserts).toHaveLength(0);
      await wait(1);
      expect(spy.upserts).toHaveLength(1);
      expect(spy.upserts[0].table).toBe('borrower_scorecards');
      expect(spy.upserts[0].row.user_id).toBe(A);
      expect(spy.upserts[0].row.rules_version).toBe(SCORECARD_RULES_VERSION);
      expect(Object.keys(spy.upserts[0].row)).not.toContain('computed_at');
      await wait(5000);
      expect(spy.upserts).toHaveLength(1);
   });

   it('does not save when the risk-check read fails (it would overwrite numbers with "not seen")', async () => {
      spy.riskFails = true;
      render({ userId: A });
      await settle();
      expect(host.querySelector('[data-cell="accounts"]')?.textContent).toContain('Risk check did not load');
      await wait(5000);
      expect(spy.upserts).toHaveLength(0);
   });

   it('taps on the call sheet: one save after they stop; the same numbers again are not written; new numbers are', async () => {
      render({ userId: A, ambitionOverride: 2 });
      await settle();
      await wait(500);
      render({ userId: A, ambitionOverride: 3 });
      await wait(500);
      render({ userId: A, ambitionOverride: 4 });
      await wait(1500);
      expect(spy.upserts).toHaveLength(1);
      expect(spy.upserts[0].row.ambition).toBe(80);
      // Recomputed (a different prop), identical numbers: no second write.
      render({ userId: A, ambitionOverride: 4, jobTimeOverride: null });
      await wait(3000);
      expect(spy.upserts).toHaveLength(1);
      // Different numbers: saved.
      render({ userId: A, ambitionOverride: 1, jobTimeOverride: null });
      await wait(1500);
      expect(spy.upserts).toHaveLength(2);
      expect(spy.upserts[1].row.ambition).toBe(20);
   });

   it('a failed save does not throw and shows nothing; the card stays', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      spy.upsert = 'error';
      render({ userId: A });
      await settle();
      await wait(1500);
      expect(spy.upserts).toHaveLength(1);
      spy.upsert = 'throw';
      render({ userId: A, ambitionOverride: 5 });
      await wait(1500);
      expect(spy.upserts).toHaveLength(2);
      expect(host.querySelector('[data-testid="scorecard-failed"]')).toBeNull();
      expect(host.querySelector('[data-cell="gambling"]')).not.toBeNull();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
   });

   it('closing the card before 1.5 seconds saves nothing', async () => {
      render({ userId: A });
      await settle();
      await wait(1000);
      act(() => root.render(h('div')));
      await wait(5000);
      expect(spy.upserts).toHaveLength(0);
   });

   it('a dossier for someone else never saves under this person', async () => {
      render({ userId: B, dossier: spy.dossierFor(A) });
      await settle();
      expect(host.querySelector('[data-cell="gambling"]')).not.toBeNull();
      await wait(5000);
      expect(spy.upserts).toHaveLength(0);
   });

   it("switching person while the new person's risk check is slow: nothing saved until it answers, then only theirs", async () => {
      let release = () => undefined as void;
      const held = new Promise<void>((ok) => {
         release = ok;
      });
      spy.hold = { userId: B, release, wait: held };
      render({ userId: A });
      await settle();
      render({ userId: B });
      await settle();
      // The card still shows A's numbers while B's risk check is out; nothing may be saved under either.
      await wait(3000);
      expect(spy.upserts).toHaveLength(0);
      release();
      await settle();
      await wait(1500);
      expect(spy.upserts.map((u) => u.row.user_id)).toEqual([B]);
   });

   it("switching person never saves the first person's numbers under the second", async () => {
      render({ userId: A });
      await settle();
      await wait(1000);
      render({ userId: B });
      await settle();
      await wait(5000);
      expect(spy.upserts.map((u) => u.row.user_id)).toEqual([B]);
   });
});

describe('risk check retry (the card only)', () => {
   const riskReads = () => spy.reads.filter((r) => r === 'risk').length;
   const verdict = () => host.querySelector('[data-testid="scorecard-verdict"]');

   it('fails, then works: one retry after 3 seconds, the verdict shows, then one save', async () => {
      expect(RISK_RETRY_MS).toBe(3000);
      spy.riskFailsNext = 1;
      render({ userId: A });
      await settle();
      expect(riskReads()).toBe(1);
      expect(verdict()).toBeNull();
      expect(host.querySelector('[data-cell="accounts"]')?.textContent).toContain('Risk check did not load');
      await wait(RISK_RETRY_MS - 1);
      expect(riskReads()).toBe(1);
      expect(spy.upserts).toHaveLength(0);
      await wait(1);
      await settle();
      expect(riskReads()).toBe(2);
      expect(verdict()).not.toBeNull();
      expect(host.querySelector('[data-cell="accounts"]')?.textContent).not.toContain('Risk check did not load');
      await wait(1500);
      expect(spy.upserts).toHaveLength(1);
      expect(spy.upserts[0].row.user_id).toBe(A);
      await wait(20_000);
      expect(riskReads()).toBe(2);
      expect(spy.upserts).toHaveLength(1);
   });

   it('fails twice: no third try, nothing saved', async () => {
      spy.riskFails = true;
      render({ userId: A });
      await settle();
      await wait(RISK_RETRY_MS);
      await settle();
      await wait(30_000);
      expect(riskReads()).toBe(2);
      expect(verdict()).toBeNull();
      expect(spy.upserts).toHaveLength(0);
   });

   it('works the first time: no retry', async () => {
      render({ userId: A });
      await settle();
      await wait(30_000);
      expect(riskReads()).toBe(1);
      expect(spy.upserts).toHaveLength(1);
   });

   it('closing the card before the retry cancels it', async () => {
      spy.riskFailsNext = 1;
      render({ userId: A });
      await settle();
      act(() => root.render(h('div')));
      await wait(30_000);
      expect(riskReads()).toBe(1);
      expect(spy.upserts).toHaveLength(0);
   });

   it('switching person before the retry cancels it; the new person is read on their own', async () => {
      spy.riskFailsNext = 1;
      render({ userId: A });
      await settle();
      render({ userId: B });
      await settle();
      await wait(30_000);
      // A's failed read and B's read; no retry for A.
      expect(riskReads()).toBe(2);
      expect(spy.upserts.map((u) => u.row.user_id)).toEqual([B]);
   });
});

describe('computeScorecardFor (Update numbers on the Users tab)', () => {
   it('all four reads work: complete, risk check read first', async () => {
      vi.useRealTimers();
      const { card, complete } = await computeScorecardFor(A);
      expect(complete).toBe(true);
      expect(card?.cells.map((c) => c.key)).toHaveLength(11);
      expect(spy.reads[0]).toBe('risk');
      expect(spy.upserts).toHaveLength(0);
   });

   it('a failed risk check: not complete, no card, and the other reads are not made', async () => {
      vi.useRealTimers();
      spy.riskFails = true;
      await expect(computeScorecardFor(A)).resolves.toEqual({ card: null, complete: false });
      expect(spy.reads).toEqual(['risk']);
   });

   it('never retries the risk check (the run must not add load to a busy database)', async () => {
      spy.riskFailsNext = 1;
      await expect(computeScorecardFor(A)).resolves.toEqual({ card: null, complete: false });
      await wait(30_000);
      expect(spy.reads).toEqual(['risk']);
      expect(spy.upserts).toHaveLength(0);
   });
});
