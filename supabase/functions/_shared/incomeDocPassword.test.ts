import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { incomeDocPasswordDeps, MAX_TRIES, type PasswordDeps, type PasswordDoc, tryIncomeDocPassword, waitsForPassword } from './incomeDocPassword.ts';
import { opensWith } from './pdfUnlock.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

// The password of a locked proof-of-income PDF, typed on /documents (check-loan-input kind income_doc_password).
const DOC_ID = '11111111-1111-4111-8111-111111111111';
const LOCKED = makeStatementPdf(['GCash Transaction History', 'Received 5,000.00'], 'delacruz4567');
const OPEN = makeStatementPdf(['Payslip November 2026']);
const isLocked = incomeDocPasswordDeps(null as never, null).isLocked;

const waiting = (over: Partial<PasswordDoc> = {}): PasswordDoc => ({
   id: DOC_ID,
   files: [{ path: 'u/a.pdf', name: 'a.pdf', mime: 'application/pdf' }],
   verdict: 'resend',
   resend_reason: 'password_protected',
   decision: null,
   password_tries: 0,
   ...over
});

const setup = (doc: PasswordDoc | null, files: Record<string, Uint8Array> = { 'u/a.pdf': LOCKED }, reopens = true) => {
   const log = { tries: [] as number[], reopened: 0, read: [] as string[], asked: [] as string[], names: 0 };
   const deps: PasswordDeps = {
      load: async (userId) => (log.asked.push(userId), doc),
      download: async (path) => files[path] ?? null,
      isLocked,
      opens: opensWith,
      names: async () => (log.names++, ['Juan Dela Cruz']),
      countTry: async (_id, tries) => void log.tries.push(tries),
      reopen: async () => (log.reopened++, reopens),
      read: (_id, pw) => void log.read.push(pw)
   };
   return { deps, log };
};

Deno.test('the right password: the document is reopened and read again with it; no try is used up', async () => {
   const { deps, log } = setup(waiting());
   assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: '  delacruz4567 ' }), { ok: true, opened: true });
   assertEquals([log.tries, log.reopened, log.read, log.asked], [[], 1, ['delacruz4567'], ['user-1']]);
});

Deno.test('their GCash number instead of a password: the file is read again with the password made from it', async () => {
   const { deps, log } = setup(waiting());
   assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: '0917 555 4567' }), { ok: true, opened: true });
   assertEquals([log.tries, log.reopened, log.read, log.names], [[], 1, ['delacruz4567'], 1]);
   // Another number: one try, however many passwords it stands for.
   const wrong = setup(waiting());
   assertEquals(await tryIncomeDocPassword(wrong.deps, 'user-1', { doc_id: DOC_ID, password: '09175550000' }), { ok: true, opened: false, left: MAX_TRIES - 1 });
   assertEquals([wrong.log.tries, wrong.log.read], [[1], []]);
});

Deno.test('a wrong password: one try used, tries left told, nothing reopened or read', async () => {
   const { deps, log } = setup(waiting({ password_tries: 3 }));
   assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: 'nope1234' }), { ok: true, opened: false, left: MAX_TRIES - 4 });
   assertEquals([log.tries, log.reopened, log.read], [[4], 0, []]);
});

Deno.test('no tries left: not tried at all, even with the right password', async () => {
   const { deps, log } = setup(waiting({ password_tries: MAX_TRIES }));
   assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: 'delacruz4567' }), { ok: true, opened: false, left: 0 });
   assertEquals([log.tries, log.reopened, log.read], [[], 0, []]);
});

Deno.test('only a document that waits for its password: not someone else’s, not a decided or already-read one', async () => {
   for (const doc of [null, waiting({ decision: 'approved' }), waiting({ verdict: 'needs_review', resend_reason: null }), waiting({ resend_reason: 'unreadable' })]) {
      const { deps, log } = setup(doc);
      assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: 'delacruz4567' }), { ok: false, error: 'not_waiting' });
      assertEquals([log.tries, log.reopened, log.read], [[], 0, []]);
      assertEquals(waitsForPassword(doc), false);
   }
   assertEquals(waitsForPassword(waiting()), true);
});

Deno.test('bad input is turned away before anything is loaded', async () => {
   for (const body of [{}, { doc_id: 'x', password: 'a' }, { doc_id: DOC_ID }, { doc_id: DOC_ID, password: '   ' }, { doc_id: DOC_ID, password: 'x'.repeat(65) }, { doc_id: DOC_ID, password: 5 }]) {
      const { deps, log } = setup(waiting());
      assertEquals(await tryIncomeDocPassword(deps, 'user-1', body as Record<string, unknown>), { ok: false, error: 'bad_request' });
      assertEquals(log.asked, []);
   }
});

Deno.test('the file could not be fetched (or none is locked): "try again", and no try is used up', async () => {
   for (const files of [{}, { 'u/a.pdf': OPEN }]) {
      const { deps, log } = setup(waiting(), files as Record<string, Uint8Array>);
      assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: 'delacruz4567' }), { ok: false, error: 'failed' });
      assertEquals([log.tries, log.reopened], [[], 0]);
   }
});

Deno.test('two files, the second one locked: the password is tried on the locked one', async () => {
   const doc = waiting({ files: [{ path: 'u/open.pdf' }, { path: 'u/a.pdf' }] });
   const { deps, log } = setup(doc, { 'u/open.pdf': OPEN, 'u/a.pdf': LOCKED });
   assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: 'delacruz4567' }), { ok: true, opened: true });
   assertEquals(log.read, ['delacruz4567']);
});

Deno.test('a second tap while the first is already reading: opened, but the read is not started twice', async () => {
   const { deps, log } = setup(waiting(), { 'u/a.pdf': LOCKED }, false);
   assertEquals(await tryIncomeDocPassword(deps, 'user-1', { doc_id: DOC_ID, password: 'delacruz4567' }), { ok: true, opened: true });
   assertEquals([log.reopened, log.read], [1, []]);
});

Deno.test('after the read (even one that fails), their pay is looked for again, so the papers rule sees the history', async () => {
   const svc = fakeSvc({
      income_documents: [{ id: DOC_ID, user_id: 'user-1', status: 'pending', files: [], decision: null, created_at: new Date().toISOString() }],
      document_scans: [],
      pre_screenings: [],
      users: [],
      pay_landings: []
   });
   incomeDocPasswordDeps(svc as never, null).read(DOC_ID, 'delacruz4567');
   for (let i = 0; i < 100 && !svc.rows.pay_landings.length; i++) await new Promise((r) => setTimeout(r, 10));
   assertEquals(svc.rows.pay_landings.length, 1);
});
