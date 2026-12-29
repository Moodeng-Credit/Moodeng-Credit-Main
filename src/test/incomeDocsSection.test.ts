// @vitest-environment jsdom
import { act, createElement, type FC } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';

const { docs, rpc } = vi.hoisted(() => ({ docs: vi.fn(), rpc: vi.fn(async () => ({ data: null, error: null })) }));
vi.mock('@/app/admin/sharedLoads', () => ({ sharedIncomeDocs: docs }));
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: () => undefined }));
vi.mock('@/app/admin/useAdminLive', () => ({ useAdminLiveReload: () => undefined }));
vi.mock('@/app/admin/usePictureLinks', () => ({ usePictureLinks: () => ({}) }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }), isSupabaseBrowserConfigured: () => true }));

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
   const read = (more: Partial<AdminIncomeDocument> = {}) =>
      paper({
         status: 'done',
         error: null,
         memo: 'A long memo about the payslip.',
         checks: [
            { key: 'readable', label: 'Readable', status: 'pass', notes: [] },
            { key: 'name', label: 'Name matches the ID', status: 'fail', notes: ['Another name is on the payslip.'] },
            { key: 'recent', label: 'Recent', status: 'skip', notes: [] }
         ],
         ...more
      });
   const press = (words: string) =>
      act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent?.includes(words))?.click());
   it('what is wrong stays in sight with its reason; the fine checks and the memo open on a tap', async () => {
      await show(read());
      const checks = box.querySelector('[data-testid="paper-checks"]');
      expect(checks?.querySelector('[data-tone="bad"]')?.textContent).toBe('Name matches the IDAnother name is on the payslip.');
      expect(checks?.querySelector('[data-tone="plain"]')?.textContent).toContain('Not checked, we could not read it');
      expect(box.textContent).toContain('1 problem, 1 not shown yet, 1 fine.');
      expect(box.querySelector('.papers-memo')).toBeNull();
      await press('What the AI wrote');
      expect(box.querySelector('.papers-memo')?.textContent).toBe('A long memo about the payslip.');
      expect(box.querySelector('.papers-fine')).toBeNull();
      await press('1 check fine');
      expect(box.querySelector('.papers-fine')?.textContent).toBe('Readable');
   });
   it('a red mark with evidence is a pill on top, without a tap', async () => {
      await show(
         read({
            risk: 'red',
            flags: [{ code: 'same_file_other_account', severity: 'red', detail: 'a.jpg was sent by another account' }]
         } as Partial<AdminIncomeDocument>)
      );
      expect(box.querySelector('.papers-answer .bento-state[data-tone="bad"]')?.textContent).toBe('Another account sent the same file');
   });
   it('a decline asks for the reason first, then sends it; a decided paper has no buttons until "Change decision"', async () => {
      rpc.mockClear();
      await show(read());
      await press('Decline');
      expect(rpc).not.toHaveBeenCalled();
      await press('This is a company account');
      await press('Send decline');
      expect(rpc).toHaveBeenCalledWith('decide_income_document', {
         p_id: 'd1',
         p_decision: 'declined',
         p_reason: 'This is a company account. Please send your own personal account or payslip.'
      });
      expect(box.textContent).toContain('Told them: “This is a company account.');
      expect(box.textContent).not.toContain('Approve this paper');
      await press('Change decision');
      for (const words of ['Approve this paper', 'Decline', 'They get another message.', 'Keep it as it is'])
         expect(box.textContent).toContain(words);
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
