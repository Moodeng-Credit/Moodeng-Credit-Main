import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { isLockedPdf } from './lockedPdfAsk.ts';
import { opensWith, unlockLockedPdfs, unlockTeamLine, withTypedPassword } from './pdfUnlock.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

// Proof of income sent as a locked PDF (pre-screening, /documents, the Messenger chat): the published-rule
// passwords open it before anyone is asked; nothing opened → still locked (#1913's ask). Fix round 2026-11-30.
const LINES = ['Payslip November 2026', 'Net pay 18,000.00'];
const JUAN = { names: ['Juan Dela Cruz'], phones: ['+63 917 123 4567'], birthdate: '1985-01-08' };

Deno.test('a generated encrypted PDF opens with the candidate its rule gives (GCash surname + last 4, a bank birthdate)', async () => {
   for (const pw of ['delacruz4567', '08Jan1985', 'Jan081985', '08JAN1985']) {
      const bytes = makeStatementPdf(LINES, pw);
      const f = { name: 'proof.pdf', mime: 'application/pdf', bytes };
      assert(isLockedPdf(f));
      assertEquals(await opensWith(bytes, 'wrong'), false);
      const r = await unlockLockedPdfs([f], isLockedPdf, JUAN, 'unknown');
      assertEquals(r.passwords, { 'proof.pdf': pw });
      assertEquals([r.stillLocked, r.unlock], [[], 'standard']);
   }
});

Deno.test('a password no rule gives: still locked → the ask goes out; no birthdate on file → no birthday tries', async () => {
   const f = { name: 'proof.pdf', mime: 'application/pdf', bytes: makeStatementPdf(LINES, 'Ask-HR-123') };
   const r = await unlockLockedPdfs([f], isLockedPdf, JUAN, 'unknown');
   assertEquals([r.passwords, r.stillLocked, r.unlock], [{}, ['proof.pdf'], null]);
   const tried: string[] = [];
   const b = { name: 'b.pdf', mime: 'application/pdf', bytes: makeStatementPdf(LINES, 'Jan081985') };
   const r2 = await unlockLockedPdfs([b], isLockedPdf, { ...JUAN, birthdate: null }, 'bdo', async (_x, pw) => (tried.push(pw), false));
   assertEquals([tried, r2.stillLocked], [[], ['b.pdf']]);
   // no account at all: nothing tried
   const r3 = await unlockLockedPdfs([b], isLockedPdf, null, 'unknown');
   assertEquals(r3.stillLocked, ['b.pdf']);
});

Deno.test('the tries are bounded (≤ 24 per file) and unlocked files are left alone', async () => {
   let n = 0;
   const many = {
      names: ['Maria Clara de los Santos-Reyes', 'Maria Santos Reyes'],
      phones: Array.from({ length: 8 }, (_, i) => `0917000000${i}`),
      birthdate: '1990-12-25'
   };
   const f = { name: 'x.pdf', mime: 'application/pdf', bytes: makeStatementPdf(LINES, 'nothing-matches') };
   const plain = { name: 'p.png', mime: 'image/png', bytes: new TextEncoder().encode('PNG') };
   await unlockLockedPdfs([f, plain], isLockedPdf, many, 'unknown', async () => (n++, false));
   assert(n <= 24 && n > 0, `tries: ${n}`);
});

Deno.test("the password is never in the result's team line or any log", async () => {
   const pw = 'delacruz4567';
   const logs: string[] = [];
   const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
   for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...a: unknown[]) => void logs.push(a.map(String).join(' '));
   try {
      const r = await unlockLockedPdfs(
         [{ name: 'proof.pdf', mime: 'application/pdf', bytes: makeStatementPdf(LINES, pw) }],
         isLockedPdf,
         JUAN,
         'unknown'
      );
      const line = unlockTeamLine(r.unlock);
      assertEquals(line, '🔒 opened with the standard password');
      assert(!JSON.stringify({ line, logs, stillLocked: r.stillLocked, unlock: r.unlock }).includes(pw));
      assert(!logs.join(' ').includes('4567'));
   } finally {
      Object.assign(console, orig);
   }
   assertEquals(unlockTeamLine('typed'), '🔒 password typed by borrower');
   assertEquals(unlockTeamLine('failed'), '🔒 could not open');
   assertEquals(unlockTeamLine(null), null);
});

Deno.test("the password typed on /documents opens what the rules did not; a rule's password still wins for its file", async () => {
   const a = { name: 'a.pdf', bytes: makeStatementPdf(LINES, 'Ask-HR-123') };
   const b = { name: 'b.pdf', bytes: makeStatementPdf(LINES, 'delacruz4567') };
   const c = { name: 'c.pdf', bytes: makeStatementPdf(LINES, 'other-999') };
   const r = await withTypedPassword([a, b, c], { 'b.pdf': 'delacruz4567' }, 'Ask-HR-123');
   assertEquals(r, { passwords: { 'a.pdf': 'Ask-HR-123', 'b.pdf': 'delacruz4567' }, typedOpened: true, stillLocked: 1 });
   // Nothing typed (a first read): only the rules' passwords, as before.
   assertEquals(await withTypedPassword([a, b], { 'b.pdf': 'delacruz4567' }, undefined), {
      passwords: { 'b.pdf': 'delacruz4567' },
      typedOpened: false,
      stillLocked: 1
   });
   // A wrong typed one opens nothing.
   assertEquals(await withTypedPassword([a], {}, 'nope'), { passwords: {}, typedOpened: false, stillLocked: 1 });
   assertEquals(unlockTeamLine('typed'), '🔒 password typed by borrower');
});
