// The call sheet shows the borrower scorecard right above the Truth funnel. Both need the dossier, the risk checks
// and the proof requests; each must still be read ONCE per open (the database has gone down from memory pressure
// before). A spy on every read: the two cards mounted together, as on the call sheet. Invented data only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DossierModel from '@/app/admin/user/userDossierModel';
import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import { sharedIncomeDocs, shareInFlight } from '@/app/admin/sharedLoads';
import TruthFunnel from '@/app/admin/TruthFunnel';

const USER = '00000000-0000-4000-8000-000000000001';

const spy = vi.hoisted(() => ({
   reads: [] as string[],
   /** The next this-many risk checks fail. */
   riskFailsNext: 0,
   dossier: {
      user: {
         id: '00000000-0000-4000-8000-000000000001',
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
   }
}));

vi.mock('@/app/admin/adminSupabase', () => ({
   getRiskChecks: vi.fn(async () => {
      spy.reads.push('fn:admin-call-approvals/risk_checks');
      if (spy.riskFailsNext > 0) {
         spy.riskFailsNext -= 1;
         throw new Error('statement timeout');
      }
      return { checks: [{ key: 'shared', title: 'Shared', status: 'ok', lines: [] }], rule_verdict: 'go', last: null };
   }),
   listProofRequests: vi.fn(async () => {
      spy.reads.push('table:proof_requests');
      return [];
   }),
   // The proof-of-income rows the sent-back list (call sheet) and the proof sends card (user page) also read.
   listIncomeDocumentsForUser: vi.fn(async () => {
      spy.reads.push('table:income_documents');
      return [];
   }),
   incomeDocumentUrl: vi.fn(),
   proofFileUrl: vi.fn()
}));
vi.mock('@/app/admin/incomeCheck/incomeCheckApi', () => ({ intakeFileUrl: vi.fn() }));
vi.mock('@/app/admin/user/userDossierModel', async (importOriginal) => ({
   ...(await importOriginal<typeof DossierModel>()),
   loadDossier: vi.fn(async () => {
      spy.reads.push('rpc:admin_user_dossier');
      return spy.dossier;
   })
}));
// Every other read (evidence tables, statements) goes through this client: logged, then empty.
vi.mock('@/lib/supabase/client', () => {
   const query = (table: string) => {
      spy.reads.push(`table:${table}`);
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'in', 'is']) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return q;
   };
   const client = {
      from: query,
      rpc: (name: string) => {
         spy.reads.push(`rpc:${name}`);
         return Promise.resolve({ data: [], error: null });
      }
   };
   return { getSupabaseBrowserClient: () => client };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
   spy.reads.length = 0;
   spy.riskFailsNext = 0;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});

afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

