// One read per set of files (migration 20261224130000_statement_read_once.sql). check-loan-input kind statement_read
// goes through here: the first call does the read (statementRead.readStatementFiles, unchanged); a repeat of the same
// files gets that read's answer instead of a second read next to it.
//   - A new app sends try_id. When its files are already being read it is told so at once ({pending: true}) and asks the
//     database until the answer is there (statement_read_state): nothing more runs on the busy worker, which may use
//     2 s of processor time in all (one read of six photos takes most of it).
//   - An older app has no try_id: its repeat waits here for the running read.
//   - The read is kept alive (waitUntil) when the phone lets go of the connection.
//   - A failed read, or one where a file did not arrive, is never handed to another try: the next tap reads again.
//   - Anything wrong with the bookkeeping itself: the files are simply read, as before.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { StatementReadReply } from './statementRead.ts';

export const BEAT_MS = 10_000;
// An older app waits 90 s in all.
export const OLD_APP_WAIT_MS = 80_000;
const ASK_EVERY_MS = 3000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRY = /^[A-Za-z0-9-]{8,64}$/;

export type Claim = { go: true; run: string } | { go: false; status: 'running' } | { go: false; status: 'done'; reply: StatementReadReply };
export type OnceDeps = {
   /** The statement is this user's and still open. */
   mine: (id: string, userId: string) => Promise<boolean>;
   /** Null = could not be asked. */
   claim: (id: string, paths: string[], tryId: string | null, typed: boolean) => Promise<Claim | null>;
   beat: (run: string) => Promise<void>;
   finish: (run: string, reply: StatementReadReply, reuse: boolean) => Promise<void>;
   /** Keeps the worker up until the read is done, whatever happens to the connection. */
   keepAlive: (work: Promise<unknown>) => void;
   sleep: (ms: number) => Promise<void>;
   now: () => number;
};
export type OnceReply = StatementReadReply | { ok: true; pending: true };

/** Another try may get this answer: the read worked and every file arrived. */
export const reusable = (r: StatementReadReply) => r.ok && !r.files.some((f) => f.problem === 'upload_failed');

export async function readStatementOnce(once: OnceDeps, userId: string, body: Record<string, unknown>, read: () => Promise<StatementReadReply>): Promise<OnceReply> {
   const id = typeof body.statement_id === 'string' ? body.statement_id : '';
   const paths = (Array.isArray(body.paths) ? body.paths : []).filter((p): p is string => typeof p === 'string');
   const tryId = typeof body.try_id === 'string' && TRY.test(body.try_id) ? body.try_id : null;
   const typed = typeof body.password === 'string' && body.password.length > 0;
   // Other proof is only kept, not read; a typed password without a try can't be told from the one before it.
   if (!UUID.test(id) || !paths.length || body.mode === 'attach' || (typed && !tryId)) return read();
   if (!(await once.mine(id, userId).catch(() => false))) return read();

   const until = once.now() + OLD_APP_WAIT_MS;
   for (;;) {
      const c = await once.claim(id, paths, tryId, typed).catch(() => null);
      if (!c) return read();
      if (c.go) return run(once, c.run, read);
      if (c.status === 'done') return c.reply;
      if (tryId) return { ok: true, pending: true };
      if (once.now() >= until) return { ok: false, error: 'read_failed' };
      await once.sleep(ASK_EVERY_MS);
   }
}

const run = (once: OnceDeps, id: string, read: () => Promise<StatementReadReply>): Promise<StatementReadReply> => {
   const alive = setInterval(() => void once.beat(id).catch(() => undefined), BEAT_MS);
   const work = (async () => {
      try {
         const reply = await read().catch((err): StatementReadReply => {
            console.warn('statement: read failed', err instanceof Error ? err.message : 'error');
            return { ok: false, error: 'read_failed' };
         });
         await once.finish(id, reply, reusable(reply)).catch(() => undefined);
         return reply;
      } finally {
         clearInterval(alive);
      }
   })();
   once.keepAlive(work);
   return work;
};

/** The real dependencies (service role client). */
export const onceDeps = (svc: SupabaseClient): OnceDeps => ({
   mine: async (id, userId) => {
      const { data } = await svc.from('borrower_statements').select('id').eq('id', id).eq('user_id', userId).eq('status', 'open').maybeSingle();
      return Boolean(data);
   },
   claim: async (id, paths, tryId, typed) => {
      const { data, error } = await svc.rpc('statement_read_claim', { p_id: id, p_paths: paths, p_try: tryId, p_typed: typed });
      if (error) console.warn('statement: claim failed', error.message);
      const c = data as Claim | null;
      return !error && c && (c.go === true || c.go === false) ? c : null;
   },
   beat: async (run) => {
      await svc.from('statement_reads').update({ beat_at: new Date().toISOString() }).eq('run_id', run);
   },
   finish: async (run, reply, reuse) => {
      const at = new Date().toISOString();
      const { error } = await svc.from('statement_reads').update({ status: 'done', reuse, reply, beat_at: at, finished_at: at }).eq('run_id', run);
      if (error) console.warn('statement: answer not kept', error.message);
   },
   keepAlive: (work) => {
      const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      rt?.waitUntil?.(work);
   },
   sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
   now: () => Date.now()
});
