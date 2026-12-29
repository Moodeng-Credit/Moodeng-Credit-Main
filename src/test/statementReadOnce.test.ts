import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The app side of "never read the same photos twice" (src/lib/statement/api.ts readStatement): the files go once, the
// database is asked whether the answer is ready, and a dropped connection never loses it.
const { invoke, rpc } = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke }, rpc }) }));
vi.mock('@/lib/intake/api', () => ({ uploadIntakeFiles: vi.fn() }));

import { ASK_EVERY_MS, READ_TIMEOUT_MS, readStatement } from '@/lib/statement/api';

const REPLY = { ok: true, files: [], problem: null, doc_word: null, locked_path: null, coverage: { days: 29 } };
const lost = { data: null, error: { context: new TypeError('Failed to fetch') } };
const http = (status: number) => ({ data: null, error: { context: { status } } });
const state = (s: unknown) => ({ data: s, error: null });
const never = () => new Promise(() => undefined);
let n = 0;
const files = () => [`u/statement-${(n += 1)}.png`];
/** The answer, or 'waiting' when it has not come yet. */
const watch = (p: Promise<unknown>) => {
   const got = { value: 'waiting' as unknown };
   void p.then((v) => (got.value = v));
   return got;
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
   vi.useFakeTimers();
   invoke.mockReset();
   rpc.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('readStatement: read once, answer never lost', () => {
   it('a quick read: one call, the database is not asked', async () => {
      invoke.mockResolvedValue({ data: REPLY, error: null });
      await expect(readStatement('s', files())).resolves.toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(rpc).not.toHaveBeenCalled();
   });

   it('the connection drops at 49 s, the read goes on: the answer is picked up, the photos are not sent again', async () => {
      invoke.mockImplementation(() => new Promise((r) => setTimeout(() => r(lost), 49_000)));
      const done = Date.now() + 75_000;
      rpc.mockImplementation(async () => state(Date.now() >= done ? { status: 'done', reply: REPLY } : { status: 'running' }));
      const got = watch(readStatement('s', files()));
      await pass(74_000);
      expect(got.value).toBe('waiting');
      await pass(ASK_EVERY_MS + 1000);
      expect(got.value).toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(1);
   });

   it('a call that hangs for good: the database has the answer', async () => {
      invoke.mockImplementation(never);
      rpc.mockResolvedValueOnce(state({ status: 'running' })).mockResolvedValue(state({ status: 'done', reply: REPLY }));
      const got = watch(readStatement('s', files()));
      await pass(ASK_EVERY_MS * 2);
      expect(got.value).toEqual(REPLY);
   });

   it('the server says it is being read already: waits for that answer', async () => {
      invoke.mockResolvedValue({ data: { ok: true, pending: true }, error: null });
      rpc.mockResolvedValueOnce(state({ status: 'running' })).mockResolvedValue(state({ status: 'done', reply: REPLY }));
      const got = watch(readStatement('s', files()));
      await pass(ASK_EVERY_MS * 2);
      expect(got.value).toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(1);
   });

   it('the tap on "again" looks for the answer first: found, nothing is sent', async () => {
      const same = files();
      invoke.mockResolvedValue(http(400));
      await expect(readStatement('s', same)).resolves.toBeNull();
      rpc.mockResolvedValue(state({ status: 'done', reply: REPLY }));
      await expect(readStatement('s', same)).resolves.toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(1);
   });

   it('picked up after a reload: the answer is looked up under the same try, nothing is sent', async () => {
      rpc.mockResolvedValueOnce(state({ status: 'running' })).mockResolvedValue(state({ status: 'done', reply: REPLY }));
      const got = watch(readStatement('s', files(), { tryId: 'try-1', resume: true }));
      await pass(ASK_EVERY_MS * 2);
      expect(got.value).toEqual(REPLY);
      expect(invoke).not.toHaveBeenCalled();
   });

   it('picked up after a reload, but that read was lost: sent once more, the same try', async () => {
      rpc.mockResolvedValue(state({ status: 'lost' }));
      invoke.mockResolvedValue({ data: REPLY, error: null });
      const got = watch(readStatement('s', files(), { tryId: 'try-1', resume: true }));
      await pass(ASK_EVERY_MS * 2);
      expect(got.value).toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(invoke.mock.calls[0])).toContain('try-1');
   });

   it('the tap on "again" after a read that failed sends them again', async () => {
      const same = files();
      invoke.mockResolvedValueOnce(http(400)).mockResolvedValueOnce({ data: REPLY, error: null });
      await expect(readStatement('s', same)).resolves.toBeNull();
      rpc.mockResolvedValue(state({ status: 'none' }));
      const got = watch(readStatement('s', same));
      await pass(ASK_EVERY_MS);
      expect(got.value).toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(2);
   });

   it('the server stopped the read (546): sent again by itself with the same try, no tap needed', async () => {
      invoke.mockResolvedValueOnce(http(546)).mockResolvedValueOnce({ data: REPLY, error: null });
      rpc.mockResolvedValueOnce(state({ status: 'running' })).mockResolvedValue(state({ status: 'lost' }));
      const got = watch(readStatement('s', files()));
      await pass(ASK_EVERY_MS * 2);
      expect(got.value).toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(2);
      expect(invoke.mock.calls[1]).toEqual(invoke.mock.calls[0]);
   });

   it('the server says no (4xx), or the read failed: known at once, not after two minutes', async () => {
      invoke.mockResolvedValue(http(400));
      await expect(readStatement('s', files())).resolves.toBeNull();
      invoke.mockImplementation(never);
      rpc.mockResolvedValue(state({ status: 'done', reply: { ok: false, error: 'read_failed' } }));
      const got = watch(readStatement('s', files()));
      await pass(ASK_EVERY_MS);
      expect(got.value).toBeNull();
   });

   it('no internet: says so after about 12 seconds', async () => {
      invoke.mockResolvedValue(lost);
      rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
      const got = watch(readStatement('s', files()));
      await pass(ASK_EVERY_MS * 3);
      expect(got.value).toBeNull();
      expect(invoke).toHaveBeenCalledTimes(1);
   });

   it('the lookup is not there (or fails) while the call is open: the call still answers, as before', async () => {
      invoke.mockImplementation(() => new Promise((r) => setTimeout(() => r({ data: REPLY, error: null }), 60_000)));
      rpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });
      const got = watch(readStatement('s', files()));
      await pass(60_000);
      expect(got.value).toEqual(REPLY);
      expect(invoke).toHaveBeenCalledTimes(1);
   });

   it('never an answer: gives up after two minutes, and the photos are sent three times at most', async () => {
      invoke.mockImplementation(never);
      rpc.mockResolvedValue(state({ status: 'running' }));
      const got = watch(readStatement('s', files()));
      await pass(READ_TIMEOUT_MS - 1000);
      expect(got.value).toBe('waiting');
      await pass(ASK_EVERY_MS + 1000);
      expect(got.value).toBeNull();
      invoke.mockReset().mockResolvedValue(http(546));
      rpc.mockResolvedValue(state({ status: 'none' }));
      const again = watch(readStatement('s', files()));
      await pass(READ_TIMEOUT_MS + ASK_EVERY_MS);
      expect(again.value).toBeNull();
      expect(invoke).toHaveBeenCalledTimes(3);
   });

   it('a phone that slept past the two minutes still finds the answer', async () => {
      invoke.mockImplementation(never);
      rpc.mockResolvedValue(state({ status: 'done', reply: REPLY }));
      const got = watch(readStatement('s', files()));
      vi.setSystemTime(Date.now() + 10 * 60_000);
      await pass(ASK_EVERY_MS);
      expect(got.value).toEqual(REPLY);
   });

   it('a typed password goes to the reader only, never to the lookup', async () => {
      invoke.mockImplementation(never);
      rpc.mockResolvedValue(state({ status: 'done', reply: REPLY }));
      const got = watch(readStatement('s', files(), { password: 'Secret1234' }));
      await pass(ASK_EVERY_MS);
      expect(got.value).toEqual(REPLY);
      expect(invoke.mock.calls[0][1].body.password).toBe('Secret1234');
      expect(JSON.stringify(rpc.mock.calls)).not.toContain('Secret1234');
      expect(rpc.mock.calls[0][1]).toMatchObject({ p_typed: true, p_try: invoke.mock.calls[0][1].body.try_id });
   });

   it('other proof (kept, not read): one call, nothing asked', async () => {
      invoke.mockResolvedValue({ data: REPLY, error: null });
      await expect(readStatement('s', files(), { attach: true })).resolves.toEqual(REPLY);
      expect(invoke.mock.calls[0][1].body.mode).toBe('attach');
      expect(rpc).not.toHaveBeenCalled();
   });
});
