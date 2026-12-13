// Admin → Users "Update numbers" end to end (DirectoryScores.tsx with the real runFill and computeScorecardFor): the
// database's due list decides who is offered, the strip says "needs update", a saved person leaves the due list, a
// busy database stops the run, and Stop during a pause ends it at once. Mocked client; invented data only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DossierModel from '@/app/admin/user/userDossierModel';
import { DirectoryFillButton, type DirectoryScores, DirectoryScoreStrip, useDirectoryScores } from '@/app/admin/scorecard/DirectoryScores';
import { SCORECARD_RULES_VERSION } from '@/app/admin/scorecard/scorecardModel';
import { CELL_KEYS, FILL_PAUSE_AFTER_UNREAD_MS, FILL_PAUSE_MS } from '@/app/admin/scorecard/scorecardStore';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const spy = vi.hoisted(() => ({
   stored: [] as Array<Record<string, unknown>>,
   due: [] as Array<{ user_id: string; why: string }>,
   dueFails: false,
   riskFails: new Set<string>(),
   riskReads: [] as string[],
   upserts: [] as Array<Record<string, unknown>>,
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
      spy.riskReads.push(userId);
      if (spy.riskFails.has(userId)) throw new Error('canceling statement due to statement timeout');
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
   loadDossier: vi.fn(async (userId: string) => spy.dossierFor(userId))
}));
vi.mock('@/lib/supabase/client', () => {
   const chain = (result: () => { data: unknown; error: unknown }) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'in', 'is']) q[m] = () => q;
      q.range = () => Promise.resolve(result());
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok);
      return q;
   };
   const from = (table: string) => {
      const q = chain(() => (table === 'borrower_scorecards' ? { data: spy.stored, error: null } : { data: [], error: null }));
      q.upsert = (row: Record<string, unknown>) => {
         spy.upserts.push(row);
         return Promise.resolve({ error: null });
      };
      return q;
   };
   const rpc = (name: string) =>
      chain(() =>
         name === 'admin_scorecards_due'
            ? spy.dueFails
               ? { data: null, error: { message: 'function does not exist' } }
               : { data: spy.due, error: null }
            : { data: [], error: null }
      );
   const client = { from, rpc };
   return { getSupabaseBrowserClient: () => client };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let scores: DirectoryScores | null = null;

type Person = { id: string; user_role: string };
function Harness({ users, active = true }: { users: Person[]; active?: boolean }) {
   const s = useDirectoryScores(active);
   scores = s;
   return h(
      'div',
      null,
      h(DirectoryFillButton, { scores: s, users }),
      ...users.map((u) => h('div', { key: u.id, 'data-person': u.id }, h(DirectoryScoreStrip, { scores: s, user: u })))
   );
}

const storedRow = (userId: string, hoursAgo: number) => ({
   user_id: userId,
   ...Object.fromEntries(CELL_KEYS.map((k) => [k, 60])),
   seen: 11,
   verdict: 'careful',
   weak_musts: [],
   rules_version: SCORECARD_RULES_VERSION,
   computed_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString()
});

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
   spy.stored = [];
   spy.due = [];
   spy.dueFails = false;
   spy.riskFails = new Set();
   spy.riskReads = [];
   spy.upserts = [];
   scores = null;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});

afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

/** Let promises run; `ms` of fake time passes first. */
const tick = async (ms = 0) => {
   for (let i = 0; i < 8; i += 1)
      await act(async () => {
         await vi.advanceTimersByTimeAsync(i === 0 ? ms : 0);
      });
};
const text = (sel: string) => host.querySelector(sel)?.textContent ?? '';
const strip = (userId: string) => text(`[data-person="${userId}"]`);
const button = () => host.querySelector('[data-testid="directory-fill"]') as HTMLButtonElement | null;
const click = (el: Element | null) => act(() => (el as HTMLElement).click());

