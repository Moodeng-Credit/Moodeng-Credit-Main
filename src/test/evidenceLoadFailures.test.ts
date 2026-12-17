// A read that failed must say so, never look empty: statements and proof requests in the evidence record, and the
// Messenger pictures under Proof of income. Plus the one-line Evidence section. Invented data only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadEvidence } from '@/app/admin/user/evidenceApi';
import EvidenceSection from '@/app/admin/user/EvidenceSection';
import FilesSection from '@/app/admin/user/files/FilesSection';
import type { Dossier } from '@/app/admin/user/userDossierModel';

const USER = '00000000-0000-4000-8000-000000000002';
type Reply = { data: unknown; error: { message: string; code?: string } | null };
const reply = vi.hoisted(() => ({
   statements: { data: [], error: null } as Reply,
   messenger: { data: { files: [] }, error: null } as Reply,
   proofFails: false,
   docsFail: false,
   rows: [] as unknown[]
}));

vi.mock('@/app/admin/adminSupabase', () => ({
   getRiskChecks: vi.fn(),
   listProofRequests: vi.fn(async () => {
      if (reply.proofFails) throw new Error('statement timeout');
      return [];
   }),
   listIncomeDocumentsForUser: vi.fn(async () => {
      if (reply.docsFail) throw new Error('statement timeout');
      return [];
   }),
   incomeDocumentUrl: vi.fn(),
   proofFileUrl: vi.fn()
}));
vi.mock('@/app/admin/incomeCheck/incomeCheckApi', () => ({ intakeFileUrl: vi.fn() }));
vi.mock('@/lib/supabase/client', () => {
   const query = (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit']) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) =>
         Promise.resolve({ data: table === 'borrower_evidence' ? reply.rows : [], error: null }).then(ok);
      return q;
   };
   const client = {
      from: query,
      rpc: () => Promise.resolve(reply.statements),
      functions: { invoke: () => Promise.resolve(reply.messenger) }
   };
   return { getSupabaseBrowserClient: () => client };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dossier = (is_didit: string | null) =>
   ({
      user: { id: USER, market: 'ph', monthly_income: null, is_didit, is_world_id: false },
      loans: [],
      income_docs: []
   }) as unknown as Dossier;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
   reply.statements = { data: [], error: null };
   reply.messenger = { data: { files: [] }, error: null };
   reply.proofFails = false;
   reply.docsFail = false;
   reply.rows = [];
   // No IntersectionObserver: the section loads at once.
   vi.stubGlobal('IntersectionObserver', undefined);
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.unstubAllGlobals();
});
const settle = async () => {
   for (let i = 0; i < 5; i += 1) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

describe('loadEvidence', () => {
   it('a failed statements or proof-request read fails the load; a function not there yet reads as none', async () => {
      reply.statements = { data: null, error: { message: 'statement timeout' } };
      await expect(loadEvidence(USER)).rejects.toThrow('statement timeout');
      reply.statements = { data: null, error: { message: 'not found', code: '42P01' } };
      expect((await loadEvidence(USER)).statements).toEqual([]);
      reply.proofFails = true;
      await expect(loadEvidence(USER)).rejects.toThrow('statement timeout');
   });
});

describe('Evidence section', () => {
   it('could not load, nothing at all, or what is on file', async () => {
      reply.statements = { data: null, error: { message: 'statement timeout' } };
      act(() => root.render(h(EvidenceSection, { key: 'a', userId: USER, dossier: dossier(null) })));
      await settle();
      expect(host.textContent).toContain('could not load (statement timeout)');
      reply.statements = { data: [], error: null };
      act(() => root.render(h(EvidenceSection, { key: 'b', userId: USER, dossier: dossier(null) })));
      await settle();
      expect(host.textContent).toContain('No evidence record yet');
      act(() => root.render(h(EvidenceSection, { key: 'c', userId: USER, dossier: dossier('ACTIVE') })));
      await settle();
      expect(host.textContent).toContain('On file: ID passed.');
      expect(host.textContent).not.toContain('No evidence record yet');
   });
});

describe('Evidence section, income documents not loaded', () => {
   it('the claims still show, with a line saying so', async () => {
      reply.docsFail = true;
      reply.rows = [{ claim: 'job', key: 'job_start:band', value: { band: 'gt12' }, source: 'borrower' }];
      const d = {
         ...dossier(null),
         income_docs: [{ created_at: '2026-12-01T02:00:00Z', doc_type: 'payslip', metrics: { net_pay: 18_000 } }]
      };
      act(() => root.render(h(EvidenceSection, { userId: USER, dossier: d as unknown as Dossier })));
      await settle();
      expect(host.textContent).toContain('The income documents did not load');
      expect(host.textContent).toContain('₱18,000 a month');
   });
});

describe('Files they sent', () => {
   it('a place that could not be read is named; an empty one is not', async () => {
      reply.messenger = { data: null, error: { message: 'function error' } };
      act(() => root.render(h(FilesSection, { key: 'a', userId: USER })));
      await settle();
      expect(host.textContent).toContain('Could not load: Messenger files.');
      expect(host.textContent).not.toContain('Nothing sent yet');
      reply.messenger = { data: { files: [] }, error: null };
      act(() => root.render(h(FilesSection, { key: 'b', userId: USER })));
      await settle();
      expect(host.textContent).not.toContain('Could not load');
      expect(host.textContent).toContain('Nothing sent yet');
   });
});
