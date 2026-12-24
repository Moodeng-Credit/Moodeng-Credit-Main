// deno test --no-lock supabase/functions/_shared/statementReadOnce.test.ts
// One read per set of files: made-up statements, a stand-in for the database's claim (its own rules are tested in
// supabase/tests/statement_read_once.sh) and a clock that only moves when someone sleeps.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { StatementReadReply } from './statementRead.ts';
import { type Claim, OLD_APP_WAIT_MS, type OnceDeps, readStatementOnce, reusable } from './statementReadOnce.ts';

const UID = '00000000-0000-4000-8000-000000000001';
const SID = '10000000-0000-4000-8000-000000000001';
const file = (problem: string | null = null) => ({ path: 'a', mime: 'image/png', pages: null, from: null, to: null, problem });
const good = (problem: string | null = null) => ({ ok: true, files: [file(problem)], problem, doc_word: null, doc_kind: null, locked_path: null, coverage: {} }) as unknown as StatementReadReply;
const body = (over: Record<string, unknown> = {}) => ({ statement_id: SID, paths: ['a', 'b'], try_id: 'try-0001', ...over });

const world = (claims: Array<Claim | null>, over: Partial<OnceDeps> = {}) => {
   const seen = { reads: 0, claims: [] as unknown[][], finished: [] as unknown[][], kept: 0, slept: 0 };
   const once: OnceDeps = {
      mine: async () => true,
      claim: async (...a) => {
         seen.claims.push(a);
         return claims.length > 1 ? (claims.shift() as Claim | null) : claims[0];
      },
      beat: async () => {},
      finish: async (...a) => void seen.finished.push(a),
      keepAlive: () => void (seen.kept += 1),
      sleep: async (ms) => void (seen.slept += ms),
      now: () => seen.slept,
      ...over
   };
   const read = (r: StatementReadReply | Error = good()) => async () => {
      seen.reads += 1;
      if (r instanceof Error) throw r;
      return r;
   };
   return { once, seen, read };
};
const GO: Claim = { go: true, run: 'run-1' };
const RUNNING: Claim = { go: false, status: 'running' };

Deno.test('the first call reads, keeps the worker up and saves the answer before it is sent', async () => {
   const { once, seen, read } = world([GO]);
   assertEquals(await readStatementOnce(once, UID, body(), read()), good());
   assertEquals(seen, { reads: 1, claims: [[SID, ['a', 'b'], 'try-0001', false]], finished: [['run-1', good(), true]], kept: 1, slept: 0 });
});

Deno.test('the same photos while they are being read: told so at once, nothing read', async () => {
   const { once, seen, read } = world([RUNNING]);
   assertEquals(await readStatementOnce(once, UID, body(), read()), { ok: true, pending: true });
   assertEquals([seen.reads, seen.slept], [0, 0]);
});

Deno.test('already read: the same answer, nothing read', async () => {
   const { once, seen, read } = world([{ go: false, status: 'done', reply: good() }]);
   assertEquals(await readStatementOnce(once, UID, body(), read()), good());
   assertEquals(seen.reads, 0);
});

Deno.test('an older app (no try) waits for the running read and gets its answer; never longer than it waits itself', async () => {
   const a = world([RUNNING, RUNNING, { go: false, status: 'done', reply: good() }]);
   assertEquals(await readStatementOnce(a.once, UID, body({ try_id: undefined }), a.read()), good());
   assertEquals([a.seen.reads, a.seen.claims[0][2]], [0, null]);
   const b = world([RUNNING]);
   assertEquals(await readStatementOnce(b.once, UID, body({ try_id: undefined }), b.read()), { ok: false, error: 'read_failed' });
   assertEquals([b.seen.reads, b.seen.slept >= OLD_APP_WAIT_MS], [0, true]);
});

Deno.test('a failed read, a crash or a file that did not arrive is never kept for another tap', async () => {
   const no: StatementReadReply = { ok: false, error: 'read_failed' };
   for (const [made, want] of [[no, no], [new Error('boom'), no], [good('upload_failed'), good('upload_failed')]] as Array<[StatementReadReply | Error, StatementReadReply]>) {
      const { once, seen, read } = world([GO]);
      assertEquals(await readStatementOnce(once, UID, body(), read(made)), want);
      assertEquals(seen.finished, [['run-1', want, false]]);
   }
   assertEquals([reusable(good()), reusable(good('unreadable'))], [true, true]);
});

Deno.test('the bookkeeping failing never stops a read: no claim, not theirs, an answer that could not be saved', async () => {
   for (const over of [{ claim: async () => null }, { claim: () => Promise.reject(new Error('down')) }, { mine: async () => false }, { mine: () => Promise.reject(new Error('down')) }, { finish: () => Promise.reject(new Error('down')) }] as Array<Partial<OnceDeps>>) {
      const { once, seen, read } = world([GO], over);
      assertEquals(await readStatementOnce(once, UID, body(), read()), good());
      assertEquals(seen.reads, 1);
   }
});

Deno.test('as before, no bookkeeping: other proof, a password from an older app, a call that is not in order', async () => {
   for (const b of [body({ mode: 'attach' }), body({ password: 'x', try_id: undefined }), body({ paths: [] }), body({ statement_id: 'no' }), body({ try_id: 'no', password: 'x' })]) {
      const { once, seen, read } = world([GO]);
      await readStatementOnce(once, UID, b, read());
      assertEquals([seen.reads, seen.claims.length], [1, 0]);
   }
});

Deno.test('a typed password: its own read, and the password goes nowhere near the claim or the saved answer', async () => {
   const { once, seen, read } = world([GO]);
   await readStatementOnce(once, UID, body({ password: 'Secret1234' }), read(good('locked')));
   assertEquals(seen.claims, [[SID, ['a', 'b'], 'try-0001', true]]);
   assertEquals(JSON.stringify([seen.claims, seen.finished]).includes('Secret1234'), false);
});