describe('Update numbers with the due list', () => {
   it('offers only who the database lists (plus missing); the strip says "needs update"; a saved person leaves the list', async () => {
      const users = [1, 2, 3].map((n) => ({ id: id(n), user_role: 'borrower' }));
      // 1: due (changed since). 2: two days old, nothing changed. 3: never worked out.
      spy.stored = [storedRow(id(1), 5), storedRow(id(2), 48)];
      spy.due = [{ user_id: id(1), why: 'changed' }];
      act(() => root.render(h(Harness, { users })));
      await tick();
      expect(scores?.due?.get(id(1))).toBe('changed');
      expect(strip(id(1))).toContain('needs update');
      expect(strip(id(2))).not.toContain('needs update');
      expect(strip(id(3))).toContain('Numbers not worked out yet');
      expect(button()?.textContent).toBe('Update numbers (2)');

      click(button());
      await tick();
      // Never worked out goes first; then a 1-second pause before the next person.
      expect(spy.riskReads).toEqual([id(3)]);
      expect(text('[data-testid="directory-fill-running"]')).toContain('Working out 1 of 2');
      await tick(FILL_PAUSE_MS);
      expect(spy.riskReads).toEqual([id(3), id(1)]);
      await tick();
      expect(text('[data-testid="directory-fill-result"]')).toBe('Done: 2 worked out, 0 could not be read');
      expect(spy.upserts.map((r) => r.user_id)).toEqual([id(3), id(1)]);
      expect(scores?.due?.has(id(1))).toBe(false);
      expect(strip(id(1))).not.toContain('needs update');
      expect(button()?.textContent).toBe('Numbers up to date');
   });

   it('due list could not be read: no "needs update", and only missing / older than 30 days are offered', async () => {
      const users = [1, 2, 3].map((n) => ({ id: id(n), user_role: 'borrower' }));
      spy.stored = [storedRow(id(1), 5), storedRow(id(2), 31 * 24)];
      spy.due = [{ user_id: id(1), why: 'changed' }];
      spy.dueFails = true;
      act(() => root.render(h(Harness, { users })));
      await tick();
      expect(scores?.due).toBeNull();
      expect(scores?.failed).toBe(false);
      expect(strip(id(1))).not.toContain('needs update');
      expect(button()?.textContent).toBe('Update numbers (2)');
   });
});

describe('Update numbers protects the database', () => {
   it('3 people in a row not read: stops with the busy message; the rest stay offered', async () => {
      const users = [1, 2, 3, 4, 5].map((n) => ({ id: id(n), user_role: 'borrower' }));
      spy.riskFails = new Set([id(1), id(2), id(3), id(4), id(5)]);
      act(() => root.render(h(Harness, { users })));
      await tick();
      click(button());
      await tick();
      await tick(FILL_PAUSE_AFTER_UNREAD_MS);
      await tick(FILL_PAUSE_AFTER_UNREAD_MS);
      await tick(60_000);
      expect(spy.riskReads).toEqual([id(1), id(2), id(3)]);
      expect(text('[data-testid="directory-fill-result"]')).toBe(
         'Stopped: the database is busy, so some people could not be read. 0 worked out. Try again in a few minutes.'
      );
      expect(button()?.textContent).toBe('Update numbers (5)');
      expect(spy.upserts).toHaveLength(0);
   });

   it('Stop during the pause ends the run at once', async () => {
      const users = [1, 2, 3].map((n) => ({ id: id(n), user_role: 'borrower' }));
      spy.riskFails = new Set([id(1)]);
      act(() => root.render(h(Harness, { users })));
      await tick();
      click(button());
      await tick();
      // Person 1 could not be read: a 5-second pause has started. Stop now, with no time passing.
      expect(spy.riskReads).toEqual([id(1)]);
      click(host.querySelector('[data-testid="directory-fill-stop"]'));
      await tick();
      expect(text('[data-testid="directory-fill-result"]')).toBe('Stopped: 0 worked out, 1 could not be read');
      await tick(60_000);
      expect(spy.riskReads).toEqual([id(1)]);
   });

   it('leaving the Users tab during a pause ends the run at once', async () => {
      const users = [1, 2].map((n) => ({ id: id(n), user_role: 'borrower' }));
      act(() => root.render(h(Harness, { users })));
      await tick();
      click(button());
      await tick();
      expect(spy.riskReads).toEqual([id(1)]);
      act(() => root.render(h(Harness, { users, active: false })));
      await tick();
      expect(scores?.fill.status).toBe('stopped');
      await tick(60_000);
      expect(spy.riskReads).toEqual([id(1)]);
      expect(spy.upserts.map((r) => r.user_id)).toEqual([id(1)]);
   });
});
