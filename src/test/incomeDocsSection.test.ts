// @vitest-environment jsdom
import { act, createElement, type FC } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';

const { docs } = vi.hoisted(() => ({ docs: vi.fn() }));
vi.mock('@/app/admin/sharedLoads', () => ({ sharedIncomeDocs: docs }));
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: () => undefined }));
vi.mock('@/app/admin/useAdminLive', () => ({ useAdminLiveReload: () => undefined }));
vi.mock('@/app/admin/usePictureLinks', () => ({ usePictureLinks: () => ({}) }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));

const { default: IncomeDocsSection } = await import('@/app/admin/IncomeDocsSection');
const { FileDetails } = await import('@/app/admin/user/files/FileDetails');

// The card of one income paper. A made-up person.
const RAW = 'photo reader: gemini 529: {"error":{"code":529,"message":"waits for Claude: it is read at the next batch"}}';
const WAITING = `read failed, our AI will try again by itself: ${RAW}`;
const LINE = 'Waits for Claude. It is read in the next batch (every 2 hours, 7:00 to 23:00 Philippine time). Nothing to do.';
const paper = (more: Partial<AdminIncomeDocument> = {}) =>
   ({
      id: 'd1',
      files: [{ path: 'u1/a.jpg', name: 'a.jpg', mime: 'image/jpeg', size: 1 }],
      status: 'failed',
      doc_type: null,
      verdict: 'needs_review',
      risk: null,
      score: null,
      flags: [],
      extracted: null,
      error: WAITING,
      // buildSections (incomeDocs.ts) writes the raw error here too.
      checks: [
         { key: 'readable', label: 'Readable', status: 'fail', notes: [WAITING.replace(', our AI will try again by itself', '')] },
         { key: 'income', label: 'Income', status: 'skip', notes: [] }
      ],
      decision: null,
      created_at: '2026-12-28T02:00:00Z',
      user: { id: 'u1', username: 'ana_test', display_name: 'Ana Test', monthly_income: null, loan_access_status: 'none' },
      ...more
   }) as unknown as AdminIncomeDocument;

describe('an income paper on its card', () => {
   let root: Root;
   let box: HTMLDivElement;
   const show = async (doc: AdminIncomeDocument) => {
      docs.mockResolvedValue([doc]);
      await act(async () =>
         root.render(createElement(MemoryRouter, null, createElement(IncomeDocsSection as FC<{ userId: string }>, { userId: 'u1' })))
      );
      return box.innerHTML;
   };
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
   });

   it('waits for Claude: says so, nothing to press, no raw error', async () => {
      const html = await show(paper());
      expect(box.querySelector('.bento-state[data-pill]')?.textContent).toBe('Waits for Claude');
      expect(box.textContent).toContain(LINE);
      for (const words of ['Approve this paper', 'Decline', 'Needs review', 'gemini 529', 'couldn’t read it'])
         expect(html).not.toContain(words);
   });
   it('still shows what the file itself gave away', async () => {
      await show(
         paper({
            checks: [...paper().checks!, { key: 'real', label: 'Real file', status: 'fail', notes: ['a.jpg carries a test tag.'] }]
         })
      );
      expect(box.textContent).toContain('a.jpg carries a test tag.');
   });
   it.each([
      ['a read that broke', 'read failed: it took too long'],
      ['one the server stopped waiting for', `read failed: ${RAW}`]
   ])('%s is the team’s: badge, error and both buttons', async (_what, error) => {
      await show(paper({ error }));
      for (const words of ['Needs review', error, 'Approve this paper', 'Decline']) expect(box.textContent).toContain(words);
      expect(box.textContent).not.toContain(LINE);
   });
   it('the person’s page says the same about it', async () => {
      const input = {
         docs: [],
         dossierDocs: [],
         proofs: [],
         statements: [],
         prescreens: [],
         messenger: [],
         scans: [],
         checks: [],
         sentFor: {}
      };
      const details = (doc: AdminIncomeDocument) =>
         act(async () => root.render(createElement(FileDetails, { doc, input, userId: 'u1', onChanged: () => undefined })));
      await details(paper());
      expect(box.textContent).toBe(LINE);
      await details(paper({ error: 'read failed: it took too long' }));
      expect(box.textContent).toContain('Approve this paper');
   });
});