const settle = async () => {
   for (let i = 0; i < 5; i += 1) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const count = (read: string) => spy.reads.filter((r) => r === read).length;

describe('call sheet: scorecard above the Truth funnel', () => {
   it('reads the dossier, risk checks and proof requests once each, and every evidence table once', async () => {
      act(() => root.render(h('div', null, h(BorrowerScorecard, { userId: USER }), h(TruthFunnel, { userId: USER }))));
      await settle();
      expect(host.querySelector('[data-testid="borrower-scorecard"] [data-cell="gambling"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="truth-funnel"] [data-step="identity"]')).not.toBeNull();
      expect(count('rpc:admin_user_dossier')).toBe(1);
      expect(count('fn:admin-call-approvals/risk_checks')).toBe(1);
      expect(count('table:proof_requests')).toBe(1);
      expect(count('table:income_documents')).toBe(1);
      for (const read of ['table:borrower_evidence', 'table:document_scans', 'table:pre_screenings', 'rpc:admin_user_statements'])
         expect(count(read), read).toBe(1);
      // The scorecard's own optional AI read, once.
      expect(count('table:borrower_ai_reads')).toBe(1);
      // What they said their biggest recipients are ("Who is this?"), once.
      expect(count('table:borrower_money_asks')).toBe(1);
      // The team's "send without papers" pass (papers_rule), once.
      expect(count('rpc:papers_pass_get')).toBe(1);
      // What they wrote next to their papers, once.
      expect(count('rpc:admin_paper_notes')).toBe(1);
      // Their surprise video answers, for "What doesn't add up", once.
      expect(count('rpc:admin_video_answers')).toBe(1);
      // Betting on Messenger photos that were not proof (receiptBets.ts), for the Gambling row, once.
      expect(count('table:receipt_bets')).toBe(1);
      // Whose betting it looks like (betWhose.ts), for the Gambling row, once.
      expect(count('table:bet_whose')).toBe(1);
      // Nothing else is read.
      expect(spy.reads.length).toBe(15);
   });

   it('a request that only says "Emergency": what they tapped is read once; any other reason reads nothing more', async () => {
      const dossier = spy.dossier as { loans: unknown[] };
      try {
         for (const [reason, reads] of [
            ['Emergency', 1],
            ['Groceries until payday', 0]
         ] as const) {
            spy.reads.length = 0;
            dossier.loans = [{ id: 'l1', reason, loan_status: 'Requested', amount: 20, created_at: '2026-12-10T00:00:00Z' }];
            act(() => root.render(h(BorrowerScorecard, { userId: USER, key: reason })));
            await settle();
            expect(count('rpc:admin_loan_sick_answers'), reason).toBe(reads);
         }
      } finally {
         dossier.loans = [];
      }
   });

   it('shares the proof-of-income read with the list that shows the sends', async () => {
      act(() => root.render(h(BorrowerScorecard, { userId: USER })));
      // What IncomeDocsSection / ProofOfIncomeSection call when they mount alongside it.
      void sharedIncomeDocs(USER);
      await settle();
      expect(count('table:income_documents')).toBe(1);
   });

   it('the next open reads again (nothing kept once a read is done)', async () => {
      act(() => root.render(h(BorrowerScorecard, { userId: USER })));
      await settle();
      act(() => root.render(h('div')));
      act(() => root.render(h(BorrowerScorecard, { userId: USER })));
      await settle();
      expect(count('rpc:admin_user_dossier')).toBe(2);
      expect(count('fn:admin-call-approvals/risk_checks')).toBe(2);
   });
});

describe('nothing known yet', () => {
   it('a Go verdict on an empty account is a grey "Nothing yet" chip', async () => {
      act(() => root.render(h(BorrowerScorecard, { userId: USER })));
      await settle();
      expect(host.querySelector('[data-testid="scorecard-verdict"]')?.textContent).toBe('Nothing yet');
   });
});

describe('call sheet: the risk check fails on first load', () => {
   it('the scorecard asks once more after 3 seconds; the Truth funnel keeps its one read', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
         const tick = async (ms: number) => {
            for (let i = 0; i < 5; i += 1)
               await act(async () => {
                  await vi.advanceTimersByTimeAsync(i === 0 ? ms : 0);
               });
         };
         spy.riskFailsNext = 1;
         act(() => root.render(h('div', null, h(BorrowerScorecard, { userId: USER }), h(TruthFunnel, { userId: USER }))));
         await tick(0);
         // One shared read for both, and it failed.
         expect(count('fn:admin-call-approvals/risk_checks')).toBe(1);
         const funnelBefore = host.querySelector('[data-testid="truth-funnel"]')?.innerHTML;
         await tick(3000);
         // The scorecard's own retry, and nothing more.
         expect(count('fn:admin-call-approvals/risk_checks')).toBe(2);
         expect(host.querySelector('[data-testid="scorecard-verdict"]')).not.toBeNull();
         expect(host.querySelector('[data-testid="truth-funnel"]')?.innerHTML).toBe(funnelBefore);
         await tick(30_000);
         expect(count('fn:admin-call-approvals/risk_checks')).toBe(2);
         // The card's own, and the files list it reads ahead of the first tap (with "Files they sent" on the page: that one's).
         expect(count('rpc:admin_user_dossier')).toBe(2);
      } finally {
         vi.useRealTimers();
      }
   });
});

describe('shareInFlight', () => {
   it('shares a running read, forgets it once settled, and never reuses a failure', async () => {
      let calls = 0;
      const load = () => {
         calls += 1;
         return calls === 2 ? Promise.reject(new Error('down')) : Promise.resolve(calls);
      };
      const [a, b] = [shareInFlight('k', load), shareInFlight('k', load)];
      expect(await a).toBe(1);
      expect(await b).toBe(1);
      await expect(shareInFlight('k', load)).rejects.toThrow('down');
      expect(await shareInFlight('k', load)).toBe(3);
      expect(calls).toBe(3);
   });
});
