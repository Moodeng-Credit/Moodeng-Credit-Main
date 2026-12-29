import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { groupOf, isOver, type PipelineFacts, pipelineRow } from '@/app/admin/requestPipeline';
import { PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';

// Admin → the loan requests: the page and the menu use one answer, and a decision always gets a new one.

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ isSupabaseBrowserConfigured: true, getSupabaseBrowserClient: () => ({ rpc }) }));

const { forgetRequests, listRequestPipeline } = await import('@/app/admin/adminSupabase');
const { requestGroup } = await import('@/app/admin/home/homeData');
const asked = (fn: string) => rpc.mock.calls.filter(([name]) => name === fn);

beforeEach(() => {
   vi.useFakeTimers();
   forgetRequests();
   rpc.mockReset().mockImplementation(async (fn: string) =>
      fn === 'admin_request_pipeline' ? { data: PIPELINE_FIXTURES, error: null } : { data: { people: {}, not_checked: {} }, error: null }
   );
});
afterEach(() => {
   vi.useRealTimers();
});

describe('one answer for the menu and the page', () => {
   it('asked at the same moment it is one question; a little later it is a new one', async () => {
      const [menu, page] = await Promise.all([listRequestPipeline(7, { openOnly: true }), listRequestPipeline(7)]);
      expect(asked('admin_request_pipeline')).toHaveLength(1);
      expect(page).toHaveLength(PIPELINE_FIXTURES.length);
      expect(menu.length).toBeLessThan(page.length);
      vi.advanceTimersByTime(3_000);
      await listRequestPipeline(7);
      expect(asked('admin_request_pipeline')).toHaveLength(2);
   });

   it('after a decision nobody gets the answer from before it', async () => {
      await listRequestPipeline(7);
      forgetRequests();
      await listRequestPipeline(7);
      expect(asked('admin_request_pipeline')).toHaveLength(2);
   });

   it('a failed answer is not given to the next one', async () => {
      rpc.mockImplementationOnce(async () => ({ data: null, error: new Error('statement timeout') }));
      await expect(listRequestPipeline(7)).rejects.toThrow('statement timeout');
      await expect(listRequestPipeline(7)).resolves.toHaveLength(PIPELINE_FIXTURES.length);
   });
});

describe('the count in the menu', () => {
   it('is the same without the people who are funded or removed, and their papers are not checked for it', async () => {
      const now = Date.parse('2026-12-18T10:00:00Z');
      const all = await listRequestPipeline(7);
      const open = await listRequestPipeline(7, { openOnly: true });
      expect(requestGroup(open, now)).toEqual(requestGroup(all, now));
      const [, idsAll] = asked('admin_paper_checks')[0];
      const [, idsOpen] = asked('admin_paper_checks')[1];
      expect(idsAll.p_users).toHaveLength(PIPELINE_FIXTURES.length);
      const over = PIPELINE_FIXTURES.filter((f) => !f.request && !f.draft && (f.funded || f.removed)).map((f) => f.user_id);
      expect(over.length).toBeGreaterThan(0);
      expect(idsOpen.p_users).toHaveLength(PIPELINE_FIXTURES.length - over.length);
      expect(idsOpen.p_users.some((id: string) => over.includes(id))).toBe(false);
   });

   it('whoever is left out can never be our move, whatever is wrong with their papers', () => {
      const paper = PIPELINE_FIXTURES.flatMap((f) => f.papers ?? []).find((p) => p.state === 'waiting_team')!;
      const funded = PIPELINE_FIXTURES.find((f) => f.funded)!.funded;
      const removed = PIPELINE_FIXTURES.find((f) => f.removed)!.removed;
      for (const fact of PIPELINE_FIXTURES)
         for (const end of [
            { funded, removed: null },
            { funded: null, removed },
            { funded, removed }
         ]) {
            const over = { ...fact, request: null, draft: null, papers: [paper], checks_failed: true, ...end } as PipelineFacts;
            expect(isOver(over)).toBe(true);
            expect(['funded', 'removed']).toContain(groupOf(pipelineRow(over)));
         }
   });

   it('somebody funded who asked for a new loan still counts', async () => {
      const both = { ...PIPELINE_FIXTURES.find((f) => f.request)!, funded: { id: 'l', amount: 10, created_at: '', funded_at: '' } };
      rpc.mockImplementation(async (fn: string) => ({ data: fn === 'admin_request_pipeline' ? [both] : {}, error: null }));
      expect(await listRequestPipeline(7, { openOnly: true })).toHaveLength(1);
   });
});
