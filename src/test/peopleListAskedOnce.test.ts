import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SECOND_TRY_MS } from '@/app/admin/home/tryTwice';

// Admin → the list of people is one question to the database. When that is stopped on a busy moment it is asked once
// more a little later. Before, the page then read eight tables in pieces, about 65 reads at once (2026-12-29).

const rpc = vi.fn();
const from = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ isSupabaseBrowserConfigured: () => true, getSupabaseBrowserClient: () => ({ rpc, from }) }));

const { listAdminDirectoryUsers } = await import('@/app/admin/adminSupabase');

const people = { users: [{ id: 'u1', username: 'ana.reyes', display_name: 'Ana Reyes', created_at: '2026-12-01T00:00:00Z' }], loans: [] };
const good = { data: people, error: null };
const stopped = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };

beforeEach(() => {
   vi.useFakeTimers();
   rpc.mockReset();
   from.mockReset();
});
afterEach(() => {
   vi.useRealTimers();
});

describe('the list of people', () => {
   it('is one question, with the words somebody looks for', async () => {
      rpc.mockResolvedValue(good);
      expect((await listAdminDirectoryUsers('  ana ')).map((person) => person.id)).toEqual(['u1']);
      expect(rpc.mock.calls).toEqual([['admin_directory_bundle', { p_search: 'ana' }]]);
      expect(from).not.toHaveBeenCalled();
   });

   it('stopped once: asked again after 4 seconds, and no table is read', async () => {
      rpc.mockResolvedValueOnce(stopped).mockResolvedValueOnce(good);
      const read = listAdminDirectoryUsers();
      await vi.advanceTimersByTimeAsync(SECOND_TRY_MS - 1);
      expect(rpc).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect((await read).map((person) => person.username)).toEqual(['ana.reyes']);
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(from).not.toHaveBeenCalled();
   });

   it.each([
      ['stopped twice', stopped],
      ['an answer without anything in it', { data: null, error: null }]
   ])('%s: the page hears that it failed, never an empty list', async (_what, answer) => {
      rpc.mockResolvedValue(answer);
      const read = expect(listAdminDirectoryUsers()).rejects.toBeTruthy();
      await vi.advanceTimersByTimeAsync(60_000);
      await read;
      expect(rpc.mock.calls.length).toBeLessThanOrEqual(2);
      expect(from).not.toHaveBeenCalled();
   });
});
