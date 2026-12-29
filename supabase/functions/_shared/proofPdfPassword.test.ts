import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type LockedRow, MAX_CHAT_TRIES } from './lockedPdfRows.ts';
import { type ProofPasswordDeps, tryProofPdfPassword } from './proofPdfPassword.ts';

const TOKEN = 'a'.repeat(32);
const row = (path: string, tries = 0): LockedRow => ({ bucket: 'proof-requests', path, user_id: 'u', source: 'proof_request', source_id: 'r1', asked_at: null, tries });
const setup = (rows: LockedRow[], keys: Record<string, string>, over: Partial<ProofPasswordDeps> = {}) => {
   const log: string[] = [];
   const deps: ProofPasswordDeps = {
      waiting: async () => rows,
      download: async (r) => new TextEncoder().encode(r.path),
      opens: async (bytes, pw) => keys[new TextDecoder().decode(bytes)] === pw,
      names: async () => ['Juan Dela Cruz'],
      claimTry: async (r) => (log.push(`try ${r.path}`), true),
      giveBack: async (r) => void log.push(`back ${r.path}`),
      saveOpen: async (r) => (log.push(`open ${r.path}`), 'saved'),
      reread: (id) => void log.push(`reread ${id}`),
      ...over
   };
   return { log, go: (password: unknown, token: unknown = TOKEN) => tryProofPdfPassword(deps, { token, password }) };
};

Deno.test('right password: saved open, read again, no try used', async () => {
   const t = setup([row('a')], { a: 'pw' });
   assertEquals(await t.go(' pw '), { ok: true, opened: true });
   assertEquals(t.log, ['try a', 'open a', 'reread r1']);
});
Deno.test('their GCash number: the copy is saved with the password made from it', async () => {
   const used: string[] = [];
   const t = setup([row('a')], { a: 'delacruz0134' }, { saveOpen: async (_r, _b, pw) => (used.push(pw), 'saved') });
   assertEquals(await t.go('0917-555-0134'), { ok: true, opened: true });
   assertEquals([used, t.log], [['delacruz0134'], ['try a', 'reread r1']]);
});
Deno.test('wrong password: one try, and how many are left', async () => {
   const t = setup([row('a', 3)], { a: 'pw' });
   assertEquals(await t.go('no'), { ok: true, opened: false, left: MAX_CHAT_TRIES - 4 });
   assertEquals(t.log, ['try a']);
});
Deno.test('two files, two passwords: the other keeps waiting and loses no try', async () => {
   const t = setup([row('a'), row('b')], { a: 'pw', b: 'other' });
   assertEquals(await t.go('other'), { ok: true, opened: true });
   assertEquals(t.log, ['try a', 'try b', 'open b', 'back a', 'reread r1']);
});
Deno.test('no tries left: never tried, screenshots', async () => {
   const t = setup([row('a', MAX_CHAT_TRIES)], { a: 'pw' });
   assertEquals(await t.go('pw'), { ok: true, opened: false, left: 0 });
   assertEquals(t.log, []);
});
Deno.test('opens but cannot be copied: screenshots; not saved: try again', async () => {
   const a = setup([row('a')], { a: 'pw' }, { saveOpen: async () => 'no_copy' });
   assertEquals(await a.go('pw'), { ok: true, opened: false, left: 0 });
   assertEquals(a.log, ['try a']);
   const b = setup([row('a')], { a: 'pw' }, { saveOpen: async () => 'failed' });
   assertEquals(await b.go('pw'), { ok: false, error: 'failed' });
   assertEquals(b.log, ['try a', 'back a']);
   // Two calls at once: the one that did not get the try tests nothing.
   const c = setup([row('a')], { a: 'pw' }, { claimTry: async () => false });
   assertEquals(await c.go('pw'), { ok: false, error: 'failed' });
});
Deno.test('file not fetched, nothing waiting, bad input, a lookup that fails', async () => {
   assertEquals(await setup([row('a')], {}, { download: async () => null }).go('pw'), { ok: false, error: 'failed' });
   assertEquals(await setup([], {}).go('pw'), { ok: false, error: 'not_waiting' });
   for (const [pw, token] of [['', TOKEN], ['pw', 'x'], ['p'.repeat(65), TOKEN], [5, TOKEN], ['pw', null]]) {
      assertEquals(await setup([row('a')], { a: 'pw' }).go(pw, token), { ok: false, error: 'bad_request' });
   }
   assertEquals(await setup([], {}, { waiting: () => Promise.reject(new Error('db')) }).go('pw'), { ok: false, error: 'failed' });
});
