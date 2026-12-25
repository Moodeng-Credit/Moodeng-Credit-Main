import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Home sent every earned milestone to the database again on each open. It now sends only the ones the database
// has not recorded; a newly earned one must still arrive, because that call is what gives the Pandesal.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rows = { data: Array<{ milestone_id: string }> | null; error: { message: string } | null };
const db = vi.hoisted(() => ({ reads: [] as Array<(rows: Rows) => void>, sent: [] as string[] }));
vi.mock('@/lib/supabase/client', () => {
   const query = {
      select: () => query,
      eq: () => new Promise((resolve) => db.reads.push(resolve as (rows: Rows) => void))
   };
   const client = {
      from: () => query,
      rpc: async (_name: string, args: { milestone_id_input: string }) => {
         db.sent.push(args.milestone_id_input);
         return { data: null, error: null };
      }
   };
   return { isSupabaseBrowserConfigured: () => true, getSupabaseBrowserClient: () => client };
});

const { useRecordedMilestones, useRecordedMilestonesState } = await import('@/hooks/useRecordedMilestones');
const { useMilestonePointAwards } = await import('@/views/dashboard/useMilestonePointAwards');

const row = (milestone_id: string) => ({ milestone_id });
const earned = (...ids: string[]) =>
   ids.map((id) => ({ id, title: id, outcome: '', benefit: '', points: 10, status: 'unlocked' })) as unknown as Parameters<
      typeof useMilestonePointAwards
   >[0]['milestones'];

let ids: ReadonlySet<string>;
const Home = ({ milestones, isOld }: { milestones: ReturnType<typeof earned>; isOld?: boolean }) => {
   const recorded = useRecordedMilestonesState('u1');
   ids = useRecordedMilestones('u1');
   useMilestonePointAwards({ userId: 'u1', milestones, enabled: true, recorded: isOld ? undefined : recorded });
   return null;
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;
const show = (milestones: ReturnType<typeof earned>, isOld = false) =>
   act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Home, { milestones, isOld }))));
const answer = (rows: Rows) =>
   act(async () => {
      db.reads.shift()?.(rows);
      await new Promise((resolve) => setTimeout(resolve, 5));
   });

beforeEach(() => {
   db.reads = [];
   db.sent = [];
   host = document.createElement('div');
   root = createRoot(host);
   client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => act(() => root.unmount()));

describe('milestones sent to the database', () => {
   const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

   it('nothing when all are recorded, and nothing before that is known', async () => {
      await show(earned(...all));
      expect(db.sent).toEqual([]);
      await answer({ data: all.map((id) => row(id)), error: null });
      expect([...ids]).toEqual(all);
      expect(db.sent).toEqual([]);
   });

   it('a newly earned one is sent, once, also when it is earned later on the same screen', async () => {
      await show(earned('a', 'b'));
      await answer({ data: [row('a')], error: null });
      expect(db.sent).toEqual(['b']);
      await show(earned('a', 'b'));
      expect(db.sent).toEqual(['b']);
      await show(earned('a', 'b', 'c'));
      expect(db.sent).toContain('c');
      expect(db.sent).not.toContain('a');
   });

   it('all of them when the recorded ones could not be read, as before', async () => {
      await show(earned('a', 'b'));
      await answer({ data: null, error: { message: 'offline' } });
      expect(db.sent.sort()).toEqual(['a', 'b']);
   });

   it('all of them, at once, from a screen that does not say what is recorded', async () => {
      await show(earned('a', 'b'), true);
      expect(db.sent.sort()).toEqual(['a', 'b']);
   });
});
